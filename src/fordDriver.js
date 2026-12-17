import {prepareServiceSummary} from './serviceSummary.js';
import {availabilityDates,emptyAvailabilityPreference} from './availabilityWindow.js';
import {applyValetAddress,isValet} from './valet.js';
import {calendarFingerprint,matchingSlots} from './appointmentPreferences.js';
import { chromium } from 'playwright-core';
import {accountTypeFor,selectAccountType} from './accountType.js';
import {resolveServices} from './serviceRecovery.js';
import {hasServiceConcern} from './serviceMatch.js';
import {diagnosisLabel,manualConcernAvailable,selectManualConcern} from './manualConcern.js';
import {conversationEnded} from './sessionLifecycle.js';
import {allowedTestCaller,bookingStore,voiceBookingAllowed} from './bookingStore.js';
import {bookVoiceTest} from './voiceBooking.js';
import {dealer, policyDecision, inputFingerprint, isServiceDate} from './policy.js';
import {watchReadRequests} from './readiness.js';
import {parseTimeLabel} from './slots.js';
import {menuMatch,clarifyVehicle,correctedVehicle,vehicleKey} from './vehicleMatch.js';
import {selectionNote,appointmentNotes,readbackFields} from './schedulerChoices.js';
import {isAuthorizedTestBooking,prepareTestReview,inspectTestBooking,commitTestBooking} from './testBooking.js';

// Observed GuestXP controls, November 5, 2026. Never execute caller-provided selectors or URLs.
const sessions = new Map();
const preparations=new Map();
const vehicleFingerprint=input=>JSON.stringify(['customer_account_type','vehicle_make','vehicle_year','vehicle_model','vehicle_type','vehicle_mileage'].map(k=>input[k]??null));
const serviceFingerprint=input=>JSON.stringify([vehicleFingerprint(input),String(input.service_concern||'').trim().toLowerCase()]);
const active = new Set();
const idleMs = 10 * 60 * 1000;
const sessionLimit=Math.max(1,Math.min(10,Number(process.env.MAX_BROWSER_SESSIONS)||2));
let pendingConnections=0;
export function browserStats(){return {active_sessions:sessions.size,connecting:pendingConnections,session_limit:sessionLimit};}
const exact = name => ({name, exact:true});
const fail = (status,message,extra={}) => ({success:false,status,message,...extra});
async function close(s) { await s?.browser?.close().catch(()=>{}); }
async function selectLabeled(input) {
  if(!await input.isChecked())await input.locator('xpath=ancestor::label[1]').click();
  if(!await input.isChecked())throw new Error('Labeled selection was not applied');
}
setInterval(()=>{for(const [key,p]of preparations)if(Date.now()-p.at>idleMs)preparations.delete(key); for(const [key,s] of sessions) if(Date.now()-s.touched>(s.stage==='vehicle_form'?120000:idleMs) && !s.busy){sessions.delete(key);void close(s);} },60000).unref();
let reaping;
function releaseEndedSessions(){
 if(reaping)return reaping;
 reaping=(async()=>{for(const [key,s]of sessions){
  if(s.busy||active.has(key)||s.bookingStatus==='unknown')continue;
  if(await conversationEnded(key)&&sessions.get(key)===s&&!s.busy&&!active.has(key)){
   sessions.delete(key);preparations.delete(key);await close(s);
  }
 }})().finally(()=>{reaping=null;});return reaping;
}
setInterval(()=>{void releaseEndedSessions();},30000).unref();

async function choose(select, value, settled, timeout=4000) {
  const escaped=String(value).trim().replace(/[\s-]/g,'').split('').map(c=>c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[\\s-]*');
  const wanted=select.locator('option:enabled').filter({hasText:new RegExp('^'+escaped+'$','i')});
  if(!settled)try {await wanted.first().waitFor({state:'attached',timeout});}catch(e){if(e.name!=='TimeoutError')throw e;}
  const options=(await select.locator('option:enabled').allTextContents()).map(x=>x.trim());
  const normalized=x=>String(x).toLowerCase().replace(/[\s-]/g,'');
  const match=options.filter(x=>normalized(x)===normalized(value));
  if(match.length!==1) return {status:'choice_required',choices:options.filter(Boolean)};
  await select.selectOption({label:match[0]},{timeout});
  return null;
}

// Ford can render a dependent control before populating its options. Only
// re-read this locator, never navigate, create a session, or repeat a write.
export async function chooseReady(select,value,preparing=false){
  const first=await choose(select,value,true);
  if(!first)return null;
  const retry=await choose(select,value,false,preparing?2500:4000);
  if(!retry)return null;
  const empty=!retry.choices.some(x=>!/^(-+|select\b.*|choose\b.*|make|year|model|vehicle type|loading\b.*)$/i.test(x));
  return {...retry,empty};
}

async function newSession(input) {
  if(!process.env.BROWSERLESS_API_KEY) return fail('browserless_not_configured','Browserless credential has not been configured.');
  if(sessions.size+pendingConnections>=sessionLimit)await releaseEndedSessions();
  if(sessions.size+pendingConnections>=sessionLimit) return fail('capacity','All configured browser sessions are busy.');
  pendingConnections++;
  try {
  const region=process.env.BROWSERLESS_REGION || 'production-sfo.browserless.io';
  if(!/^[a-z0-9.-]+\.browserless\.io$/.test(region)) throw new Error('Invalid Browserless region');
  let browser;
  try {browser=await chromium.connectOverCDP(`wss://${region}/chromium?token=${encodeURIComponent(process.env.BROWSERLESS_API_KEY)}&timeout=900000`);}
  catch {const e=new Error('Browserless connection failed');e.stage='browser_connection';throw e;}
  let context,page;
  try {context=await browser.newContext({timezoneId:dealer.timezone,viewport:{width:1440,height:1000}});page=await context.newPage();}
  catch {await browser.close().catch(()=>{});throw new Error('Browser context could not be created');}
  page.setDefaultTimeout(12000);
  const s={browser,context,page,waitForReads:watchReadRequests(page),touched:Date.now(),fingerprint:calendarFingerprint(input),vehicleFingerprint:vehicleFingerprint(input),stage:'opening',slots:[],busy:true};
  try {
    s.receipts=[];s.receiptReads=[];
    page.on('request',request=>{
      if(!s.writeAttempted||new URL(request.url()).pathname!=='/api/guestxpgateway/appointment/schedule')return;
      try{
        const body=request.postDataJSON(),fields=[],references={};
        const walk=(value,prefix='')=>{if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){const field=prefix?prefix+'.'+key:key;fields.push(field);if(/^(caseId|reservationId|appointmentId|transactionId)$/i.test(key)&&typeof item==='string'&&/^[a-z0-9-]{6,80}$/i.test(item))references[field]=item;if(item&&typeof item==='object')walk(item,field);}};
        walk(body);s.submissionRequest={path:'/api/guestxpgateway/appointment/schedule',fields:fields.slice(0,300),references};
      }catch{}
    });
    page.on('response',response=>{if(!s.writeAttempted||s.receipts.length>=12||!['fetch','xhr'].includes(response.request().resourceType()))return;const task=(async()=>{try{if(!(response.headers()['content-type']||'').includes('json'))return;const value=await response.json();s.receipts.push({origin:new URL(response.url()).origin,method:response.request().method(),path:new URL(response.url()).pathname,status:response.status(),elapsed_ms:s.writeStartedAt?Date.now()-s.writeStartedAt:null,value});}catch{}})();s.receiptReads.push(task);});
    s.stage='scheduler_open';
    await page.goto(dealer.scheduler,{waitUntil:'domcontentloaded',timeout:30000});
    s.stage='account_selection';s.accountType=await selectAccountType(page,input.customer_account_type);
    s.stage='guest_entry';await page.getByRole('button',exact('button to proceed as a new customer')).click();
    const make=page.getByLabel('Make',{exact:true});await make.waitFor({state:'visible'});
    s.stage='vehicle_form';s.applied={};return s;
  } catch(cause){
    const e=new Error('Ford read failed');e.stage=s.stage;
    const message=String(cause?.message||'');
    e.detail=message.split('\n')[0].replace(/https?:\/\/\S+|wss?:\/\/\S+/g,'[URL]').split(process.env.BROWSERLESS_API_KEY||'__no_key__').join('[secret]').slice(0,240);
    e.kind=/strict mode violation/i.test(message)?'ambiguous_control':/closed|disconnect/i.test(message)?'browser_closed':cause?.name==='TimeoutError'?'control_timeout':'browser_action_error';
    e.screen=await page.locator('h1,h2').allTextContents().catch(()=>[]);
    await close(s);throw e;
  }
  } finally {pendingConnections--;}
}

// Only select confirmed fields. Pause on the same form while intake continues.
export function canResumeForm(s,input){
  return s.stage==='vehicle_form'&&s.accountType===accountTypeFor(input)&&
    Object.entries(s.applied).every(([field,value])=>value===input[field]);
}
const controls=[['vehicle_make','Make'],['vehicle_year','Year'],['vehicle_model','Model'],['vehicle_type','Vehicle Type']];
function issueStep(issue){
  issue.asked=true;
  return {status:'vehicle_clarification_required',next_step:'contact_name',step_question:issue.question,intake_field:'vehicle_correction'};
}
export function vehicleIntake(i){
  const s=sessions.get(i.call_id);
  if(!s||s.accountType!==accountTypeFor(i))return;
  const issue=s.issue;
  if(!issue)return;
  if(issue.asked&&i.intake_field==='vehicle_correction'){
    Object.assign(i,correctedVehicle(issue,i));
    s.issue=null;
    // Do not reuse a failed background attempt after a correction.
    if(!s.busy)preparations.delete(i.call_id);
    i.intake_field='vehicle_identity';
    return;
  }
  if(!issue.asked&&issue.key===vehicleKey(i)&&i.upfront_intake)return issueStep(issue);
}
async function fillVehicle(s,input,partial,preparing){
    const page=s.page;
    const identity=vehicleKey(input);
    if(s.issue?.key===identity)return preparing?null:issueStep(s.issue);
    s.issue=null;
    for(const [index,[field,label]] of controls.entries()){
      if(s.applied[field]===input[field]&&input[field])continue;
      for(const [child] of controls.slice(index))delete s.applied[child];
      if(!input[field]&&partial)return null;
      s.stage=field;
      if(!input[field]) {await close(s);return fail('vehicle_details_required',`Please provide ${label}.`,{missing_field:field});}
      const completion=[true,'true'].includes(input.completion_fallbacks);
      if(field!=='vehicle_make')await s.waitForReads();
      const control=page.getByLabel(label,{exact:true});
      let result=await choose(control,input[field],true);
      if(result&&completion){
        const match=menuMatch(field,input,result.choices);
        if(match)result=await choose(control,match,true);
      }
      if(result&&completion&&partial&&!input.vehicle_type&&result.choices.some(x=>x&&!/^(select|choose|loading|make$|model$|year$)/i.test(x))){
        s.stage='vehicle_form';
        return null;
      }
      if(result)result=await chooseReady(control,input[field],preparing);
      if(result?.empty&&preparing){
        s.stage='vehicle_form';
        return null;
      }
      if(result&&!result.empty&&completion){
        let match=menuMatch(field,input,result.choices);
        if(!match&&field==='vehicle_type'&&[true,'true'].includes(input.fuel_defaulted)){
          const fuels=result.choices.filter(x=>/^(Gas|Hybrid|Diesel|Electric)$/.test(x));
          if(fuels.length===1)match=fuels[0];
        }
        if(match)result=await choose(control,match,true);
        else {
          s.stage='vehicle_form';
          // Wait for the powertrain clue. Do not guess another model year.
          if(partial&&(!input.vehicle_model||!input.vehicle_type))return null;
          s.askedFields??=new Set();
          if(!s.askedFields.has(field)&&s.askedFields.size<2){
            const issue=await clarifyVehicle(field,input,result.choices);
            s.askedFields.add(field);
            s.issue={...issue,key:identity};
            return preparing?null:issueStep(s.issue);
          }
          if(preparing)return null;
        }
      }
      if(result){await close(s);return fail('vehicle_choice_required','I couldn’t load the vehicle details.',{missing_field:field,choices:result.choices,adapter_question:'I’m having trouble pulling up your vehicle. Would you like me to connect you with Service?'});}
      s.applied[field]=input[field];
      s.stage='vehicle_form';
    }
    if(partial&&input.vehicle_mileage==null)return null;
    s.vehicleFingerprint=vehicleFingerprint(input);
    s.selectedVehicle={};
    for(const [key,id]of [['make','make-input'],['year','year-input'],['model','model-input'],['type','vehicle-type-input']])s.selectedVehicle[key]=(await page.locator('#'+id+' option:checked').textContent()).trim();
    // Ford supplies an estimated mileage. Do not present that estimate as the caller's mileage.
    s.stage='vehicle_mileage';const mileage=page.locator('#mileage-input');
    await mileage.fill(/^\d+$/.test(String(input.vehicle_mileage)) ? String(input.vehicle_mileage) : '');
    s.stage='load_services';await page.getByRole('button',exact('Continue')).click();
    await page.getByRole('heading',exact('Selected Services Will Be Added To Your Reservation')).waitFor();
    await page.getByRole('checkbox').first().waitFor({state:'attached'});
    s.menu=await page.getByRole('checkbox').evaluateAll(xs=>xs.map(x=>(x.closest('label')?.innerText||'').trim()));
    s.stage='services';return null;
}

async function selectServices(s,input) {
  const summaryReady=prepareServiceSummary(input);
  const p=s.page;
  s.stage='select_services';
  const resolution=await resolveServices(input,s.menu,process.env,fetch,{manualConcern:await manualConcernAvailable(p)});
  s.serviceResolution=resolution;
  if(resolution.status!=='services_resolved')return fail(resolution.status,'Service matching needs a supported next step.',{...resolution,service_menu:s.menu,service_labels:'none',available_slots:[],preferred_time:'none',readback_confirmed:false});
  let labels=resolution.service_labels;
  if(labels.includes('The Works®'))labels=labels.filter(x=>!['Oil Change','Tire Rotation'].includes(x));
  for(const label of labels.filter(x=>x!==diagnosisLabel)){
    if(!s.menu.includes(label)) return fail('service_choice_required','Requested service is not in this vehicle’s menu.',{service_menu:s.menu});
    const checkbox=p.getByRole('checkbox',exact(label));
    if(!await checkbox.isChecked())await checkbox.locator('xpath=ancestor::label[1]').click();
    await s.waitForReads();
    const addService=p.getByRole('button',exact('Add Service'));
    if(await addService.isVisible()){
      if(await p.getByRole('heading',exact(label)).count()!==1||!await addService.isEnabled())return fail('service_details_required','This service needs additional choices before availability can be checked.');
      await addService.click();await s.waitForReads();
    }
    if(!await checkbox.isChecked())return fail('service_not_selected','The requested service was not selected.');
  }
  if(resolution.service_recovery_action==='manual_description'){
    const result=await selectManualConcern(s,input,resolution.manual_concern);if(result)return result;
    // Ford must retain the actual service cards alongside the diagnostic entry.
    for(const label of labels.filter(x=>x!==diagnosisLabel)){
      if(!await p.getByRole('checkbox',exact(label)).isChecked())return fail('service_not_selected','A named service was lost while adding the diagnostic concern.');
    }
  }
  input.service_labels=labels.join('|');
  s.fingerprint=calendarFingerprint(input);
  s.selectedServices=[...labels];
  if([true,'true'].includes(input.completion_fallbacks)){
    s.selectionNote=selectionNote(input,s.selectedVehicle,labels);
    await summaryReady;
    s.appointmentNotes=appointmentNotes(input,s.selectedVehicle,labels);
  }
  await p.getByRole('button',exact('Continue')).click();
  s.stage='service_location';
  await p.getByRole('heading',exact('Select a Service Location')).waitFor();
  s.serviceFingerprint=serviceFingerprint(input);
  return null;
}

async function atCalendar(s,input,decision) {
  const p=s.page;
  if(s.stage==='services'){const result=await selectServices(s,input);if(result)return result;}
  if(isValet(input)){
    await selectLabeled(p.locator('[id="Pickup and Delivery"]'));
    await p.getByRole('button',exact('Continue')).click();
    s.stage='pickup_address';const result=await applyValetAddress(s,input);if(result)return result;
    s.selectedTransport='pickup';
  }else{
    await selectLabeled(p.locator('[id="In-Person"]'));
    await p.getByRole('button',exact('Continue')).click();
    s.stage='choose_transport';const transportForm=p.getByLabel('Choose a Transportation Option',{exact:true});
    await transportForm.getByRole('heading',exact('While Your Vehicle is Serviced')).waitFor();
    if(!['dropoff','wait'].includes(input.transport_option))return fail('transport_required','Choose dropoff or wait.');
    await selectLabeled(transportForm.locator(input.transport_option==='wait'?'[id="Waiter"]':'[id="Drop Off"]'));
    s.selectedTransport=input.transport_option;await transportForm.getByRole('button',exact('Continue')).click();
  }
  s.stage='open_calendar';
  await p.getByRole('heading',exact('Choose a Date and Time')).waitFor();
  const advisors=p.locator('#service-advisor');await advisors.waitFor();
  await s.waitForReads();
  s.stage='calendar';return null;
}

async function selectDate(p,iso,waitForReads) {
  if(!isServiceDate(iso)) return fail('closed_date','Service is closed weekends; select a weekday.');
  // Select an already displayed date in one browser round trip.
  const displayed=await p.locator('body').evaluate((body,date)=>{
    const r=body.querySelector(`[id="${date}"]`);if(!r)return false;
    if(!r.checked)r.closest('label').click();return true;
  },iso);
  if(displayed)return null;
  await p.getByRole('button',exact('view more date options on calendar')).click();
  const [year,month,day]=iso.split('-').map(Number);
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const yrs=p.getByRole('combobox',{name:'Year',exact:true});
  const choice=await chooseReady(yrs,String(year));
  if(choice?.empty)return fail('calendar_unverified','I couldn’t load the available dates.');
  if(choice) return fail('date_out_of_horizon','I can’t see openings that far ahead.');
  // Changing the year can reset the month; set month afterwards.
  const monthChoice=await chooseReady(p.getByRole('combobox',{name:'Month',exact:true}),months[month-1]);
  if(monthChoice)return fail('calendar_unverified','I couldn’t load the available dates.');
  await waitForReads();
  // Ford uses react-date-range: passive cells belong to an adjacent month.
  const dayButton=p.getByRole('button',exact(String(day))).and(p.locator('button.rdrDay:not(.rdrDayPassive)'));
  if(await dayButton.count()!==1) return fail('calendar_ambiguous','The date needs manual calendar verification.');
  if(!await dayButton.isEnabled()||/rdrDayDisabled/.test(await dayButton.getAttribute('class')||''))return fail('date_out_of_horizon','The requested date is not selectable.');
  await dayButton.click();await p.getByRole('button',exact('Update Results')).click();return null;
}

export async function operate(operation,input) {
  const key=String(input.call_id||'').trim();
  if(operation!=='close'){const type=accountTypeFor(input);if(!type)return fail('account_type_required','Confirm whether this is an individual or business/fleet reservation.');input={...input,customer_account_type:type};}
  if(!key||key.includes('{{')) return fail('call_id_required','A unique call identifier is required.');
  if(operation==='prepare'&&input.background_prepare===true){
    if(active.has(key)&&!preparations.has(key))return {success:true,status:'preparing'};
    // Leave the last slot for a caller already at the calendar.
    if(input.early_form&&!sessions.has(key)&&!preparations.has(key)&&sessions.size+pendingConnections>=sessionLimit-1)return {status:'deferred'};
    const ready=sessions.get(key),needsServices=[true,'true'].includes(input.service_complete)&&hasServiceConcern(input.service_concern);
    if(ready?.vehicleFingerprint===vehicleFingerprint(input)&&(!needsServices&&['services','service_location','calendar'].includes(ready.stage)||needsServices&&ready.serviceFingerprint===serviceFingerprint(input)&&['service_location','calendar'].includes(ready.stage)))return {success:true,status:'prepared'};
    const target=[vehicleFingerprint(input),[true,'true'].includes(input.service_complete)&&hasServiceConcern(input.service_concern)?serviceFingerprint(input):null].join('|');
    const prior=preparations.get(key);
    if(prior?.target!==target){
      if(!prior&&preparations.size>=20)return fail('capacity','All browser preparation slots are busy.');
      const entry={target,at:Date.now(),promise:null};
      entry.promise=(async()=>{if(prior)await prior.promise;return operate('prepare',{...input,background_prepare:false});})();
      preparations.set(key,entry);
    }
    return {success:true,status:'preparing',service_menu:[],next_step:input.service_concern?'policy_hook':'service_need'};
  }
  if(['availability','close'].includes(operation)&&preparations.has(key)){const entry=preparations.get(key);const result=await entry.promise;preparations.delete(key);if(operation!=='close'&&result.success===false&&result.status!=='capacity')return result;}
  if(operation==='close'){
    if(active.has(key))return fail('session_busy','A scheduler operation is running.');
    const s=sessions.get(key);sessions.delete(key);await close(s);
    return {success:true,status:'session_closed'};
  }
  const testOperation=['book','review','inspect'].includes(operation);
  const voiceBooking=operation==='book'&&voiceBookingAllowed(input);
  if(testOperation&&!voiceBooking&&!isAuthorizedTestBooking(input)&&!(operation!=='book'&&allowedTestCaller(input)))return fail('write_disabled','A callback number and booking session are required.');
  // Preparing only loads the vehicle service menu; valet address validation belongs to availability/review.
  const decision=policyDecision(operation==='prepare'&&input.transport_option==='pickup'?{...input,transport_option:'dropoff'}:input);
  if(decision.action!=='schedule') return fail('policy_'+decision.action,decision.reason,{policy:decision});
  let s=sessions.get(key);
  if(active.has(key)||s?.busy) return fail('session_busy','This caller’s scheduler operation is already running.');
  active.add(key);
  try {
    if(testOperation){
      if(voiceBooking){
        const prior=bookingStore().byCall(input.call_id);
        if(prior||s&&!s.page.isClosed()){if(s){s.busy=true;s.touched=Date.now();}return await bookVoiceTest(s,input);}
      }
      if(!s||s.page.isClosed())return fail('scheduler_session_closed','The scheduler session has closed before submission; no appointment was submitted.');
      s.busy=true;s.touched=Date.now();
      if(operation==='inspect'){const view=await inspectTestBooking(s,{screenshot:input.include_screenshot===true});if(input.include_receipts===true&&allowedTestCaller(input)){view.response_receipts=s.receipts||[];view.submission_request=s.submissionRequest||null;}return view;}
      if(operation==='book'&&isAuthorizedTestBooking(input))return await commitTestBooking(s,input);
      return await prepareTestReview(s,input);
    }
    if(s&&s.stage==='vehicle_form'&&s.accountType===accountTypeFor(input))s.fingerprint=calendarFingerprint(input);
    if(s&&s.vehicleFingerprint===vehicleFingerprint(input)&&(s.stage==='services'||s.stage==='service_location'&&s.serviceFingerprint===serviceFingerprint(input)))s.fingerprint=calendarFingerprint(input);
    if(s&&(s.fingerprint!==calendarFingerprint(input)||Date.now()-s.touched>idleMs||s.page.isClosed())) {sessions.delete(key);await close(s);s=null;}
    const calendarReused=!!s&&s.stage==='calendar';
    if(!s){s=await newSession(input);if(s.success===false)return s;sessions.set(key,s);}
    s.busy=true;s.touched=Date.now();
    if(s.stage==='vehicle_form'){
      const error=await fillVehicle(s,input,operation==='prepare'&&input.early_form===true,operation==='prepare');
      if(error){if(error.status!=='vehicle_clarification_required')sessions.delete(key);return error;}
      if(s.stage==='vehicle_form')return {success:true,status:'vehicle_form_ready'};
    }
    if(operation==='prepare'){
      if(s.stage==='services'&&[true,'true'].includes(input.service_complete)&&hasServiceConcern(input.service_concern)){const result=await selectServices(s,input);if(result)return result;}
      return {success:true,status:s.stage==='service_location'?'service_location_ready':'services_ready',service_menu:s.menu,verified_account_type:s.accountType,next_step:input.service_concern?'policy_hook':'service_need'};
    }
    if(['services','service_location'].includes(s.stage)){const result=await atCalendar(s,input,decision);if(result){if(['service_choice_required','service_clarification_required','service_staff_required'].includes(result.status)){s.stage='services';return result;}sessions.delete(key);await close(s);return result;}}
    if(s.stage!=='calendar') return fail('unexpected_screen','The scheduler needs verification.');
    const earliest=input.preferred_date==='earliest'||(!/^\d{4}-\d{2}-\d{2}$/.test(String(input.preferred_date||''))&&[true,'true'].includes(input.earliest_requested));
    let date=earliest?new Intl.DateTimeFormat('en-CA',{timeZone:dealer.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()):input.preferred_date;
    const dates=availabilityDates(date,earliest);
    const searched=[];
    for(let attempt=0;attempt<dates.length;attempt++){
    date=dates[attempt];
    const result=await selectDate(s.page,date,s.waitForReads);if(result){if(earliest&&result.status==='date_out_of_horizon')continue;return result;}
    searched.push(date);
    // Ford CSP forbids eval-based waits. Use native locator operations and network settling.
    await s.waitForReads();
    const view=await s.page.locator('body').evaluate((body,date)=>({
      dateSelected:!!body.querySelector(`[id="${date}"]`)?.checked,
      empty:body.innerText.includes('No service times available during the selected time period.'),
      rows:[...body.querySelectorAll('input[type="radio"]')].map(r=>({enabled:!r.disabled&&!r.closest('fieldset[disabled]')&&r.getAttribute('aria-disabled')!=='true',label:r.getAttribute('aria-label')||r.closest('label')?.innerText||'',id:r.id}))
    }),date);
    if(!view.dateSelected)return fail('calendar_unverified','The requested date was not selected.');
    const slots=[];s.slotDetails=[];
    for(const row of view.rows){if(!row.enabled)continue;const time=parseTimeLabel(row.label);if(time&&(!isValet(input)||(time.minutes>=480&&time.minutes<=900))){slots.push(time.text);s.slotDetails.push({...time,id:row.id});}}
    if(!slots.length&&!view.empty)return fail('calendar_unverified','The current calendar screen could not be verified.');
    s.slots=matchingSlots([...new Set(slots)],input);s.date=date;
    if(s.slots.length||!earliest)break;
    }
    if(!searched.length)return fail('date_out_of_horizon','I can’t see openings that far ahead.');
    date=s.date;
    // The resolved date becomes authoritative for readback and the final booking request.
    // Match the state returned to Bland. Service preparation may have resolved
    // caller labels before this availability operation consumed that session.
    s.fingerprint=calendarFingerprint({...input,service_labels:s.selectedServices.join('|'),preferred_date:date});
    return {...readbackFields({...input,preferred_time:s.slots.includes(input.preferred_time)?input.preferred_time:s.slots[0]||'none'},date),success:true,status:s.slots.length?'availability_found':'no_availability',available_slots:s.slots,preferred_time:[true,'true'].includes(input.completion_fallbacks)?(s.slots.includes(input.preferred_time)?input.preferred_time:s.slots[0]||'none'):undefined,readback_confirmed:false,...([true,'true'].includes(input.completion_fallbacks)?{earliest_requested:false}:{}),preferred_date:date,time_preference:input.time_preference||'none',calendar_reused:calendarReused,timezone:dealer.timezone,booking_enabled:false,verified_account_type:s.accountType,verified_vehicle:s.selectedVehicle,scheduler_selection_note:s.selectionNote||'',booking_notes:s.appointmentNotes||input.booking_notes||'',verified_services:s.selectedServices,verified_transport:s.selectedTransport,verified_pickup_address:s.pickupAddress||null,calendar_date_selected:s.slots.length>0,searched_dates:searched,service_labels:s.selectedServices.join('|'),service_recovery_used:s.serviceResolution?.service_recovery_used||false,service_recovery_action:s.serviceResolution?.service_recovery_action||'local',availability_search_exhausted:false,...(!s.slots.length?emptyAvailabilityPreference(input,earliest):{})};
  } catch(e) {
    if(testOperation&&s&&(s.writeAttempted||s.contactSubmitted)){s.bookingStatus='unknown';return fail('booking_outcome_unknown','Do not retry submission. Verify the existing scheduler session or contact service.',{booking_status:'unknown'});}
    if(s){sessions.delete(key);await close(s);}
    // Never return connection URLs, browser errors, page contents, or caller data to logs.
    const diagnostic=e.detail||String(e.message||'').split('\n')[0].replace(/https?:\/\/\S+|wss?:\/\/\S+/g,'[URL]').split(process.env.BROWSERLESS_API_KEY||'__no_key__').join('[secret]').slice(0,240);
    return fail(e.stage==='account_selection'?'account_selection_failed':'scheduler_error','The Ford scheduler could not complete this read. No booking submission was attempted.',{failure_stage:e.stage||s?.stage||'browser_setup',failure_kind:e.kind||e.name||'connection_error',screen_headings:e.screen||[],diagnostic_detail:diagnostic});
  } finally {if(s)s.busy=false;active.delete(key);}
}

export async function shutdown(){await Promise.all([...sessions.values()].map(close));sessions.clear();}
