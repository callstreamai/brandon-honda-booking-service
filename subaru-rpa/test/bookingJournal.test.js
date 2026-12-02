import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BookingJournal} from '../src/bookingJournal.js';
const fp='a'.repeat(64),other='b'.repeat(64),key='booking-attempt-unique-0001';
const fixture=()=>{const dir=mkdtempSync(join(tmpdir(),'subaru-journal-'));return {dir,file:join(dir,'journal.db')};};
test('restarts preserve unknown outcomes and prevent a duplicate write',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');assert.equal(j.begin(key,fp).decision,'started');j.finish(key,'outcome_unknown');j.close();j=new BookingJournal(file,'key');assert.deepEqual(j.begin(key,fp),{decision:'existing',state:'outcome_unknown',evidence:null});assert.equal(j.begin(key,other).decision,'conflict');assert.throws(()=>j.finish(key,'not_submitted'));j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('a confirmed outcome requires evidence and cannot be overwritten',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp);assert.throws(()=>j.finish(key,'confirmed'));j.finish(key,'confirmed','portal-verified-id');assert.equal(j.begin(key,fp).state,'confirmed');assert.throws(()=>j.finish(key,'outcome_unknown'));j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('in-progress attempts stay blocked after interruption',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');j.begin(key,fp);j.close();j=new BookingJournal(file,'key');assert.equal(j.begin(key,fp).state,'in_progress');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('unknown can become confirmed only by a reconciliation result',()=>{const {dir,file}=fixture();try{const j=new BookingJournal(file,'key');j.begin(key,fp);j.finish(key,'outcome_unknown');assert.throws(()=>j.confirmReconciled(key,''));j.confirmReconciled(key,'independent-verified-id');assert.equal(j.begin(key,fp).state,'confirmed');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});

test('changing the idempotency key does not bypass an unresolved identical booking',()=>{const {dir,file}=fixture();try{let j=new BookingJournal(file,'key');j.begin(key,fp);j.finish(key,'outcome_unknown');let result=j.begin('a-different-attempt-key-0002',fp);assert.equal(result.decision,'existing');assert.equal(result.state,'outcome_unknown');j.close();}finally{rmSync(dir,{recursive:true,force:true});}});
