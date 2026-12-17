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
import {recoverEmail,isFiller} from '../src/emailRecovery.js';
import {confirmedEmailState} from '../src/emailConfirmation.js';
import {bookingContact} from '../src/voiceBooking.js';
import {schedulingDecision} from '../src/schedulingResume.js';
const intake={call_id:'alias-1',contact_contract_version:3,upfront_intake:true,customer_account_type:'individual',customer_name:'Test Caller',caller_phone:'2065550132',caller_phone_confirmed:true,vehicle_year:'2022',vehicle_make:'Lincoln',vehicle_model:'Corsair'};
test('PO-459 declines resolve on first reply, avoid speaking or emailing alias and preserve corrections',async()=>{
 for(const utterance of ['None.', 'not applicable','N/A','No email','no thanks','I prefer not to share my email','I don’t have one','Phone only','skip it']){
  const r=await recoverEmail({...intake,utterance},{});
  assert.equal(r.email_helper_status,'accepted',utterance);assert.equal(r.email_question,'');assert.equal(r.email_spoken,'none');assert.ok(isFiller(r.customer_email));
  const i={...intake,...r};assert.equal(schedulingDecision(i,{}).intake_field,'fuel_gas_confirmation');
  assert.equal(bookingContact({...i,confirmation_method:'Both',sms_consent:'true'}).confirmation_method,'Text');
  const quiet=bookingContact({...i,confirmation_method:'None',sms_consent:false});
  assert.equal(quiet.confirmation_method,'Email');assert.ok(isFiller(quiet.customer_email));assert.equal(quiet.sms_consent,false);
  const updated=await recoverEmail({...intake,previous_email:r.customer_email,utterance:'updated@example.com'},{});
  assert.equal(updated.customer_email,'updated@example.com');
  assert.equal(bookingContact({...updated,confirmation_method:'Email'}).confirmation_method,'Email');
 }
 assert.notEqual(confirmedEmailState({...intake,email_declined:true}).customer_email,confirmedEmailState({...intake,call_id:'alias-2',email_declined:true}).customer_email);
 assert.ok(!isFiller((await recoverEmail({...intake,existing_action:'cancel',utterance:'None.'},{})).customer_email));
});
test('Grand Touring uses the Corsair entry only when the full trim is not listed',()=>{
 assert.equal(equivalentModel('Lincoln Corsair Grand Touring',['AVIATOR','CORSAIR']),'CORSAIR');
 assert.equal(equivalentModel('Corsair Grand Touring',['CORSAIR','CORSAIR GRAND TOURING']),'CORSAIR GRAND TOURING');
});
test('an identical unresolved fragment gets one clarification and a later correction still wins',async()=>{
 const b={...intake,call_id:'bad-fragment',utterance:'sam at gma'};
 assert.equal((await recoverEmail(b,{})).email_helper_status,'clarify');
 const second=await recoverEmail(b,{});
 assert.ok(isFiller(second.customer_email));assert.equal(second.email_helper_status,'accepted');
 assert.equal((await recoverEmail({...b,utterance:'sam@example.com'},{})).customer_email,'sam@example.com');
});
test('Ford contact step accepts at most 45 characters, including the alias domain',async()=>{
 const fallback=await recoverEmail({...intake,utterance:'None.'},{});
 assert.ok(fallback.customer_email.length<=45);
 assert.match(fallback.customer_email,/^na[a-f0-9]{16}@noemail\.alphalabs\.cloud$/);
 const exact='a'.repeat(33)+'@example.com';
 assert.equal(exact.length,45);
 assert.equal(bookingContact({...intake,customer_email:exact}).customer_email,exact);
 const long=bookingContact({...intake,customer_email:'b'+exact,confirmation_method:'Both',sms_consent:true});
 assert.equal(long.customer_email,fallback.customer_email);
 assert.equal(long.confirmation_method,'Text');
});
