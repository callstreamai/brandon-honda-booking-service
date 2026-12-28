import test from 'node:test';
import assert from 'node:assert/strict';
import {optionalComments,createReynolds,planServices,profileMatch,savedSelection,transportRow,retryDelay} from '../src/reynolds.js';

const menu=['**LUBE,OIL & FILTER','**TIRE ROTATION','REPLACE WIPER BLADES','DIAGNOSTIC','2 WHEEL ALIGNMENT','4 WHEEL ALIGNMENT'];
test('mixed work, corrected services, and uncertain alignments',()=>{
 const plan=service_concern=>planServices({service_concern},menu);
 assert.deepEqual(plan('Oil change, rotate my tires and new wiper blades').selected,menu.slice(0,3));
 assert.deepEqual(plan('Oil change, skip tire rotation').selected,[menu[0]]);
 assert.deepEqual(plan('Oil change and a rattle over bumps').selected,[menu[0],menu[3]]);
 assert.equal(plan('Wheel alignment').status,'service_choice_required');
 assert.equal(plan('Transmission slipping').needsDiagnostic,true);
});
test('exact vehicle matching excludes duplicates',()=>{
 const i={vehicle_year:2022,vehicle_make:'Lincoln',vehicle_model:'Corsair'};
 const v='Lincoln Corsair 2022';
 assert.equal(profileMatch([v],i),v);
 assert.equal(profileMatch([v,v],i),null);
 assert.equal(profileMatch([v],{...i,vehicle_year:2023}),null);
});
test('transport matches one exact row, never substitutes mobile or valet',()=>{
 const labels=['Pick Up & Delivery','Drop Off','Mobile Service'];
 assert.equal(transportRow(labels,'dropoff'),1);
 assert.equal(transportRow(labels,'wait'),-1);
 assert.equal(transportRow(['Waiter',...labels],'wait'),0);
 assert.equal(transportRow(['Drop off','Drop Off'],'dropoff'),-1);
});
test('429 respects retry after, serializes a call and gates new attempts',async()=>{
 let count=0,clock=0;
 const env={LYNNWOOD_REYNOLDS_URL:'https://r7604913.m.reyrey.net/service-portal/?token=test'};
 const x=createReynolds({env,now:()=>clock,connect:async()=>{
  count++;let handler;
  return {close:async()=>{},newPage:async()=>({
   on:(name,fn)=>{handler=fn;},setDefaultTimeout(){},close:async()=>{},
   goto:async()=>{handler({url:()=>env.LYNNWOOD_REYNOLDS_URL,status:()=>429,headers:()=>({'retry-after':'45'})});return {ok:()=>false};}
  })};
 }});
 try{
  const run=call_id=>x.operate('lookup',{call_id});
  const [first,second]=await Promise.all([run('a'),run('a')]);
  assert.equal(first.status,'rate_limited');assert.equal(first.retry_after_seconds,45);
  assert.equal(second.status,'session_closed');
  clock=44999;assert.equal((await run('b')).status,'rate_limited');assert.equal(count,1);
  clock++;await run('c');assert.equal(count,2);
  assert.equal(retryDelay('Thu, 01 Jan 1970 00:00:05 GMT',1000),4000);
  assert.equal(retryDelay(undefined),30000);
 }finally{await x.shutdown();}
});
test('change requests and transfer-only work do not start a scheduling session',async()=>{
 const x=createReynolds({connect:async()=>{throw Error('unexpected')}});
 try{
  for(const existing_action of ['cancel','reschedule'])assert.equal((await x.operate('availability',{call_id:'a',existing_action})).status,'use_existing_change_flow');
  assert.equal((await x.operate('availability',{call_id:'a',transport_option:'pickup'})).target,'service');
  assert.equal((await x.operate('book',{call_id:'a'})).status,'reynolds_preview_only');
  assert.equal(x.browserStats().active_sessions,0);
 }finally{await x.shutdown();}
});
import {profileIntake} from '../src/reynolds.js';
test('suggest the saved vehicle once, only for the confirmed number and never overwrite supplied corrections',()=>{
 const phone='2065550123';
 const s={phone,profile:{vehicles:['Lincoln Corsair 2022']}};
 const i={caller_phone:phone,caller_phone_confirmed:true,customer_name:'Sample Driver',customer_account_type:'individual'};
 assert.equal(profileIntake(s,{...i,caller_phone_confirmed:false}),null);
 assert.equal(profileIntake(s,{...i,caller_phone:'2065550199'}),null);
 assert.equal(profileIntake(s,{...i,vehicle_model:'Maverick'}),null);
 assert.equal(profileIntake(s,i).step_question,'Is this for the 2022 Lincoln Corsair?');
 assert.deepEqual(profileIntake(s,{...i,intake_field:'saved_vehicle',last_user_message:'Yes it is.'}),{vehicle_make:'Lincoln',vehicle_model:'Corsair',vehicle_year:'2022'});
 assert.equal(profileIntake(s,i),null);
 s.suggestion='asked';
 assert.equal(profileIntake(s,{...i,intake_field:'saved_vehicle',last_user_message:'No, the other one'}),null);
 assert.equal(profileIntake(s,i),null);
});

test('comments are optional and report what the form retained',async()=>{
 const summary='Transmission slipping';
 const page=field=>({locator:()=>field,isClosed:()=>false});
 let saved;
 const editable={count:async()=>1,isEditable:async()=>true,fill:async value=>{saved=value;},inputValue:async()=>saved};
 assert.equal(await optionalComments(page(editable),summary),'filled');
 assert.equal(saved,summary);
 for(const field of [{count:async()=>0},{count:async()=>2},{...editable,isEditable:async()=>false},
  {...editable,fill:async()=>{throw Error('read-only');}}]){
  assert.equal(await optionalComments(page(field),summary),'unavailable');
 }
 assert.equal(await optionalComments(page({...editable,inputValue:async()=>'Trans'}),summary),'mismatch');
 await assert.rejects(optionalComments({locator:()=>{throw Error('closed');},isClosed:()=>true},summary),/closed/);
});
test('a single alignment option does not require choosing between two codes',()=>{
 const i={service_concern:'alignment and a screen that turns black'};
 assert.deepEqual(planServices(i,['4 WHEEL ALIGNMENT','DIAGNOSTIC']).selected,['4 WHEEL ALIGNMENT','DIAGNOSTIC']);
 assert.deepEqual(planServices(i,['DIAGNOSTIC']).selected,['DIAGNOSTIC']);
});

test('use exact saved car first, otherwise first listed car without changing caller details',()=>{
 const i=Object.freeze({vehicle_year:'2023',vehicle_make:'Ford',vehicle_model:'Maverick'});
 const first='Lincoln Corsair 2022',second='Ford Maverick 2023';
 assert.deepEqual(savedSelection([first,second],i),{name:'Ford Maverick',year:'2023',alternate:false});
 assert.deepEqual(savedSelection([first,'Lincoln Truck Corsair 2022'],i),{name:'Lincoln Corsair',year:'2022',alternate:true});
 assert.equal(savedSelection([first],i).alternate,true);
 assert.equal(savedSelection([first],{vehicle_year:'2022',vehicle_make:'Lincoln',vehicle_model:'Corsair'}).alternate,false);
 assert.equal(savedSelection([],i),null);
});
