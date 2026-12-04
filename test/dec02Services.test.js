import test from 'node:test';import assert from 'node:assert/strict';
import {resolveServices} from '../src/serviceRecovery.js';
import {selectNamedServices} from '../src/serviceMatch.js';
import {recoverEmail} from '../src/emailRecovery.js';
import {serviceSpeech} from '../src/serviceSpeech.js';
import {appointmentPreferences} from '../src/appointmentPreferences.js';
const menu=['The Works®','Oil Change','Tire Rotation','Wipers','Brakes','CHECK ENGINE LAMP IS ON'];
const resolve=service_concern=>resolveServices({service_matching_version:1,completion_fallbacks:true,service_concern},menu,{},()=>{throw Error('ordinary match must not call model');},{manualConcern:true});
test('natural multi-service requests select actual cards before manual fallback',async()=>{
 for(const concern of ['oil change, tire rotation, and new wiper blades',"I need an oil change. Yeah, I'll do a tire rotation, and I'll get some new wipers as well.",'Please change my oil and rotate my tires, also replace the windshield wiper blades','oil change and tire rotation and wiperblades']){
  const r=await resolve(concern);assert.deepEqual(r.service_labels,['Oil Change','Tire Rotation','Wipers']);assert.equal(r.service_recovery_action,'local');
 }
});
test('partial matches retain actual cards and add manual intake for unmatched concerns',async()=>{
 assert.deepEqual((await resolve('Oil change and a rattling dashboard')).service_labels,['Oil Change','General Diagnosis']);
 assert.deepEqual((await resolve('My dashboard rattles')).service_labels,['General Diagnosis']);
 assert.deepEqual((await resolve('The check engine light is on')).service_labels,['CHECK ENGINE LAMP IS ON']);
 assert.deepEqual(selectNamedServices('oil leak',menu),[]);
 assert.deepEqual(selectNamedServices('brakes squeak',['Oil Change']),[]);
});
test('corrections replace service choices rather than retaining removed work',async()=>{
 assert.deepEqual((await resolve('No oil change, just new wiper blades')).service_labels,['Wipers']);
 assert.deepEqual((await resolve('oil change and tire rotation. Actually remove the tire rotation and add new wipers')).service_labels,['Oil Change','Wipers']);
 assert.deepEqual((await resolve('The Works and wipers')).service_labels,['The Works®','Wipers']);
});
test('first natural email and explicit corrections are saved without verification',async()=>{
 const b={call_id:'dec02-email-regression',contact_contract_version:3,upfront_intake:true,completion_fallbacks:true};
 let r=await recoverEmail({...b,last_user_message:"It's going to be bilma nine two at gmail dot com."},{});assert.equal(r.customer_email,'bilma92@gmail.com');assert.equal(r.email_helper_status,'accepted');assert.equal(r.email_model_used,false);
 r=await recoverEmail({...b,previous_email:r.customer_email,last_user_message:'No, use vince at callstreamai dot com.'},{});assert.equal(r.customer_email,'vince@callstreamai.com');assert.equal(r.email_helper_status,'accepted');
});
test('actual call speech and rejected today preserve clean wording and Monday preference',()=>{
 assert.equal(serviceSpeech("I need an oil change. Yeah, I'll do a tire rotation, and I'll get some new wipers as well."),'oil change, tire rotation, and new wiper blades');
 assert.equal(serviceSpeech('Oil change and tire rotation and new wipers. Actually skip the tire rotation. Just oil change and new wiper blades, please.'),'oil change and new wiper blades');
 assert.equal(serviceSpeech('Oil change and tire rotation and new wipers. Actually skip the tire rotation. Please add the tire rotation back in.'),'oil change, tire rotation, and new wiper blades');
 assert.equal(serviceSpeech('Oil change and a rattle inside the dashboard.'),'oil change and rattle inside the dashboard');
 assert.equal(appointmentPreferences({scheduling_contract_version:1,last_user_message:"I can't do today. But do you have anything on Monday, December seventh?"},new Date('2026-12-02T18:00:00Z')).preferred_date,'2026-12-07');
});
