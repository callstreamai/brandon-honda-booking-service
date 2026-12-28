import test from 'node:test';
import assert from 'node:assert/strict';
import {createServiceCollection} from '../src/serviceCollection.js';
import {serviceDescription} from '../src/serviceSpeech.js';
import {planServices} from '../src/reynolds.js';
import {menu} from '../regression/lynnwood/menu.mjs';
const base={call_id:'one',reynolds:true,service_collection_contract:1};
function reply(before,words,extraction){
 const collect=createServiceCollection();
 collect({...base,service_concern:before});
 const input={...base,intake_field:'service_additions',last_user_message:words,service_concern:extraction};
 const state={...input,...collect(input)};
 const saved={...input,...collect.restore(input)};
 assert.equal(state.service_concern,saved.service_concern);
 return state;
}
test('additional services preserve earlier work with stale or incremental extraction',()=>{
 for(const extraction of [null,'wipers','oil change and tire rotation','oil change and tire rotation and wipers']){
  const result=reply('oil change and tire rotation','Could you also add wipers?',extraction);
  assert.deepEqual(planServices(result,menu).selected,[menu[0],menu[1],menu[14]]);
 }
});
test('correction, price query and no-more-services responses never append a stale service',()=>{
 assert.deepEqual(serviceDescription(reply('oil change','Just need wipers instead','wipers').service_concern).labels,['Wipers']);
 for(const phrase of ['How much are wipers?','Nothing else.']){
  const result=reply('oil change',phrase,'wipers');
  assert.deepEqual(serviceDescription(result.service_concern).labels,['Oil Change']);
 }
});
test('separate symptoms stay in the local note with one diagnostic operation',()=>{
 const v=reply('Engine overheating and blowing smoke','It grinds when turning right','grinds when turning right');
 const {summary}=serviceDescription(v.service_concern);
 for(const condition of [/grinds/i,/right/i,/smoke/i,/overheat/i])assert.match(summary,condition);
 assert.deepEqual(planServices(v,menu).selected,['DIAGNOSTIC']);
});
test('a hesitant decline completes the list once without losing the original concern',()=>{
 const concern='The vehicle seems to be pulling to one side. So I want to get that looked at.';
 for(const answer of ["Ah, no, that's it.","No, that was it. I said.",'Um, no thanks.','Oh, that’s all.','Well, nope.']){
  for(const extracted of [null,answer,concern]){
   const result=reply(concern,answer,extracted);
   assert.equal(result.service_complete,true);
   assert.equal(result.service_concern,concern);
   assert.equal(serviceDescription(result.service_concern).summary,'vehicle seems to be pulling to one side');
  }
 }
 const changed=reply('oil change','Oh, no, also add wipers.','oil change');
 assert.equal(changed.service_complete,true);
 assert.deepEqual(serviceDescription(changed.service_concern).labels,['Oil Change','Wipers']);
});
