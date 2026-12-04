import test from 'node:test';import assert from 'node:assert/strict';
import {serviceSpeech,serviceDescription} from '../src/serviceSpeech.js';
import {appointmentNotes,readbackFields} from '../src/schedulerChoices.js';
import {timeSpeech} from '../src/slots.js';
import {bookingSpeech} from '../src/voiceBooking.js';
const symptom='transmission slipping';
test('generic requests to inspect an already stated concern do not become additional work',()=>{
 for(const tail of ['I need to get that checked out.','Can you check that?','Please inspect it.','I want to have it looked at.','Can you take a look at that?','Get that problem diagnosed.','Please get this fixed.']){
  const raw='My transmission slipping. '+tail;
  assert.equal(serviceSpeech(raw),symptom,tail);assert.equal(serviceDescription(raw,[]).unmatched,symptom,tail);
  assert.equal(appointmentNotes({vehicle_year:'2022',vehicle_make:'Ford',vehicle_model:'Bronco',service_concern:raw},{},[]),'2022 Ford Bronco: '+symptom);
 }
});
test('inspection cleanup preserves a real second concern, conditions, negation and corrections',()=>{
 assert.equal(serviceSpeech('My transmission slipping when cold. I need to get that checked out. My brakes are squeaking.'),'transmission slipping when cold and brakes are squeaking');
 assert.match(serviceSpeech('My transmission is not slipping. My brakes are squeaking. Please inspect it.'),/transmission is not slipping/);
 assert.match(serviceSpeech('My transmission slipping. Please inspect my exhaust.'),/exhaust/);
 assert.equal(serviceSpeech('Oil change and tire rotation. Actually skip tire rotation. My transmission slipping. Get that checked out.'),'oil change and transmission slipping');
 assert.match(serviceSpeech('Get that checked out.'),/checked out/);
});
test('spoken time is unambiguous while the canonical scheduler value stays untouched',()=>{
 for(const [input,output] of [['10:00 a.m.','ten in the morning'],['10:30 a.m.','ten thirty in the morning'],['1:05 p.m.','one oh five in the afternoon'],['12:00 p.m.','noon'],['12:00 a.m.','midnight'],['5:45 p.m.','five forty five in the evening']])assert.equal(timeSpeech(input),output);
 const i={scheduling_contract_version:1,preferred_date:'2026-12-04',preferred_time:'10:00 a.m.',service_concern:'My transmission slipping. I need to get that checked out.'};
 assert.equal(readbackFields(i,i.preferred_date).appointment_time_spoken,'ten in the morning');
 assert.match(bookingSpeech(i,'1234567890'),/transmission slipping on December 4th at ten in the morning/);assert.equal(i.preferred_time,'10:00 a.m.');
});
