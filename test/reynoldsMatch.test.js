import test from 'node:test';
import assert from 'node:assert/strict';
import {closestVehicle} from '../src/reynoldsMatch.js';
import {planServices,resolveWork} from '../src/reynolds.js';
import {menu} from '../regression/lynnwood/menu.mjs';

const ev={call_id:'ev',vehicle_type:'Electric',vehicle_year:'2000',vehicle_make:'Mackie',vehicle_model:'Magi'};
const truck={call_id:'truck',vehicle_type:'Diesel',vehicle_year:'2023',vehicle_make:'Ford',vehicle_model:'S250'};
const offer=text=>async()=>({recovery_question:text});
const failed=async()=>{throw Error('no response')};
test('vehicle helper uses only vehicle details and a single matching option',async()=>{
 const data={...truck,vehicle_model:'Expolorer',caller_phone:'2065550147',customer_name:'Example Customer',customer_email:'test@example.com'};
 const options=['Explorer','Expedition','F-150'];
 const decide=helper=>closestVehicle('vehicle_model',data,options,helper);
 const result=await decide(async request=>{
  assert.doesNotMatch(JSON.stringify(request),/2065550147|Example Customer|@/);
  return {recovery_question:'Do you mean Explorer?',recovered_state:{vehicle_year:'2024'}};
 });
 assert.equal(result.value,'Explorer');assert.equal(data.vehicle_year,'2023');
 for(const answer of ['Explorer or Expedition?', 'F-150?', 'Mustang?'])
  assert.ok(!(await decide(offer(answer))).value);
 assert.ok(!(await decide(failed)).value);
 assert.equal((await closestVehicle('vehicle_make',{...truck,vehicle_make:'Toyta'},['Toyota','Honda'],offer('Toyota?'))).value,'Toyota');
});
test('a single F-250 card is usable, not a different series or ambiguous rear wheels',async()=>{
 const srw='Super Duty F-250 SRW',drw='Super Duty F-250 DRW';
 const choose=(opts,helper=failed)=>closestVehicle('vehicle_model',truck,opts,helper);
 assert.equal((await choose(['F-150',srw],offer(srw))).value,srw);
 assert.equal((await choose([srw])).value,srw);
 assert.ok(!(await choose([srw,drw],offer(srw))).value);
 assert.ok(!(await choose(['F-350'],offer('F-350'))).value);
 assert.ok(!(await choose([srw,'F-150'],offer('F-150'))).value);
});
test('a bad Mach-E year requires a caller year even if a helper supplies one',async()=>{
 const r=await closestVehicle('vehicle_make',ev,['Ford'],offer('2024 Ford Mustang Mach-E?'));
 assert.ok(!r.value);assert.match(r.issue.question,/model year/);assert.doesNotMatch(r.issue.question,/2024/);
 const valid={...ev,vehicle_year:'2023'};
 assert.equal((await closestVehicle('vehicle_make',valid,['Ford'],failed)).model,'Mustang Mach-E');
 assert.ok(!(await closestVehicle('vehicle_model',valid,['Mustang'],offer('Mustang?'))).value);
});
test('EV maintenance prefers an actual EV op or asks before a tire rotation',()=>{
 for(const service_concern of ["There's a regular maintenance.",'Routine EV maintenance','scheduled maintenance','The Works','maintenance']){
  const i={...ev,service_concern};
  assert.equal(planServices(i,menu).status,'ev_maintenance_choice');
  assert.deepEqual(planServices(i,[...menu,'EV MAINTENANCE']).selected,['EV MAINTENANCE']);
  assert.equal(planServices(i,['DIAGNOSTIC']).status,'service_staff_required');
  const q={kind:'ev_maintenance',concern:service_concern};
  const change=resolveWork(q,{last_user_message:'Yes please.'});
  assert.deepEqual(planServices({...i,...change},menu).selected,['**TIRE ROTATION']);
  assert.equal(resolveWork(q,{last_user_message:'No'}).next_step,'account_support');
 }
 assert.deepEqual(planServices({...ev,service_concern:'regular maintenance and tire rotation'},menu).selected,['**TIRE ROTATION']);
 assert.deepEqual(planServices({...ev,service_concern:'battery warning'},menu).selected,['DIAGNOSTIC']);
});
test('maintenance acceptance keeps brake details and a separate rattle',()=>{
 const q={kind:'ev_maintenance',concern:'Routine maintenance, squeaking brakes and a rattle over bumps'};
 const change=resolveWork(q,{last_user_message:'Sure'});
 assert.match(change.service_concern,/squeak/);assert.match(change.service_concern,/rattle/);
 assert.deepEqual(planServices({...ev,...change},menu).selected.sort(),['**TIRE ROTATION','BRAKE SERVICE','DIAGNOSTIC']);
});

import {previewVehicleHelper} from '../src/previewVehicleHelper.js';
test('Reynolds voice preview only forwards vehicle information to the Lynnwood helper',async()=>{
 assert.equal(previewVehicleHelper(''),undefined);
 const helper=previewVehicleHelper('fixture',async(url,o)=>{
  assert.equal(url,'https://lynwood-rpa-custom.onrender.com/conversation/help');
  assert.equal(o.redirect,'error');
  assert.equal(o.headers.Authorization,'Bearer fixture');
  assert.deepEqual(JSON.parse(o.body),{call_id:'vehicle-test',state:{vehicle_model:'S250'},utterance:'choose'});
  return Response.json({recovery_question:'F-250?',other:'discard'});
 });
 assert.deepEqual(await helper({call_id:'vehicle-test',state:{vehicle_model:'S250',caller_phone:'omit'},utterance:'choose'}),{recovery_question:'F-250?',recovery_advice:undefined});
});
