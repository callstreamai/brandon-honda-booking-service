import test from 'node:test';
import assert from 'node:assert/strict';
import {voiceBookingAllowed,allowedTestCaller} from '../src/bookingStore.js';
import {bookVoiceTest} from '../src/voiceBooking.js';
import {equivalentModel} from '../src/schedulerChoices.js';
test('new bookings accept regular numbers; administrative access remains scoped',async()=>{
 for(const caller_phone of ['+12065550164','425-555-0142','(303) 555-0122']){
 const i={caller_phone,call_id:'standalone-call'};
 assert.equal(allowedTestCaller(i,{}),false);
 assert.equal(voiceBookingAllowed(i),true);
 assert.equal((await bookVoiceTest(null,i)).status,'readback_required');
 }
 assert.equal(voiceBookingAllowed({caller_phone:'123',call_id:'x'}),false);
});
test('Navigator Long and Reserve Long map to the offered Navigator, preserving exact matches',()=>{
 for (const model of ['Navigator Long','Navigator L','Navigator Reserve Long','Lincoln Navigator LWB']){
 assert.equal(equivalentModel(model,['AVIATOR','CORSAIR','NAUTILUS','NAVIGATOR']),'NAVIGATOR');
 assert.equal(equivalentModel(model,['AVIATOR','CORSAIR']),null);
 }
 assert.equal(equivalentModel('Navigator L',['NAVIGATOR','NAVIGATOR L']),'NAVIGATOR L');
});
