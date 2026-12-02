import express from 'express';
import {timingSafeEqual} from 'node:crypto';
import { runAvailability, lookupCustomer } from './scheduler.js';
import { assessBookingRequest, bookingFingerprint } from './bookingGate.js';
const app=express(); app.use(express.json({limit:'24kb'}));
const secret=process.env.WEBHOOK_SECRET; const token=process.env.BROWSERLESS_API_KEY; const region=process.env.BROWSERLESS_REGION || 'production-sfo.browserless.io'; const endpoint=token ? `wss://${region}/chromium?token=${encodeURIComponent(token)}&timeout=120000&blockAds=true` : null;
if(!secret || !endpoint) throw Error('WEBHOOK_SECRET and BROWSERLESS_API_KEY are required');
function authorize(req,res,next){const a=Buffer.from(req.get('authorization')||'');const b=Buffer.from('Bearer '+secret);if(a.length!==b.length||!timingSafeEqual(a,b)) return res.status(401).json({success:false,error:'unauthorized'});next();}
app.get('/health',(_req,res)=>res.json({status:'ok',booking_mode:'safe'}));
app.post('/availability',authorize,async(req,res)=>{
 const x=req.body||{}; const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00Z'));
 if(!/^\d{4}$/.test(x.vehicle_year||'') || !x.vehicle_make || !x.vehicle_model || !/^\d{1,7}$/.test(String(x.vehicle_mileage||'')) || !Array.isArray(x.services) || x.services.length>10 || x.services.some(s=>typeof s!=='string'||s.length>100) || (!x.services.length&&!x.service_notes) || !['Drop Off Vehicle','Wait at Dealership'].includes(x.transport) || !iso(x.from_date) || (x.to_date&&(!iso(x.to_date)||x.to_date<x.from_date))) return res.status(400).json({success:false,error:'invalid_request'});
 try {res.json(await runAvailability(x,endpoint));} catch(e) {console.error('availability failed'); res.status(502).json({success:false,error:'scheduler_unavailable'});}
});
app.post('/prepare-service',authorize,async(req,res)=>{
 const x=req.body||{};
 if(!/^\d{4}$/.test(x.vehicle_year||'')||typeof x.vehicle_make!=='string'||typeof x.vehicle_model!=='string'||!/^\d{1,7}$/.test(String(x.vehicle_mileage||''))||!Array.isArray(x.services)||x.services.length>10||x.services.some(s=>typeof s!=='string'||s.length>100)||(!x.services.length&&!x.service_notes)||!['Drop Off Vehicle','Wait at Dealership'].includes(x.transport)||typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||typeof x.time!=='string'||!/^\d{1,2}:\d{2} [AP]M$/.test(x.time)) return res.status(400).json({success:false,error:'invalid_request'});
 if(x.contact && (typeof x.contact.first_name!=='string'||!x.contact.first_name.trim()||typeof x.contact.last_name!=='string'||!x.contact.last_name.trim()||typeof x.contact.phone!=='string'||!/^\d{10}$/.test(x.contact.phone)||typeof x.contact.email!=='string'||!/^\S+@\S+\.\S+$/.test(x.contact.email)||x.contact.email_confirmed!==true)) return res.status(400).json({success:false,error:'contact_not_confirmed'});
 try{const result=await runAvailability({...x,from_date:x.date,to_date:x.date,target_time:x.time,prepare:true},endpoint);res.json({...result,slot_held:false,...(result.status==='ready_not_submitted' && result.contact_entered ? {readback_fingerprint:bookingFingerprint(x,secret)}:{})});} catch(_){console.error('preparation failed');res.status(502).json({success:false,status:'not_submitted',error:'scheduler_unavailable'});}
});
app.post('/customer/lookup',authorize,async(req,res)=>{
 const {name,phone}=req.body||{};
 if(typeof name!=='string'||!name.trim()||name.length>120||typeof phone!=='string'||!/^[0-9]{10}$/.test(phone)) return res.status(400).json({success:false,error:'invalid_request'});
 try {res.json(await lookupCustomer({name:name.trim(),phone},endpoint));} catch (_) {console.error('lookup failed');res.status(502).json({success:false,status:'lookup_unavailable'});}
});
// Submission deliberately disabled until the portal's definitive success and
// uncertain-write reconciliation can be observed and verified.
app.post('/book-service',authorize,(req,res)=>{const gate=assessBookingRequest(req.body,secret); if(!gate.valid)return res.status(400).json({success:false,status:'not_submitted',reason:gate.reason}); return res.status(501).json({success:false,status:'not_submitted',message:'Booking submission is not enabled.'});});
app.listen(Number(process.env.PORT||10000),'0.0.0.0');

if(process.env.RUN_AVAILABILITY_PROBE==='true') {
 const from_date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const base={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'20000',service_notes:'',from_date};
 const cases=[{name:'wait_multi',services:['Oil and Filter Change','*Rotate Tires'],transport:'Wait at Dealership'}, {name:'drop_notes',services:['Brake Concern'],service_notes:'Intermittent noise when braking',transport:'Drop Off Vehicle'}];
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
   const body={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'20000',services:['Oil and Filter Change'],transport:'Drop Off Vehicle',from_date:date};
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
if(process.env.RUN_JOURNAL_TESTS==='true') {
 const {spawn}=await import('node:child_process');
 const tests=spawn(process.execPath,['--test','test/bookingGate.test.js','test/bookingJournal.test.js','test/bookingCoordinator.test.js'],{stdio:'ignore'});
 tests.on('exit',(code,signal)=>console.log('JOURNAL_TEST_RESULT',JSON.stringify({passed:code===0,code,signal})));
 tests.on('error',()=>console.error('JOURNAL_TEST_FAILED'));
}
if(process.env.RUN_DEPENDENCY_AUDIT==='true') {
 const {spawn}=await import('node:child_process');
 const child=spawn('npm',['audit','--omit=dev','--json'],{stdio:['ignore','pipe','ignore']});let output='';
 child.stdout.on('data',chunk=>{if(output.length<2000000)output+=chunk.toString();});
 child.on('exit',()=>{try{const a=JSON.parse(output);const issues=Object.entries(a.vulnerabilities||{}).map(([name,x])=>({name,severity:x.severity,fixAvailable:x.fixAvailable,via:(x.via||[]).filter(v=>typeof v==='object').map(v=>({name:v.name,range:v.range}))}));console.log('DEPENDENCY_AUDIT',JSON.stringify({counts:a.metadata?.vulnerabilities,issues}));}catch(_){console.error('DEPENDENCY_AUDIT_FAILED');}});
 child.on('error',()=>console.error('DEPENDENCY_AUDIT_FAILED'));
}
if(process.env.RUN_LOCK_REMEDIATION==='true') {
 const {mkdtempSync,readFileSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os'); const {join}=await import('node:path'); const {spawnSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'subaru-lock-'));const env={PATH:process.env.PATH,HOME:dir};
 try {
  const manifest=JSON.parse(readFileSync('package.json','utf8')); for(const k of ['helmet','morgan','zod'])delete manifest.dependencies[k]; manifest.overrides={...(manifest.overrides||{}),qs:'^6.16.1'};
  writeFileSync(join(dir,'package.json'),JSON.stringify(manifest,null,2)+'\n');writeFileSync(join(dir,'package-lock.json'),readFileSync('package-lock.json'));
  const update=spawnSync('npm',['install','--package-lock-only','--ignore-scripts','--no-audit'],{cwd:dir,env,encoding:'utf8',timeout:45000});
  if(update.status!==0)throw Error('install_failed');
  const fix=spawnSync('npm',['audit','fix','--package-lock-only','--ignore-scripts','--omit=dev'],{cwd:dir,env,encoding:'utf8',timeout:45000});
  const audit=spawnSync('npm',['audit','--omit=dev','--json'],{cwd:dir,env,encoding:'utf8',timeout:45000});
  const result=JSON.parse(audit.stdout||'{}');let encoded=readFileSync(join(dir,'package-lock.json')).toString('base64');let chunks=encoded.match(/.{1,4000}/g)||[];
  console.log('LOCK_REMEDIATION_META',JSON.stringify({install:update.status,fix:fix.status,audit:audit.status,counts:result.metadata?.vulnerabilities,chunks:chunks.length}));
  chunks.forEach((chunk,i)=>console.log('LOCK_REMEDIATION_CHUNK '+i+' '+chunk));
 } catch(_) {console.error('LOCK_REMEDIATION_FAILED');} finally {rmSync(dir,{recursive:true,force:true});}
}
