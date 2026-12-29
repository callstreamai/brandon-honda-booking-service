import {normalizeVehicle} from './bookingGate.js';
const clean=x=>/^(?:null|undefined|none|unknown|\{\{.*\}\})$/i.test(String(x||'').trim())?'':String(x||'').trim();
export function correctedVehicle(x){
 const confirmed=clean(x.confirmed_model).replace(/^(?:\d{4}\s+)?subaru\s+/i,'');
 if(!confirmed || !/^subaru$/i.test(x.vehicle_make||'') || !/^(outback|crosstrek|forester|impreza|legacy|ascent|solterra|wrx|brz|tribeca|baja)$/i.test(confirmed))return x;
 const proposed=normalizeVehicle({...x,vehicle_model:confirmed});
 return {...x,vehicle_model:proposed.vehicle_model};
}
const dateString=d=>d.toISOString().slice(0,10);
const add=(day,n)=>dateString(new Date(Date.parse(day+'T12:00Z')+86400000*n));
const months='january february march april may june july august september october november december'.split(' ');
const weekdays='sunday monday tuesday wednesday thursday friday saturday'.split(' ');
export function localDay(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function resolveDay(x,today=localDay()){
 const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
 const ord='zero first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
 const phrase=clean(x.date_words).toLowerCase().replace(/\b(twenty|thirty)[ -](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|one|two|three|four|five|six|seven|eight|nine)\b/g,(_,t,u)=>String((t==='twenty'?20:30)+Math.max(units.indexOf(u),ord.indexOf(u)))).replace(/\b[a-z]+\b/g,w=>w==='thirtieth'?'30':String(Math.max(units.indexOf(w),ord.indexOf(w))>0?Math.max(units.indexOf(w),ord.indexOf(w)):w));
 let day=clean(x.from_date);
 const date=phrase.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,? (20\d\d))?\b/);
 if(date){
  const suffix='-'+String(months.indexOf(date[1])+1).padStart(2,'0')+'-'+date[2].padStart(2,'0');
  day=(date[3]||today.slice(0,4))+suffix;
  if(!date[3]&&day<today&&today.slice(5,7)==='12'&&suffix.startsWith('-01-'))day=(+today.slice(0,4)+1)+suffix;
 }else if(/\b(day after tomorrow)\b/.test(phrase))day=add(today,2);
 else if(/\btomorrow\b/.test(phrase)&&!/\b(not|except|after|can't|cannot)\b/.test(phrase))day=add(today,1);
 else if((!day||day<today)&&weekdays.includes(phrase.replace(/[.?!]$/,''))){
  day=add(today,(7+weekdays.indexOf(phrase.replace(/[.?!]$/,''))-new Date(today+'T12:00Z').getUTCDay())%7);
 }
 if(!day)return '';
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||dateString(new Date(day))!==day)return null;
 if(day<today&&today.slice(5,7)==='12'&&day.slice(5,7)==='01'&&day.slice(0,4)===today.slice(0,4)&&!/\b20\d\d\b/.test(phrase))day=String(+today.slice(0,4)+1)+day.slice(4);
 return day<today?null:day;
}
function mins(t){
 const m=String(t).match(/^(\d{1,2}):(\d\d) ([AP]M)$/i);
 return m?((+m[1]%12)+(m[3].toUpperCase()==='PM'?12:0))*60+Number(m[2]):-1;
}
export function selectOffer(rows,x,today=localDay()){
 const mode=clean(x.preference).toLowerCase(),requested=clean(x.desired_time),prev=clean(x.previous_date);
 const boundary=mins(x.previous_time),day=clean(x.focus_date);
 const options=rows.filter(s=>s.date>=today&&mins(s.time)>=0&&(!day||s.date>=day))
 .sort((a,b)=>a.date.localeCompare(b.date)||mins(a.time)-mins(b.time));
 const same=options.filter(s=>!day||s.date===day);
 const candidates=same.filter(s=>{
  const m=mins(s.time);
  if(requested&&mins(requested)>=0)return m===mins(requested);
  if(mode==='morning')return m<720;
  if(mode==='afternoon')return m>=720;
  if(mode==='later')return s.date>prev||(s.date===prev&&m>boundary);
  if(mode==='earlier')return !prev||s.date<prev||(s.date===prev&&m<boundary);
  if(mode==='next_day')return s.date>prev;
  return true;
 });
 const slot=mode==='earlier'?candidates.at(-1):candidates[0];
 if(!slot)return null;
 const when=slot.date===today?'today':new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(slot.date+'T12:00Z'));
 const time=slot.time.replace(':00 ',' ').replace('12 PM','noon');
 return {offer_text:'I have '+when+' at '+time+'. Would that work for you?',offered_date:slot.date,offered_time:slot.time,offered_ref:slot.ref};
}
export function evidenceMatches(checks,responses,expected){
 if(!checks||!['confirmed','date','time','transport','vehicle','services','last'].every(k=>checks[k]===true))return false;
 if(checks.first===true)return true;
 return checks.first===false && responses.confirm===200 && responses.complete===200 &&
  !responses.failed && String(expected.last||'').trim().length>=2 && expected.services.length>0;
}
// Review corrections never alter a signed submission. They are applied only
// while obtaining a new menu and review for the same call.
export function applyChange(x){
 if(!Array.isArray(x.services))return x;
 const label={remove_wipers:'Wiper Replacement',remove_alignment:'4 Wheel Alignment'}[x.review_change];
 if(!label)return x;
 const re=label==='Wiper Replacement'?/^(?:replace |new )?wiper(?: blade)?s?(?: replacement)?$/i:/^(?:4 wheel |wheel )?alignment$/i;
 const keep=s=>String(s||'').split(/[.,;] */).filter(v=>!re.test(v.trim())).join('. ').replace(/\. $/,'');
 return {...x,services:x.services.filter(s=>s!==label),service_notes:keep(x.service_notes),general_service_notes:keep(x.general_service_notes)};
}
