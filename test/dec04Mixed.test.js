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
