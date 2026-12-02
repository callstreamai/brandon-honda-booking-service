import { chromium } from 'playwright-core';

const URL = 'https://ftmyerssubaru.myvehiclesite.com/appt/?theme=default';
const clean = s => String(s ?? '').trim();
export async function runAvailability(input, wsEndpoint) {
  const browser = await chromium.connectOverCDP(wsEndpoint);
  const context = await browser.newContext();
  let stage='start';
  try {
    const page = await context.newPage();
    await page.goto(URL, {waitUntil:'domcontentloaded', timeout:30000});
    stage='guest';
    const guest = page.locator('a.btn-start-new');
    await guest.click();
    stage='vehicle';
    await page.locator('#newVehicleYear').selectOption({label:input.vehicle_year});
    await page.locator('#newVehicleMake').selectOption({label:input.vehicle_make});
    await page.locator('#newVehicleModel').selectOption({label:input.vehicle_model}, {timeout:15000});
    const mileage = page.locator('#newVehicleMileage');
    await mileage.press('ControlOrMeta+a');
    await mileage.press('Backspace');
    await mileage.pressSequentially(String(input.vehicle_mileage));
    if ((await mileage.inputValue()).replace(/\D/g,'') !== String(input.vehicle_mileage).replace(/^0+/,'')) throw Error('mileage_not_verified');
    await page.getByRole('button',{name:'Begin'}).click();
    await page.waitForURL('**/appt/services', {timeout:30000});
    stage='services';
    if (process.env.CAPTURE_SCHEDULER_UI === 'true') {
      const labels = await page.getByRole('checkbox').evaluateAll(xs=>xs.map(x=>(x.closest('label')?.innerText || x.getAttribute('aria-label') || x.parentElement?.innerText || '').trim()));
      console.log('SERVICE_CATALOG', JSON.stringify(labels));
    }
    for (const name of input.services) {
      const option = page.getByRole('checkbox',{name,exact:true});
      if (await option.count() !== 1) throw Error('service_not_available');
      await option.check();
    }
    if (input.service_notes) {
      const text = page.locator('textarea[ng-model="services.general.comment"]');
      if (await text.count() !== 1) throw Error('general_request_field_ambiguous');
      await text.fill(input.service_notes);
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
    stage='calendar';
    const slots = [];
    // Headers contain month/day but no year. Match against actual dates in the
    // bounded forward window; do not infer from the host's local timezone.
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    let from = new Date(today + 'T12:00:00Z');
    for (let p=0; p<24; p++) {
      await page.locator('#portal-chiclet-table-header th[ng-repeat]').first().waitFor({timeout:15000});
      const snap = await page.evaluate(() => ({
        headings:[...document.querySelectorAll('#portal-chiclet-table-header th[ng-repeat]')].map(x=>x.innerText.replace(/\s+/g,' ').trim()),
        rows:[...document.querySelectorAll('#portal-chiclet-table tbody tr')].map(tr=>[...tr.querySelectorAll('td[ng-repeat]')].map(td=>{const b=td.querySelector('button');return b && !b.disabled && !b.classList.contains('hidden') && b.classList.contains('btn-success') ? b.innerText.trim():null;}))
      }));
      if(snap.headings.length!==4 || snap.rows.some(r=>r.length!==4)) throw Error('calendar_layout_changed');
      let lastDate = null;
      for(let col=0;col<4;col++) {
        let date = null;
        for(let day=0;day<100;day++) { let d=new Date(from.getTime()+day*86400000); const label=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'}).format(d).replace(',',''); if(label===snap.headings[col]) {date=d.toISOString().slice(0,10);break;} }
        if(!date) throw Error('calendar_date_ambiguous');
        lastDate = date;
        for (let rowIndex=0;rowIndex<snap.rows.length;rowIndex++) { const row=snap.rows[rowIndex]; if(row[col]) slots.push({date,time:clean(row[col]),rowIndex,col}); }
      }
      const selected=slots.filter(s=>s.date>=input.from_date && (!input.to_date || s.date<=input.to_date));
      const chosen=input.prepare ? selected.find(s=>s.date===input.from_date && s.time===input.target_time) : null;
      if (chosen) {
        stage='select_slot';
        await page.locator('#portal-chiclet-table tbody tr').nth(chosen.rowIndex).locator('td[ng-repeat]').nth(chosen.col).locator('button').click();
        await page.getByRole('button',{name:/^Next/}).first().click();
        const dialog=page.getByRole('button',{name:'OK',exact:true});
        if(await dialog.isVisible().catch(()=>false)) await dialog.click();
        await page.waitForURL('**/appt/confirm',{timeout:15000});
        stage='confirm_review';
        await page.locator('#firstName').waitFor();
        const summary=await page.locator('body').innerText();
        const dateLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(chosen.date+'T12:00:00Z'));
        if(!summary.includes(dateLabel) || !summary.includes(input.target_time) || !summary.includes(input.transport) || input.services.some(service=>!summary.includes(service))) throw Error('selection_not_verified');
        const fields={first_name:await page.locator('#firstName').count(),last_name:await page.locator('#lastName').count(),phone:await page.locator('#phoneNumber').count(),email:await page.locator('#emailAddress').count()};
        if(Object.values(fields).some(n=>n!==1)) throw Error('contact_form_changed');
        if(input.contact) {
          stage='contact';
          for(const [selector,value] of [['#firstName',input.contact.first_name],['#lastName',input.contact.last_name],['#emailAddress',input.contact.email]]) await page.locator(selector).fill(value);
          const phone=page.locator('#phoneNumber'); await phone.press('ControlOrMeta+a'); await phone.press('Backspace'); await phone.pressSequentially(input.contact.phone);
          if((await phone.inputValue()).replace(/\D/g,'')!==input.contact.phone.replace(/\D/g,'') || await page.locator('#emailAddress').inputValue()!==input.contact.email) throw Error('contact_not_verified');
        }
        if (process.env.CAPTURE_SCHEDULER_UI === 'true') {
          const controls=await page.locator('button, input[type=submit], a.btn').evaluateAll(xs=>xs.filter(x=>x.getClientRects().length).map(x=>({tag:x.tagName, text:(x.innerText||x.value||'').trim(), type:x.getAttribute('type'), id:x.id, disabled:x.disabled, ngClick:x.getAttribute('ng-click')})));
          console.log('REVIEW_CONTROLS', JSON.stringify(controls));
          const evidence=await page.evaluate(async()=>{const urls=[...document.scripts].map(s=>s.src).filter(u=>u&&new URL(u).origin===location.origin);let out=[];for(const url of urls){try{const t=await (await fetch(url)).text();for(const term of ['confirm.confirm','confirmAppointment','appointmentConfirmation']){let i=t.indexOf(term);if(i>=0)out.push({path:new URL(url).pathname,term,excerpt:t.slice(Math.max(0,i-250),i+900)});}}catch{}}return out.slice(0,8)});
          console.log('REVIEW_SCRIPT_EVIDENCE', JSON.stringify(evidence));
        }
        return {success:false,status:'ready_not_submitted',slot:{date:chosen.date,time:chosen.time},contact_fields:fields,contact_entered:!!input.contact};
      }
      if(!input.prepare && (selected.length || (input.to_date && lastDate>input.to_date))) return {success:true,slots:selected.slice(0,12).map(({date,time})=>({date,time})),searched_pages:p+1};
      if(input.prepare && lastDate>=input.from_date) return {success:false,status:'slot_unavailable'};
      const old=snap.headings.join('|');
      await page.locator('#portal-chiclet-table-header button[title="Next"]').click();
      await page.waitForFunction(old=>[...document.querySelectorAll('#portal-chiclet-table-header th[ng-repeat]')].map(x=>x.innerText.replace(/\s+/g,' ').trim()).join('|')!==old,old,{timeout:12000});
      from=new Date(new Date(lastDate+'T12:00:00Z').getTime()+86400000);
    }
    return {success:true,slots:[],search_exhausted:true};
  } catch (_) { throw new Error('scheduler_stage_'+stage); } finally { await context.close(); await browser.close(); }
}

// The portal requires a name and telephone number. The generic Continue screen
// observed during discovery does not prove that a customer matched.
export async function lookupCustomer({name,phone}, wsEndpoint) {
  const browser=await chromium.connectOverCDP(wsEndpoint);
  const context=await browser.newContext();
  try {
    const page=await context.newPage();
    await page.goto(URL,{waitUntil:'domcontentloaded',timeout:30000});
    await page.locator('a.btn-start-return').click();
    await page.locator('#fullName').fill(name);
    const phoneInput=page.locator('#phoneNumber');
    await phoneInput.fill('');
    await phoneInput.pressSequentially(phone);
    if ((await phoneInput.inputValue()).replace(/\D/g,'') !== phone.replace(/\D/g,'')) throw Error('phone_not_verified');
    await page.getByRole('button',{name:/Search/}).click();
    await page.getByRole('link',{name:'Continue',exact:true}).waitFor({timeout:20000});
    return {success:true,status:'lookup_completed_identity_unverified',found:null};
  } finally { await context.close(); await browser.close(); }
}
