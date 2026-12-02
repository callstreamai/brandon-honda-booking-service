import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BookingJournal} from '../src/bookingJournal.js';
const fp='a'.repeat(64),other='b'.repeat(64),key='booking-attempt-unique-0001',group='booking-operation-group-0001';
const fixture=()=>{const dir=mkdtempSync(join(tmpdir(),'subaru-journal-'));return {dir,file:join(dir,'journal.db')};};
test('restarts preserve unknown outcomes and prevent a duplicate write',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');assert.equal(j.begin(key,fp,group).decision,'started');j.finish(key,'outcome_unknown');j.close();j=new BookingJournal(file,'key');assert.deepEqual(j.begin(key,fp,group),{decision:'existing',state:'outcome_unknown',evidence:null});assert.equal(j.begin(key,other,group).decision,'conflict');assert.throws(()=>j.finish(key,'not_submitted'));j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('a confirmed outcome requires evidence and cannot be overwritten',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp,group);assert.throws(()=>j.finish(key,'confirmed'));j.finish(key,'confirmed','portal-verified-id');assert.equal(j.begin(key,fp,group).state,'confirmed');assert.throws(()=>j.finish(key,'outcome_unknown'));j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('in-progress attempts stay blocked after interruption',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');j.begin(key,fp,group);j.close();j=new BookingJournal(file,'key');assert.equal(j.begin(key,fp,group).state,'in_progress');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('unknown can become confirmed only by a reconciliation result',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp,group);j.finish(key,'outcome_unknown');assert.throws(()=>j.confirmReconciled(key,''));j.confirmReconciled(key,'independent-verified-id');assert.equal(j.begin(key,fp,group).state,'confirmed');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});

test('changing the idempotency key does not bypass an unresolved identical booking',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');j.begin(key,fp,group);j.finish(key,'outcome_unknown');let result=j.begin('a-different-attempt-key-0002',fp,group);assert.equal(result.decision,'existing');assert.equal(result.state,'outcome_unknown');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});

test('an uncertain operation blocks changed details until reconciliation',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp,group);j.finish(key,'outcome_unknown');let x=j.begin('other-attempt-key-00002',other,group);assert.equal(x.decision,'existing');assert.equal(x.state,'outcome_unknown');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});

test('a definite pre-submission failure allows a fresh attempt',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp,group);j.finish(key,'not_submitted');assert.equal(j.begin('other-attempt-key-00002',fp,group).decision,'started');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
