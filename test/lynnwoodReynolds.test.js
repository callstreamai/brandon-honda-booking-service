import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cases} from '../regression/lynnwood/flows.mjs';
import {menu} from '../regression/lynnwood/menu.mjs';
import {reynoldsModel,resolveWork,contactNames,planServices,profileMatch} from '../src/reynolds.js';
import {serviceDescription} from '../src/serviceSpeech.js';
import {createServiceCollection} from '../src/serviceCollection.js';
import {schedulingDecision} from '../src/schedulingResume.js';
import {searchKey,canPrefetch,preparationInput} from '../src/availabilityPrefetch.js';
import {policyDecision} from '../src/policy.js';
import {readbackFields} from '../src/schedulerChoices.js';
import {completionDefaults} from '../src/responseValues.js';
import {recoverEmail,isFiller} from '../src/emailRecovery.js';
import {contactCorrection} from '../src/contactCorrection.js';
import {createChangeDraftHandler} from '../src/changeDraft.js';
import {requestFingerprint} from '../src/changeRequest.js';
const history=JSON.parse(readFileSync(new URL('../regression/lynnwood/history.json',import.meta.url)));
const base={contact_contract_version:3,scheduling_contract_version:1,service_collection_contract:1,completion_fallbacks:true,upfront_intake:true,reynolds:true,
 anticipatory_availability:true,call_id:'lynnwood-unit',customer_account_type:'individual',caller_phone:'2065550147',caller_phone_confirmed:true,customer_name:'Sample Caller',vehicle_year:'2023',vehicle_make:'Ford',vehicle_model:'Maverick'};
const decide=i=>schedulingDecision(i,policyDecision(i));
test('dealer corpus retains the old suite, tester line, December incidents and all booking cases',()=>{
 assert.equal(history.filter(x=>x.source==='test-line').length,97);
 assert.equal(new Set(history.map(x=>x.call)).size,122);
 for(const c of history){
  assert.equal(c.turns===0,c.route==='silent',c.call);
  if(c.route==='schedule')assert.equal(cases.filter(x=>c.call.startsWith(x[0])).length,1,c.call);
 }
});
test('Super Duty, Navigator and Mach-E cannot silently change to another variant',()=>{
 const ford=(vehicle_model,options)=>reynoldsModel({...base,vehicle_model},options);
 assert.equal(ford('F250 Super Duty',['Super Duty F-250 SRW','F-150']),'Super Duty F-250 SRW');
 assert.equal(ford('F-250',['Super Duty F-250 SRW','Super Duty F-250 DRW']),null);
 assert.equal(ford('F-350 DRW',['Super Duty F-350 SRW']),null);
 assert.equal(ford('Focus',['EcoSport','Fusion']),null);
 assert.equal(ford('Bronco',['Bronco Sport']),null);
 assert.equal(ford('Mach E',['Mustang Mach-E','Mustang']),'Mustang Mach-E');
 assert.equal(ford('Magi',['Mustang Mach-E']),null);
 const lin={vehicle_make:'Lincoln',vehicle_model:'Navigator Long'};
 assert.equal(reynoldsModel(lin,['Navigator','Navigator L']),'Navigator L');
 assert.equal(reynoldsModel(lin,['Navigator']),null);
 assert.equal(profileMatch(['Ford Maverick 2023','Ford Maverick 2023'],base),null);
});
test('business-only contact and personal intake stay distinct',()=>{
 const i={...base,customer_account_type:'business',business_name:'Alpha Test Fleet'};
 assert.deepEqual(contactNames(i),['Alpha','Test Fleet']);
 assert.equal(contactNames({...i,business_name:null}),null);
 assert.equal(decide({...i,business_name:null}).intake_field,'business_name');
 assert.equal(decide({...i,customer_name:null}).next_step,'business_email');
 assert.equal(decide({...base,customer_name:'Sample'}).intake_field,'customer_name');
});
test('spoken correction, decline and failed fragments are bounded and replaceable',async()=>{
 for(const utterance of ["I don't want to give an email",'No email','None','skip it']){
  const result=await recoverEmail({...base,utterance},{});
  assert.ok(isFiller(result.customer_email));
  const corrected=await contactCorrection({...base,...result,last_user_message:'Actually the email is sample at gmail dot com'},{});
  assert.equal(corrected.customer_email,'sample@gmail.com');
  assert.equal(corrected.email_confirmed,true);
 }
 const fragment={...base,call_id:'fragment',utterance:'uh uncertain'};
 assert.equal((await recoverEmail(fragment,{})).email_helper_status,'clarify');
 assert.ok(isFiller((await recoverEmail(fragment,{})).customer_email));
});
test('fuel is optional in Reynolds, a matched profile does not need a second email',()=>{
 for(const reply of ['gas','gasoline','Yes it is.','Stuff.',"I don't know",'No, hybrid','EV']){
  const v=completionDefaults({...base,saved_contact:true,intake_field:'fuel_gas_confirmation',last_user_message:reply});
  assert.equal(decide(v).next_step,'service_need');
 }
 assert.equal(decide({...base,reynolds:false,saved_contact:true}).next_step,'contact_email');
 assert.equal(decide({...base,saved_contact:true,service_concern:'The Works'}).intake_field,'fuel_gas_confirmation');
});
test('repeated extraction and correction after the offer use the same revised list in policy and review',()=>{
 const collect=createServiceCollection();
 const a={...base,service_concern:'oil change and tire rotation'};
 collect(a);
 const b={...a,last_user_message:'Actually skip the rotation and add wipers'};
 const edit=collect(b);
 for(const concern of [edit.service_concern,collect(b).service_concern,collect.restore(a).service_concern]){
  assert.deepEqual(planServices({service_concern:concern},menu).selected,[menu[0],menu[14]]);
  assert.equal(serviceDescription(concern).summary,'oil change and wipers');
 }
 assert.deepEqual(collect.restore({...a,call_id:'unrelated'}),{});
 const back=collect({...a,last_user_message:'Add the rotation back'});
 assert.deepEqual(planServices(back,menu).selected,[menu[0],menu[1],menu[14]]);
});
test('late corrections invalidate offers, changed phone invalidates profile search',()=>{
 const a={...base,vehicle_mileage:'unknown',service_concern:'oil change',service_complete:true,earliest_requested:true,transport_option:'wait'};
 assert.equal(canPrefetch(a),true);
 assert.equal(preparationInput(a,policyDecision(a)).early_form,false);
 for(const change of [{caller_phone:'2065550148'},{transport_option:'dropoff'},{service_concern:'oil change and wipers'},{vehicle_model:'F150'}])
  assert.notEqual(searchKey(a),searchKey({...a,...change}));
});
test('clarification applies to one service, no guessed alignment or inferred consent to switch',()=>{
 const concern='squeaking brakes, alignment, and a cabin filter';
 const plan=service_concern=>planServices({service_concern},menu);
 assert.equal(plan(concern).status,'service_choice_required');
 const q={kind:'alignment',concern};
 const answer=resolveWork(q,{last_user_message:'Four wheel please.'});
 assert.deepEqual(plan(answer.service_concern).selected,[menu[8],menu[12],menu[6]]);
 assert.equal(resolveWork(q,{last_user_message:'Two or four?'}).next_step,'account_support');
 assert.equal(resolveWork({kind:'transport'},{last_user_message:'No',transport_option:'wait'}).next_step,'account_support');
 assert.equal(resolveWork({kind:'transport'},{last_user_message:'Yes it is.'}).transport_option,'dropoff');
});
for(const [id,year,model,work,travel='dropoff',customer,fuel] of cases){
 test('Lynnwood '+id+' | intake and menu contract',()=>{
  const business=customer==='fleet';
  const i={...base,call_id:id,vehicle_year:String(year),vehicle_model:model,vehicle_type:fuel,vehicle_make:/Aviator|Navigator|Corsair/.test(model)?'Lincoln':model==='Magi'?'Mackie':'Ford',
   customer_account_type:business?'business':'individual',business_name:business?'Alpha Test':null,customer_name:business?null:'Sample Caller'};
  if(['pickup','valet'].includes(travel)){
   assert.equal(decide({...i,transport_option:travel}).next_step,'dial_service');return;
  }
  assert.equal(decide(i).next_step,business?'business_email':'contact_email');
  Object.assign(i,{customer_email:'sample@example.com',email_confirmed:true,vehicle_mileage:'unknown'});
  assert.equal(decide(i).next_step,'service_need');
  i.service_concern=work;
  assert.equal(decide(i).intake_field,'service_additions');
  i.service_complete=true;
  assert.equal(decide(i).next_step,'transport_option');
  i.transport_option=travel;
  if(policyDecision(i).action==='clarify')i.transport_option='dropoff';
  assert.equal(decide(i).next_step,'contact_confirmation');
  Object.assign(i,{confirmation_method:'Text',earliest_requested:true});
  assert.equal(decide(i).next_step,'availability_check');
  let plan=planServices(i,menu);
  if(/\balignment\b/i.test(work)){
   assert.equal(plan.status,'service_choice_required');
   Object.assign(i,resolveWork({kind:'alignment',concern:work},{last_user_message:'Four wheel.'}));
   plan=planServices(i,menu);assert.ok(plan.selected.includes(menu[12]));
  }
  if(id==='7b587512'){
   assert.equal(plan.status,'ev_maintenance_choice');
   const choice=resolveWork({kind:'ev_maintenance',concern:work},{last_user_message:'Yes'});
   plan=planServices({...i,...choice},menu);assert.deepEqual(plan.selected,[menu[1]]);
  }
  assert.equal(plan.success,true);
  if(/oil change/i.test(work))assert.ok(plan.selected.includes(menu[0]));
  if(/tire rotation/i.test(work))assert.ok(plan.selected.includes(menu[1]));
  if(/wiper/i.test(work))assert.ok(plan.selected.includes(menu[14]));
  if(/check engine/i.test(work))assert.ok(plan.selected.includes(menu[4]));
  if(/brakes/i.test(work))assert.ok(plan.selected.includes(menu[8]));
  if(/transmission|suspension|hot air|screen|overheat|smok/i.test(work))assert.ok(plan.selected.includes(menu[15])&&plan.needsDiagnostic);
  if(fuel==='Diesel')assert.ok(!plan.selected.includes(menu[3]));
  const readback=readbackFields({...i,preferred_time:'10:00am'},'2026-12-23');
  assert.equal(readback.appointment_time_spoken,'ten in the morning');
  assert.equal(readback.appointment_date_spoken,'December 23rd');
  assert.equal(readback.booking_customer_name,business?'Alpha Test':'Sample Caller');
  assert.match(readback.contact_readback,/206-555-0147/);
  assert.doesNotMatch(readback.service_summary,/that checked out|oh ya|I need/i);
 });
}
for(const record of history.filter(x=>['cancel','reschedule'].includes(x.route))){
 test('Lynnwood '+record.call.slice(0,8)+' | corrected '+record.route+' draft, isolated delivery',async()=>{
  let delivered;
  const handler=createChangeDraftHandler({interpret:async()=>({existing_appointment:'December 23 at 9:30 AM'}),send:async x=>{delivered=x;return {request_sent:true}}});
  const i={...base,call_id:record.call,authoritative_draft:true,existing_action:record.route,existing_appointment:'December 22 at 8 AM',service_concern:'oil change',requested_change:'Monday afternoon',transport_option:'wait'};
  const first=await handler({...i,prepare_only:true});
  const next=await handler({...i,prepare_only:true,correction_utterance:'Actually December twenty third at nine thirty.'});
  assert.equal(delivered,undefined);
  assert.notEqual(first.request_fingerprint,next.request_fingerprint);
  await handler({...i,request_confirmed:true,confirmed_fingerprint:next.request_fingerprint});
  assert.equal(requestFingerprint(delivered),next.request_fingerprint);
  assert.equal(delivered.transport_option,'wait');assert.equal(delivered.caller_phone,i.caller_phone);
 });
}
test('first availability cannot use a partially collected service list',()=>{
 const partial={...base,service_concern:'oil change',vehicle_mileage:'unknown',transport_option:'wait',earliest_requested:true,service_complete:false};
 assert.equal(canPrefetch(partial),false);
 assert.equal(canPrefetch({...partial,service_complete:true}),true);
 assert.equal(planServices({service_concern:'oil change, skip the oil change'},menu).status,'service_required');
});
test('an interruption is not a new symptom, and negative symptoms remain intact',()=>{
 const say=value=>serviceDescription(value).summary;
 const text="Wait! I'm not done. I need an oil change tire rotation, and wipers.";
 assert.deepEqual(planServices({service_concern:text},menu).selected,[menu[0],menu[1],menu[14]]);
 assert.equal(say("I have a check engine light that's on. I need that check"),'check engine light is on');
 assert.match(say('Transmission is not slipping. My brakes are squeaking.'),/not slipping/);
 assert.match(say("My transmission is slipping every time I go over forty miles an hour."),/forty miles an hour/);
});
test('the gas-only package cannot be selected on an explicitly diesel fleet truck',()=>{
 const result=planServices({service_concern:'The Works and four wheel alignment',vehicle_type:'Diesel'},menu);
 assert.equal(result.needsDiagnostic,false);
 assert.deepEqual(result.selected,[menu[0],menu[1],menu[12]]);
 assert.deepEqual(contactNames({...base,business_name:'Acme',customer_account_type:'business'}),['Acme','Fleet']);
});

test('Reynolds can prepare with estimated mileage without affecting Ford',()=>{
 const v={...base,vehicle_type:'Gas',service_complete:true,service_concern:'oil change',transport_option:'wait',earliest_requested:true};
 assert.equal(preparationInput(v,policyDecision(v)).early_form,false);
 assert.ok(canPrefetch(v));
 const ford={...v,reynolds:false};
 assert.equal(preparationInput(ford,policyDecision(ford)).early_form,true);
 assert.ok(!canPrefetch(ford));
});
