import {test} from 'node:test';
import assert from 'node:assert/strict';
import {menuMatch,correctedVehicle,clarifyVehicle} from '../src/vehicleMatch.js';
const match=(vehicle_make,vehicle_model,list)=>menuMatch('vehicle_model',{vehicle_model,vehicle_make},list);
test('truck designations and Mach-E use the actual card, never a sibling',()=>{
 for(const name of ['F-250 Super Duty','Ford F250 Super Duty','Super Duty F 250'])assert.equal(match('Ford',name,['F150','F250','F350']),'F250');
 assert.equal(match('Ford','F250 Super Duty',['F250','F250 Super Duty']),'F250 Super Duty');
 assert.equal(match('Ford','Mach E',['MUSTANG','MUSTANG MACH-E']),'MUSTANG MACH-E');
 for(const [a,b] of [['Mach-E','MUSTANG'],['Bronco Sport','BRONCO'],['Transit Connect','TRANSIT'],['F150 Lightning','F150'],['F250 Super Duty','F350']])assert.equal(match('Ford',a,[b]),null);
});
test('make and model resolution is driven by live options across brands',()=>{
 for(const [a,b] of [['vw','Volkswagen'],['Chevy','Chevrolet'],['Mercedes','Mercedes-Benz'],['Land Rover','LAND ROVER'],['B M W','BMW']]){
  assert.equal(menuMatch('vehicle_make',{vehicle_make:a},['Ford',b]),b);
  assert.equal(menuMatch('vehicle_make',{vehicle_make:a},['Ford']),null);
 }
 for(const [make,name,label] of [['Honda','Honda CR-V','CRV'],['Toyota','RAV 4','RAV4'],['Subaru','Outback','OUTBACK'],['Tesla','Model 3','MODEL 3'],['BMW','X-5','X5'],['GMC','Sierra 2500 HD','SIERRA 2500HD'],['Lincoln','Navigator L','NAVIGATOR']]){
  assert.equal(match(make,name,['UNRELATED',label]),label);
 }
 assert.equal(menuMatch('vehicle_year',{vehicle_year:'2024'},['2023','2025']),null);
});
const input={call_id:'abc',customer_email:'masked@example.org',service_concern:'oil',vehicle_type:'Electric',vehicle_make:'Mackie',vehicle_year:'2000',vehicle_model:'Magi'};
test('untrusted model output suggests only, cannot commit a vehicle year or contact data',async()=>{
 const issue=await clarifyVehicle('vehicle_make',input,['FORD','LINCOLN'],async body=>{
  assert.ok(!JSON.stringify(body).includes('masked'));
  return {recovery_question:'Is it a 2025 Ford Mustang Mach-E?',recovered_state:{customer_name:'other',vehicle_year:'2025'}};
 });
 assert.doesNotMatch(issue.question,/2025/);
 assert.deepEqual(correctedVehicle(issue,{...input,last_user_message:'No'}),{});
 assert.deepEqual(correctedVehicle(issue,{...input,last_user_message:'Yes, 2024.'}),{vehicle_make:'FORD',vehicle_model:'Mustang Mach-E',vehicle_year:'2024'});
 assert.equal(correctedVehicle(issue,{...input,last_user_message:'yes'}).vehicle_year,null);
 const correction=correctedVehicle(issue,{...input,vehicle_make:'Lincoln',vehicle_model:'Corsair',last_user_message:'No, a 2023 Lincoln Corsair'});
 assert.deepEqual(correction,{vehicle_make:'LINCOLN',vehicle_year:'2023'});
});
test('unknown, conflicting or unavailable options and failed helper cannot authorize a choice',async()=>{
 for(const helper of [async()=>({recovery_question:'Is it a Buick?'}),async()=>({recovery_question:'Honda or Toyota?'}),async()=>{throw Error()}]){
  const issue=await clarifyVehicle('vehicle_make',input,['HONDA','TOYOTA'],helper);
  assert.equal(issue.candidate,undefined);assert.deepEqual(correctedVehicle(issue,{...input,last_user_message:'yes'}),{});
 }
});
test('non Ford misrecognition is checked against current choices',async()=>{
 const i={...input,vehicle_make:'Toyota',vehicle_model:'Camera'};
 const issue=await clarifyVehicle('vehicle_model',i,['COROLLA','CAMRY'],async()=>({recovery_question:'Did you mean Toyota Camry?'}));
 assert.deepEqual(correctedVehicle(issue,{...i,last_user_message:'correct'}),{vehicle_model:'CAMRY'});
});
test('a repeated phonetic EV fragment can suggest but cannot assume a year',async()=>{
 const q=await clarifyVehicle('vehicle_make',input,['FORD','LINCOLN'],async()=>{throw Error('offline')});
 assert.match(q.question,/Mach-E.*model year/);
 assert.deepEqual(correctedVehicle(q,{...input,last_user_message:'No, that is wrong.'}),{});
 assert.deepEqual(correctedVehicle(q,{...input,last_user_message:'Yes, 2024.'}),{vehicle_make:'FORD',vehicle_model:'Mustang Mach-E',vehicle_year:'2024'});
});
test('consumed clarification is not replayed from availability cache',async()=>{
 const {createAvailabilityPrefetch}=await import('../src/availabilityPrefetch.js');
 let n=0;
 const p=createAvailabilityPrefetch(async()=>({status:++n===1?'vehicle_clarification_required':'vehicle_choice_required'}));
 assert.equal((await p.consume(input)).status,'vehicle_clarification_required');
 p.clearVehicleQuestion(input.call_id);
 assert.equal((await p.consume(input)).status,'vehicle_choice_required');
 assert.equal(n,2);
});
