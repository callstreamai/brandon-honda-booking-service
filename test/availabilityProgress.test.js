import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAvailabilityPrefetch,preparationInput} from '../src/availabilityPrefetch.js';
import {canResumeForm} from '../src/fordDriver.js';
const i={call_id:'sample',completion_fallbacks:true,availability_progress:true,customer_account_type:'individual',vehicle_model:'Escape',vehicle_make:'Ford',vehicle_year:'2022'};
const policy={action:'schedule'};
test('warm the correct account before fuel or mileage without committing choices',()=>{
 const partial=preparationInput(i,policy);
 assert.equal(partial.early_form,true);assert.equal(partial.vehicle_type,null);
 assert.equal(partial.service_complete,false);
 const s={stage:'vehicle_form',accountType:'individual',applied:{vehicle_make:'Ford',vehicle_model:'Escape'}};
 const complete={...i,vehicle_type:'Hybrid',vehicle_mileage:25000};
 assert.ok(canResumeForm(s,complete));assert.equal(preparationInput(complete,policy).early_form,false);
 assert.ok(!canResumeForm(s,{...complete,vehicle_model:'Focus'}));assert.ok(!canResumeForm(s,{...complete,customer_account_type:'business'}));
 assert.equal(preparationInput({...i,existing_action:'cancel'},policy),null);
 assert.equal(preparationInput(i,{action:'handoff'}),null);
});
test('one progress response at 15s rejoins exactly one search and resets speech',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let resolve,attempts=0;
 const p=createAvailabilityPrefetch(()=>{attempts++;return new Promise(r=>resolve=r)});
 let ready=false;
 const first=p.consume(i).then(x=>{ready=true;return x});
 t.mock.timers.tick(14999);await Promise.resolve();assert.equal(ready,false);
 t.mock.timers.tick(1);const r=await first;assert.equal(r.status,'still_searching');assert.ok(r.availability_ticket);
 assert.equal((await p.consume({...i,availability_resume:true})).status,'availability_superseded');
 const follow={...i,availability_resume:true,availability_ticket:r.availability_ticket};
 assert.equal((await p.consume({...follow,call_id:'other'})).status,'availability_superseded');
 const second=p.consume(follow);t.mock.timers.tick(18000);
 resolve({success:true,status:'availability_found',available_slots:['8:00 a.m.']});
 const result=await second;assert.equal(result.availability_ticket,'none');
 assert.equal(result.status,'availability_found');assert.equal(attempts,1);
 await p.close(i.call_id);
 assert.equal((await p.consume(follow)).status,'availability_superseded');assert.equal(attempts,1);
});
test('fast searches skip reassurance, even with an empty calendar',async()=>{
 const p=createAvailabilityPrefetch(async()=>({success:true,status:'no_availability',available_slots:[]}));
 assert.equal((await p.consume(i)).status,'no_availability');
});

test('Reynolds can open only the landing page before account type, without sending customer details',()=>{
 const incoming={call_id:'warm',completion_fallbacks:true,reynolds:true,caller_phone:'2065550147',customer_email:'test@example.com',service_concern:'oil change'};
 const schedule={action:'schedule'};
 assert.deepEqual(preparationInput(incoming,schedule),{call_id:'warm',reynolds:true,background_prepare:true,early_form:true});
 assert.equal(preparationInput({...incoming,reynolds:false},schedule),null);
 assert.equal(preparationInput({...incoming,existing_action:'reschedule'},schedule),null);
 assert.equal(preparationInput(incoming,{action:'handoff'}),null);
});
