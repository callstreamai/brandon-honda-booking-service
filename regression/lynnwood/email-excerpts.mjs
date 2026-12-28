// Local, redacted transport test only. Does not assume that a syntactically
// valid address is what the caller meant, and never forwards it to a portal.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {recoverEmail,isFiller,validEmail} from '../../src/emailRecovery.js';
const history=JSON.parse(readFileSync(new URL('./history.json',import.meta.url)));
for(const {call,route,source,declineTurn} of history){
 if(source!=='test-line'||!['email_refused','schedule','intake'].includes(route))continue;
 const {turns}=JSON.parse(readFileSync(join(process.env.LYNNWOOD_PRIVATE_ARCHIVE,'reynolds/private-caller-turns',call+'.json')));
 const samples=turns.flatMap((t,n)=>n>=4&&/(?:@|dot com|[.]com|g ?mail|yahoo|hot ?mail)/i.test(t)&&!/^.*(?:block interruptions enabled|backchannel suppressed)/i.test(t)&&!/^.{0,3}\.com\.?$/i.test(t.trim())&&/[@ ]/.test(t.trim())?[n]:[]);
 const id=call.slice(0,8);
 // The first spelling here ends in individually spoken letters, before "dot com".
 const first=id==='250cf1ce'?8:samples[0]??declineTurn;
 if(first==null)continue;
 let response,count=0;
 for(let k=first;k<Math.min(turns.length,first+2);k++){
  const utterance=turns[k].split('<')[0].trim();
  if(!utterance||/block interruptions enabled|backchannel suppressed/i.test(utterance))break;
  count++;
  response=await recoverEmail({contact_contract_version:3,upfront_intake:true,completion_fallbacks:true,call_id:id,utterance},{},()=>{throw Error('Network disabled')});
  if(response.email_helper_status!=='clarify')break;
 }
 const status=!response?'skipped':response.email_helper_status!=='accepted'?'incomplete':isFiller(response.customer_email)?'placeholder':validEmail(response.customer_email)?'valid_format':'malformed';
 let refusal;
 if(declineTurn!=null){
  const r=await recoverEmail({contact_contract_version:3,upfront_intake:true,completion_fallbacks:true,call_id:id+'-refusal',utterance:turns[declineTurn]},{});
  refusal=r.email_helper_status==='accepted'&&isFiller(r.customer_email);
 }
 console.log(JSON.stringify({id,first,count,status,refusal}));
 if(!['valid_format','placeholder'].includes(status)||refusal===false||count>2)process.exitCode=1;
}
