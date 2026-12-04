import test from 'node:test';
import assert from 'node:assert/strict';
import {appointmentConcern,appointmentNotes} from '../src/schedulerChoices.js';
import {completionDefaults} from '../src/responseValues.js';
import {policyDecision} from '../src/policy.js';
test('saved notes summarize maintenance and respect removals and additions',()=>{
 assert.equal(appointmentConcern('oil change. I will do tire rotation, I will get some new wipers as well'),'oil change, tire rotation, and new wiper blades');
 assert.equal(appointmentConcern('oh ya I need wiperblades'),'wipers');
 assert.equal(appointmentConcern('oil change and tire rotation. Actually skip the tire rotation and add new wipers'),'oil change and new wiper blades');
 assert.equal(appointmentConcern('No tire rotation. Just oil change and new wiper blades'),'oil change and new wiper blades');
 const input={vehicle_year:'2021',vehicle_make:'Ford',vehicle_model:'Bronco',service_concern:'oil change. I will do tire rotation, I will get some new wipers as well'};
 assert.equal(appointmentNotes(input,{},[]),'2021 Ford Bronco: oil change, tire rotation, and new wiper blades');
});
test('notes retain symptoms, negation and conditions rather than guessing repairs',()=>{
 assert.equal(appointmentConcern('I need an oil change and my brakes are squeaking when cold'),'oil change and brakes are squeaking when cold');
 assert.equal(appointmentConcern('my car will not start when cold'),'car will not start when cold');
 assert.match(appointmentConcern('Not the AC. The heater blows cold only at idle.'),/Not the AC and heater blows cold only at idle/);
});
test('transport switches preserve all details and pickup remains a Service handoff',()=>{
 const state={completion_fallbacks:true,contact_contract_version:3,customer_account_type:'individual',customer_name:'Vince Lamartina',caller_phone:'4102790548',customer_email:'vince@callstreamai.com',vehicle_year:'2021',vehicle_make:'Ford',vehicle_model:'Bronco',vehicle_type:'Gas',service_concern:'oil change and new wipers',transport_option:'wait'};
 for(const [reply,expected] of [["Actually, I'll drop it off instead.",'dropoff'],["Actually, I'll wait there after all.",'wait'],['I need pickup and delivery.','pickup'],['I need valet.','pickup']]){
  const out=completionDefaults({...state,last_user_message:reply});assert.equal(out.transport_option,expected);
  for(const key of ['customer_name','customer_email','caller_phone','vehicle_model','service_concern'])assert.equal(out[key],state[key]);
  if(expected==='pickup')assert.equal(policyDecision(out).action,'handoff');
 }
});
test('actual business exhaust request is summarized for both account types without losing the symptom',()=>{
 const service_concern="My engine's overheating. Yes, actually, can you have them take a look at my exhaust as well?";
 for(const customer_account_type of ['individual','business']){
  const i={customer_account_type,vehicle_year:'2022',vehicle_make:'Ford',vehicle_model:'F250',service_concern};
  assert.equal(appointmentConcern(service_concern),'engine overheating and exhaust inspection');
  assert.equal(appointmentNotes(i,{},[]),'2022 Ford F250: engine overheating and exhaust inspection');
 }
 assert.equal(appointmentConcern('My navigation screen just went black. Uh yeah, my brakes are also squeaking. If we can take a look at that.'),'navigation screen just went black and brakes are squeaking');
});
