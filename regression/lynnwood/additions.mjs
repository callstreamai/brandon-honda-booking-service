// Compare full-list and last-turn-only extractions on the same recorded wording.
// Never send archive data off the machine. Assert independent expected content.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServiceCollection} from '../../src/serviceCollection.js';
import {serviceSummaryFor} from '../../src/serviceSummary.js';
import {planServices} from '../../src/reynolds.js';
import {menu} from './menu.mjs';
const history=JSON.parse(readFileSync(new URL('./history.json',import.meta.url)));
const trio=['**LUBE,OIL & FILTER','**TIRE ROTATION','REPLACE WIPER BLADES'];
for (const [id,start,next,expected,details=[]] of [
 ['0a9ef570',12,13,['DIAGNOSTIC'],[/overheat/i,/smoke/i,/grinding/i,/right/i]],
 ['5a9d7251',8,9,trio],
 ['6df2b39f',10,11,trio],
 ['80e4b4f9',14,15,trio],
 ['80e4b4f9',15,17,trio]
]){
 const {call}=history.find(x=>x.call.startsWith(id));
 const {turns}=JSON.parse(readFileSync(join(process.env.LYNNWOOD_PRIVATE_ARCHIVE,'reynolds/private-caller-turns',call+'.json')));
 for(const kind of ['merged','delta']){
  const collect=createServiceCollection();
  const initial={reynolds:true,call_id:id,service_collection_contract:1,intake_field:'service_need',service_concern:turns[start],last_user_message:turns[start]};
  collect(initial);
  const request={...initial,intake_field:'service_additions',last_user_message:turns[next],service_concern:kind==='merged'?turns[start]+' '+turns[next]:turns[next]};
  Object.assign(request,collect(request));
  const plan=planServices(request,menu);
  const summary=serviceSummaryFor(request);
  const codes=plan.selected||[];
  const allCodes=codes.length===expected.length&&expected.every(code=>codes.includes(code));
  const allSymptoms=details.every(p=>p.test(summary));
  console.log(JSON.stringify({id,start,next,kind,allCodes,allSymptoms,codes}));
  if(!allCodes||!allSymptoms)process.exitCode=1;
 }
}
