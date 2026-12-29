import {evidenceMatches} from './selection.js';
import {key,vehicleAliases,uniqueModel} from './resolution.js';
import { chromium } from 'playwright-core';
import {randomUUID} from 'node:crypto';
import {bookingFingerprint, schedulingPolicy, allowedServiceSlot, inspectConfirmation} from './bookingGate.js';

// Only fall back across a trim boundary, never to a different model or a sibling trim.
export function modelCandidates(input) {
  const model=vehicleAliases(input).trim().replace(/\s+/g,' ').toLowerCase();
  const subaru=input.vehicle_make.trim().toLowerCase()==='subaru';
  const legacy=subaru && +input.vehicle_year>=2002 && +input.vehicle_year<=2014;
  const result=[model];
  if(legacy && /^wrx(?: sti)?$/.test(model)) result.push('impreza '+model);
  const parts=model.replace(/[- ](sport|premium|touring|limited|edition)$/,' $1').split(' ');
  const trims=/^(?:xl|xlt|lx|ex|exl|xle|slt|sel|denali|laramie|sr5|sport|premium|limited|touring|wilderness|onyx|edition|base|standard|select|platinum|luxury|deluxe|elite|trail|signature|ultimate|special|automatic|manual|awd|fwd|4wd|xt|xs|rs|l|s|se|sel|sl|le|xle|xse|lx|ex|ex-l|lt|ltz|sv|sr|sr5|trd|gt|st|t|[1-9]\.\d(?:i|l|x|xt|t|r)?)$/;
  while(parts.length>1 && trims.test(parts.at(-1))) {
    parts.pop();
    const base=parts.join(' ');
    result.push(base);
    if(legacy && base==='wrx') result.push('impreza wrx');
  }
  if(subaru){
    for(const item of [...result]){
      const m=item.match(/^(?:xv[ -]?)?cross?[ -]?trek( hybrid)?$/);
      if(m) for(const prefix of ['crosstrek','xv crosstrek']){
        const alias=prefix+(m[1]||'');
        if(!result.includes(alias))result.push(alias);
      }
    }
  }
  return result;
}

export function matchVehicleModel(input, options) {
  return uniqueModel(modelCandidates(input),options);
}

// Mileage checkups have no catalog checkbox. Preserve the caller's
// interval when voice extraction leaves General Service empty.
export function generalServiceNote(input) {
  const general = input.general_service_notes === undefined ? input.service_notes : input.general_service_notes;
  if (String(general ?? '').trim() || input.services.length || !/^subaru$/i.test(input.vehicle_make)) return general;
  const note = String(input.service_notes ?? '').trim();
  if(/^(?:(?:regular|scheduled|periodic|routine|general|factory|recommended|preventive)[, ]+)*maintenance(?: service)?[.!]?$/i.test(note))return note;
  return /\bcheck[\s‐‑–-]*ups?\b/i.test(note) ? note : general;
}

const preparedSessions = new Map();
const availabilitySessions = new Map();
const searchKey = x => JSON.stringify([x.vehicle_year,x.vehicle_make,x.vehicle_model,x.vehicle_mileage??'', [...x.services].sort(),x.service_notes||'',x.general_service_notes??null,x.parts_arrived??null,x.transport]);
async function closeSession(s) {clearTimeout(s.timer);await s.context.close().catch(()=>{});await s.browser.close().catch(()=>{});}
// Portal reference only. The server-issued preparation UUID has been consumed
// before submission. Never expose it as an appointment on a preview or failure.
export function confirmedFields(result, sessionId) {
  if(result?.success!==true || result.status!=='booked') return {};
  const id=sessionId || randomUUID();
  const fields={appointment_id:'rpa-submission:'+id};
  const {date,time}=result.appointment;
  const match=/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time);
  if(match){
    const hour=Number(match[1])%12+(match[3].toUpperCase()==='PM'?12:0);
    // Fort Myers service hours are after the DST transition on either change date.
    const zone=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'longOffset'})
      .formatToParts(new Date(date+'T16:00:00Z')).find(p=>p.type==='timeZoneName')?.value;
    if(/^GMT-0[45]:00$/.test(zone)) fields.appointment_datetime=date+'T'+String(hour).padStart(2,'0')+':'+match[2]+':00'+zone.slice(3);
  }
  return fields;
}

// Keep rejection diagnostics limited to known categories. The response can contain PII.
export function rejectionCategory(text) {
  const message=String(text||'').slice(0,8192);
  if(/slot.{0,50}(unavailable|taken|expired)|no longer available|time.{0,30}(not available|past)/i.test(message))return 'availability';
  if(/duplicate|already (has|exists|scheduled)/i.test(message))return 'existing_appointment';
  if(/session.{0,20}(invalid|expired)|expired.{0,20}session/i.test(message))return 'session';
  if(/invalid.{0,25}e-?mail|e-?mail.{0,30}(invalid|required|valid|format)/i.test(message))return 'email';
  if(/phone.{0,30}(invalid|required|valid|format)|invalid.{0,25}phone/i.test(message))return 'phone';
  if(/service.{0,30}(invalid|required|select)|select.{0,20}service/i.test(message))return 'services';
  if(/(mileage|vehicle|vin\b).{0,20}(required|invalid)/i.test(message))return 'vehicle';
  return 'unclassified';
}

export async function submitPrepared(s, input) {
 const {page, chosen, dateLabel}=s;
 let attempted=false;
 try {
           if (!input.contact) throw Error('contact_required');

          const confirm=page.locator('button[ng-click="confirm.confirm()"]:visible').first();
          if (await confirm.count() !== 1 || !await confirm.isEnabled()) throw Error('confirm_control_unavailable');
          // Once a click is attempted the outcome is unknown until independently verified.
          // Never retry automatically, and never report success based on a click.
          attempted=true;
          const responses={};
          const rejection=new Promise(resolve=>{
            page.on('response',response=>{
              const path=new URL(response.url()).pathname;
              if(response.request().method()!=='POST' || !['/api/appt/confirm','/api/appt/complete/get'].includes(path))return;
              responses[path==='/api/appt/confirm'?'confirm':'complete']=response.status();
              if(response.status()>=400)responses.failed=true;
              console.log('SUBMISSION_RESPONSE',JSON.stringify({method:'POST',path,status:response.status()}));
              if(path==='/api/appt/confirm' && response.status()===400)resolve(response);
            });
          });
          await confirm.click({timeout:15000,noWaitAfter:true});
          // The header renders before the async service sidebar. Wait for all
          // matching details, rather than rejecting an incompletely rendered page.
          const expected={dateLabel,time:input.target_time,transport:input.transport,vehicle:`${input.vehicle_year} ${input.vehicle_make} ${s.selectedVehicleModel||input.vehicle_model}`,services:s.selectedServices||input.services,first:input.contact.first_name,last:input.contact.last_name};
          const failed=await Promise.race([
            rejection,
            page.waitForFunction(inspectConfirmation,{expected},{timeout:15000}).then(()=>null,()=>null)
          ]);
          if(failed){
            const body=await Promise.race([failed.text().catch(()=>''),new Promise(r=>setTimeout(()=>r(''),1200))]);
            const reason=rejectionCategory(body);
            console.warn('SCHEDULER_REJECTION',JSON.stringify({status:400,reason}));
            return {success:false,status:'scheduler_rejected',reason,message:'Scheduler returned HTTP 400. Transfer for review with consent. Do not retry.'};
          }
          const checks=await page.evaluate(inspectConfirmation,{expected,report:true});
          const verified=evidenceMatches(checks,responses,expected);
          console.log('CONFIRMATION_CHECK',JSON.stringify(checks));
          if(verified) {
            const result={success:true,status:'booked',appointment:{date:chosen.date,time:chosen.time,transport:input.transport,vehicle:`${input.vehicle_year} ${input.vehicle_make} ${input.vehicle_model}`},message:'Scheduler displayed Appointment Confirmed with matching appointment details.'};
            return {...result,...confirmedFields(result,input.prepared_session_id)};
          }
          return {success:false,status:'outcome_unknown',message:'Submission attempted; confirmation details could not be verified. Do not retry automatically.'};

 } catch(e) {return {success:false,status:attempted?'outcome_unknown':'not_submitted',message:attempted?'Submission attempted; confirmation unverified. Do not retry.':'Prepared session is unavailable; review again before booking.'};}
 finally {await closeSession(s);}
}


const SCHEDULER_URL = 'https://ftmyerssubaru.myvehiclesite.com/appt/?theme=default';
const clean = s => String(s ?? '').trim();
export async function runAvailability(input, wsEndpoint) {
  if(input.submit && !input.prepared_session_id)return {success:false,status:'not_submitted',reason:'review_required'};
  if(input.submit && input.prepared_session_id) {
    const s=preparedSessions.get(input.prepared_session_id);
    if(!s || s.fingerprint!==bookingFingerprint(input,process.env.WEBHOOK_SECRET)) return {success:false,status:'not_submitted',message:'Prepared session expired or details changed; review again.'};
    preparedSessions.delete(input.prepared_session_id);
    return submitPrepared(s,input);
  }
  let retained=false;
  const owner=typeof input.call_id==='string' && /^[a-zA-Z0-9-]{1,100}$/.test(input.call_id) ? input.call_id : null;
  let reused=owner ? availabilitySessions.get(owner) : null;
  if(reused) {
    availabilitySessions.delete(owner); clearTimeout(reused.timer);
    if(input.fresh||input.from_date<reused.pageStart||reused.key!==searchKey(input) || reused.page.isClosed() || !reused.browser.isConnected() || Date.now()-reused.created>240000) {await closeSession(reused);reused=null;}
  }
  const browser = reused?.browser || await chromium.connectOverCDP(wsEndpoint);
  const context = reused?.context || await browser.newContext();
  let stage='start';
  let submissionAttempted=false;
  let page;
  const selectedServices=reused?.selectedServices||[];
  let selectedVehicleModel=reused?.selectedVehicleModel || input.vehicle_model;
  try {
    page = reused?.page || await context.newPage();
    if(!reused) {
    await page.goto(SCHEDULER_URL, {waitUntil:'domcontentloaded', timeout:30000});
    stage='guest';
    const guest = page.locator('a.btn-start-new');
    await guest.click();
    stage='vehicle';
    // Angular reloads the model list after year/make changes. Wait for those
    // requests before choosing from the list; stale options can belong to a different year.
    const waitVehicleOptions=()=>page.waitForFunction(()=>{
      const injector=window.angular?.element(document.body).injector();
      const model=document.querySelector('#newVehicleModel');
      return injector && injector.get('$http').pendingRequests.length===0 && model && !model.disabled && model.options.length>1;
    },null,{timeout:15000});
    await waitVehicleOptions();
    stage='vehicle_year';
    await page.locator('#newVehicleYear').selectOption({label:input.vehicle_year});
    await waitVehicleOptions();
    stage='vehicle_make';
    const makes=await page.locator('#newVehicleMake option').allTextContents();
    const make=makes.find(m=>key(m)===key(input.vehicle_make));
    if(!make)throw Error('make_unavailable');
    await page.locator('#newVehicleMake').selectOption({label:make});
    await waitVehicleOptions();
    stage='vehicle_model';

    // Wait for the new menu to settle even if the matching label uses punctuation or an alias.
    const menu=page.locator('#newVehicleModel option');
    for(let tries=0;tries<10;tries++){
      await waitVehicleOptions();
      const options=await menu.allTextContents();
      selectedVehicleModel=matchVehicleModel(input,options);
      if(selectedVehicleModel)break;
      await page.waitForTimeout(250);
    }
    if(!selectedVehicleModel) throw Error('model_not_available');
    await page.locator('#newVehicleModel').selectOption({label:selectedVehicleModel}, {timeout:15000});
    if(input.vehicle_mileage !== null && input.vehicle_mileage !== undefined && input.vehicle_mileage !== '') {
    const mileage = page.locator('#newVehicleMileage');
    await mileage.press('ControlOrMeta+a');
    await mileage.press('Backspace');
    await mileage.pressSequentially(String(input.vehicle_mileage));
    if ((await mileage.inputValue()).replace(/\D/g,'') !== String(input.vehicle_mileage).replace(/^0+/,'')) throw Error('mileage_not_verified');
    }
    stage='vehicle_begin';
    await page.getByRole('button',{name:'Begin'}).click();
    await page.waitForURL('**/appt/services', {timeout:30000});
    stage='services';

    await page.locator('textarea[ng-model="services.general.comment"]').waitFor({state:'attached',timeout:10000});
    const unmatched=[];
    for (const name of input.services) {
      const option = page.getByRole('checkbox',{name,exact:true});
      if (await option.count() !== 1){
        if(name==='Recall')throw Error('recall_selection_required');
        unmatched.push(name);continue;
      }
      await option.check();selectedServices.push(name);
    }
    // A general concern creates a separate MISC work item. Matched work belongs
    // in a selected service's comment, never duplicated in General Service.
    const general=[generalServiceNote(input),...unmatched].filter(Boolean).join('. ');
    if (input.service_notes && selectedServices.length && input.general_service_notes!==undefined) {
      // Keep the caller's recall details on Recall even when another service was selected first.
      const target=selectedServices.includes('Recall')?'Recall':selectedServices[0];
      const row=page.locator('tr[ng-repeat="s in services.otherFiltered"]').filter({has:page.getByRole('checkbox',{name:target,exact:true})});
      const comment=row.locator('textarea[ng-model="s.comment"]');
      await comment.fill(input.service_notes);
      if(target==='Recall' && (await comment.inputValue()).trim()!==input.service_notes.trim())throw Error('recall_comment_not_verified');
    }
    if (general) {
      const text = page.locator('textarea[ng-model="services.general.comment"]');
      if (await text.count() !== 1) throw Error('general_request_field_ambiguous');
      await text.fill(general);if((await text.inputValue()).trim()!==general.trim())throw Error('general_not_retained');
    }
    await page.getByRole('button',{name:/^Next/}).first().click();
    await page.waitForURL('**/appt/time', {timeout:30000});
    stage='transport';
    if (input.transport === 'Wait at Dealership') {
      await page.locator('#selectTransportation .ui-select-match').click();
      await page.getByText('Wait at Dealership',{exact:false}).last().click();
      await page.waitForLoadState('networkidle',{timeout:15000});
      if (!/Wait at Dealership/.test(await page.locator('#selectTransportation .ui-select-match').innerText())) throw Error('transport_not_verified');
    }
    }
    if(reused && input.from_date<reused.pageStart){stage='calendar';throw Error('restart_previous_page');}
    stage='calendar';
    const slots = [];
    // Headers contain month/day but no year. Match against actual dates in the
    // bounded forward window; do not infer from the host's local timezone.
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    let from = new Date(today + 'T12:00:00Z');
    for (let p=0; p<24; p++) {
      await page.locator('#portal-chiclet-table-header th[ng-repeat]').first().waitFor({timeout:15000});
      await page.waitForFunction(()=>{
        const injector=window.angular?.element(document.body).injector();
        return injector && !injector.get('$http').pendingRequests.length &&
         document.querySelectorAll('#portal-chiclet-table-header th[ng-repeat]').length===4;
      },null,{timeout:10000});
      const snap = await page.evaluate(() => ({
        headings:[...document.querySelectorAll('#portal-chiclet-table-header th[ng-repeat]')].map(x=>x.innerText.replace(/\s+/g,' ').trim()),
        rows:[...document.querySelectorAll('#portal-chiclet-table tbody tr')].map(tr=>[...tr.querySelectorAll('td[ng-repeat]')].map(td=>{const b=td.querySelector('button');return b && !b.disabled && !b.classList.contains('hidden') && b.classList.contains('btn-success') ? b.innerText.trim():null;}))
      }));
      if(snap.headings.length!==4 || snap.rows.some(r=>r.length!==4)) throw Error('calendar_layout_changed');
      let lastDate = null, firstDate=null;
      for(let col=0;col<4;col++) {
        let date = null;
        for(let day=0;day<100;day++) { let d=new Date(from.getTime()+day*86400000); const label=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'}).format(d).replace(',',''); if(label===snap.headings[col]) {date=d.toISOString().slice(0,10);break;} }
        if(!date) throw Error('calendar_date_ambiguous');
        firstDate ||= date;lastDate = date;
        for (let rowIndex=0;rowIndex<snap.rows.length;rowIndex++) { const row=snap.rows[rowIndex]; if(row[col]) slots.push({date,time:clean(row[col]),rowIndex,col}); }
      }
      const policy=schedulingPolicy(input);
      const selected=slots.filter(s=>s.date>=input.from_date && (!input.to_date || s.date<=input.to_date) && allowedServiceSlot(s,policy));
      const chosen=input.prepare ? selected.find(s=>s.date===input.from_date && s.time===input.target_time) : null;
      if (chosen) {
        stage='select_slot';
        await page.locator('#portal-chiclet-table tbody tr').nth(chosen.rowIndex).locator('td[ng-repeat]').nth(chosen.col).locator('button').evaluate(button=>button.click());
        stage='slot_dialog';
        const dialog=page.getByRole('button',{name:'OK',exact:true});
        if(await dialog.isVisible().catch(()=>false)) await dialog.click({timeout:3000}).catch(async error=>{if(!page.url().includes('/appt/confirm'))throw error;});
        stage='advance_to_confirm';
        await page.getByRole('button',{name:/^Next/}).first().evaluate(button=>button.click());
        stage='confirm_dialog';
        // The time-page alert can disappear during navigation. Do not spend the
        // default action timeout waiting to click a dialog already dismissed.
        if(!page.url().includes('/appt/confirm') && await dialog.isVisible().catch(()=>false)) await dialog.click({timeout:3000}).catch(async error=>{if(!page.url().includes('/appt/confirm'))throw error;});
        stage='confirm_navigation';
        await page.waitForURL('**/appt/confirm',{timeout:15000});
        stage='confirm_review';
        await page.locator('#firstName').waitFor();
        const summary=await page.locator('body').innerText();
        const dateLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(chosen.date+'T12:00:00Z'));
        if(!summary.includes(dateLabel) || !summary.includes(input.target_time) || !summary.includes(input.transport) || selectedServices.some(service=>!summary.includes(service))) throw Error('selection_not_verified');
        const fields={first_name:await page.locator('#firstName').count(),last_name:await page.locator('#lastName').count(),phone:await page.locator('#phoneNumber').count(),email:await page.locator('#emailAddress').count()};
        if(Object.values(fields).some(n=>n!==1)) throw Error('contact_form_changed');
        if(input.contact) {
          stage='contact';
          for(const [selector,value] of [['#firstName',input.contact.first_name],['#lastName',input.contact.last_name],['#emailAddress',input.contact.email]]) await page.locator(selector).fill(value);
          const phone=page.locator('#phoneNumber'); await phone.press('ControlOrMeta+a'); await phone.press('Backspace'); await phone.pressSequentially(input.contact.phone);
          if((await phone.inputValue()).replace(/\D/g,'')!==input.contact.phone.replace(/\D/g,'') || await page.locator('#emailAddress').inputValue()!==input.contact.email) throw Error('contact_not_verified');
        }

        if(input.contact){
          await page.locator('#phoneNumber').blur();
          const valid=await page.waitForFunction(()=>['firstName','lastName','phoneNumber','emailAddress'].every(id=>{
            const field=document.getElementById(id);
            return field && field.value.trim() && field.validity.valid && !field.classList.contains('ng-invalid') && !field.classList.contains('ng-pending');
          }),null,{timeout:2500}).then(()=>true,()=>false);
          if(!valid)return {success:false,status:'not_submitted',error:'invalid_contact_form'};
        }
        
        let prepared_session_id;
        if(input.contact) {
          prepared_session_id=randomUUID();
          const s={page,browser,context,chosen,dateLabel,selectedVehicleModel,selectedServices,fingerprint:bookingFingerprint(input,process.env.WEBHOOK_SECRET)};
          s.timer=setTimeout(()=>{preparedSessions.delete(prepared_session_id);closeSession(s);},90000);
          s.timer.unref();
          preparedSessions.set(prepared_session_id,s);
          retained=true;
        }
        return {success:false,status:'ready_not_submitted',prepared_session_id,slot:{date:chosen.date,time:chosen.time},contact_fields:fields,contact_entered:!!input.contact};
      }
      if(!input.prepare && (selected.length || (input.to_date && lastDate>input.to_date))) {
        if(owner) {
          const s={browser,context,page,selectedVehicleModel,selectedServices,key:searchKey(input),pageStart:firstDate,created:reused?.created||Date.now()};
          s.timer=setTimeout(()=>{if(availabilitySessions.get(owner)===s)availabilitySessions.delete(owner);closeSession(s);},Math.min(120000,Math.max(1,240000-(Date.now()-s.created))));
          s.timer.unref();availabilitySessions.set(owner,s);retained=true;
        }
        return {success:true,session_reused:!!reused,slots:selected.map(({date,time})=>({date,time})),coverage_start:input.from_date,coverage_end:input.to_date && input.to_date<lastDate ? input.to_date : lastDate,searched_pages:p+1};
      }
      if(input.prepare && lastDate>=input.from_date) return {success:false,status:'slot_unavailable'};
      const old=snap.headings.join('|');
      stage='calendar_next';
      await page.locator('#portal-chiclet-table-header button[title="Next"]').evaluate(button=>button.click());
      stage='calendar_wait';
      await page.waitForFunction(old=>[...document.querySelectorAll('#portal-chiclet-table-header th[ng-repeat]')].map(x=>x.innerText.replace(/\s+/g,' ').trim()).join('|')!==old,old,{timeout:12000});
      from=new Date(new Date(lastDate+'T12:00:00Z').getTime()+86400000);
    }
    return {success:true,slots:[],search_exhausted:true};
  } catch (error) {
    if(submissionAttempted) {
      const diagnostic={stage,error_type:error?.name||'Error',page_closed:page?.isClosed()??null,path:null};
      try { diagnostic.path=new URL(page.url()).pathname; } catch (_) {}
      try { const body=await page.locator('body').innerText({timeout:2500}); diagnostic.visible_text=body.slice(0,3000).replaceAll(input.contact?.email||'__absent__','[email]').replaceAll(input.contact?.first_name||'__absent__','[name]').replaceAll(input.contact?.last_name||'__absent__','[name]').replace(/(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g,'[phone]'); } catch (_) {}
      console.error('SUBMISSION_UNCERTAIN',JSON.stringify(diagnostic));
      return {success:false,status:'outcome_unknown',message:'Submission was attempted but has not been verified. Do not retry automatically.'};
    }
    if(stage.startsWith('vehicle')) {
      const fields=await page.evaluate(()=>Object.fromEntries(['Year','Make','Model'].map(k=>{const s=document.querySelector('#newVehicle'+k);return [k,s?{selected:s.selectedOptions[0]?.textContent,options:[...s.options].map(o=>o.textContent)}:null];}))).catch(()=>null);
      console.error('VEHICLE_SELECTION_FAILED',JSON.stringify({stage,fields}));
    }
    throw new Error('scheduler_stage_'+stage);
  } finally { if(!retained) {await context.close().catch(()=>{}); await browser.close().catch(()=>{});} }
}

// The portal requires a name and telephone number. The generic Continue screen
// observed during discovery does not prove that a customer matched.
export async function lookupCustomer({name,phone}, wsEndpoint) {
  const browser=await chromium.connectOverCDP(wsEndpoint);
  const context=await browser.newContext();
  try {
    const page=await context.newPage();
    await page.goto(SCHEDULER_URL,{waitUntil:'domcontentloaded',timeout:30000});
    await page.locator('a.btn-start-return').click();
    await page.locator('#fullName').fill(name);
    const phoneInput=page.locator('#phoneNumber');
    await phoneInput.fill('');
    await phoneInput.pressSequentially(phone);
    if ((await phoneInput.inputValue()).replace(/\D/g,'') !== phone.replace(/\D/g,'')) throw Error('phone_not_verified');
    await page.getByRole('button',{name:/Search/}).click();
    const continueButton=page.getByRole('link',{name:'Continue',exact:true});
    await continueButton.waitFor({timeout:20000});
    await continueButton.click();
    await page.waitForURL('**/appt/vehicle',{timeout:20000});
    await page.locator('#newVehicleYear').waitFor({timeout:15000});
    return {success:true,status:'continued_to_vehicle_identity_unverified',found:null,can_continue:true};
  } finally { await context.close(); await browser.close(); }
}
