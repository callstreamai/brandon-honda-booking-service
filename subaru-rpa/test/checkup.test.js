import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generalServiceNote} from '../src/scheduler.js';

const input = {vehicle_make:'Subaru', services:[], service_notes:'4000 mile checkup', general_service_notes:''};
test('Subaru checkup survives an empty general note', () => {
  for (const note of ['4000 mile checkup','4,000-mile check-up','four thousand mile check up','4K checkup','6000 mile checkup','30,000-mile check-up','checkup','120000 mile check up']) {
    assert.equal(generalServiceNote({...input, service_notes:note}), note);
  }
});
test('keep existing notes and unrelated work unchanged', () => {
  assert.equal(generalServiceNote({...input, general_service_notes:'Existing note'}),'Existing note');
  assert.equal(generalServiceNote({...input, services:['Oil and Filter Change']}),'');
  assert.equal(generalServiceNote({...input, vehicle_make:'Other'}),'');
  for (const note of ['40000 mile service','check engine light','oil change','tire repair']) {
    assert.equal(generalServiceNote({...input, service_notes:note}),'');
  }
});