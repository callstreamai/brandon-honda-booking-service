import test from 'node:test';
import assert from 'node:assert/strict';
import {reynoldsIntake,reynoldsState} from '../src/reynoldsIntake.js';
import {enterServiceMenu,savedSelection,reynoldsModel} from '../src/reynolds.js';
import {schedulingDecision} from '../src/schedulingResume.js';
import {createServiceCollection} from '../src/serviceCollection.js';
test('service menu skips only explicit no-recall results',async()=>{
 for(const screen of ['menu','empty','recall']){
  let skipped=0;
  const selector=(visible)=>({isVisible:async()=>visible(),or(){return this},first(){return this},and(){return this},waitFor:async()=>{},click:async()=>skipped++});
  const page={locator:()=>selector(()=>screen==='menu'||skipped),getByText:r=>selector(()=>r.test('Skip')||screen==='empty')};
  assert.equal(await enterServiceMenu(page),screen!=='recall');
  assert.equal(skipped,screen==='empty'?1:0);
 }
});
test('drop-off is the only on-site offer, and requests to wait carry a note',()=>{
 const i={reynolds:true,customer_name:'Test Caller',caller_phone:'2065550111',caller_phone_confirmed:true,vehicle_make:'Ford',vehicle_year:'2022',vehicle_model:'Bronco',saved_contact:true,service_concern:'Oil change'};
 reynoldsIntake(i);assert.equal(i.customer_account_type,'individual');
 const a=schedulingDecision(i,{action:'schedule'});assert.equal(a.intake_field,'dropoff');assert.doesNotMatch(a.step_question,/wait/i);
 Object.assign(i,{intake_field:a.intake_field,last_user_message:'I need to wait.'});reynoldsIntake(i);
 assert.equal(i.transport_option,'dropoff');assert.match(reynoldsState(i).advisor_note,/requests to wait/);
 Object.assign(i,{last_user_message:'I can drop it off.'});reynoldsIntake(i);assert.equal(i.wait_requested,false);
 i.transport_option='pickup';reynoldsIntake(i);assert.equal(i.transport_option,'pickup');
});
test('negative SMS response cannot authorize texting or loop',()=>{
 for(const msg of ['No, thanks.','No, do not text me','Email only']){
  const i={intake_field:'text_consent',last_user_message:msg,confirmation_method:'None',sms_consent:false};reynoldsIntake(i);
  assert.equal(i.confirmation_method,'Email');assert.equal(i.sms_consent,false);
 }
});
test('select correct saved truck before alternate and match variant prefixes',()=>{
 const i={vehicle_make:'Ford',vehicle_model:'Bronco',vehicle_year:2022};
 assert.equal(savedSelection(['Ford Escape 2021','Ford Truck Bronco 2022'],i).alternate,false);
 assert.equal(reynoldsModel({...i,vehicle_model:'Truck Bronco'},['Bronco Sport','Bronco']),'Bronco');
 assert.equal(reynoldsModel({...i,vehicle_model:'Focus'},['Fusion','Escape']),null);
});
test('unfinished addition and service replacement',()=>{
 const collect=createServiceCollection(),i={call_id:'one',service_collection_contract:1,reynolds:true,service_concern:'The Works'};
 collect(i);i.intake_field='service_additions';
 assert.equal(collect({...i,service_concern:'The Works. Yeah, I also.',last_user_message:'Yeah, I also.'}).service_complete,false);
 assert.equal(collect({...i,service_concern:'The Works. I just need the alignment.',last_user_message:'I just need the alignment.'}).service_concern,'alignment.');
});
import {createChangeDraftHandler} from '../src/changeDraft.js';
test('clarify an ambiguous truck before selecting a make, keep year and model',()=>{
 const i={intake_field:'vehicle_identity',last_user_message:'A 2023 S250',vehicle_model:'S250',vehicle_make:'Mercedes-Benz',vehicle_year:'2023'};
 reynoldsIntake(i);assert.equal(i.vehicle_make,null);
 i.last_user_message="It's a Ford.";i.vehicle_make='Ford';reynoldsIntake(i);
 assert.equal(i.vehicle_model,'F250');assert.equal(i.vehicle_year,'2023');
 i.vehicle_model='S250';i.vehicle_make='Mercedes-Benz';i.last_user_message='Mercedes S250';reynoldsIntake(i);
 assert.equal(i.vehicle_make,'Mercedes-Benz');assert.equal(i.vehicle_model,'S250');
});
test('optional Reynolds draft email changes do not send or require a separate readback',async()=>{
 const i={reynolds:true,authoritative_draft:true,call_id:'draft',prepare_only:true,existing_action:'cancel',customer_account_type:'individual',customer_name:'Test Person',caller_phone:'2065550150',vehicle_year:'2024',vehicle_make:'Ford',vehicle_model:'Bronco',existing_appointment:'Tomorrow noon',service_concern:'Oil'};
 const apply=createChangeDraftHandler({interpret:async value=>({customer_email:value})});
 for(const value of ['','new@example.org','not an address']){
  const r=await apply({...i,correction_utterance:value});assert.equal(r.status,'request_ready');assert.equal(r.request_sent,false);
  assert.equal(r.customer_email,value.includes('@')?value:'');
 }
});
import {appointmentPreferences} from '../src/appointmentPreferences.js';
test('explicit next week uses the next calendar week across a year boundary',()=>{
 const now=new Date('2026-12-29T17:00:00Z');
 const pref=last_user_message=>appointmentPreferences({reynolds:true,scheduling_contract_version:1,last_user_message},now);
 assert.equal(pref('No, I need something for next week. Can we do Wednesday?').preferred_date,'2027-01-06');
 assert.equal(pref('Can we do Wednesday?').preferred_date,'2026-12-30');
 assert.equal(pref('Monday afternoon next week').preferred_date,'2027-01-04');
 assert.equal(pref('Monday afternoon next week').time_preference,'afternoon');
});
test('department-only greeting goes to Service without interrupting normal intake',()=>{
 const i={customer_account_type:'individual',reynolds:true,last_user_message:'Service.'};
 const route=opts=>schedulingDecision({...i,...opts},{action:'schedule'}).next_step;
 assert.equal(route({}),'dial_service');
 assert.equal(route({last_user_message:'Service department please.'}),'dial_service');
 for(const last_user_message of ['Yes','Schedule service.','I need an oil service','I need to schedule service.'])
  assert.notEqual(route({last_user_message}),'dial_service');
 assert.notEqual(route({intake_field:'customer_name'}),'dial_service');
 assert.notEqual(route({reynolds:false}),'dial_service');
});
