import {applyChange,correctedVehicle,resolveDay,selectOffer,localDay} from './selection.js';
import {contactFromSpeech,mapWork, OfferedSlots,recover} from './resolution.js';
const offered=new OfferedSlots();
const readScheduler=(x,endpoint)=>recover(q=>runAvailability(q,endpoint),x);
import express from 'express';
import {timingSafeEqual} from 'node:crypto';
import { runAvailability, lookupCustomer } from './scheduler.js';
import { normalizeVehicle, searchStatus, spokenVisit, voiceOutcome, assessBookingRequest, bookingFingerprint, validReservationName, schedulingPolicy, allowedServiceSlot } from './bookingGate.js';
import { AvailabilityCache, optionsAcrossDays, PendingSearches } from './availabilityCache.js';
const availabilityCache=new AvailabilityCache();
const pendingSearches=new PendingSearches();
const app=express(); app.use(express.json({limit:'24kb'}));
const secret=process.env.WEBHOOK_SECRET; const token=process.env.BROWSERLESS_API_KEY; const region=process.env.BROWSERLESS_REGION || 'production-sfo.browserless.io'; const endpoint=token ? `wss://${region}/chromium?token=${encodeURIComponent(token)}&timeout=360000&blockAds=true` : null;
if(!secret || !endpoint) throw Error('WEBHOOK_SECRET and BROWSERLESS_API_KEY are required');
function authorize(req,res,next){const a=Buffer.from(req.get('authorization')||'');const b=Buffer.from('Bearer '+secret);if(a.length!==b.length||!timingSafeEqual(a,b)) return res.status(401).json({success:false,error:'unauthorized'});next();}
const liveBookingEnabled=()=>process.env.ENABLE_LIVE_BOOKING==='true';
app.get('/health',(_req,res)=>res.json({status:'ok',booking_mode:liveBookingEnabled()?'live':'safe'}));
// Voice pathway sends exact scheduler labels separated by |; retain array support.
function normalizeRequest(body){const x={...(body||{})};if(typeof x.services==='string')x.services=x.services.split('|').map(s=>s.trim()).filter(Boolean);return applyChange(mapWork(normalizeVehicle(correctedVehicle(x))));}
function policyError(x,booking=false){const p=schedulingPolicy(x);if(p.blocked)return p.blocked;if(p.requires_dropoff&&x.transport!=='Drop Off Vehicle')return 'This service requires drop-off. Please confirm that choice with the customer.';if(booking&&!allowedServiceSlot({date:x.date,time:x.time},p))return 'The selected time does not meet the service requirements. Recalls require at least 72 hours excluding weekends; detail, water leaks and dent repairs require a weekday. Shuttle requests require a weekday appointment from 8 AM until before 4 PM.';return null;}
app.post('/availability',authorize,async(req,res)=>{
 const x=normalizeRequest(req.body);
 const present=body=>{
  if(!body.success||!body.slots?.length||!x.call_id)return body;
  const menu=offered.record(x.call_id,body.slots);
  if(!x.guided)return {...body,...menu};
  const pick=selectOffer(menu.slots,x);
  if(!pick)return {...body,slots:[],has_slots:false,status:'preference_missing'};
  return {...body,...menu,...pick,has_slots:true,slots:menu.slots};
 };
 const reply=(body,status=200)=>{

  return res.status(status).json({pending:false,search_id:null,status:body.error?'search_failed':null,has_slots:false,offer_set:null,offer_text:null,offered_date:null,offered_time:null,offered_ref:null,...body});
 };
 if(x.search_id)return reply(await pendingSearches.resume(x.call_id,x.search_id));
 const required=searchStatus(x);if(required)return reply({success:false,status:required});
 const policyMessage=policyError(x);if(policyMessage)return reply({success:false,status:'policy_required',message:policyMessage,has_slots:false});
 if(x.guided===true){
  const day=resolveDay(x);
  if(day===null)return reply({success:false,status:'preference_missing'});
  x.from_date=day;
  if(x.preference==='next_day'&&/^\d{4}-\d\d-\d\d$/.test(x.previous_date||'')&&Number.isFinite(Date.parse(x.previous_date))){
   x.from_date=new Date(Date.parse(x.previous_date+'T12:00Z')+86400000).toISOString().slice(0,10);
  }else if(day){
   x.focus_date=day;x.to_date=day;
  }
 }
 if (!x.from_date) x.from_date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00Z'));
 if(!/^\d{4}$/.test(x.vehicle_year||'') || !x.vehicle_make || !x.vehicle_model || (x.vehicle_mileage!=null && x.vehicle_mileage!=='' && !/^\d{1,7}$/.test(String(x.vehicle_mileage))) || !Array.isArray(x.services) || x.services.length>10 || x.services.some(s=>typeof s!=='string'||s.length>100) || (!x.services.length&&!x.service_notes) || !['Drop Off Vehicle','Wait at Dealership'].includes(x.transport) || !iso(x.from_date) || (x.to_date&&(!iso(x.to_date)||x.to_date<x.from_date))) return reply({success:false,error:'invalid_request'});
 const p=schedulingPolicy(x);if(x.to_date&&x.to_date<p.min_date)return reply({success:false,status:'preference_missing'});
 if(x.from_date<p.min_date)x.from_date=p.min_date;
 try {const cached=availabilityCache.get(x);if(cached){cached.slots=cached.slots.filter(s=>allowedServiceSlot(s,p));if(cached.slots.length)return reply(present(cached));}const search=async()=>{const result=await readScheduler(x,endpoint).catch(e=>{if(e.message==="scheduler_stage_vehicle_model")return {success:false,status:"vehicle_required"};throw e;});availabilityCache.put(x,result);return present({...result,slots:optionsAcrossDays(result.slots||[]),has_slots:result.success===true && Array.isArray(result.slots) && result.slots.length>0});};reply(x.allow_pending===true?await pendingSearches.start(x.call_id,search):await search());} catch(e) {console.error('availability failed', /^scheduler_stage_[a-z_]+$/.test(e.message) ? e.message : 'unknown'); reply({success:false,error:'scheduler_unavailable'});}
});
app.post('/prepare-service',authorize,async(req,res)=>{
 const x=normalizeRequest(req.body);
 if(x.require_offer===true){
  const slot=offered.resolve(x);
  if(x.guided===true&&(!slot||slot.ref!==String(x.slot_ref)||x.date!==slot.date||x.time!==slot.time))
   return res.json({success:false,status:'slot_unavailable',voice_status:'blocked',receipt:''});
  if(!slot)return res.json({success:false,status:offered.active(x)?'choose_again':'slot_unavailable',voice_status:'blocked',receipt:''});
  x.date=slot.date;x.time=slot.time;
 }
 if(x.contact && !/^\d{10}$/.test(x.contact.phone||''))x.contact={...x.contact,phone:contactFromSpeech(x.spoken_contact)};
 if(x.contact && !/^\d{10}$/.test(x.contact.phone||''))return res.json({success:false,status:'phone_required'});
 if(!x.contact||!/^\S+@\S+\.\S+$/.test(x.contact.email||''))return res.json({success:false,status:'email_required'});
 const policyMessage=policyError(x,true);if(policyMessage)return res.status(400).json({success:false,status:'policy_required',message:policyMessage});
 if(!validReservationName(x.contact?.first_name)||!validReservationName(x.contact?.last_name)) return res.status(400).json({success:false,status:'name_required',error:'missing_reservation_name'});
 if(!/^\d{4}$/.test(x.vehicle_year||'')||typeof x.vehicle_make!=='string'||typeof x.vehicle_model!=='string'||(x.vehicle_mileage!=null && x.vehicle_mileage!=='' && !/^\d{1,7}$/.test(String(x.vehicle_mileage)))||!Array.isArray(x.services)||x.services.length>10||x.services.some(s=>typeof s!=='string'||s.length>100)||(!x.services.length&&!x.service_notes)||!['Drop Off Vehicle','Wait at Dealership'].includes(x.transport)||typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||typeof x.time!=='string'||!/^\d{1,2}:\d{2} [AP]M$/.test(x.time)) return res.status(400).json({success:false,error:'invalid_request'});
 if(x.contact && (typeof x.contact.first_name!=='string'||!x.contact.first_name.trim()||typeof x.contact.last_name!=='string'||!x.contact.last_name.trim()||typeof x.contact.phone!=='string'||!/^\d{10}$/.test(x.contact.phone)||typeof x.contact.email!=='string'||!/^\S+@\S+\.\S+$/.test(x.contact.email))) return res.status(400).json({success:false,error:'contact_not_confirmed'});
 try{const result=await readScheduler({...x,from_date:x.date,to_date:x.date,target_time:x.time,prepare:true},endpoint);res.json({...result,...(result.error==='invalid_contact_form'?{status:'email_required'}:{}),voice_status:'blocked',receipt:'',slot_held:false,...(result.status==='ready_not_submitted' && result.contact_entered ? {resolved_phone:x.contact.phone,resolved_date:x.date,resolved_time:x.time,review_text:spokenVisit(x),readback_fingerprint:bookingFingerprint(x,secret)}:{})});} catch(e){console.error('preparation failed',/^scheduler_stage_[a-z_]+$/.test(e.message)?e.message:'unknown');res.status(502).json({success:false,status:'not_submitted',error:'scheduler_unavailable'});}
});
app.post('/customer/lookup',authorize,async(req,res)=>{
 const {name,phone}=req.body||{};
 if(typeof name!=='string'||!name.trim()||name.length>120||typeof phone!=='string'||!/^[0-9]{10}$/.test(phone)) return res.status(400).json({success:false,error:'invalid_request'});
 try {res.json(await lookupCustomer({name:name.trim(),phone},endpoint));} catch (_) {console.error('lookup failed');res.status(502).json({success:false,status:'lookup_unavailable'});}
});
app.post('/book-service',authorize,async(req,res)=>{
 const reply=(code,body)=>res.status(code).json({voice_status:'blocked',receipt:null,...body});
 const x=normalizeRequest(req.body);
 const policyMessage=policyError(x,true);if(policyMessage)return reply(400,{success:false,status:'not_submitted',message:policyMessage});
 if(!validReservationName(x.contact?.first_name)||!validReservationName(x.contact?.last_name)) return reply(400,{success:false,status:'name_required',error:'missing_reservation_name'});
 const gate=assessBookingRequest(x,secret);
 if(!gate.valid)return reply(400,{success:false,status:'not_submitted',reason:gate.reason});
 if(!liveBookingEnabled())return reply(501,{success:false,status:'not_submitted',message:'Booking submission is not enabled.'});
 try {const result=voiceOutcome(await runAvailability({...x,from_date:x.date,to_date:x.date,target_time:x.time,prepare:true,submit:true},endpoint),x);return reply((result.success===true || result.status==='scheduler_rejected')?200:result.status==='outcome_unknown'?202:409,result);}
 catch(_){console.error('booking preparation failed before submission');return reply(502,{success:false,status:'not_submitted',error:'scheduler_unavailable'});}
});
app.listen(Number(process.env.PORT||10000),'0.0.0.0');

if(process.env.RUN_AVAILABILITY_PROBE==='true') {
 const from_date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const base={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'20000',service_notes:'',from_date};
 const cases=[{name:'wait_multi',services:['Oil and Filter Change','*Rotate Tires'],transport:'Wait at Dealership'}, {name:'drop_notes',services:['Brake Concern'],service_notes:'Intermittent noise when braking',transport:'Drop Off Vehicle'}, {name:'notes_only',services:[],service_notes:'Customer requests an oil and filter change',transport:'Drop Off Vehicle'}];
 (async()=>{for(const test of cases){try{const x=await runAvailability({...base,...test},endpoint); console.log('PROBE_RESULT',JSON.stringify({case:test.name,success:x.success,slot_count:x.slots.length,first_slot:x.slots[0]||null}));}catch(e){console.error('PROBE_FAILED',test.name,/^scheduler_stage_[a-z]+$/.test(e.message)?e.message:'connection_or_unknown');}}})();
}

if(process.env.RUN_LOOKUP_PROBE==='true' && process.env.LOOKUP_PROBE_NAME && process.env.LOOKUP_PROBE_PHONE) lookupCustomer({name:process.env.LOOKUP_PROBE_NAME,phone:process.env.LOOKUP_PROBE_PHONE},endpoint).then(x=>console.log('LOOKUP_PROBE_RESULT',JSON.stringify(x))).catch(()=>console.error('LOOKUP_PROBE_FAILED'));
if(process.env.RUN_PREPARE_PROBE==='true') {
 const from_date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const base={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'20000',service_notes:'',from_date,services:['Oil and Filter Change'],transport:'Drop Off Vehicle'};
 (async()=>{try{const a=await runAvailability(base,endpoint); if(!a.slots.length) return console.log('PREPARE_PROBE_NO_SLOTS'); const slot=a.slots[0]; const b=await runAvailability({...base,from_date:slot.date,to_date:slot.date,target_time:slot.time,prepare:true,contact:{first_name:'Test',last_name:'Example',phone:'2025550147',email:'test@example.com',email_confirmed:true}},endpoint); console.log('PREPARE_PROBE_RESULT',JSON.stringify(b));}catch(e){console.error('PREPARE_PROBE_FAILED',/^scheduler_stage_[a-z_]+$/.test(e.message)?e.message:'connection_or_unknown');}})();
}
if(process.env.RUN_API_PROBE==='true') {
 setTimeout(async()=>{
  try {
   const base=`http://127.0.0.1:${Number(process.env.PORT||10000)}`;
   const reject=await fetch(base+'/availability',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
   const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const body={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'20000',services:'Oil and Filter Change',transport:'Drop Off Vehicle',from_date:date};
   const response=await fetch(base+'/availability',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+secret},body:JSON.stringify(body)});
   const data=await response.json();
   let preparedStatus=null, writeStatus=null, changedStatus=null;
   if(Array.isArray(data.slots) && data.slots.length) {
     const slot=data.slots[0];
     const booking={...body,date:slot.date,time:slot.time,contact:{first_name:'Test',last_name:'Example',phone:'2025550147',email:'test@example.com',email_confirmed:true}};
     const headers={'content-type':'application/json','authorization':'Bearer '+secret};
     const prepared=await fetch(base+'/prepare-service',{method:'POST',headers,body:JSON.stringify(booking)}); const prep=await prepared.json(); preparedStatus=prep.status;
     if(prep.readback_fingerprint) {
       const confirmed={...booking,customer_confirmed:true,confirmed_fingerprint:prep.readback_fingerprint};
       writeStatus=(await fetch(base+'/book-service',{method:'POST',headers,body:JSON.stringify(confirmed)})).status;
       changedStatus=(await fetch(base+'/book-service',{method:'POST',headers,body:JSON.stringify({...confirmed,transport:'Wait at Dealership'})})).status;
     }
   }
   console.log('API_PROBE_RESULT',JSON.stringify({unauthorized:reject.status,availability_status:response.status,availability_success:data.success===true,slot_count:Array.isArray(data.slots)?data.slots.length:0,prepared_status:preparedStatus,booking_status:writeStatus,changed_booking_status:changedStatus}));
  } catch (_) { console.error('API_PROBE_FAILED'); }
 },500);
}

if(process.env.RUN_DEPENDENCY_AUDIT==='true') {
 const {spawn}=await import('node:child_process');
 const child=spawn('npm',['audit','--omit=dev','--json'],{stdio:['ignore','pipe','ignore']});let output='';
 child.stdout.on('data',chunk=>{if(output.length<2000000)output+=chunk.toString();});
 child.on('exit',()=>{try{const a=JSON.parse(output);const issues=Object.entries(a.vulnerabilities||{}).map(([name,x])=>({name,severity:x.severity,fixAvailable:x.fixAvailable,via:(x.via||[]).filter(v=>typeof v==='object').map(v=>({name:v.name,range:v.range}))}));console.log('DEPENDENCY_AUDIT',JSON.stringify({counts:a.metadata?.vulnerabilities,issues}));}catch(_){console.error('DEPENDENCY_AUDIT_FAILED');}});
 child.on('error',()=>console.error('DEPENDENCY_AUDIT_FAILED'));
}
