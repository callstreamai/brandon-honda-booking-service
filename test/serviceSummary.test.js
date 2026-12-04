import test from 'node:test';import assert from 'node:assert/strict';import {createServiceSummaries} from '../src/serviceSummary.js';
const env={OPENAI_API_KEY:'test-secret',OPENAI_MODEL:'test-model'};
const response=summary=>({ok:true,json:async()=>({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({summary})}]}]})});
test('one LLM summary is reused for time questions; a genuine concern correction invalidates it',async()=>{
 const calls=[];const s=createServiceSummaries({env,fetcher:async(url,opts)=>{calls.push(JSON.parse(opts.body));return response(calls.length===1?'transmission slipping':'brakes squeaking when cold');}});
 const i={call_id:'summary-test',service_concern:'My transmission slipping. I need to get that checked out.',customer_name:'PRIVATE NAME',caller_phone:'PRIVATE PHONE'};
 await Promise.all([s.prepare(i),s.prepare(i)]);assert.equal(calls.length,1);assert.equal(s.value(i),'transmission slipping');assert.equal(s.source(i),'openai');
 await s.prepare({...i,preferred_date:'2026-12-14',preferred_time:'10:00 a.m.'});assert.equal(calls.length,1);assert.doesNotMatch(JSON.stringify(calls),/PRIVATE/);
 const corrected={...i,service_concern:'Actually not the transmission. My brakes squeak only when cold.'};await s.prepare(corrected);assert.equal(calls.length,2);assert.equal(s.value(corrected),'brakes squeaking when cold');assert.equal(corrected.service_concern,'Actually not the transmission. My brakes squeak only when cold.');
});
test('model failure or invalid output falls back without blocking or retrying the same concern',async()=>{
 let calls=0;const s=createServiceSummaries({env,fetcher:async()=>{calls++;throw Error('unavailable');}}),i={call_id:'fallback',service_concern:'My transmission slipping. I need to get that checked out.'};
 await s.prepare(i);await s.prepare(i);assert.equal(calls,1);assert.equal(s.value(i),'transmission slipping');assert.equal(s.source(i),'local_fallback');
});
