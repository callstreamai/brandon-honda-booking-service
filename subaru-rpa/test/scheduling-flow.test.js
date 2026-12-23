import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import express from 'express';
let app;
express.application.listen=function(){app=this};
registerHooks({load(url,context,next){
 if(url.endsWith('/src/scheduler.js'))return {shortCircuit:true,format:'module',source:'export const lookupCustomer=()=>{};export const runAvailability=x=>globalThis.fakeScheduler(x);'};
 return next(url,context);
}});
process.env.WEBHOOK_SECRET='fixture';process.env.BROWSERLESS_API_KEY='disabled';process.env.ENABLE_LIVE_BOOKING='true';
await import('../src/server.js');
async function invoke(path,body){
 const fn=app._router.stack.find(r=>r.route?.path===path).route.stack.at(-1).handle;
 let output;
 await fn({body},{status(){return this},json(r){output=r}});
 return output;
}
test('offered time through signed review and receipt, with no browser writes',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-23T14:00Z')});
 const date='2026-12-26',time='11:00 AM',id='fixture-1';
 let reads=0,writes=0;
 globalThis.fakeScheduler=async x=>{
  assert.deepEqual(x.services,['Oil and Filter Change']);
  assert.equal(x.general_service_notes,'New tires');
  if(x.submit){
   writes++;
   return {success:true,status:'booked',appointment_id:'rpa-submission:'+id,appointment:{date,time,transport:x.transport,vehicle:'2024 Subaru Forester'}};
  }
  if(x.prepare)return {success:true,status:'ready_not_submitted',contact_entered:true,prepared_session_id:id};
  if(!reads++)throw Error('scheduler_stage_calendar');
  assert(x.fresh);
  return {success:true,slots:[{date,time,weekday:'Saturday'}]};
 };
 const q={vehicle_year:'2024',vehicle_make:'Subaru',vehicle_model:'Forester',transport:'Wait at Dealership',services:'oil change',service_notes:'oil change and new tires',call_id:'sample'};
 const m=await invoke('/availability',q);
 assert(m.offer_set&&m.slots[0].ref);
 const x={...q,date:'null',time:'null',require_offer:true,offer_set:m.offer_set,slot_phrase:'Please could you be eleven a.m. Saturday.',contact:{first_name:'Sam',last_name:'Example',email:'sample@example.com',phone:'null'},spoken_contact:'we can use 2025550101'};
 assert.equal((await invoke('/prepare-service',{...x,offer_set:'expired'})).status,'slot_unavailable');
 assert.equal((await invoke('/prepare-service',{...x,spoken_contact:''})).status,'phone_required');
 const p=await invoke('/prepare-service',x);
 assert.equal(p.resolved_date,date);assert.equal(p.resolved_time,time);assert.equal(p.resolved_phone,'2025550101');
 assert(!p.receipt);
 const b={...q,date:p.resolved_date,time:p.resolved_time,contact:{...x.contact,phone:p.resolved_phone},prepared_session_id:id,confirmed_fingerprint:p.readback_fingerprint,customer_confirmed:true};
 assert(!(await invoke('/book-service',{...b,time:'9:00 AM'})).receipt);
 assert(!(await invoke('/book-service',{...b,customer_confirmed:false})).receipt);
 assert.equal(writes,0);
 const outcome=await invoke('/book-service',b);
 assert(outcome.receipt?.includes(p.review_text));
 assert.equal(writes,1);
});
