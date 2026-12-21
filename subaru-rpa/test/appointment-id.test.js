import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {confirmedFields} from '../src/scheduler.js';

const id=randomUUID();
const booked={success:true,status:'booked',appointment:{date:'2026-12-21',time:'1:00 PM'}};
test('confirmed appointment retains submission identity on replay',()=>{
 const fields=confirmedFields(booked,id);
 assert.equal(fields.appointment_id,'rpa-submission:'+id);
 assert.deepEqual(confirmedFields(booked,id),fields);
 assert.notEqual(confirmedFields(booked,randomUUID()).appointment_id,fields.appointment_id);
 assert.notEqual(confirmedFields(booked).appointment_id,confirmedFields(booked).appointment_id);
});
for(const status of ['not_submitted','outcome_unknown','ready_not_submitted','booked']){
 test('no portal identity on unverified '+status,()=>{
   assert.deepEqual(confirmedFields({success:false,status},id),{});
   if(status!=='booked') assert.deepEqual(confirmedFields({success:true,status},id),{});
 });
}
for(const [date,time,stamp] of [
 ['2026-12-21','1:00 PM','13:00:00-05:00'],
 ['2026-12-21','12:30 PM','12:30:00-05:00'],
 ['2026-12-28','7:30 AM','07:30:00-05:00'],
 ['2026-12-26','11:00 AM','11:00:00-05:00'],
 ['2026-07-10','3:00 PM','15:00:00-04:00']
]) test('local appointment '+date+' '+time,()=>{
 assert.equal(confirmedFields({...booked,appointment:{date,time}},id).appointment_datetime,date+'T'+stamp);
});
