// Run with LYNNWOOD_PRIVATE_ARCHIVE=.. node regression/lynnwood/changes.mjs.
// Local checks only. No external interpreter, notification or reservation writes.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createChangeDraftHandler} from '../../src/changeDraft.js';
import {requestFingerprint,sendChangeRequest} from '../../src/changeRequest.js';
const history=JSON.parse(readFileSync(new URL('./history.json',import.meta.url)));
const examples={
 '9de2bec8':[10,/smoking/i,'2020','Explorer'],
 '4a101e6b':[9,/check engine/i,'2020','Escape'],
 '26693461':[5,/coolant and wipers/i,'2022','Bronco'],
 'c4585f0f':[9,/coolant and wipers/i,'2022','Bronco'],
 'e89bfb56':[11,/coolant and wipers/i,'2020','Bronco'],
 '8c93272f':[9,/coolant and wipers/i,'2022','Bronco']
};
for (const {call,route} of history.filter(x=>['cancel','reschedule'].includes(x.route))) {
 const id=call.slice(0,8),[index,expected,year,model]=examples[id];
 const {turns}=JSON.parse(readFileSync(join(process.env.LYNNWOOD_PRIVATE_ARCHIVE,'reynolds/private-caller-turns',call+'.json')));
 const concern=turns[index];
 assert.ok(expected.test(concern)&&!/@|\d{7}|dot com/i.test(concern));
 const move=route==='reschedule', accepted=[];
 const patch=move?{requested_change:'November 25 at 9 AM',transport_option:'wait'}:{existing_appointment:'November 24 at 1 PM'};
 if(id==='8c93272f')patch.existing_appointment='November 23 at 9:30 AM';
 const h=createChangeDraftHandler({interpret:async()=>patch,send:async data=>{
   const result=await sendChangeRequest(data);
   if(result.request_sent)accepted.push(data);
   return result;
 }});
 const base={authoritative_draft:true,call_id:'local-'+id,existing_action:route,customer_account_type:'individual',customer_name:'Sample Caller',caller_phone:'2065550147',request_notes:'Individual'};
 const i={...base,vehicle_year:year,vehicle_make:'Ford',vehicle_model:model,service_concern:concern,existing_appointment:'November 23 at 10:30 AM',...(move?{requested_change:'November 24 at 1 PM',transport_option:'dropoff'}:{})};
 assert.equal((await h({...base,prepare_only:true})).status,'details_required');
 if(move)assert.equal((await h({...i,prepare_only:true,transport_option:null})).missing_field,'transport_option');
 const before=await h({...i,prepare_only:true});
 assert.equal(before.status,'request_ready');
 const after=await h({...i,prepare_only:true,correction_utterance:'Use the corrected date.'});
 assert.equal(after.status,'request_ready');
 for(const [key,value] of Object.entries(patch))assert.equal(after[key],value);
 assert.match(after.request_summary,move?/25th at 9 AM/:/24th at 1 PM/);
 if(move)assert.match(after.request_summary,/Transportation: wait/);
 assert.notEqual(before.request_fingerprint,after.request_fingerprint);
 assert.equal((await h({...i,request_confirmed:true,confirmed_fingerprint:before.request_fingerprint})).status,'fresh_readback_required');
 assert.equal((await h({...i,request_confirmed:false,confirmed_fingerprint:after.request_fingerprint})).status,'confirmation_required');
 assert.equal(accepted.length,0);
 await h({...i,request_confirmed:true,confirmed_fingerprint:after.request_fingerprint});
 assert.equal(accepted.length,1);
 assert.equal(requestFingerprint(accepted[0]),after.request_fingerprint);
 for(const key of ['customer_name','caller_phone','vehicle_year','vehicle_model','service_concern','request_notes'])assert.equal(accepted[0][key],i[key]);
 console.log(id,route,'corrected_draft_pass');
}
