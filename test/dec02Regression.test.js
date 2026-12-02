import test from 'node:test';
import assert from 'node:assert/strict';
import {appointmentPreferences,matchingSlots,calendarFingerprint} from '../src/appointmentPreferences.js';
import {serviceSpeech} from '../src/serviceSpeech.js';
import {bookingSpeech} from '../src/voiceBooking.js';
const now=new Date('2026-12-02T18:15:00Z');
const base={scheduling_contract_version:1,preferred_date:'2026-12-02',preferred_time:'12:30 p.m.',vehicle_make:'Ford',vehicle_year:'2021',vehicle_model:'Bronco',transport_option:'wait',service_concern:'oil change, tire rotation and wipers'};
test('actual Monday afternoon correction is retained through a date-only clarification',()=>{
 const changed={...base,...appointmentPreferences({...base,last_user_message:'No, I was looking for something on Monday, in the afternoon.'},now)};
 assert.equal(changed.preferred_date,'2026-12-07');assert.equal(changed.time_preference,'afternoon');assert.equal(changed.preferred_time,null);
 const clarified={...changed,...appointmentPreferences({...changed,last_user_message:'No, I needed Monday, December seventh.'},now)};
 assert.equal(clarified.preferred_date,'2026-12-07');assert.equal(clarified.time_preference,'afternoon');
 assert.deepEqual(matchingSlots(['8:00 a.m.','11:30 a.m.','12:00 p.m.','1:00 p.m.'],clarified),['12:00 p.m.','1:00 p.m.']);
});
test('time changes and released constraints never offer a nonmatching slot',()=>{
 const afternoon={...base,time_preference:'afternoon'};
 for(const [reply,date,pref]of [['Tuesday morning','2026-12-08','morning'],['Tomorrow after 2 p.m.','2026-12-03','after 2:00 p.m.'],['December 9 at 10:30 a.m.','2026-12-09','at 10:30 a.m.']]){
  const x={...afternoon,...appointmentPreferences({...afternoon,last_user_message:reply},now)};assert.equal(x.preferred_date,date);assert.equal(x.time_preference,pref);
 }
 assert.deepEqual(matchingSlots(['8:00 a.m.'],afternoon),[]);
 const any={...afternoon,...appointmentPreferences({...afternoon,last_user_message:'Any time is fine.'},now)};assert.equal(any.time_preference,null);
 const earliest=appointmentPreferences({...afternoon,last_user_message:'Actually, just the first available.'},now);assert.equal(earliest.preferred_date,null);assert.equal(earliest.earliest_requested,true);assert.equal(earliest.time_preference,null);
 assert.deepEqual(appointmentPreferences({...afternoon,last_user_message:'Yes, that works.'},now),{});
});
test('calendar reuse ignores output label and irrelevant flags, but detects real changes',()=>{
 const original={...base,service_labels:'Oil Change, Tire Rotation, Wipers',pickup_address_confirmed:null};
 assert.equal(calendarFingerprint(original),calendarFingerprint({...original,service_labels:'General Diagnosis',pickup_address_confirmed:false,preferred_date:'2026-12-07',time_preference:'afternoon'}));
 for(const change of [{vehicle_model:'Explorer'},{service_concern:'check engine light'},{transport_option:'dropoff'},{vehicle_mileage:'20000'}])assert.notEqual(calendarFingerprint(original),calendarFingerprint({...original,...change}));
});
test('natural summary preserves all work and original notes without inventing diagnosis',()=>{
 const raw="I need an oil change, and a tire rotation. Uh yeah, I'll get some new wiper blades as well.";
 assert.equal(serviceSpeech(raw),'oil change, tire rotation, and new wiper blades');
 assert.equal(serviceSpeech('check engine light is on and brakes are squeaking'),'check engine light is on and brakes are squeaking');
 const i={...base,service_concern:raw};assert.equal(i.service_concern,raw);
 const speech=bookingSpeech(i,'1234567890');assert.match(speech,/oil change, tire rotation, and new wiper blades/);assert.doesNotMatch(speech,/Uh yeah|I need|Pacific/);
});
