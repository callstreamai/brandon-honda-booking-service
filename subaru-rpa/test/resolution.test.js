import test from 'node:test';
import assert from 'node:assert/strict';
import {matchVehicleModel} from '../src/scheduler.js';
import {contactFromSpeech,mapWork,OfferedSlots,recover} from '../src/resolution.js';
import {schedulingPolicy} from '../src/bookingGate.js';

for(const [make,model,expected] of [
 ['Honda','HRB','HR-V'],['Honda','HRV','HR-V'],['Honda','CRV EX-L','CR-V'],
 ['Ford','F150 XLT','F-150'],['Ford','F250',null],['Subaru','Forrester','Forester'],
 ['Subaru','Crosstrek Premium','Crosstrek'],['Subaru','Crosstrek Hybrid',null]
]) test('model '+model,()=>{
 assert.equal(matchVehicleModel({vehicle_make:make,vehicle_model:model,vehicle_year:'2020'},['HR-V','CR-V','F-150','Forester','Crosstrek']),expected);
});

for(const [services,service_notes,expected,other] of [
 [['Oil change','tire rotation'],'oil change and tire rotation',['Oil and Filter Change','*Rotate Tires'],''],
 [['Oil change','Rotate And Balance'],'oil change, balance and new tires',['Oil and Filter Change','Rotate And Balance'],'New tires'],
 [[], 'new tires',[],'new tires'],
 [['Wipers not moving'],'Wipers not moving',[],'Wipers not moving'],
 [['oil service','Rattle'],'oil service and rattle',['Oil and Filter Change'],'Rattle'],
 [[], 'Oil change and tire rotation',['Oil and Filter Change','*Rotate Tires'],''],
 [['Other'],'4000 mile checkup',[],'4000 mile checkup'],
 [['null'],'null',[],''],
 [['CEL'],'check engine light',['Check Engine Light'],''],
 [['air conditioning check'],'AC',['A/C Concern'],'']
])test('work '+service_notes,()=>{
 const r=mapWork({services,service_notes});
 assert.deepEqual(r.services,expected);
 assert.equal(r.general_service_notes,other);
});
test('unmatched work respects dealership eligibility',()=>{
 for(const [vehicle_make,service_notes,blocked] of [['Honda','new tires',false],['Honda','engine diagnosis',true],['Subaru','glass work',true],['Subaru','rattle',false]]){
 const x=mapWork({vehicle_make,services:[],service_notes});
 assert.equal(Boolean(schedulingPolicy(x).blocked),blocked);
 }
});
test('Saturday request, conflict, expired and cross-call choices',()=>{
 const db=new OfferedSlots();
 const rows=['11:00 AM','12:00 PM'].map(time=>({date:'2026-12-26',weekday:'Saturday',time}));
 const {slots,offer_set}=db.record('a',rows,0);
 const x={call_id:'a',offer_set,date:'null',time:'null',slot_phrase:'Please could you be eleven a.m. Saturday.'};
 assert.equal(db.resolve(x,1),slots[0]);
 assert.equal(db.resolve({...x,slot_ref:slots[1].ref},1),null);
 assert.equal(db.resolve({...x,call_id:'b'},1),null);
 assert.equal(db.resolve({...x,slot_phrase:'after 11 am'},1),null);
 assert.equal(db.resolve(x,900001),null);
 db.record('a',rows,2);
 assert.equal(db.resolve(x,3),null);
});
test('single explicit callback only',()=>{
 assert.equal(contactFromSpeech('we can use two zero two five five five zero one zero one'),'2025550101');
 for(const s of ['VIN 2025550101','2025550101 or 2025550102','5550101'])assert.equal(contactFromSpeech(s),null);
});
test('one retry for transient reads, never retry submission',async()=>{
 for(const submit of [true,false]){
 let count=0;
 await assert.rejects(recover(async x=>{count++;if(count>1)assert(x.fresh);throw Error('scheduler_stage_calendar')},{submit}));
 assert.equal(count,submit?1:2);
 }
});
test('window motion diagnosis plus rotation is distinct from glass work',()=>{
 const blocked=service_notes=>schedulingPolicy({vehicle_make:'Subaru',services:['*Rotate Tires'],service_notes}).blocked;
 assert(!blocked('Passenger side window does not go up or down. Tire rotation.'));
 assert(blocked('cracked passenger side window does not go up or down'));
 assert(blocked('replace side window'));
 assert(blocked('window motor and windshield'));
});
