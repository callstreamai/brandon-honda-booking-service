import test from 'node:test';
import assert from 'node:assert/strict';
import {submitPrepared,rejectionCategory} from '../src/scheduler.js';

test('diagnostics never return raw response text',()=>{
 for(const [body,category] of [['Invalid email sam@example.net','email'],['phone required','phone'],['Slot is no longer available','availability'],['session expired','session'],['Please select a service','services'],['sam@example.net','unclassified']])
   assert.equal(rejectionCategory(body),category);
});

for(const [code,path,verified,status] of [
 [400,'confirm',false,'scheduler_rejected'],
 [400,'complete/get',false,'outcome_unknown'],
 [200,'confirm',false,'outcome_unknown'],
 [200,'confirm',true,'booked']
]) test(code+' '+path+' -> '+status,async()=>{
 let respond,clicks=0,closed=0;
 const closer={close:async()=>{closed++}};
 const button={count:async()=>1,isEnabled:async()=>true,click:async()=>{
   clicks++;
   respond({url:()=> 'https://example.net/api/appt/'+path,request:()=>({method:()=> 'POST'}),status:()=>code,text:async()=>'Invalid email sam@example.net'});
 }};
 const page={locator:()=>({first:()=>button}),on:(_,cb)=>{respond=cb},
   waitForFunction:()=>code===400&&path==='confirm'?new Promise(()=>{}):Promise.resolve(),
   evaluate:async()=>({confirmed:verified,date:true,time:true,transport:true,vehicle:true,services:true,first:true,last:true})};
 const result=await submitPrepared({page,context:closer,browser:closer,chosen:{date:'2026-12-22',time:'9:30 AM'}},{contact:{},prepared_session_id:'sample'});
 assert.equal(clicks,1);
 assert.equal(closed,2);
 assert.equal(result.status,status);
 assert.equal(result.success,verified);
 assert.equal(Boolean(result.appointment_id),verified);
 if(status==='scheduler_rejected')assert.equal(result.reason,'email');
 assert.ok(!JSON.stringify(result).includes('sam@example.net'));
});

