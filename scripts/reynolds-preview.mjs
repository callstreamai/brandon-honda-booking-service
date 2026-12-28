// Run against the real dealer portal, stopping on the review screen.
// Read test data from stdin. Never print credentials, profile details or raw responses.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createReynolds} from '../src/reynolds.js';
import {readFileSync} from 'node:fs';

const input=JSON.parse(readFileSync(0,'utf8'));
const {alternate_date,alternate_time_preference,expect_saved,...fields}=input;
const caller={...fields,call_id:randomUUID(),contact_contract_version:3,scheduling_contract_version:1,service_complete:true};
const driver=createReynolds();
async function step(action,extra={}){
 const start=Date.now();
 const result=await driver.operate(action,{...caller,...extra});
 console.log(JSON.stringify({action,ms:Date.now()-start,status:result.status,slots:result.available_slots?.length,
  reused:result.calendar_reused,stage:result.failure_stage,retry_after:result.retry_after_seconds}));
 assert.equal(result.success,true);
 return result;
}
try{
 const profile=await step('lookup');
 if(typeof expect_saved==='boolean')assert.equal(profile.profile_found,expect_saved);
 await step('prepare');
 let grid=await step('availability');
 assert.ok(grid.available_slots.length);
 if(alternate_date){
  grid=await step('availability',{preferred_date:alternate_date,earliest_requested:false,time_preference:alternate_time_preference});
  assert.equal(grid.calendar_reused,true);
  assert.equal(grid.preferred_date,alternate_date);
  assert.ok(grid.available_slots.length);
 }
 const result=await step('review',{preferred_date:grid.preferred_date,preferred_time:grid.preferred_time});
 assert.equal(result.status,'review_ready');
 assert.equal(result.submitted,false);
 assert.deepEqual(result.verified_services,grid.verified_services);
 assert.equal(result.verified_transport,caller.transport_option);
}finally{await driver.shutdown();}
