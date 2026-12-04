import test from 'node:test';import assert from 'node:assert/strict';
import {resolveServices} from '../src/serviceRecovery.js';
import {serviceDescription,serviceSpeech} from '../src/serviceSpeech.js';
import {appointmentConcern} from '../src/schedulerChoices.js';
const menu=['The Works®','Oil Change','Tire Rotation','Wipers','Brakes','Wheel Alignment','CHECK ENGINE LAMP IS ON'];
const resolve=service_concern=>resolveServices({service_matching_version:1,completion_fallbacks:true,service_concern},menu,{},()=>{throw Error('No model needed');},{manualConcern:true});
test('actual Lincoln and business failures retain named service plus unmatched diagnostic work',async()=>{
 for(const [raw,labels,manual,summary] of [
 ["I need an alignment. My navigation screen doesn't turn on. It's just black.",['Wheel Alignment','General Diagnosis'],"navigation screen doesn't turn on; screen stays black","alignment, navigation screen doesn't turn on, and screen stays black"],
 ["I need the works. And my engine's overheating.",['The Works®','General Diagnosis'],'engine overheating','The Works and engine overheating']]){
  const r=await resolve(raw);assert.deepEqual(r.service_labels,labels);assert.equal(r.manual_concern,manual);
  assert.equal(serviceSpeech(raw),summary);assert.equal(appointmentConcern(raw),summary);
 }
});
test('mixed corrections remove cancelled cards, preserve new symptoms and replace old description',async()=>{
 const r=await resolve('Oil change and alignment. Actually remove the alignment and add new wipers. The dashboard rattles only when cold.');
 assert.deepEqual(r.service_labels,['Oil Change','Wipers','General Diagnosis']);assert.equal(r.manual_concern,'dashboard rattles only when cold');
 const revised=await resolve('Oil change and new wipers. The dashboard does not rattle; the navigation screen turns off only after driving.');
 assert.match(revised.manual_concern,/does not rattle/);assert.match(revised.manual_concern,/only after driving/);assert.doesNotMatch(revised.manual_concern,/only when cold/);
});
test('routine work uses cards only while unavailable categories retain the concern',async()=>{
 assert.deepEqual((await resolve('oh ya I need an oil change, rotate my tires, and new wiper blades')).service_labels,['Oil Change','Tire Rotation','Wipers']);
 assert.deepEqual((await resolve('check engine light is on and brakes squeak')).service_labels,['Brakes','CHECK ENGINE LAMP IS ON']);
 assert.deepEqual(serviceDescription('brakes squeak',['Oil Change']).labels,[]);assert.equal(serviceDescription('brakes squeak',['Oil Change']).unmatched,'brakes squeak');
 assert.deepEqual((await resolve('The brakes are fine. Just alignment and a black navigation screen')).service_labels,['Wheel Alignment','General Diagnosis']);
});

test('corrected driving conditions are neutral in speech and persisted comments',()=>{
 const value='oil change, new wiper blades. The dashboard rattles when I hit bumps.';
 assert.equal(serviceSpeech(value),'oil change, new wiper blades, and dashboard rattles over bumps');
 assert.equal(serviceDescription(value,menu).unmatched,'dashboard rattles over bumps');
});

import {createServiceCollection,retainConcernDetails} from '../src/serviceCollection.js';
test('a later shorthand keeps the corrected symptom condition without restoring removed services',()=>{
 const previous='oil change, new wiper blades, dashboard rattles when hitting bumps';
 assert.equal(retainConcernDetails(previous,'alignment and dashboard rattle checked'),'alignment. dashboard rattles when hitting bumps');
 assert.equal(retainConcernDetails(previous,'alignment and dashboard rattles when cold'),'alignment and dashboard rattles when cold');
 assert.equal(retainConcernDetails(previous,'alignment and dashboard does not rattle'),'alignment and dashboard does not rattle');
 assert.equal(retainConcernDetails(previous,'alignment'),'alignment');
 const collect=createServiceCollection();const base={call_id:'retained-condition',service_collection_contract:1};
 collect({...base,service_concern:previous});
 const updated=collect({...base,service_concern:'alignment and dashboard rattle checked'});
 assert.equal(updated.service_concern,'alignment. dashboard rattles when hitting bumps');
 assert.equal(collect.restore({call_id:base.call_id,service_concern:'alignment and dashboard rattle checked'}).service_concern,updated.service_concern);
 assert.deepEqual(collect.restore({...base,service_concern:'alignment and dashboard rattles only when warm'}),{});
});

test('detail retention cannot restore a negated symptom over a positive correction',()=>{assert.equal(retainConcernDetails('dashboard does not rattle when cold','dashboard does rattle'),'dashboard does rattle');});

test('detail retention also covers other symptoms, not just rattles',()=>{assert.equal(retainConcernDetails('oil change and engine overheats only at idle','alignment and engine overheating'),'alignment. engine overheats only at idle');assert.equal(retainConcernDetails('navigation screen stays black after starting','navigation screen black'),'navigation screen stays black after starting');});
