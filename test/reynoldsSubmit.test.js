import {test} from 'node:test';
import assert from 'node:assert/strict';
import {submitReynolds,confirmationChannel} from '../src/reynoldsSubmit.js';
import {createReynolds} from '../src/reynolds.js';
const review={success:true,status:'review_ready',preferred_date:'2027-01-04'};
const input={readback_confirmed:true,confirmation_method:'Email',preferred_time:'10:00am',service_concern:'oil change'};
function form(mode){
 const clicks=[];
 const page={
  getByRole:(_,o)=>({isEnabled:async()=>true,click:async()=>{clicks.push(o.name);if(mode==='timeout'&&o.name==='Add Appointment')throw Error('disconnect');}}),
  locator:()=>({check:async()=>clicks.push('disclaimer')}),
  getByText:pattern=>({and(){return this},first(){return this},or(){return this},waitFor:async()=>{},isVisible:async()=>pattern.test(mode)})
 };
 return {clicks,page};
}
test('Reynolds requires a confirmed readback and respects notification preferences',async()=>{
 assert.equal(confirmationChannel({confirmation_method:'Text',sms_consent:false}),null);
 assert.equal(confirmationChannel({confirmation_method:'Both',sms_consent:true}),'Both');
 const {clicks,page}=form('Congratulations!');
 for(const patch of [{readback_confirmed:false},{confirmation_method:'None'}]){
  assert.equal((await submitReynolds(page,{...input,...patch},review)).success,false);
 }
 assert.deepEqual(clicks,[]);
});
for(const mode of ['timeout','Something went wrong','Your appointment was scheduled','Congratulations!']){
 test('Reynolds final click: '+mode,async()=>{
  const {clicks,page}=form(mode);
  const result=await submitReynolds(page,input,review);
  assert.deepEqual(clicks,['Email','disclaimer','Add Appointment']);
  if(['timeout','Something went wrong'].includes(mode)){
   assert.equal(result.success,false);assert.ok(!result.booking_confirmation_speech);
  }else{
   assert.equal(result.status,'booked');
   assert.match(result.booking_confirmation_speech,/January 4th at ten in the morning/);
  }
 });
}
test('three concurrent calls may open browsers without a two-call app cap',async()=>{
 let count=0,finish;
 const gate=new Promise(resolve=>{finish=resolve});
 const x=createReynolds({env:{LYNNWOOD_REYNOLDS_URL:'https://r7604913.m.reyrey.net/service-portal/?token=fixture'},connect:async()=>{count++;await gate;throw Error('fixture');}});
 try{
  const jobs=['a','b','c'].map(call_id=>x.operate('lookup',{call_id,caller_phone:'2065550147'}));
  await new Promise(r=>setImmediate(r));finish();await Promise.all(jobs);assert.equal(count,3);
 }finally{finish();await x.shutdown()}
});
import {selectChannel} from '../src/reynoldsSubmit.js';
test('the service opt-in requires a specific yes, and does not cover marketing',async()=>{
 const choices=[];
 let terms='Pierre Ford of Lynnwood automated text messages about your vehicle and your service visit';
 const opt={last(){return this},filter(){return this},waitFor:async()=>{},innerText:async()=>terms,
  getByRole:(_,o)=>({click:async()=>choices.push(o.name)})};
 const p={locator:()=>opt,getByRole:()=>({click:async()=>{}})};
 for(const sms_consent of [undefined,null,false,'false']){
  assert.equal(await selectChannel(p,'Text',{readback_confirmed:true,sms_consent}),null);
 }
 assert.deepEqual(choices,[]);
 assert.equal(await selectChannel(p,'Text',{sms_consent:true}),'Text');
 terms+=' including marketing';
 assert.equal(await selectChannel(p,'Both',{sms_consent:true}),null);
 assert.deepEqual(choices,['Yes']);
});
