import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeVehicle,searchStatus,spokenVisit,voiceOutcome,bookingFingerprint,assessBookingRequest} from '../src/bookingGate.js';
import {matchVehicleModel,runAvailability} from '../src/scheduler.js';
const x={vehicle_year:'2025',vehicle_make:'Subaru',vehicle_model:'Forester',services:['Oil and Filter Change','Recall'],transport:'Wait at Dealership',date:'2026-12-26',time:'8:00 AM',customer_confirmed:true,prepared_session_id:'sample',contact:{first_name:'Sam',last_name:'Example',phone:'2025550147',email:'sample@example.net'}};
const result={success:true,status:'booked',appointment_id:'rpa-submission:sample',appointment:{date:x.date,time:x.time,transport:x.transport,vehicle:'2025 Subaru Forester'}};
test('Forester mixed work readback and receipt agree',()=>{
 const review=spokenVisit(x);assert.match(review,/oil and filter change and recall service/);
 const r=voiceOutcome(result,x);assert.equal(r.voice_status,'verified');assert.equal(r.receipt,'You’re booked for '+review+'. Is there anything else I can help you with?');
});
for(const [label,patch,request] of [
 ['no booking',{success:false}],['not submitted',{status:'not_submitted'}],['preview',{status:'ready_not_submitted'}],['unknown',{status:'outcome_unknown'}],['400',{status:'scheduler_rejected'}],['missing ID',{appointment_id:null}],['other appointment',{appointment_id:'rpa-submission:stale'}],['no prepared visit',{}, {prepared_session_id:null}],['no consent',{}, {customer_confirmed:false}],['other date',{}, {date:'2026-12-27'}],['other time',{}, {time:'9:30 AM'}],['other transportation',{}, {transport:'Drop Off Vehicle'}],['other model',{}, {vehicle_model:'Outback'}],['empty confirmation',{appointment:{}}]
])test('block confirmation for '+label,()=>{
 const r=voiceOutcome({...result,...patch},{...x,...request});
 assert.equal(r.voice_status,'blocked');assert(!r.receipt&&!r.appointment_id&&!r.success);
});
test('no lookup or booking for missing or invented preparation',async()=>{
 for(const prepared_session_id of [undefined,'fake']){
 const r=await runAvailability({...x,prepared_session_id,submit:true},'offline');
 assert.equal(r.status,'not_submitted');
 }
});
test('changes after review require fresh consent and preparation',()=>{
 const q={...x,confirmed_fingerprint:bookingFingerprint(x,'fixture')};
 assert(assessBookingRequest(q,'fixture').valid);
 for(const change of [{services:['Oil and Filter Change']},{transport:'Drop Off Vehicle'},{date:'2026-12-27'},{time:'9:00 AM'},{customer_confirmed:false},{contact:{...x.contact,email:'other@example.net'}}])
 assert(!assessBookingRequest({...q,...change},'fixture').valid);
});
test('Crosstrek alias without changing make or powertrain',()=>{
 const y={...x,vehicle_year:'2014',vehicle_model:'Crosstrek'};
 assert.equal(matchVehicleModel(y,['XV Crosstrek Hybrid','XV Crosstrek']),'XV Crosstrek');
 assert.equal(matchVehicleModel(y,['XV Crosstrek Hybrid']),null);
 assert.equal(matchVehicleModel({...y,vehicle_model:'Crosstrek Hybrid'},['XV Crosstrek']),null);
 assert.equal(matchVehicleModel({...y,vehicle_make:'Toyota'},['XV Crosstrek']),null);
 assert.equal(matchVehicleModel({...y,vehicle_model:'XV Crosstrek'},['Crosstrek']),'Crosstrek');
});
test('Forster transcribed into make and no model',()=>{
 const y=normalizeVehicle({...x,vehicle_make:'Forster',vehicle_model:null});
 assert.equal(y.vehicle_make,'Subaru');assert.equal(y.vehicle_model,'Forester');
 assert.equal(normalizeVehicle({...x,vehicle_make:'Honda'}).vehicle_make,'Honda');
});
test('missing transportation or uncertain model requires clarification',()=>{
 assert.equal(searchStatus({...x,transport:null}),'transport_required');
 assert.equal(searchStatus({...x,vehicle_model:'null'}),'vehicle_required');
 assert.equal(searchStatus(x),undefined);
});

import {generalServiceNote} from '../src/scheduler.js';
test('scheduled maintenance produces a general work item even with empty extraction',()=>{
 for(const note of ['Scheduled maintenance','Regular, periodic maintenance.','routine maintenance','Maintenance']){
 const input={vehicle_make:'Subaru',services:[],service_notes:note,general_service_notes:''};
 assert.equal(generalServiceNote(input),note);
 assert.equal(generalServiceNote({...input,services:['Oil and Filter Change']}),'');
 }
});

