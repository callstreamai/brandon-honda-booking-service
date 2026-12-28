// Read the original caller turns locally only. Do not log transcripts, contact fields, or credentials.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {cases} from './flows.mjs';
import {menu} from './menu.mjs';
import {planServices} from '../../src/reynolds.js';
import {serviceDescription} from '../../src/serviceSpeech.js';
import {isFiller,recoverEmail} from '../../src/emailRecovery.js';
import {completionDefaults} from '../../src/responseValues.js';
import {appointmentPreferences} from '../../src/appointmentPreferences.js';
import {policyDecision} from '../../src/policy.js';
import {schedulingDecision} from '../../src/schedulingResume.js';
const root=process.env.LYNNWOOD_PRIVATE_ARCHIVE;
const read=name=>JSON.parse(readFileSync(join(root,name)));
const records=JSON.parse(readFileSync(new URL('./history.json',import.meta.url)));
const old=read('nov19-full-historical-replays-v14.json').scope;
const agent=JSON.parse(readFileSync(process.env.LYNNWOOD_AGENT_EXPORT)).snapshot;
const graph=agent.behavior.nodes.find(n=>n.data?.flow?.nodes).data.flow;
const node=id=>graph.nodes.find(n=>n.id===id);
const map={
 unknown_advisor:['transfer_advisor'],advisor_directory:['transfer_advisor'],advisor_clarification:['transfer_advisor'],
 transfer_interruption:['g_human'],sales_body_shop:['dial_minor_body','dial_major_body','dial_sales'],
 walk_in_mobile:['g_policies','dial_mobile'],hours:['g_policies'],prices:['g_policies'],clock:['g_policies'],
 walk_in:['g_policies'],warranty_question:['dial_towing','dial_ford_roadside'],
 cancel:['cancel_offer_reschedule','prepare_change_request','change_request_readback'],
 reschedule:['prepare_change_request','change_request_readback']
};
const totals={};
for(const record of records){
 const {call,source,route}=record,id=call.slice(0,8);
 const raw=source==='test-line'?read('reynolds/private-caller-turns/'+call+'.json'):source==='dec17'?read('dec17/'+id+'.json'):old.find(x=>x.id===call);
 const turns=raw.turns??raw.user??raw.transcripts.filter(x=>x.user==='user').map(x=>x.text);
 const issues=[];
 if(turns.length!==record.turns)issues.push('turn-count');
 const base={call_id:id,contact_contract_version:3,scheduling_contract_version:1,completion_fallbacks:true,reynolds:true,customer_account_type:'individual'};
 let fuel=0,travel=0,dates=0;
 for(const last_user_message of turns){
  if(/Block interruptions enabled|backchannel suppressed/i.test(last_user_message))continue;
  const i={...base,last_user_message};
  const answer=completionDefaults(i);
  if(answer.transport_option)travel++;
  if(/\b(gas|gasoline|hybrid|diesel|electric)\b/i.test(last_user_message)&&completionDefaults({...i,intake_field:'fuel_gas_confirmation'}).vehicle_type)fuel++;
  if(appointmentPreferences(i,new Date('2026-12-02T20:00:00Z')).preferred_date)dates++;
 }
 if(record.declineTurn!=null){
  const email=await recoverEmail({...base,upfront_intake:true,utterance:turns[record.declineTurn]},{});
  if(!isFiller(email.customer_email))issues.push('decline');
 }
 if(record.workTurns){
  const work=record.workTurns.map(k=>turns[k]).join(' ');
  if(/@|\d{7}|dot com/i.test(work))throw Error('Unexpected private detail in service excerpt');
  const fixture=cases.find(c=>c[0]===id);
  const expected=serviceDescription(fixture[3]);
  const actual=serviceDescription(work);
  for(const name of expected.labels)if(!actual.labels.includes(name))issues.push('missing-'+name);
  const planned=planServices({...base,vehicle_type:fixture[6],service_concern:work},menu);
  const plan=planServices({...base,vehicle_type:fixture[6],service_concern:fixture[3]},menu);
  if(planned.status!==plan.status||JSON.stringify(planned.selected)!==JSON.stringify(plan.selected))issues.push('service-selection');
  if(/that checked out|i need|oh ya|i'll get/i.test(actual.summary))issues.push('verbatim');
 }
 if(route==='scratch'&&policyDecision({...base,service_concern:turns[8]}).target!=='same_day')issues.push('scratch-policy');
 if(route==='state_inspection'&&policyDecision({...base,service_concern:turns[0]}).action!=='decline')issues.push('inspection-policy');
 if(route==='intake'&&schedulingDecision(base,policyDecision(base)).intake_field!=='customer_name')issues.push('intake');
 const targets=route.startsWith('dial_')?[route]:map[route]||[];
 for(const target of targets){
  if(!node(target)||!node(target).data.settings?.global?.label&&!graph.edges.some(e=>e.target===target)&&!graph.nodes.some(n=>n.data?.responsePathways?.some(x=>x.targetNodeId===target)))issues.push('missing-'+target);
  if(target.startsWith('dial_')&&!node(target)?.data?.transferNumber)issues.push('missing-number');
 }
 const tier=issues.length?'failed':!record.turns?'no_speech':record.workTurns?'service_excerpt':record.declineTurn!=null?'email_excerpt':targets.length?'graph_only':route==='scratch'||route==='state_inspection'?'policy_excerpt':'inventory';
 totals[tier]=(totals[tier]||0)+1;
 console.log(JSON.stringify({id,tier,issues,fuel,travel,dates}));
 if(issues.length)process.exitCode=1;
}
console.error(totals);
