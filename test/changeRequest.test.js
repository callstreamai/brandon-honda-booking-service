import test from 'node:test';import assert from 'node:assert/strict';
import {missingRequest,sendChangeRequest,requestFingerprint,prepareChangeRequest} from '../src/changeRequest.js';
const i={call_id:'test-call',existing_action:'reschedule',customer_account_type:'individual',customer_name:'Alex Parker',caller_phone:'2065550100',vehicle_year:'2022',vehicle_make:'Ford',vehicle_model:'F150',existing_appointment:'November 20 at 9 AM',service_concern:'Oil change',requested_change:'November 23 after 10 AM',transport_option:'dropoff',request_confirmed:true};i.confirmed_fingerprint=requestFingerprint(i);
test('collect existing appointment and desired change; confirmation number optional',()=>{assert.equal(missingRequest(i),null);assert.equal(missingRequest({...i,requested_change:''}),'requested_change');assert.equal(missingRequest({...i,existing_action:'cancel',requested_change:''}),null);assert.equal(missingRequest({...i,customer_account_type:'business'}),'business_name');});
test('Alpha Labs owns the final notification for both actions, even with legacy mail settings',async t=>{
 const fetcher=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network request')});
 const env={RESEND_API_KEY:'unused',DEALER_REQUEST_TO:'legacy@example.invalid',DEALER_REQUEST_TEST_MODE:'true'};
 for(const existing_action of ['cancel','reschedule']){
  const q={...i,existing_action,call_id:existing_action};
  q.confirmed_fingerprint=requestFingerprint(q);
  const submit=patch=>sendChangeRequest({...q,...patch},{env,fetcher});
  for(const patch of [{request_confirmed:false},{request_abandoned:'true'},{call_id:''},{confirmed_fingerprint:''},{prepare_only:true}]){
   assert.equal((await submit(patch)).request_sent,false);
  }
  const r=await submit({});
  assert.deepEqual(r,{status:'request_sent',request_sent:true,delivery_channel:'alpha_labs',email_id:null});
  assert.deepEqual(await submit({}),r);
  assert.deepEqual(await sendChangeRequest(q),r);
 }
 assert.equal(fetcher.mock.callCount(),0);
});
test('missing essential dealer lookup fields cannot trigger the disposition',async()=>{
 for(const k of ['customer_name','caller_phone','vehicle_year','vehicle_make','vehicle_model','existing_appointment','service_concern','requested_change']){
  const r=await sendChangeRequest({...i,[k]:''});
  assert.equal(r.status,'details_required',k);
  assert.equal(r.missing_field,k);
 }
});
test('a correction invalidates the old approval and requires the new readback',async()=>{
 const q={...i,vehicle_model:'Explorer'};
 assert.equal((await sendChangeRequest(q)).status,'fresh_readback_required');
 const draft=await sendChangeRequest({...q,prepare_only:true,request_confirmed:false});
 assert.equal(draft.status,'request_ready');
 assert.match(draft.request_summary,/Alex Parker/);
 assert.match(draft.request_summary,/2022 Ford Explorer/);
 assert.match(draft.request_summary,/November 20th/);
 assert.match(draft.request_summary,/November 23rd/);
 assert.equal((await sendChangeRequest({...q,confirmed_fingerprint:draft.request_fingerprint})).request_sent,true);
});
test('reschedule requires transportation and formatting preserves canonical fields',()=>{assert.equal(missingRequest({...i,transport_option:null}),'transport_option');const q={...i,caller_phone:'+14102790548',existing_appointment:'November 23 at 10 AM'};const r=prepareChangeRequest(q);assert.match(r.request_summary,/November 23rd/);assert.doesNotMatch(r.request_summary,/\+1/);assert.equal(q.caller_phone,'+14102790548');assert.equal(missingRequest({...i,existing_action:'cancel',transport_option:null}),null);});
