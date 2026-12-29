import {fillerFor,isFiller} from './emailRecovery.js';
import {confirmationChannel,submitReynolds} from './reynoldsSubmit.js';
import {chromium} from 'playwright-core';
import {phoneDigits} from './bookingStore.js';
import {accountTypeFor} from './accountType.js';
import {policyDecision, dealer, isServiceDate} from './policy.js';
import {menuMatch,clarifyVehicle,correctedVehicle,vehicleKey} from './vehicleMatch.js';
import {closestVehicle,machSpeech} from './reynoldsMatch.js';
import {concernParts,serviceDescription} from './serviceSpeech.js';
import {prepareServiceSummary} from './serviceSummary.js';
import {readbackFields} from './schedulerChoices.js';
import {parseTimeLabel} from './slots.js';
import {matchingSlots} from './appointmentPreferences.js';
import {availabilityDates,emptyAvailabilityPreference} from './availabilityWindow.js';

const fail=(status,extra={})=>({success:false,status,...extra});
const yes=x=>x===true||x==='true';
const key=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const lookup=i=>phoneDigits(i.caller_phone||i.lookup_phone);
const dateLabel=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-US',{dateStyle:'full',timeZone:'UTC'});
const toIso=d=>d.toISOString().slice(0,10);
// Batch adjacent, reversible form interactions in the remote browser.
// Only advance on an exact, visible control and a verified page transition.
// Account lookup, model matching and the final review stay independent.
async function formStep(page,step,values={}){
 return page.evaluate(async ({step,values})=>{
  const visible=e=>e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
  const list=selector=>Array.from(document.querySelectorAll(selector)).filter(visible);
  const ready=e=>e&&!e.closest('[disabled],[aria-disabled=true],[inert]')&&getComputedStyle(e).pointerEvents!=='none';
  const one=(selector,label)=>{
   const matches=list(selector).filter(e=>e.innerText.trim().toLowerCase()===label.toLowerCase());
   return matches.length===1&&ready(matches[0])?matches[0]:null;
  };
  const wait=async check=>{
   const limit=performance.now()+13000;
   while(performance.now()<limit){
    const found=check();if(found)return found;
    await new Promise(resolve=>setTimeout(resolve,50));
   }
   throw Error('form_transition_timeout_'+step);
  };
  const button=text=>one('button',text);
  if(step==='picker'){
   await wait(()=>button('Ford'));
   const brand=/^ford$/i.test(values.make)?button('Ford'):null;
   if(!brand)return 'vehicle_make';
   brand.click();
   await wait(()=>list('button').some(b=>/^20[0-9]{2}$/.test(b.innerText.trim())));
   const year=/^(19|20)[0-9]{2}$/.test(values.year)?button(values.year):null;
   if(!year)return 'vehicle_year';
   year.click();
   return 'vehicle_model';
  }
  if(step==='models'){
   await wait(()=>/select model/i.test(document.body.innerText));
   return wait(()=>{
    const names=list('button').map(e=>e.innerText.trim()).filter(x=>x&&!/^(back|menu|other|cancel|proceed|[0-9]+)$/i.test(x));
    return names.length&&names;
   });
  }
  if(step==='mileage'){
   if(values.model)(await wait(()=>button(values.model))).click();
   await wait(()=>list('#mileageText_input,#estMileageText_input').length);
   const vehicle=document.body.innerText.toLowerCase().replace(/[^a-z0-9]/g,'');
   if(!vehicle.includes(values.expected))return false;
   if(!values.manual){
    const estimated=await wait(()=>list('#estMilCheckbox')[0]||document.querySelector('#estMilCheckbox'));
    if(!estimated.checked&&ready(estimated))estimated.click();
    await wait(()=>estimated.checked);
    (await wait(()=>button('Proceed'))).click();
   }
   return true;
  }
  if(step==='services'){
   const checked=()=>document.querySelectorAll('input[id=ItemCheckbox]:checked').length;
   if(checked())return false;
   for(const [index,label] of values.labels.entries()){
    const title=one('h4[id=h4Card]',label);
    if(!title)return false;
    title.click();
    await wait(()=>checked()===index+1);
   }
   const proceed=await wait(()=>button('Proceed'));
   if(checked()!==values.labels.length)return false;
   proceed.click();
   return true;
  }
  if(step==='date'){
   const {prior,wanted,date,timezone}=values;
   const idle=()=>!list('[class*="LoadingProgress-module_loadingProgress"]').length;
   const days=()=>list('button[class*="Day-module_day"]:not([class*="_hidden"])');
   const caption=()=>list('[class*="DaySelectionHeader-module_headerText"]')[0]?.innerText.trim();
   const label=(d,timeZone='UTC')=>d.toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone});
   if(prior!==wanted){
    if(prior)(await wait(()=>button(prior))).click();
    await wait(()=>idle()&&days().length&&caption());
    const target=new Date(date+'T12:00:00Z');
    const month=new Date('1 '+caption()+' 12:00 UTC');
    if(!Number.isFinite(+month))throw Error('invalid_calendar_header');
    const direction=Math.sign(target-month);
    const started=performance.now();
    while(label(month)!==label(target)){
     const arrows=list('[class*="DaySelectionHeader-module_switchHeader"] button');
     const first=label(month)===label(new Date(),timezone);
     if(performance.now()-started>12000||!arrows.length||arrows.length>2||
      (arrows.length===1&&direction!==(first?1:-1)))throw Error('calendar_month_unreachable');
     const arrow=direction>0?arrows.at(-1):arrows[0];
     if(!ready(arrow))throw Error('calendar_month_disabled');
     arrow.click();
     month.setUTCMonth(month.getUTCMonth()+direction);
     await wait(()=>caption()===label(month)&&days().length&&idle());
    }
    const matches=days().filter(d=>d.innerText.trim()===String(target.getUTCDate()));
    if(matches.length!==1)throw Error('ambiguous_calendar_day');
    const day=matches[0];
    if(!ready(day))return null;
    // Disabled dates sometimes have enabled child buttons.
    for(let e=day;e&&!e.matches('[class*="DaySelection-module_week"]');e=e.parentElement){
     if(/disabled|unavailable|inactive/i.test(e.className)||getComputedStyle(e).pointerEvents==='none')return null;
    }
    day.click();
   }
   // Sample the label and slot rows together, after the date actually changed.
   return wait(()=>{
    if(days().length||!idle()||!button(wanted))return;
    const labels=list(values.labels+' > div').map(e=>e.innerText.trim());
    const rows=list(values.lists);
    if(!labels.length||rows.length!==labels.length)return;
    return {labels,rows:rows.map(r=>({text:r.innerText,times:Array.from(r.querySelectorAll('button')).filter(e=>visible(e)&&ready(e)).map(e=>e.innerText.trim())}))};
   });
  }
  throw Error('unknown_form_step');
 },{step,values});
}
const proceed=p=>p.getByRole('button',{name:/^proceed$/i}).click();
const days='button[class*="Day-module_day"]:not([class*="_hidden"]):visible';
const labelArea='[class*="CalendarSelectAppt_labelArea"]';
const lists='[class*="CalendarSelectAppt_timesList"]';
export function retryDelay(value,now=Date.now()){
 const v=String(value??'').trim();
 const delay=/^\d+$/.test(v)?Number(v)*1000:Date.parse(v)-now;
 return Number.isFinite(delay)&&delay>0?delay:30000;
}
export function transportRow(labels,option){
 const matches=labels.map((v,n)=>[key(v),n]).filter(([v])=>option==='dropoff'?['dropoff','iamdroppingoffmyvehicle'].includes(v):option==='wait'&&['wait','waiter','waiting','waitonsite','iamwaiting'].includes(v));
 return matches.length===1?matches[0][1]:-1;
}
const evRoutine=/^(?:there['’]s (?:a )?)?(?:(?:regular|routine|scheduled|standard|basic|general|ev|electric vehicle|\d+[ ,]?\d*[- ]mile)\s+)*maintenance(?: service)?$/i;
export function planServices(i,menu){
 const raw=String(i.service_concern||'');
 let {labels,unmatched}=serviceDescription(raw);
 let ev;
 if(i.vehicle_type==='Electric'||['mache','mustangmache'].includes(key(i.vehicle_model))){
  const parts=unmatched.split('; ').filter(Boolean);
  const symptoms=parts.filter(part=>!evRoutine.test(part));
  if(parts.length!==symptoms.length||labels.includes('The Works®')){
   labels=labels.filter(label=>label!=='The Works®');
   unmatched=symptoms.join('; ');
   ev=menu.find(c=>/^(?:ev|electricvehicle)(?:scheduled|routine)?maintenance$/.test(key(c)));
   if(ev)labels.push('EV Maintenance');
   else if(!labels.includes('Tire Rotation')){
    if(!menu.some(c=>key(c)==='tirerotation'))return fail('service_staff_required');
    return fail('ev_maintenance_choice');
   }
  }
  if(labels.includes('Oil Change'))return fail('service_staff_required');
 }
 const codes={
 'EV Maintenance':ev,
 'Oil Change':/full synthetic/i.test(raw)?'LOF FULL SYNTHETIC':'LUBE,OIL & FILTER',
 'Tire Rotation':'TIRE ROTATION',Wipers:'REPLACE WIPER BLADES',
 'CHECK ENGINE LAMP IS ON':'CK ENGINE LIGHT ON',Brakes:'BRAKE SERVICE',
 'The Works®':i.vehicle_type==='Gas'?'THE WORKS GAS':null,
 Battery:/replace|new battery/i.test(raw)?'BATTERY REPLACE':null,
 Filters:/cabin/i.test(raw)?'REPLACE CABIN FILT':/air filter/i.test(raw)?'AIR FILTER':null,
 'Wheel Alignment':/\b(?:two|2)[ -]wheel/i.test(raw)?'2 WHEEL ALIGNMENT':/\b(?:four|4)[ -]wheel/i.test(raw)?'4 WHEEL ALIGNMENT':null,
 'Tire Repair/Replace':/new tires|replace tires/i.test(raw)?'REPLACE TIRES':null};
 const selected=[];
 if(!labels.length&&!unmatched)return fail('service_required');
 let needsDiagnostic=!!unmatched||!labels.length;
 for(const name of labels){
  if(name==='Wheel Alignment'&&!codes[name]){
   const choices=menu.filter(x=>/WHEEL ALIGNMENT/i.test(x));
   if(choices.length>1)return fail('service_choice_required',{choices});
   if(choices.length===1){selected.push(choices[0]);continue;}
  }
  // The menu only offers a gas package. Match its core maintenance operations
  // separately for a diesel instead of adding an unrelated diagnostic.
  if(name==='The Works®'&&i.vehicle_type==='Diesel'){
   const maintenance=['lubeoilfilter','tirerotation'].map(k=>menu.find(v=>key(v)===k));
   if(maintenance.every(Boolean)){selected.push(...maintenance);continue;}
  }
  const choice=codes[name]&&menu.find(v=>key(v)===key(codes[name]));
  if(choice)selected.push(choice);else needsDiagnostic=true;
 }
 if(needsDiagnostic){
  const diagnostic=menu.find(v=>key(v)==='diagnostic');
  if(!diagnostic)return fail('service_staff_required');
  selected.push(diagnostic);
 }
 return {success:true,selected:[...new Set(selected)],needsDiagnostic};
}
export function profileMatch(vehicles,i){
 const find=vehicles.filter(v=>key(v)===key([i.vehicle_make,i.vehicle_model,i.vehicle_year].join(' ')));
 return find.length===1?find[0]:null;
}
// Keep the caller's vehicle in intake. Only the portal uses the saved card.
export function savedSelection(vehicles,i){
 const requested=key([i.vehicle_make,i.vehicle_model,i.vehicle_year].join(' '));
 const normal=x=>key(x).replace(/^fordtruck/,'ford').replace('superduty','');
 const label=vehicles.find(v=>key(v)===requested)||vehicles.find(v=>normal(v)===normal(requested))||vehicles[0];
 if(!label)return null;
 const [,name,year]=label.match(/^(.+) ((?:19|20)\d{2})$/)||[];
 if(!name)return null;
 return {name,year,alternate:normal(label)!==normal(requested)};
}
function vehicleDetails(s,i){
 const requested=[i.vehicle_year,i.vehicle_make,i.vehicle_model].join(' ');
 return {requested_vehicle:requested,vehicle_update_required:!!s.card?.alternate,
  verified_vehicle:s.card?s.card.year+' '+s.card.name:[i.vehicle_year,s.make,s.model].join(' ')};
}
// Only suggest one saved vehicle after confirming the callback number.
// An ambiguous answer falls back to ordinary intake, never a repeated guess.
export function profileIntake(s,i){
 if(!s||s.phone!==lookup(i)||!yes(i.caller_phone_confirmed)||!i.customer_name||
    accountTypeFor(i)!=='individual'||['cancel','reschedule'].includes(i.existing_action)||
    i.vehicle_model||i.vehicle_make||i.vehicle_year||s.profile?.vehicles?.length!==1)return null;
 const m=s.profile.vehicles[0].match(/^(Ford|Lincoln) ([a-z0-9 .-]{1,48}) ((?:19|20)\d\d)$/i);
 if(!m)return null;
 if(s.suggestion==='asked'&&i.intake_field==='saved_vehicle'){
  s.suggestion='answered';
  if(/^(?:yes|yes it is|yep|yeah|correct|that's right|that one|that's the one|it is)[.! ]*$/i.test(String(i.last_user_message||'').trim())){
   return {vehicle_make:m[1],vehicle_model:m[2],vehicle_year:m[3]};
  }
 }
 if(s.suggestion||i.intake_field==='vehicle_identity')return null;
 s.suggestion='asked';
 return {next_step:'contact_name',intake_field:'saved_vehicle',step_question:'Is this for the '+m[3]+' '+m[1]+' '+m[2]+'?'};
}

async function open(s){
 const response=await s.page.goto(s.url,{waitUntil:'domcontentloaded',timeout:15000});
 if(!response?.ok()||new URL(s.page.url()).origin!==new URL(s.url).origin)throw Error('portal_unavailable');
 // The app shell can load well before the interactive form. Wait in the
 // same background session rather than dropping a still-loading page.
 await s.page.locator('#phoneEmail_input').waitFor({timeout:20000});
 Object.assign(s,{stage:'entry',profile:null,card:null,saved:false,identity:null,plan:null,contactOffer:null,firstOpen:null,day:null,offer:null});
}
async function identify(s,i){
 const phone=lookup(i);
 if(!/^\d{10}$/.test(phone))return fail('lookup_phone_required');
 if(s.phone!==phone&&s.stage!=='entry'){s.suggestion=null;await open(s);}
 if(s.profile)return s.profile;
 const p=s.page;
 await p.locator('#phoneEmail_input').fill(phone);
 await p.getByRole('button',{name:/^let.s go$/i}).click();
 await p.getByText(/Which vehicle are you servicing|new here|upcoming appointment/i).first().waitFor({timeout:12500});
 const body=await p.locator('body').innerText();
 s.phone=phone;
 const found=/Which vehicle are you servicing/i.test(body);
 if(!found&&!/couldn.t find you using|didn.t find you/i.test(body))return fail('appointment_management_required');
 const vehicles=found?await p.locator('h4:visible').evaluateAll(es=>es.filter(e=>!/^Add New Vehicle$/i.test(e.innerText)).map(e=>{
  let el=e;while(el&&!/\b(19|20)\d\d\b/.test(el.innerText))el=el.parentElement;
  const years=el?.innerText.match(/\b(19|20)\d\d\b/g);
  return years?.length===1?e.innerText.trim()+' '+years[0]:null;
 }).filter(Boolean)):[];
 s.stage='profile';
 s.profile={success:true,status:found?'profile_found':'not_found',profile_found:found,vehicles};
 return s.profile;
}
export function reynoldsModel(i,choices){
 if(key(i.vehicle_make)==='ford'&&/^truck/.test(key(i.vehicle_model))){
  const exact=choices.filter(v=>key(v)===key(i.vehicle_model).replace(/^truck/,''));
  if(exact.length===1)return exact[0];
 }
 if(key(i.vehicle_make)==='lincoln'&&/^navigator(?:long|l|reservelong|reservel|longreserve|lreserve|longwheelbase|lwb)$/.test(key(i.vehicle_model))){
  const l=choices.filter(x=>key(x)==='navigatorl');
  return l.length===1?l[0]:null;
 }
 const match=menuMatch('vehicle_model',i,choices);
 if(match)return match;
 if(key(i.vehicle_make)!=='ford')return null;
 const normalize=x=>key(x).replace('superduty','');
 const truck=normalize(i.vehicle_model);
 if(!/^f(?:250|350|450|550|600)(?:srw|drw)?$/.test(truck))return null;
 const models=choices.filter(c=>normalize(c)===truck||normalize(c).replace(/(?:srw|drw)$/,'')===truck);
 return models.length===1?models[0]:null;
}
export function contactNames(i){
 const fleet=accountTypeFor(i)==='business';
 const name=String((fleet?i.business_name:i.customer_name)||'').trim().split(/\s+/);
 if(!name[0]||/^(?:none|null|undefined|unknown)$/i.test(name[0]))return null;
 if(name.length===1)return fleet?[name[0],'Fleet']:null;
 return [name[0],name.slice(1).join(' ')];
}
function clarifyStep(issue){
 return fail('vehicle_clarification_required',{next_step:'contact_name',intake_field:'vehicle_correction',step_question:issue.question,vehicle_choices:issue.choices});
}
async function needVehicle(s,i,field,choices,suggestion){
 const issue=suggestion||await clarifyVehicle(field,i,choices,s.vehicleHelper);
 if(field==='vehicle_model'&&!issue.candidate)issue.question='I couldn’t match that model for '+i.vehicle_year+'. What year and model should I use?';
 s.issue={...issue,key:vehicleKey(i),phone:lookup(i)};
 return clarifyStep(s.issue);
}
// Saved vehicle cards and summary labels can contain the same text as the
// active picker. Match only visible buttons, regardless of icon alt text.
const picker=(p,label)=>p.locator('button:visible').filter({hasText:new RegExp('^\\s*'+label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*$','i')});
async function selectValue(p,field,i){
 const label=String(i[field]);
 const button=picker(p,label);
 if(await button.count()===1){await button.click({timeout:15000});return {value:label};}
 await picker(p,'Other').click();
 await p.locator('[aria-haspopup=listbox]:visible,[role=combobox]:visible').last().click();
 const items=p.locator('[role=option]:visible');
 await items.first().waitFor();
 const choices=(await items.allInnerTexts()).map(x=>x.trim()).filter(Boolean);
 const value=menuMatch(field,i,choices);
 if(value)await p.getByRole('option',{name:value,exact:true}).click();
 return {value,choices};
}
// Some saved vehicles have an intermediate recalls screen after mileage.
export async function enterServiceMenu(p){
 const cards=p.locator('h4[id=h4Card]:visible').first();
 const skip=p.getByText(/^Skip$/i,{exact:true}).and(p.locator(':visible')).first();
 await cards.or(skip).first().waitFor({timeout:13000});
 if(await cards.isVisible())return true;
 const empty=p.getByText(/^No recalls (?:were )?found for your vehicle[.!]?$/i).and(p.locator(':visible')).first();
 try{await empty.or(cards).first().waitFor({timeout:3500});}
 catch(e){if(e.name==='TimeoutError')return false;throw e;}
 if(!await cards.isVisible()){
  if(!await empty.isVisible())return false;
  await skip.click();
  await cards.waitFor({timeout:12000});
 }
 return true;
}
async function vehicle(s,i){
 const p=s.page,profile=await identify(s,i);
 if(!profile.success)return profile;
 const saved=savedSelection(profile.vehicles,i);
 s.card=saved;
 let make=i.vehicle_make,model=i.vehicle_model;
 if(saved){
  const cards=p.getByRole('heading',{name:saved.name,exact:true});
  // Different model years can share the same heading.
  const index=await cards.evaluateAll((es,year)=>es.findIndex(e=>{
   let el=e;while(el&&!/\b(19|20)\d\d\b/.test(el.innerText))el=el.parentElement;
   return el?.innerText.includes(year);
  }),saved.year);
  if(index<0)return fail('vehicle_mismatch');
  await cards.nth(index).click();
 }else{
  await p.getByText(profile.profile_found?/^Add New Vehicle$/i:/^I.m New Here$/i).click();
  if(machSpeech(i)&&(key(make)!=='ford'||Number(i.vehicle_year)<2021)){
   await picker(p,'Ford').waitFor();
   const match=await closestVehicle('vehicle_make',i,['Ford'],s.vehicleHelper);
   if(!match.value)return needVehicle(s,i,'vehicle_make',['Ford'],match.issue);
   make=match.value;model=match.model;
  }
  const next=await formStep(p,'picker',{make:String(make),year:String(i.vehicle_year)});
  if(next==='vehicle_make'){
   const brand=await selectValue(p,'vehicle_make',i);
   if(!brand.value){
    const match=await closestVehicle('vehicle_make',i,['Ford',...brand.choices],s.vehicleHelper);
    if(!match.value||!brand.choices.includes(match.value))return needVehicle(s,i,'vehicle_make',match.issue.choices,match.issue);
    await p.getByRole('option',{name:match.value,exact:true}).click();
    brand.value=match.value;
   }
   make=brand.value;
   await p.locator('button:visible').filter({hasText:/^\s*20\d\d\s*$/}).first().waitFor({timeout:15000});
  }
  if(next!=='vehicle_model'){
   const year=await selectValue(p,'vehicle_year',i);
   if(!year.value)return needVehicle(s,i,'vehicle_year',year.choices);
  }
  const choices=await formStep(p,'models');
  const request={...i,vehicle_make:make,vehicle_model:model};
  model=reynoldsModel(request,choices);
  if(!model){
   const match=await closestVehicle('vehicle_model',request,choices,s.vehicleHelper);
   if(!match.value){
    if(!match.issue.candidate)match.issue.question='Could you confirm the year and model? I couldn’t find that combination.';
    return needVehicle(s,i,'vehicle_model',choices,match.issue);
   }
   model=match.value;
  }
 }
 s.model=model;s.make=make;s.issue=null;
 const miles=String(i.vehicle_mileage||'').replace(/,/g,'');
 const manual=!saved?.alternate&&/^\d{1,7}$/.test(miles);
 if(!await formStep(p,'mileage',{model:saved?null:model,expected:key(saved?saved.name+saved.year:make+model+i.vehicle_year),manual}))return fail('vehicle_mismatch');
 if(manual){
  await p.locator('#mileageText_input:visible,#estMileageText_input:visible').fill(miles);
  await proceed(p);
 }
 if(!await enterServiceMenu(p))return fail('policy_handoff',{target:'service'});
 s.stage='services';s.saved=!!saved;
 return {success:true};
}

function clarifyWork(s,i,kind,question){
 s.question={kind,phone:lookup(i),concern:i.service_concern,transport:i.transport_option,vehicle:vehicleKey(i)};
 return fail('service_clarification_required',{service_recovery_question:question,service_recovery_action:'clarify',intake_field:'service_correction'});
}
export function resolveWork(question,i){
 const reply=String(i.last_user_message||i.service_recovery_answer||'').trim();
 if(question.kind==='ev_maintenance'){
  if(/^(?:yes|sure|ok(?:ay)?|that works|yeah|yep|please|tire rotation)\b/i.test(reply)&&!/\b(?:no|not|skip|don't|instead)\b/i.test(reply)){
   const rest=concernParts(question.concern).filter(part=>!evRoutine.test(part)&&!/^the works(?: package)?$/i.test(part));
   const work=['tire rotation for routine EV maintenance',...rest];
   return {service_concern:work.join(', ')};
  }
  if(i.service_concern&&i.service_concern!==question.concern)return {service_concern:i.service_concern};
  return {next_step:'account_support',status:'unresolved_service_choice'};
 }
 if(question.kind==='transport'){
  const option=/^(?:yes|sure|ok(?:ay)?|that works|yeah)\b/i.test(reply)&&!/\b(?:no|not|wait)\b/i.test(reply)?'dropoff':i.transport_option;
  if(option==='dropoff')return {transport_option:option};
 }else{
  if(i.service_concern&&i.service_concern!==question.concern&&!/\balignment\b/i.test(i.service_concern))return {service_concern:i.service_concern};
  const pick=reply.match(/\b(two|four|2|4)(?:[ -]wheel)?\b/gi)||[];
  if(pick.length===1&&!/\b(?:not|no|instead of)\b/i.test(reply)){
   const size=/^(two|2)/i.test(pick[0])?'two':'four';
   return {service_concern:question.concern.replace(/\b(?:(?:two|four|2|4)[ -])?(?:wheel )?alignment\b/i,size+' wheel alignment')};
  }
 }
 return {next_step:'account_support',status:'unresolved_service_choice'};
}
async function selectWork(s,i){
 const p=s.page;
 const menu=await p.locator('h4[id=h4Card]:visible').allInnerTexts();
 const plan=planServices(i,menu);
 if(plan.status==='ev_maintenance_choice')return clarifyWork(s,i,'ev_maintenance','For routine EV maintenance, I can schedule a tire rotation. Would you like that?');
 if(plan.status==='service_choice_required'){
  if(!['2wheelalignment','4wheelalignment'].every(k=>plan.choices.some(x=>key(x)===k)))return fail('service_staff_required');
  return clarifyWork(s,i,'alignment','Would you like a two-wheel or four-wheel alignment?');
 }
 if(!plan.success)return plan;
 if(!await formStep(p,'services',{labels:plan.selected}))return fail('service_mismatch');
 await p.locator(days).first().waitFor({timeout:12000});
 s.plan=plan;s.stage='calendar';
 return {success:true};
}
async function dayGrid(s,date){
 const result=await formStep(s.page,'date',{
  date,prior:s.day?dateLabel(s.day):null,wanted:dateLabel(date),timezone:dealer.timezone,
  labels:labelArea,lists
 });
 s.day=result?date:null;
 return result;
}
async function findSlots(s,i){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:dealer.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const earliest=i.preferred_date==='earliest'||(!i.preferred_date&&yes(i.earliest_requested));
 const from=earliest?today:i.preferred_date;
 if(!/^\d{4}-\d\d-\d\d$/.test(from)||from<today||!Number.isFinite(Date.parse(from))||toIso(new Date(from))!==from)return fail('invalid_date');
 const reused=!!s.day,seen=[];
 s.offer=null;
 let times=[],verifiedRow,options=[];
 const start=Date.now();
 const window=availabilityDates(from,earliest);
 // The same calendar grid contains both transport rows. Reuse a previous
 // first open date only when earlier days were disabled for every row.
 if(earliest&&s.day&&s.firstOpen===s.day&&window.includes(s.day))window.splice(0,window.indexOf(s.day));
 for(const date of window){
  if(Date.now()-start>10000)break;
  if(!isServiceDate(date))continue;
  const grid=await dayGrid(s,date);
  if(!grid)continue;
  if(earliest&&!seen.length)s.firstOpen=date;
  seen.push(date);
  const {labels,rows}=grid;
  const n=transportRow(labels,i.transport_option);
  options=['wait','dropoff'].filter(k=>transportRow(labels,k)>=0);
  if(n<0){
   if(i.transport_option==='wait'&&options.includes('dropoff'))return {...clarifyWork(s,i,'transport','I can only see drop-off for this work. Would that work for you?'),transport_options:options,available_slots:[]};
   return fail('no_availability',{transport_options:options,available_slots:[]});
  }
  const row=rows[n];
  const valid=row.times.filter(x=>parseTimeLabel(x));
  if(!valid.length&&!/no .*times|unavailable|no .*appointments/i.test(row.text))return fail('calendar_unverified');
  times=matchingSlots(valid,i);verifiedRow=n;
  if(times.length)break;
 }
 if(!seen.length)return fail('no_availability',{available_slots:[],availability_search_exhausted:earliest});
 const date=seen.at(-1),time=times.includes(i.preferred_time)?i.preferred_time:times[0]||'none';
 // Freeze what was offered so a late model response cannot change the approved notes.
 const fields=readbackFields({...i,preferred_time:time},date);
 if(times.length)s.offer={date,times,row:verifiedRow,transport:i.transport_option,summary:fields.service_summary};
 return {success:true,status:times.length?'availability_found':'no_availability',verified_services:s.plan.selected,
  service_labels:s.plan.selected.join('|'),booking_notes:fields.service_summary,verified_transport:i.transport_option,
  ...vehicleDetails(s,i),transport_options:options,
  preferred_date:date,preferred_time:time,available_slots:times,calendar_reused:reused,searched_dates:seen,
  readback_confirmed:false,earliest_requested:false,calendar_date_selected:!!times.length,timezone:dealer.timezone,
  ...fields,...(!times.length?emptyAvailabilityPreference(i,earliest):{})};
}
// Notes enrich the selected operations. The review screen may have no editor.
export async function optionalComments(p,summary){
 try{
  const field=p.locator('textarea:visible');
  const named=p.locator('textarea:is([name*=comment i],[id*=comment i],[name*=note i],[id*=note i],[placeholder*=comment i],[aria-label*=comment i]):visible');
  const editor=await named.count()===1?named:field;
  if(await editor.count()!==1)return 'unavailable';
  const opts={timeout:750};
  if(!await editor.isEditable(opts))return 'unavailable';
  await editor.fill(summary,opts);
  return await editor.inputValue(opts)===summary?'filled':'mismatch';
 }catch(error){
  if(p.isClosed()||/browser has been closed|target closed/i.test(error.message))throw error;
  return 'unavailable';
 }
}
async function review(s,i,retried=false){
 const p=s.page,o=s.contactOffer||s.offer;
 if(!o||s.day!==i.preferred_date||o.date!==i.preferred_date||o.transport!==i.transport_option||!o.times.includes(i.preferred_time))return fail('selection_changed');
 if(!s.contactOffer){
  const labels=await p.locator(labelArea+' > div').allInnerTexts();
  if(transportRow(labels,i.transport_option)!==o.row)return fail('transport_changed');
  const button=p.locator(lists).nth(o.row).getByRole('button',{name:i.preferred_time,exact:true});
  await button.click();
  await proceed(p);s.offer=null;
 }
 const final=p.getByText(/review your options|one last time before we add your appointment|review your appointment/i).and(p.locator(':visible')).first();
 const contact=p.getByText(/Almost There/i).and(p.locator(':visible')).first();
 await contact.or(final).first().waitFor({timeout:12000});
 const enteredContact=await contact.isVisible();
 if(enteredContact){
  s.stage='contact';
  const name=contactNames(i);
  if(!name&&accountTypeFor(i)==='business')return fail('business_contact_mapping_required');
  if(!name||!/^\S+@\S+\.\S+$/.test(i.customer_email||''))return fail('contact_required');
  for(const [selector,value] of [['#firstName_input',name[0]],['#lastName_input',name.slice(1).join(' ')],['#phoneNumber_input',lookup(i)],['#email_input',i.customer_email]]){
   const f=p.locator(selector);
   await f.fill(value);
   const actual=await f.inputValue();
   if(selector==='#phoneNumber_input'?phoneDigits(actual)!==value:actual!==value)return fail('contact_mismatch');
  }
  await proceed(p);
  const used=p.getByText(/^Email Used$/i).and(p.locator(':visible')).first();
  await final.or(used).first().waitFor({timeout:15000});
  if(await used.isVisible()){
   await picker(p,'Try Again').click();
   await p.locator('#email_input:visible').waitFor();
   s.contactOffer={...o,times:[i.preferred_time]};
   // The slot is still on the contact form. Never re-click Add Appointment.
   if(!retried&&i.call_id&&!isFiller(i.customer_email)){
    const result=await review(s,{...i,customer_email:fillerFor(i.call_id)},true);
    return {...result,email_fallback:true};
   }
   return fail('email_in_use',{submitted:false,next_step:accountTypeFor(i)==='business'?'business_email':'contact_email',
    preferred_date:o.date,preferred_time:i.preferred_time,verified_services:s.plan.selected});
  }
 }
 s.contactOffer=null;s.stage='review';
 // Reynolds pads a single-digit day on review but not on the calendar.
 const body=key((await p.locator('body').innerText()).replace(/(\b[A-Za-z]+,\s+[A-Za-z]+\s+)0([1-9],\s+\d{4}\b)/g,'$1$2'));
 const vehicleParts=s.card?[s.card.name,s.card.year]:[s.make,s.model,i.vehicle_year];
 if(![...s.plan.selected,dateLabel(s.day),i.preferred_time,...vehicleParts].every(x=>body.includes(key(x))))return fail('review_mismatch');
 if(!s.saved||enteredContact){
  const name=contactNames(i);
  if(!name)return fail('contact_required');
  const values=await p.locator('input:visible').evaluateAll(inputs=>Object.fromEntries(inputs.map(f=>[f.id,f.value])));
  if(values.firstName_input!==name[0]||values.lastName_input!==name[1]||
     phoneDigits(values.phoneNumber_input)!==lookup(i)||values.emailAddress_input!==i.customer_email)
   return fail('review_contact_mismatch',{missing:['firstName_input','lastName_input','phoneNumber_input','emailAddress_input'].filter(k=>!values[k])});
 }
 const booking_notes=o.summary+(yes(i.wait_requested)?' Customer requests to wait on site. Scheduled as drop-off.':'');
 const notes_status=await optionalComments(p,booking_notes);
 return {success:true,status:'review_ready',submitted:false,booking_notes,notes_status,contact_checked:!s.saved||enteredContact,verified_services:s.plan.selected,verified_transport:o.transport,
  preferred_date:o.date,preferred_time:i.preferred_time,existing_vehicle:s.saved,...vehicleDetails(s,i)};
}

export function createReynolds({env=process.env,connect=async()=>{
 const region=env.BROWSERLESS_REGION||'production-sfo.browserless.io';
 if(!env.BROWSERLESS_API_KEY||!/^[a-z0-9.-]+\.browserless\.io$/.test(region))throw Error('browser_config');
 return chromium.connectOverCDP('wss://'+region+'/chromium?token='+encodeURIComponent(env.BROWSERLESS_API_KEY)+'&timeout=300000',{timeout:10000});
},now=Date.now,vehicleHelper}={}){
 const sessions=new Map();
 let blockedUntil=0;
 const limited=()=>fail('rate_limited',{retry_after_seconds:Math.ceil((blockedUntil-now())/1000)});
 async function close(s){
  if(sessions.get(s.id)===s)sessions.delete(s.id);
  await s.browser?.close().catch(()=>{});
 }
 async function execute(s,op,i){
  if(op==='close'){await close(s);return {success:true,status:'session_closed'};}
  if(now()<blockedUntil)return limited();
  if(!s.page){
   const url=new URL(env.LYNNWOOD_REYNOLDS_URL);
   if(url.origin!=='https://r7604913.m.reyrey.net'||url.pathname!=='/service-portal/'||!url.searchParams.get('token'))throw Error('portal_config');
   s.url=url.href;
   s.browser=await connect();
   s.page=await s.browser.newPage({timezoneId:dealer.timezone,locale:'en-US'});
   s.page.setDefaultTimeout(8500);
   s.page.on('response',r=>{
    if(r.status()===429&&new URL(r.url()).origin===url.origin){
     blockedUntil=Math.max(blockedUntil,now()+retryDelay(r.headers()['retry-after'],now()));
     void s.page.close().catch(()=>{});
    }
   });
   await open(s);
  }
  if(op==='lookup')return identify(s,i);
  // The same invalid vehicle can arrive from several background policy turns before
  // the caller hears the question. Reuse that result until a vehicle field changes.
  if(s.issue?.phone===lookup(i)&&s.issue.key===vehicleKey(i)&&op!=='review')return clarifyStep(s.issue);
  if(s.issue&&s.stage==='profile')await open(s);
  if(s.issue)s.issue=null;
  if(s.choice?.phone===lookup(i)&&s.choice.vehicle===vehicleKey(i)&&i.service_concern===s.choice.before)i={...i,service_concern:s.choice.after};
  if(s.choice&&i.service_concern&&i.service_concern!==s.choice.after)s.choice=null;
  const vehicleId=JSON.stringify([lookup(i),accountTypeFor(i),i.vehicle_make,i.vehicle_year,i.vehicle_model,i.vehicle_mileage,i.vehicle_type]);
  const work=String(i.service_concern||'').trim();
  const changed=(s.identity&&s.identity!==vehicleId)||(s.plan&&work&&work!==s.work);
  if(op==='review'||op==='book'){
   if(changed||!work||work!==s.work||(s.stage!=='calendar'&&!(s.stage==='contact'&&s.contactOffer)))return fail('selection_changed');
   const checked=await review(s,i);
   if(checked.email_fallback)i={...i,customer_email:fillerFor(i.call_id),confirmation_method:yes(i.sms_consent)?'Text':'Email'};
   if(op==='review'||!checked.success)return checked;
   s.stage='submitting';
   const result=await submitReynolds(s.page,i,checked);
   if(result.status==='booked'&&result.submitted===true&&result.appointment_confirmed===true&&yes(i.wait_requested))
    result.advisor_note=checked.booking_notes;
   await close(s);
   return result;
  }
  // A policy turn for a corrected email may warm the browser again. Keep
  // the contact form and slot unless the caller actually changed the booking.
  if(!changed&&op==='prepare'&&s.stage==='contact'&&s.contactOffer)return {success:true,status:'contact_ready'};
  if(changed||s.stage==='review'||s.stage==='contact')await open(s);
  if(!/^\d{10}$/.test(lookup(i)))return op==='prepare'?{success:true,status:'entry_ready'}:fail('lookup_phone_required');
  if(!s.profile||s.phone!==lookup(i)){const r=await identify(s,i);if(!r.success)return r;}
  if(!i.vehicle_make||!i.vehicle_year||!i.vehicle_model)return op==='prepare'?s.profile:fail('vehicle_required');
  if(s.stage==='profile'){
   const r=await vehicle(s,i);
   if(!r.success){await open(s);return r;}
   s.identity=vehicleId;
  }
  if(!work||op==='prepare'&&!yes(i.service_complete))return op==='prepare'?{success:true,status:'services_ready'}:fail('service_required');
  // The policy turn usually started this already. Resolved corrections get their own summary.
  void prepareServiceSummary(i);
  if(s.stage==='services'){
   const r=await selectWork(s,i);
   if(!r.success){if(r.status==='service_mismatch')await open(s);return r;}
   s.work=work;
  }
  return op==='prepare'?{success:true,status:'calendar_ready'}:findSlots(s,i);
 }
 function operate(op,i){
  const id=String(i.call_id||'').trim();
  if(!id||id.includes('{{'))return fail('call_id_required');
  if(op==='book'&&env.SCHEDULER_PROVIDER==='reynolds-live'){
   if(!yes(i.readback_confirmed)||!confirmationChannel(i))return fail('confirmation_required',{submitted:false});
  }else if(!['lookup','prepare','availability','review','close'].includes(op))return fail('reynolds_preview_only');
  if(op!=='close'){
   if(['cancel','reschedule'].includes(i.existing_action))return fail('use_existing_change_flow');
   if(i.transport_option==='pickup')return fail('policy_handoff',{target:'service'});
   const policy=policyDecision(i);
   if(op!=='lookup'&&policy.action!=='schedule')return fail('policy_'+policy.action,{policy});
   if(now()<blockedUntil)return limited();
  }
  let s=sessions.get(id);
  if(!s){
   if(op==='close')return {success:true,status:'session_closed'};
   if(op==='review'||op==='book')return fail('selection_changed');
   s={id,vehicleHelper,tail:Promise.resolve(),pending:0};sessions.set(id,s);
  }
  s.pending++;
  const job=s.tail.then(async()=>{
   if(sessions.get(id)!==s)return fail('session_closed');
   try{return await execute(s,op,i);}
   catch(e){
    await close(s);
    return now()<blockedUntil?limited():fail('scheduler_error',{failure_stage:s.stage||'entry',failure_kind:e.name});
   }finally{s.touched=now();s.pending--;}
  });
  s.tail=job;
  if(op==='prepare'&&yes(i.background_prepare))return {success:true,status:'preparing'};
  return job;
 }
 const reap=setInterval(()=>{for(const s of sessions.values())if(!s.pending&&now()-s.touched>120000)void close(s);},15000);
 reap.unref();
 function vehicleIntake(i){
  const s=sessions.get(String(i.call_id)),issue=s?.issue;
  // A background search cannot interpret a confirmation-method answer as
  // acceptance of drop-off or an alignment choice.
  if(s?.question&&s.question.phone===lookup(i)&&s.question.vehicle===vehicleKey(i)&&
     i.intake_field==='service_correction'&&i.last_user_message){
   const q=s.question;s.question=null;
   const change=resolveWork(q,i);
   if(change.next_step)return change;
   if(change.service_concern)s.choice={phone:lookup(i),vehicle:vehicleKey(i),before:q.concern,after:change.service_concern};
   Object.assign(i,change);
  }
  if(!issue||issue.phone!==lookup(i))return;
  if(i.intake_field==='vehicle_correction'){
   const patch=correctedVehicle(issue,i);
   if(issue.model==='Mustang Mach-E'&&patch.vehicle_year>=2021&&/^(?:(?:it['’]s|a|it is|the year is) )*(?:20\d\d)[.! ]*$/i.test(i.last_user_message)&&
      key(i.vehicle_model)===key(issue.state.vehicle_model)&&key(i.vehicle_make)===key(issue.state.vehicle_make)){
    patch.vehicle_make=issue.candidate;patch.vehicle_model=issue.model;
   }
   Object.assign(i,patch);
   s.issue=null;
   if(issue.key===vehicleKey(i))return {next_step:'account_support',status:'vehicle_unresolved'};
   i.intake_field='vehicle_identity';
  }else if(issue.key===vehicleKey(i))return clarifyStep(issue);
 }
 function savedContact(i){
  const s=sessions.get(String(i.call_id));
  return !!(s?.profile&&s.phone===lookup(i)&&yes(i.caller_phone_confirmed)&&accountTypeFor(i)==='individual'&&savedSelection(s.profile.vehicles,i));
 }
 return {operate,vehicleIntake,savedContact,profileStep:i=>profileIntake(sessions.get(String(i.call_id)),i),lookupProfile:i=>operate('lookup',i),browserStats:()=>({active_sessions:sessions.size,rate_limited:blockedUntil>now()}),
  shutdown:async()=>{clearInterval(reap);await Promise.all([...sessions.values()].map(s=>close(s)));}};
}
