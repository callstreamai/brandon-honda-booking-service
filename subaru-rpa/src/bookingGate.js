import {createHmac, timingSafeEqual} from 'node:crypto';

// Pure evidence check, also serialized into the browser while details hydrate.
// Email is reservation contact data, never evidence of booking success.
export function inspectConfirmation({expected,text,report=false}) {
 const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
 const body=norm(text===undefined?document.body.innerText:text);
 const has=s=>Boolean(norm(s))&&body.includes(norm(s));
 const surname=norm(expected.last);
 const display=body.match(/customer name\s+(.+?)\s+(?:phone number|advisor|transportation|selected services)/)?.[1];
 const last=display?(' '+display).endsWith(' '+surname):(' '+body+' ').includes(' '+surname+' ');
 const checks={confirmed:/appointment confirmed!/i.test(body),date:has(expected.dateLabel),time:has(expected.time),transport:has(expected.transport),vehicle:has(expected.vehicle),services:expected.services.every(has),first:has(expected.first),last:Boolean(surname)&&last};
 return report?checks:Object.values(checks).every(Boolean);
}

export function addBusinessDays(date,days) {
 const d=new Date(date+'T12:00:00Z');
 while(days>0){d.setUTCDate(d.getUTCDate()+1);if(![0,6].includes(d.getUTCDay()))days--;}
 return d.toISOString().slice(0,10);
}

// Count full Florida weekday hours. Use UTC only as a local calendar
// counter: both daylight-saving changes occur on excluded Sundays.
function recallCutoff(today,now) {
 const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(now);
 const day=86400000;
 let cursor=Date.parse(today+'T'+clock+'Z')+now.getUTCMilliseconds();
 let remaining=72*3600000;
 while(remaining>0){
  const untilMidnight=day-cursor%day;
  if([0,6].includes(new Date(cursor).getUTCDay())){cursor+=untilMidnight;continue;}
  const counted=Math.min(remaining,untilMidnight);
  cursor+=counted;
  remaining-=counted;
 }
 // Appointments start on whole minutes, never round the cutoff down.
 const local=new Date(Math.ceil(cursor/60000)*60000).toISOString();
 return {date:local.slice(0,10),time:local.slice(11,19)};
}

export function schedulingPolicy(x, now=new Date()) {
 const work=[...(Array.isArray(x.services)?x.services:[]),x.service_notes||'',x.general_service_notes||''].join(' ').toLowerCase();
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const recall=/\brecalls?\b/.test(work);
 const cutoff=recall?recallCutoff(today,now):null;
 const min_date=cutoff?.date??today;
 const min_time=cutoff?.time??null;
 const shuttle=/\bshuttle\b/.test(work);
 const weekday_only=shuttle||/\b(detail(?:ing)?|water leak|dent(?:s)?(?: repair)?)\b/.test(work);
 const requires_dropoff=weekday_only;
 let blocked=null;
 if(/\b(state inspections?|emissions? inspections?|scratch(?:es)?|car wash(?:es)?)\b/.test(work)) blocked='That service is not offered by the dealership. Please clarify any other work you would like to schedule.';
 // A window motor or switch complaint is diagnostic work, not glass replacement.
 const motion=/\bwindow\b[^.!?]{0,36}\b(?:won.t|will not|does not|doesn.t|can.t|cannot|stopped|not) (?:go|roll|move|open|close|work|going|moving|rolling|working)\b|\bwindow (?:regulator|motor|switch|stuck)\b/.test(work);
 const glass=/\b(windshield|glass work|broken glass|cracked glass)\b/.test(work) ||
  (/\bside windows?\b/.test(work)&&(!motion||/\b(glass|shattered|crack\w*|chip\w*|broken window|broken side window|window replacement)\b/.test(work)));
 if(glass||/\b(auto butler|paint sealant|ceramic coating|we owe)\b/.test(work)) blocked='Our service team handles that work. Please offer a transfer.';
 if(/\b(special[- ]order(?:ed)? parts?|new key|key programming)\b/.test(work)&&x.parts_arrived!=='yes') blocked='Please confirm Parts or Service notified the customer that the part or key has arrived; otherwise offer Service assistance.';
 if(typeof x.vehicle_make==="string" && Array.isArray(x.services) && !/^subaru$/i.test(x.vehicle_make.trim())){
  const maintenance=new Set(['Oil and Filter Change','Rotate And Balance','Air Filter','Cabin Filter','Wiper Replacement','4 Wheel Alignment','*Rotate Tires','Battery Service']);
  const concerns=/\b(repair\w*|diagnos\w*|check engine|warning|light came on|not working|won.t|not moving|noise|knock\w*|leak\w*|vibrat\w*|broken|flat|nail|puncture|blowing|inoperative|brake pads?|recall)\b/i;
  const routine=/\b(maintenance|oil change|rotation|fluid|flush|filter|tune.up|spark plugs?|belt replacement|wiper blades?|alignment|balance|battery replacement|tire installation|new tires?|replace(?:ment)? tires?)\b/i;
  if(concerns.test(work)||(x.services||[]).some(s=>!maintenance.has(s))||(!x.services?.length&&!routine.test(work))||(x.general_service_notes&&!routine.test(x.general_service_notes))) blocked='For other makes we can schedule routine maintenance only. Offer Service for repairs or diagnostics.';
 }
 return {min_date,min_time,weekday_only,requires_dropoff,shuttle,blocked};
}

export function allowedServiceDate(date,policy) {
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return date>=policy.min_date&&(!policy.weekday_only||(day!==0&&day!==6));
}

export function allowedServiceSlot(slot,policy) {
 if(!allowedServiceDate(slot.date,policy))return false;
 if(!policy.shuttle && !policy.min_time)return true;
 const m=/^(\d{1,2}):(\d{2}) ([AP]M)$/.exec(slot.time||'');
 if(!m)return false;
 const minutes=(Number(m[1])%12+(m[3]==='PM'?12:0))*60+Number(m[2]);
 if(policy.min_time && slot.date===policy.min_date && minutes*60<policy.min_time.split(":").reduce((v,n)=>v*60+Number(n),0))return false;
 if(!policy.shuttle)return true;
 return minutes>=8*60&&minutes<16*60;
}

export function validReservationName(value) {
 return typeof value==='string' && value.trim().length>0 && !/^(null|undefined|unknown|none|n\/a|na|not provided|missing)$/i.test(value.trim()) && !/\{\{.*\}\}/.test(value);
}
// Establish a stable digest for a specific request without persisting caller data.
// The digest is not an appointment ID and is never evidence of a booking.
export function bookingFingerprint(request, secret) {
 const services=[...(request.services||[])].map(s=>String(s).trim()).sort();
 const material={vehicle_year:request.vehicle_year,vehicle_make:request.vehicle_make,vehicle_model:request.vehicle_model,vehicle_mileage:String(request.vehicle_mileage),services,service_notes:request.service_notes||'',general_service_notes:request.general_service_notes??null,parts_arrived:request.parts_arrived??null,transport:request.transport,date:request.date,time:request.time,first_name:request.contact?.first_name,last_name:request.contact?.last_name,phone:request.contact?.phone,email:request.contact?.email};
 if(!secret) throw new Error('signing_secret_required');
 return createHmac('sha256',secret).update(JSON.stringify(material)).digest('hex');
}

// A valid gate permits preparation only; it never authorizes a portal write.
export function assessBookingRequest(request, secret) {
 if(!request || typeof request!=='object') return {valid:false,reason:'missing_request'};
 if(request.customer_confirmed!==true) return {valid:false,reason:'customer_confirmation_required'};
 if(!request.contact) return {valid:false,reason:'missing_reservation_contact'};
 if(!validReservationName(request.contact.first_name) || !validReservationName(request.contact.last_name) || !request.contact.phone || !request.contact.email) return {valid:false,reason:'missing_reservation_contact'};
 if(!request.date || !request.time || !request.vehicle_year || !request.vehicle_make || !request.vehicle_model || !request.transport || !Array.isArray(request.services) || (!request.services.length && !request.service_notes)) return {valid:false,reason:'missing_booking_details'};
 const digest=bookingFingerprint(request, secret);
 const supplied=Buffer.from(String(request.confirmed_fingerprint||'')); const expected=Buffer.from(digest);
 if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) return {valid:false,reason:'readback_stale_or_unverified'};
 return {valid:true,reason:'ready_for_safe_preparation',fingerprint:digest};
}




// Render the same work list for review and receipt from the signed booking inputs.
export function spokenVisit(x){
 const friendly={'Oil and Filter Change':'oil and filter change','Recall':'recall service','*Rotate Tires':'tire rotation','Wiper Replacement':'wiper blade replacement','A/C Concern':'air conditioning check'};
 const work=x.services.map(label=>friendly[label]||label.replace(/^[* ]+/,''));
 const note=(x.general_service_notes||(!work.length?x.service_notes:'')||'').trim();
 if(note && !work.some(w=>w.toLowerCase()===note.toLowerCase()))work.push(note);
 const day=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(x.date+'T12:00:00Z'));
 const time=x.time.replace(':00 ',' ').replace(/^12 PM$/i,'noon');
 const list=new Intl.ListFormat('en-US').format(work);
 const transport=x.transport==='Wait at Dealership'?'waiting here':/shuttle/i.test(x.service_notes||'')?'drop-off with a shuttle request':'drop-off';
 return (day+' at '+time+' for your '+x.vehicle_year+' '+x.vehicle_make+' '+x.vehicle_model+', for '+list+', '+transport).replace(/[<>{}]/g,'').replace(/\s+/g,' ').trim();
}

export function voiceOutcome(result,x){
 const a=result?.appointment;
 if(result?.success===true && result.status==='booked' && x.customer_confirmed===true &&
    x.prepared_session_id && result.appointment_id==='rpa-submission:'+x.prepared_session_id &&
    a?.date===x.date && a?.time===x.time && a?.transport===x.transport && a?.vehicle===x.vehicle_year+' '+x.vehicle_make+' '+x.vehicle_model){
   return {...result,voice_status:'verified',receipt:'You’re booked for '+spokenVisit(x)+'. Is there anything else I can help you with?'};
 }
 return {success:false,status:result?.success===false && ['scheduler_rejected','not_submitted','name_required'].includes(result.status)?result.status:'outcome_unknown',voice_status:'blocked',receipt:null,...(result?.reason?{reason:result.reason}:{})};
}

// Recover only unambiguous Subaru ASR variants. Preserve a different explicit make.
export function normalizeVehicle(x){
 const missing=v=>!v || /^(?:null|undefined|unknown|none|n\/a|\{\{.*\}\})$/i.test(String(v).trim());
 const canonical=v=>{
   const key=String(v||'').toLowerCase().replace(/[ -]+/g,'');
   return ({forster:'Forester',forester:'Forester',forrester:'Forester',crosstrack:'Crosstrek',crosstrick:'Crosstrek',crosstrek:'Crosstrek',xvcrosstrek:'XV Crosstrek',outback:'Outback',impreza:'Impreza',wrx:'WRX',legacy:'Legacy',ascent:'Ascent',solterra:'Solterra',brz:'BRZ',tribeca:'Tribeca',baja:'Baja'})[key];
 };
 const recovered=canonical(x.vehicle_make);
 if(recovered && (missing(x.vehicle_model)||canonical(x.vehicle_model)===recovered))return {...x,vehicle_make:'Subaru',vehicle_model:recovered};
 const model=canonical(x.vehicle_model);
 if(model && (missing(x.vehicle_make)||/^subaru$/i.test(x.vehicle_make)))return {...x,vehicle_make:'Subaru',vehicle_model:model};
 return x;
}
export function searchStatus(x){
 if(!/^\d{4}$/.test(x.vehicle_year)||[x.vehicle_make,x.vehicle_model].some(v=>!v||/^(?:null|undefined|unknown|none|\{\{.*\}\})$/i.test(String(v).trim())))return 'vehicle_required';
 if(!['Wait at Dealership','Drop Off Vehicle'].includes(x.transport))return 'transport_required';
}
