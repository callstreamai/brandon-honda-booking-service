import {dealer,inputFingerprint} from './policy.js';
import {parseTimeLabel} from './slots.js';

const enabled=i=>Number(i.scheduling_contract_version)>=1;
const empty=v=>!v||v==='none'||String(v).includes('{{');
const dayNames=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
const iso=d=>d.toISOString().slice(0,10);
const add=(d,n)=>new Date(d.getTime()+n*86400000);

// Resolve explicit calendar language against the dealer's clock. The selected
// slot and the caller's time constraint have separate owners: a returned 8am
// slot must never erase a previously requested afternoon.
export function appointmentPreferences(input,now=new Date()){
 if(!enabled(input))return {};
 const reply=String(input.last_user_message||'').toLowerCase();
 if(!reply||reply.includes('{{')||reply.includes('begin auto-generated-content'))return {};
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:dealer.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const today=new Date(local+'T12:00:00Z');
 const out={};let date;
 const explicit=reply.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
 const month=reply.match(new RegExp('\\b('+months.join('|')+')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b'));
 const weekday=reply.match(new RegExp('\\b('+dayNames.join('|')+')\\b'));
 if(explicit)date=explicit[1];
 else if(month){let y=Number(month[3]||local.slice(0,4));let d=new Date(Date.UTC(y,months.indexOf(month[1]),Number(month[2]),12));if(!month[3]&&d<today)d.setUTCFullYear(++y);if(d.getUTCDate()===Number(month[2]))date=iso(d);}
 else if(weekday){
  const target=dayNames.indexOf(weekday[1]),current=today.getUTCDay();
  let delta=(target-current+7)%7;
  // 'Next week ... Wednesday' means the next calendar week, even if
  // tomorrow is also Wednesday. Resolve in dealer local time.
  if(input.reynolds&&/\bnext week\b/.test(reply))delta=7-(current+6)%7+(target+6)%7;
  else if(delta===0&&!/\bthis\b/.test(reply))delta=7;
  date=iso(add(today,delta));
 }
 else if(/\bday after tomorrow\b/.test(reply))date=iso(add(today,2));
 else if(/\btomorrow\b/.test(reply))date=iso(add(today,1));
 else if(/\btoday\b/.test(reply))date=local;
 if(date){out.preferred_date=date;out.earliest_requested=false;out.preferred_time=null;}
 const time=reply.match(/\b(after|before|at|around)\s+(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?/);
 if(time){out.time_preference=`${time[1]==='around'?'at':time[1]} ${time[2]}:${time[3]||'00'} ${time[4]}.m.`;out.preferred_time=null;}
 else if(/\bafternoon\b/.test(reply)){out.time_preference='afternoon';out.preferred_time=null;}
 else if(/\bmorning\b/.test(reply)){out.time_preference='morning';out.preferred_time=null;}
 if(/\b(any time|anytime|any time of day|either morning or afternoon)\b/.test(reply)){out.time_preference=null;out.preferred_time=null;}
 if(!date&&/\b(earliest|soonest|first available|any day)\b/.test(reply)){
  out.preferred_date=null;out.preferred_time=null;out.earliest_requested=true;
  if(!/\b(morning|afternoon|after|before)\b/.test(reply))out.time_preference=null;
 }
 return out;
}

export function matchingSlots(slots,input){
 if(!enabled(input)||empty(input.time_preference))return slots;
 const constraint=String(input.time_preference).toLowerCase();
 const range=constraint.match(/^(after|before|at) (.+)$/);
 const time=range&&parseTimeLabel(range[2]);
 return slots.filter(label=>{const t=parseTimeLabel(label);if(!t)return false;
  if(constraint==='afternoon')return t.minutes>=720;
  if(constraint==='morning')return t.minutes<720;
  if(time)return range[1]==='after'?t.minutes>=time.minutes:range[1]==='before'?t.minutes<time.minutes:t.minutes===time.minutes;
  return false;
 });
}

// UI-derived service labels and irrelevant pickup confirmations are not a
// change to the vehicle/work/transport. Comparing them rebuilt the browser on
// every date change (null vs false alone was enough).
export function calendarFingerprint(input){
 if(!enabled(input))return inputFingerprint(input);
 const i={...input,service_labels:null};
 if(i.transport_option!=='pickup')for(const k of ['pickup_address','pickup_address_confirmed','pickup_confirmed_fingerprint','pickup_access','vehicle_operable'])i[k]=null;
 return inputFingerprint(i);
}
