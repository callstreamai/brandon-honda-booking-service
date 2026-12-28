// Run only against a new local review-only process. No upstream webhook URLs, dial or send actions.
import {randomUUID,randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {cases} from './flows.mjs';
const snapshot=JSON.parse(readFileSync(process.env.LYNNWOOD_AGENT_EXPORT)).snapshot;
const graph=snapshot.behavior.nodes.find(n=>n.data?.flow?.nodes).data.flow;
const history=JSON.parse(readFileSync(new URL('./history.json',import.meta.url)));
const nodes=new Map(graph.nodes.map(n=>[n.id,n.data]));
const secret=randomUUID(),port=randomInt(31000,46000),base='http://127.0.0.1:'+port;
const offline=process.env.LYNNWOOD_OFFLINE==='true';
const simulate=process.env.LYNNWOOD_SIMULATE_SUBMIT==='true';
if(simulate)assert.ok(offline,'Submission tests must run in the network-isolated browser fixture');
const split=process.env.LYNNWOOD_SPLIT;
if(split){
 assert.ok(['merged','delta'].includes(split));
 assert.ok(offline||process.env.LYNNWOOD_SPLIT_REVIEW==='true','Use the offline fixture or explicitly request portal review');
}
const pairs={'0a9ef570':[12,13],'5a9d7251':[8,9],'6df2b39f':[10,11],'80e4b4f9':process.env.LYNNWOOD_PAIR==='late'?[15,17]:[14,15]};
const paced=process.env.LYNNWOOD_PACED==='true';
// Seconds for answers to name, number, vehicle, email, work, additions,
// transportation and notification questions. The short policy transition
// after email is automatic. Time the wait from the last intake reply.
const pauses=[0,4,4,6,6,0,6,4,4,4];
const child=spawn(process.execPath,[offline?'regression/lynnwood/offline-server.mjs':'src/server.js'],{env:{PATH:process.env.PATH,PORT:String(port),WEBHOOK_SECRET:secret,SCHEDULER_PROVIDER:simulate?'reynolds-live':'reynolds-preview',LYNNWOOD_REYNOLDS_URL:offline?'https://r7604913.m.reyrey.net/service-portal/?token=fixture':process.env.LYNNWOOD_REYNOLDS_URL,BROWSERLESS_API_KEY:offline?'fixture':process.env.BROWSERLESS_API_KEY},stdio:'inherit'});
const paths={policy_hook:'/policy',availability_check:'/availability',profile_lookup:'/availability',submit_booking:simulate?'/book':'/booking/review',email_recovery_helper:'/conversation/help'};
// Independent expectations for the eleven calls previously stopped by comments.
const diagnostic='DIAGNOSTIC',alignment='4 WHEEL ALIGNMENT',oil='**LUBE,OIL & FILTER';
const expected={
 ae18874c:[[diagnostic],/slipp/i,/hot air/i],
 '5135c980':[['BRAKE SERVICE','CK ENGINE LIGHT ON'],/squeak/i,/check engine/i],
 c01f9544:[[diagnostic],/smok/i],
 '7e63c8f1':[[diagnostic],/screen/i,/not working/i],
 '53c5841b':[[alignment,diagnostic],/navigation/i,/black/i,/alignment/i],
 '09f37e19':[[oil,diagnostic],/oil change/i,/hot air/i],
 '9bedbae3':[[diagnostic],/smok/i],
 '283b3c17':[[oil,'**TIRE ROTATION',alignment],/works/i,/alignment/i],
 '3b5cc42f':[[diagnostic],/slipp/i,/suspension/i],
 '381ed1a2':[[alignment,diagnostic],/hot air/i,/alignment/i],
 '39d1448c':[['BRAKE SERVICE',alignment],/squeak/i,/alignment/i]
};
async function replay([id,year,model,work,travel='dropoff',kind,fuel]){
 const call=id.replace(/-(?:saved|unknownYear)$/,'');
 const pulling=call==='04b2ff2f';
 const ev=call==='7b587512',truck=call==='34283197';

 const t=Date.now(),trace=[],fleet=kind==='fleet',alternate=id.endsWith('-saved')||['savedFallback','savedCorrection','savedFleet'].includes(id),phone=alternate?'2065550146':id==='addVehicle'?'2065550148':'2065550147';
 const company=id==='singleFleet'?'Acme':'Alpha Test';
 const source=history.find(c=>c.call.startsWith(call));
 let evidence;
 const original=source?.source==='dec17'&&source.workTurns&&process.env.LYNNWOOD_PRIVATE_ARCHIVE?
  JSON.parse(readFileSync(process.env.LYNNWOOD_PRIVATE_ARCHIVE+'/dec17/'+id+'.json')).user:
  process.env.LYNNWOOD_PRIVATE_ARCHIVE&&source?.source==='test-line'?
  JSON.parse(readFileSync(process.env.LYNNWOOD_PRIVATE_ARCHIVE+'/reynolds/private-caller-turns/'+source.call+'.json')).turns:null;
 if(original&&source.workTurns){
  const spoken=source.workTurns.map(k=>original[k]).join(' ');
  if(/@|\\d{7}|dot com|<Block/i.test(spoken))throw Error('Unexpected private data in selected excerpt');
  work=spoken;
 }
 if(ev&&process.env.LYNNWOOD_PRIVATE_ARCHIVE){
  const raw=JSON.parse(readFileSync(process.env.LYNNWOOD_PRIVATE_ARCHIVE+'/dec17/'+call+'.json'));
  assert.equal(raw.variables.service_concern,work);
  assert.equal(raw.variables.vehicle_make,'Mackie');
  assert.equal(raw.variables.vehicle_model,model);
  assert.equal(raw.variables.vehicle_year,String(year));
 }
 const v={call_id:randomUUID(),from:'+1'+phone,customer_account_type:fleet?'business':'individual'};
 const post=async(path,body)=>(await fetch(base+path,{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:JSON.stringify(body)})).json();
 async function run(node,patch={}){
  if(paced&&pauses[trace.length])await pause(pauses[trace.length]*1000);
  Object.assign(v,patch);
  const def=nodes.get(node);
  const body=JSON.parse(def.body,(_,x)=>typeof x==='string'&&x.startsWith('{{')?v[x.slice(2,-2)]??null:x);
  const began=Date.now()-t;
  const r=await post(paths[node],body);
  if(r.transport_options)console.log('OPTIONS',id,r.transport_options.join(','),r.calendar_reused===true?'same-calendar':'initial',r.preferred_date||'-');
  if(paced&&node==='availability_check')console.log('availability start ms',id,began,'first response ms',Date.now()-t-began);
  for(const {name,path} of def.responseData){
   const value=path.slice(2).split('.').reduce((a,k)=>a?.[k],r);
   if(value!==undefined)v[name]=value;
  }
  trace.push([node,r.status||r.intake_field||r.next_step||r.email_helper_status,r.missing||r.failure_stage||r.verified_services||r.policy?.target,Date.now()-t]);
  assert.ok(trace.length<25,'loop');
  return r;
 }
 try{
  const policy=(msg,extra={})=>run('policy_hook',{lastUserMessage:msg,...extra});
  if(['valet','pickup'].includes(travel)){
   const r=await policy(travel,{transport_option:travel});
   assert.equal(r.policy.target,'service');return 'policy_handoff';
  }
  let r=await policy(fleet?'Business':'Personal');
  assert.equal(r.intake_field,fleet?'business_name':'customer_name');
  r=await policy(fleet?company:'Sample Caller',fleet?{business_name:company}:{customer_name:'Sample Caller'});
  assert.equal(r.intake_field,'caller_phone');
  r=await policy('Yes it is.',{caller_phone:phone,caller_phone_confirmed:true});
  assert.equal(r.intake_field,'vehicle_identity');
  const make=/Aviator|Navigator|Corsair/.test(model)?'Lincoln':model==='Magi'?'Mackie':'Ford';
  r=await policy(year+' '+make+' '+model,{vehicle_year:String(year),vehicle_make:make,vehicle_model:model,vehicle_type:fuel,...(alternate?{vehicle_mileage:'12345'}:{})});
  const refuse=source?.declineTurn!=null||id==='8150b091';
  if(!alternate||r.next_step!=='service_need'){
    assert.match(r.next_step,/email/);
    const email=refuse?(original?.[source?.declineTurn]||'I don’t want to give an email'):'Actually the email is sample at example dot com';
    r=await run('email_recovery_helper',{lastUserMessage:email,email_utterance:email});
    assert.equal(r.email_helper_status,'accepted');
    assert.equal(v.customer_email.endsWith('@noemail.alphalabs.cloud'),refuse);
    r=await policy('Okay.');
  }
  assert.equal(r.next_step,'service_need');
  if(split){
   const [a,b]=pairs[id],first=original[a],second=original[b];
   if(/@|\d{7}|dot com|<Block/i.test(first+' '+second))throw Error('Unexpected private detail');
   r=await policy(first,{service_concern:first});
   assert.equal(r.intake_field,'service_additions');
   const input=split==='merged'?first+' '+second:second;
   r=await policy(second,{service_concern:input,intake_field:'service_additions'});
   if(r.next_step==='service_need')r=await policy('Nothing else.');
  }else{
   r=await policy(work,{service_concern:work});assert.equal(r.intake_field,'service_additions');
   r=await policy(pulling?"Ah, no, that's it.":'Nothing else.');
   if(pulling)assert.equal(v.service_concern,work);
  }
  assert.equal(r.next_step,'transport_option');
  r=await policy(pulling?'Weight works.':travel,{transport_option:travel});assert.equal(r.next_step,'contact_confirmation');
  r=await policy(pulling?'Yeah, that works.':'Text',{confirmation_method:'Text',earliest_requested:true});assert.equal(r.next_step,'availability_check');
  const availability=async()=>{
   let a=await run('availability_check');
   if(a.status==='still_searching')a=await run('profile_lookup');
   return a;
  };
  r=await availability();
  if(ev&&!alternate){
   assert.equal(r.status,'vehicle_clarification_required');
   assert.match(r.step_question,/Mach-E.*model year/i);
   if(id.endsWith('-unknownYear')){
    const followup=await policy('I am not sure.',{intake_field:'vehicle_correction'});
    assert.equal(followup.next_step,'account_support');
    assert.equal(v.caller_phone,phone);assert.equal(v.vehicle_model,model);
    return 'missing_year_handoff';
   }
   // The original year is unusable. This is a simulated year-only reply.
   await policy('2023',{intake_field:'vehicle_correction'});
   assert.equal(v.vehicle_make,'Ford');assert.equal(v.vehicle_year,'2023');
   model='Mustang Mach-E';assert.equal(v.vehicle_model,model);
   r=await availability();
  }
  if(id==='confirmedEV'||id==='confirmedTruck'){
   if(id==='confirmedEV')assert.equal(r.status,'vehicle_clarification_required');
   model=id==='confirmedTruck'?'F-250':'Mustang Mach-E';
   await policy('Actually a 2023 Ford '+model,{intake_field:'vehicle_correction',vehicle_year:'2023',vehicle_make:'Ford',vehicle_model:model,vehicle_type:id==='confirmedTruck'?'Diesel':'Electric'});
   r=await availability();
   assert.notEqual(r.status,'vehicle_clarification_required');
  }
  if(r.status==='vehicle_clarification_required'){
   if(!['8cb9e8b0','80e4b4f9','a492525d','372afe6b'].includes(id))return r.status;

   const year=model==='Bronco'?'2021':'2018';
   await policy('Actually it was '+year,{vehicle_year:year});r=await availability();
  }
  if(ev){
   assert.equal(r.status,'service_clarification_required');
   assert.match(r.service_recovery_question,/EV maintenance.*tire rotation/i);
   await policy('Yes, please.',{service_recovery_answer:'Yes, please.'});
   r=await availability();
  }
  for(const kind of ['alignment','dropoff']){
   if(r.status!=='service_clarification_required')break;
   if(kind==='alignment'&&!/two-wheel/i.test(r.service_recovery_question))continue;
   const reply=kind==='alignment'?'Four wheel':'Yes, I can drop it off.';
   await policy(pulling?'Yeah, that works.':reply,{service_recovery_answer:pulling?'Yeah, that works.':reply});
   r=await availability();
  }
  if(id==='lateCorrection'&&r.available_slots?.length){
   await policy('Actually skip the rotation and add wipers');
   r=await availability();
   assert.ok(r.verified_services?.includes('REPLACE WIPER BLADES')&&!r.verified_services.some(s=>/ROTATION/.test(s)));
  }
  if(id==='5a9d7251'&&r.available_slots?.length){
   await policy('How about Monday afternoon?');
   r=await availability();
   assert.equal(v.time_preference,'afternoon');
   if(r.available_slots?.length)assert.ok(r.calendar_reused&&r.available_slots.every(x=>/pm/i.test(x)));
  }
  if(id==='lateContact'&&r.available_slots?.length){
   await policy('Actually my email is corrected at example dot com');
   assert.equal(v.customer_email,'corrected@example.com');
   await policy('Please use the other phone number',{caller_phone:'2065550149',caller_phone_confirmed:true});
   r=await availability();
  }
  if(id==='savedCorrection'&&r.available_slots?.length){
   assert.equal(r.requested_vehicle,'2023 Ford Maverick');
   assert.equal(r.verified_vehicle,'2022 Lincoln Corsair');
  }
  if(['lateVehicle','savedCorrection'].includes(id)&&r.available_slots?.length){
   model='F-150';
   await policy('Actually it is a 2023 F-150',{vehicle_model:model});
   r=await availability();
   assert.match(alternate?r.requested_vehicle:r.verified_vehicle,/F-?150/i);
  }
  if(!r.available_slots?.length)return r.status;
  if(paced)console.log('availability result ms',id,Date.now()-t,'reused',r.prefetch_used);
  assert.equal(v.caller_phone,id==='lateContact'?'2065550149':phone);
  if(!alternate)assert.equal(v.customer_email.endsWith('@noemail.alphalabs.cloud'),refuse);
  assert.equal(fleet?v.business_name:v.customer_name,fleet?company:'Sample Caller');
  assert.equal(v.vehicle_model,model);
  if(pulling){
   assert.deepEqual(r.verified_services,[diagnostic]);
   assert.equal(v.service_summary_source,'openai');
   assert.equal(v.service_summary,'vehicle pulling to one side');
   assert.equal(v.service_summary,r.booking_notes);
   assert.equal(v.transport_option,'dropoff');
  }
  if(simulate){
   const method=fleet?'Email':alternate?'Both':'Text';
   const pending=await run('submit_booking',{readback_confirmed:false,sms_consent:!fleet,confirmation_method:method});
   assert.equal(pending.status,'confirmation_required');
   const result=await run('submit_booking',{readback_confirmed:true});
   if(pulling){
    assert.equal(result.notes_status,'filled');
    assert.equal(result.booking_notes,v.service_summary);
    assert.match(result.booking_confirmation_speech,/vehicle pulling to one side on/);
   }
   assert.equal(result.notification_method,method);assert.equal(result.status,'booked');assert.equal(result.submitted,true);
   assert.equal(result.appointment_confirmed,true);assert.match(result.booking_confirmation_speech,/is booked for/);
   assert.deepEqual(result.verified_services,r.verified_services);
   assert.equal(result.preferred_date,r.preferred_date);assert.equal(result.preferred_time,r.preferred_time);
   const repeat=await run('submit_booking');
   assert.equal(repeat.success,false);
   console.log('SIMULATED BOOKING PASS',id);
   return 'booked';
  }
  let reviewed=await run('submit_booking',{readback_confirmed:true});
  if(ev||truck){
   assert.equal(reviewed.status,'review_ready');
   assert.equal(reviewed.existing_vehicle,alternate);
   assert.equal(trace.filter(x=>x[1]==='vehicle_clarification_required').length,ev&&!alternate?1:0);
   assert.equal(trace.filter(x=>x[1]==='service_clarification_required').length,2);
   for(const result of [r,reviewed]){
    assert.deepEqual(result.verified_services,[ev?'**TIRE ROTATION':'4 WHEEL ALIGNMENT']);
    assert.equal(result.verified_vehicle,alternate?'2022 Lincoln Corsair':ev?'2023 Ford Mustang Mach-E':'2023 Ford Super Duty F-250 SRW');
    assert.equal(result.vehicle_update_required,alternate);
    assert.equal(result.requested_vehicle,ev?(alternate?'2000 Mackie Magi':'2023 Ford Mustang Mach-E'):'2023 Ford S250');
   }
   if(ev)assert.match(reviewed.booking_notes,/tire rotation/i);
  }
  if(alternate){
   for(const result of [r,reviewed]){
    if(!ev&&!truck)assert.equal(result.requested_vehicle,year+' Ford '+model);
    assert.equal(result.verified_vehicle,'2022 Lincoln Corsair');
    assert.equal(result.vehicle_update_required,true);
    if(!ev&&!truck)assert.deepEqual(result.verified_services,[pulling?diagnostic:oil]);
   }
   assert.equal(reviewed.existing_vehicle,true);
   if(offline)assert.equal(reviewed.notes_status,'filled');
   assert.equal(reviewed.booking_notes,v.service_summary);
  }
  if(id==='addVehicle'){
   assert.equal(reviewed.status,'email_in_use');
   assert.equal(reviewed.submitted,false);
   assert.equal(reviewed.preferred_time,r.preferred_time);
   await policy('Actually my email is updated at example dot com');
   assert.equal(v.customer_email,'updated@example.com');
   assert.equal(v.preferred_date,r.preferred_date);
   assert.equal(v.preferred_time,r.preferred_time);
   reviewed=await run('submit_booking',{readback_confirmed:true});
   assert.equal(reviewed.status,'review_ready');
   assert.equal(reviewed.existing_vehicle,false);
   assert.equal(v.caller_phone,phone);
   assert.deepEqual(reviewed.verified_services,[oil]);
  }
  if(split){
   const codes=reviewed.verified_services||[];
   const required=id==='0a9ef570'?[diagnostic]:[oil,'**TIRE ROTATION','REPLACE WIPER BLADES'];
   const symptoms=id==='0a9ef570'?[/smoke/i,/grinding/i,/right/i,/overheat/i]:[];
   const correct=codes.length===required.length&&required.every(code=>codes.includes(code))&&symptoms.every(re=>re.test(reviewed.booking_notes));
   console.log('CONTENT',id,split,process.env.LYNNWOOD_PAIR||'first',reviewed.status,correct?'ok':'mismatch',JSON.stringify(codes));
   if(!correct)process.exitCode=1;
  }
  if(expected[id]){
   assert.ok(original&&source.workTurns);
   assert.equal(reviewed.status,'review_ready');
   assert.equal(reviewed.success,true);
   const [codes,...patterns]=expected[id];
   assert.deepEqual([...reviewed.verified_services].sort(),[...codes].sort());
   for(const pattern of patterns)assert.match(reviewed.booking_notes,pattern);
  }
  if(reviewed.success){
   assert.equal(reviewed.submitted,false);assert.equal(reviewed.contact_checked,!alternate);
   assert.deepEqual(reviewed.verified_services,r.verified_services);
   assert.equal(reviewed.verified_transport,v.transport_option);
   assert.equal(reviewed.preferred_date,r.preferred_date);
   assert.equal(reviewed.preferred_time,r.preferred_time);
   assert.ok(reviewed.booking_notes);
   evidence={notes:reviewed.notes_status,codes:reviewed.verified_services,transport:reviewed.verified_transport,
    contact:reviewed.contact_checked,submitted:reviewed.submitted,expectedChecked:!!expected[id]};
  }
  return reviewed.status;
 }finally{
  await post('/sessions/close',{call_id:v.call_id});
  console.log(JSON.stringify({id,originalWork:!!(original&&source.workTurns),trace,evidence}));
 }
}
try{
 let health;
 for(let attempt=0;attempt<60&&!health;attempt++){
  await pause(150);
  if(child.exitCode!==null)throw Error('Local preview failed to start');
  health=await fetch(base+'/health').then(r=>r.json()).catch(()=>null);
 }
 assert.ok(health);
 console.log(offline?'OFFLINE FIXTURE':'LIVE REVIEW ONLY');
 assert.equal(health.scheduler_provider,simulate?'reynolds-live':'reynolds-preview');assert.equal(health.booking_enabled,simulate);
 const saved=cases.filter(([id])=>['7b587512','34283197'].includes(id)).map(([id,...fields])=>[id+'-saved',...fields]);
 const missingYear=['7b587512-unknownYear',...cases.find(([id])=>id==='7b587512').slice(1)];
 const suite=offline?[...cases,...saved,missingYear,['04b2ff2f-saved',2025,'Maverick','The vehicle seems to be pulling to one side. So I want to get that looked at.','wait'],['savedFallback',2023,'Maverick','oil change'],['savedCorrection',2023,'Maverick','oil change'],['savedFleet',2023,'Maverick','oil change','dropoff','fleet'],['addVehicle',2023,'Maverick','oil change']]:cases;
 const work=suite.filter(([id])=>(!split||Object.hasOwn(pairs,id))&&(process.argv.length===2||process.argv.slice(2).includes(id)));
 async function worker(){
  while(work.length){
   const c=work.shift();console.log('starting',c[0]);
   try{const result=await replay(c);console.log(c[0],result);if(result==='rate_limited')work.length=0;if(c[0].endsWith('-unknownYear')?result!=='missing_year_handoff':!(simulate?['booked','policy_handoff']:['review_ready','policy_handoff']).includes(result))process.exitCode=1;}
   catch(e){console.log(c[0],e.name,e.message.slice(0,140),e.stack.split('\n').find(l=>l.includes('preview.mjs:')));process.exitCode=1;}
  }
 }
 await Promise.all([worker(),worker()]);
}finally{child.kill('SIGTERM');}
