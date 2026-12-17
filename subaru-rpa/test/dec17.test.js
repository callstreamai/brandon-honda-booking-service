import test from 'node:test';
import assert from 'node:assert/strict';
import {schedulingPolicy,allowedServiceSlot} from '../src/bookingGate.js';
test('72 Florida weekday hours for recalls including mixed work, DST and year change',()=>{
 for(const [now,date,time] of [
 ['2026-12-17T20:05:57Z','2026-12-22','15:06:00'],
 ['2026-12-18T20:00:00Z','2026-12-23','15:00:00'],
 ['2026-12-19T20:00:00Z','2026-12-24','00:00:00'],
 ['2026-12-20T20:00:00Z','2026-12-24','00:00:00'],
 ['2026-12-21T15:00:00Z','2026-12-24','10:00:00'],
 ['2026-12-31T15:00:00Z','2027-01-05','10:00:00'],
 ['2027-03-12T15:00:00Z','2027-03-17','10:00:00'],
 ['2027-11-05T14:00:00Z','2027-11-10','10:00:00']]){
 const policy=schedulingPolicy({services:['Oil and Filter Change','Recall']},new Date(now));
 assert.equal(policy.min_date,date);assert.equal(policy.min_time,time);
 }
});
test('rolling recall cutoff rejects old offers and accepts exact boundary',()=>{
 const slot={date:'2026-12-22',time:'3:00 PM'};
 const now=new Date('2026-12-17T20:00:00Z');
 const x={services:['Recall']},p=schedulingPolicy(x,now);
 assert(!allowedServiceSlot({...slot,date:'2026-12-21'},p));
 assert(!allowedServiceSlot({...slot,time:'2:30 PM'},p));
 assert(allowedServiceSlot(slot,p));
 assert(!allowedServiceSlot(slot,schedulingPolicy(x,new Date(+now+1))));
 assert(allowedServiceSlot({...slot,date:'2026-12-18'},schedulingPolicy({services:['Oil and Filter Change']},now)));
});
test('other makes allow maintenance and block mixed diagnostic work',()=>{
const x={vehicle_make:'Toyota',services:['Oil and Filter Change']};
assert(!schedulingPolicy(x).blocked);assert(schedulingPolicy({...x,services:[...x.services,'Check Engine Light']}).blocked);assert(schedulingPolicy({...x,general_service_notes:'Wipers not moving'}).blocked);assert(!schedulingPolicy({...x,vehicle_make:'Subaru',general_service_notes:'Wipers not moving'}).blocked);
});
