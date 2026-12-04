import test from 'node:test';import assert from 'node:assert/strict';
import {completionDefaults} from '../src/responseValues.js';
import {schedulingDecision} from '../src/schedulingResume.js';
const b={completion_fallbacks:true,upfront_intake:true,contact_contract_version:3,customer_account_type:'individual',customer_name:'Vince Lamartina',caller_phone:'4102790548',caller_phone_confirmed:true,customer_email:'vince@callstreamai.com',email_confirmed:true,vehicle_year:'2024',vehicle_make:'Ford',vehicle_model:'Escape',vehicle_mileage:'unknown',service_concern:'oil change',service_complete:true,service_collection_contract:1};
test('first fuel question is gasoline-only; yes and direct alternatives advance with all details preserved',()=>{
 const q=schedulingDecision(b,{action:'schedule'});assert.equal(q.step_question,'Is it gasoline-only?');assert.equal(q.intake_field,'fuel_gas_confirmation');
 for(const [reply,expected]of [['yes','Gas'],['Yes, it is.','Gas'],['Gas.','Gas'],['Gasoline only.','Gas'],['Yes, gasoline.','Gas'],["No, it's hybrid.",'Hybrid'],['No it is an EV.','Electric'],['No, electric.','Electric'],["No, it's diesel.",'Diesel'],['Actually a plug-in hybrid.','Hybrid'],['I do not know.','Gas']]){
  const out=completionDefaults({...b,intake_field:q.intake_field,last_user_message:reply});assert.equal(out.vehicle_type,expected,reply);
  assert.equal(schedulingDecision(out,{action:'schedule'}).next_step,'transport_option',reply);
  for(const k of ['customer_name','caller_phone','customer_email','vehicle_model','service_concern'])assert.equal(out[k],b[k]);
 }
});
test('bare no clears stale gas and asks alternatives once; the specific answer advances',()=>{
 const n=completionDefaults({...b,vehicle_type:'Gas',intake_field:'fuel_gas_confirmation',last_user_message:'No.'});assert.equal(n.vehicle_type,null);
 const q=schedulingDecision(n,{action:'schedule'});assert.equal(q.intake_field,'vehicle_type');assert.equal(q.step_question,'Is it hybrid, diesel, or fully electric?');
 const next=completionDefaults({...n,intake_field:q.intake_field,last_user_message:'Hybrid.'});assert.equal(next.vehicle_type,'Hybrid');assert.equal(schedulingDecision(next,{action:'schedule'}).next_step,'transport_option');
});
test('yes on a different question never replaces an explicitly supplied hybrid',()=>{
 const out=completionDefaults({...b,vehicle_type:'Hybrid',intake_field:'caller_phone',last_user_message:'Yes.'});assert.equal(out.vehicle_type,'Hybrid');
});
