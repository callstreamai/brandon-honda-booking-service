import test from 'node:test';
import assert from 'node:assert/strict';
import {selectOffer,resolveDay,correctedVehicle,evidenceMatches} from '../src/selection.js';
import {mapWork} from '../src/resolution.js';
import {inspectConfirmation} from '../src/bookingGate.js';
const today='2026-12-28';
const rows=['8:00 AM','11:00 AM','12:30 PM','1:30 PM'].map((time,i)=>({date:'2027-01-07',time,ref:'slot-'+i}));
for(const [date_words,from_date,want] of [
 ['About Thursday, January seven.','','2027-01-07'],
 ['Tuesday, January fifth.','2026-01-05','2027-01-05'],
 ['Thursday, January 7th','2026-01-07','2027-01-07'],
 ['January 4, 2026','',null],['Tomorrow.','','2026-12-29'],['Saturday.','','2027-01-02'],
 ['January twenty-first','','2027-01-21'],['','2027-02-31',null]
])test('Eastern date '+date_words,()=>assert.equal(resolveDay({date_words,from_date},today),want));
test('no invented alternatives or unfetched date',()=>{
 assert.equal(selectOffer(rows,{focus_date:'2027-01-05'},today),null);
 assert.equal(selectOffer(rows,{desired_time:'2:00 PM'},today),null);
 assert.equal(selectOffer(rows,{preference:'afternoon'},today).offered_time,'12:30 PM');
 const first=selectOffer(rows,{},today);
 assert.equal(first.offered_time,'8:00 AM');
 const later=selectOffer(rows,{previous_time:first.offered_time,previous_date:first.offered_date,preference:'later'},today);
 assert.equal(later.offered_time,'11:00 AM');
 assert(!later.offer_text.includes('8 AM'));
});
test('confirmed model overrides earlier transcript only for the intended make',()=>{
 for(const vehicle_make of ['Subaru','Honda']){
 const x={vehicle_make,vehicle_model:'Albek',confirmed_model:'Outback'};
 assert.equal(correctedVehicle(x).vehicle_model,vehicle_make==='Subaru'?'Outback':'Albek');
 }
});
test('first-name exception requires positive matching page plus both scheduler responses',()=>{
 const checks={confirmed:true,date:true,time:true,transport:true,vehicle:true,services:true,first:false,last:true};
 const res={confirm:200,complete:200},expected={last:'Example',services:['Oil and Filter Change']};
 assert(evidenceMatches(checks,res,expected));
 for(const k of Object.keys(checks).filter(k=>k!=='first'))assert(!evidenceMatches({...checks,[k]:false},res,expected));
 for(const r of [{},{confirm:200},{...res,failed:true},{...res,confirm:400},{...res,complete:500}])assert(!evidenceMatches(checks,r,expected));
 assert(!evidenceMatches(checks,res,{...expected,services:[]}));
});
test('similar surname or matching advisor is insufficient',()=>{
 const checks=inspectConfirmation({text:'Customer Name Sam Examples Phone Number 555 Advisor Example',expected:{last:'Example',services:[]},report:true});
 assert.equal(checks.last,false);
});
test('upsell preserves the primary work',()=>{
 const q={services:['Wiper Replacement']};
 assert(mapWork({...q,service_notes:'Routine maintenance. Oil change and stuff like that.'}).services.includes('Oil and Filter Change'));
 assert.equal(mapWork({...q,service_notes:'Radio installation. Customer requests shuttle.'}).general_service_notes,'Radio installation');
 assert(!mapWork({...q,service_notes:'No oil change.'}).services.includes('Oil and Filter Change'));
});
test('full confirmed vehicle overrides stale model',()=>assert.equal(correctedVehicle({vehicle_make:'Subaru',vehicle_model:'unrecognized',confirmed_model:'2025 Subaru Outback'}).vehicle_model,'Outback'));
import {applyChange} from '../src/selection.js';
test('remove declined extra without removing original work',()=>{
 const x={services:['Wiper Replacement','Miscellaneous'],service_notes:'Radio. Wiper Replacement',review_change:'remove_wipers'};
 const changed=applyChange(x);
 assert.deepEqual(changed.services,['Miscellaneous']);assert.equal(changed.service_notes,'Radio');
 assert.deepEqual(applyChange(changed),changed);
});
