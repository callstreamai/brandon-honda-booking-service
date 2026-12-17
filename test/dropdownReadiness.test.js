import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseReady} from '../src/fordDriver.js';

// Use the same form across preparation and availability. Ford can render
// the select before it has even a placeholder, then fill it asynchronously.
function makeControl(...reads){
 const selected=[], waits=[];
 const options={
  filter:({hasText})=>({first:()=>({waitFor:async({timeout})=>{
   waits.push(timeout);
   if(!reads[0].some(x=>hasText.test(x)))throw Object.assign(Error(),{name:'TimeoutError'});
  }})}),
  allTextContents:async()=>reads.shift()
 };
 return {selected,waits,locator:name=>{assert.equal(name,'option:enabled');return options;},
  selectOption:async({label})=>selected.push(label)};
}
test('populated Ford make has no added wait',async()=>{
 const control=makeControl(['Ford','Lincoln']);
 assert.equal(await chooseReady(control,'Ford',true),null);
 assert.deepEqual(control.selected,['Ford']);assert.deepEqual(control.waits,[]);
});
test('late Ford option is selected once without another page',async()=>{
 const control=makeControl([],['FORD','Lincoln']);
 assert.equal(await chooseReady(control,'Ford',true),null);
 assert.deepEqual(control.selected,['FORD']);assert.deepEqual(control.waits,[2500]);
});
test('empty preparation can resume on the same control when availability starts',async()=>{
 const control=makeControl([],['Select Make'],[],['Ford']);
 assert.equal((await chooseReady(control,'Ford',true)).empty,true);
 assert.equal(await chooseReady(control,'Ford',false),null);
 assert.deepEqual(control.selected,['Ford']);assert.deepEqual(control.waits,[2500,4000]);
});
test('missing, blank or ambiguous make never selects an unrelated vehicle',async()=>{
 for(const list of [[],['Lincoln'],['Ford','FORD']]){
  const control=makeControl(list,list);
  const result=await chooseReady(control,'Ford',false);
  assert.equal(result.empty,list.length===0);
  assert.deepEqual(control.selected,[]);assert.deepEqual(control.waits,[4000]);
 }
});

for(const [label,wanted] of [['Year','2020'],['Model','Explorer'],['Vehicle Type','Gas'],['Calendar year','2027'],['Calendar month','January']]){
 test(label+' waits for the dependent value before accepting a fallback',async()=>{
  const control=makeControl(['Select '+label],[wanted]);
  assert.equal(await chooseReady(control,wanted),null);
  assert.deepEqual(control.selected,[wanted]);assert.deepEqual(control.waits,[4000]);
 });
}
