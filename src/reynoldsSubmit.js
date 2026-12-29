import {readbackFields} from './schedulerChoices.js';

export function confirmationChannel(i){
 const method=i.confirmation_method;
 if(method==='Email')return method;
 if((method==='Text'||method==='Both')&&[true,'true'].includes(i.sms_consent))return method;
 return null;
}
export async function selectChannel(page,method,input){
 const button=name=>page.getByRole('button',{name,exact:true});
 await button(method).click({timeout:4500});
 if(method==='Email')return method;
 const optIn=page.locator('[role=dialog]:visible').filter({hasText:/Text Message Opt In/i}).last();
 // Only the dedicated recorded opt-in question sets sms_consent. A readback
 // confirmation by itself never authorizes the dealer's SMS dialog.
 try{await optIn.waitFor({timeout:1200});}catch(e){
  if(e.name!=='TimeoutError')throw e;
  return method;
 }
 const terms=await optIn.innerText();
 if(![true,'true'].includes(input.sms_consent)||!/Pierre Ford of Lynnwood/i.test(terms)||
    !/your vehicle and your service visit/i.test(terms)||/marketing|promotions/i.test(terms))return null;
 await optIn.getByRole('button',{name:'Yes',exact:true}).click({timeout:4500});
 await optIn.waitFor({state:'hidden',timeout:3000});
 return method;
}
export async function submitReynolds(page,input,review){
 if(!review.success||review.status!=='review_ready')return review;
 const method=confirmationChannel(input);
 if(!method||![true,'true'].includes(input.readback_confirmed))
  return {success:false,status:'confirmation_required',submitted:false};
 const button=name=>page.getByRole('button',{name,exact:true});
  if(method!=='Email'){
  const field=page.locator('#phoneNumber_input:visible');
  if(await field.count()){
   const digits=v=>String(v||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
   const shown=digits(await field.inputValue());
   if(shown.length===10&&shown!==digits(input.caller_phone))return {success:false,status:'contact_mismatch',submitted:false};
  }
 }
 const selected=await selectChannel(page,method,input);
 if(!selected)return {success:false,status:'written_consent_required',submitted:false};
 await page.locator('#disclaimerCheckbox').check({timeout:4500});
 const add=button('Add Appointment');
 if(!await add.isEnabled())return {success:false,status:'submission_unavailable',submitted:false};
 // Do not retry the final click on a slow response or a dropped connection.
 try{
  await add.click({timeout:6000});
  const done=page.getByText(/congratulations|(?:your )?appointment (?:has been|was|is) (?:successfully )?(?:added|scheduled|booked|confirmed)\b/i).and(page.locator(':visible')).first();
  const error=page.getByText(/something went wrong|unable to (?:add|schedule|book)|cannot be used|could not (?:add|schedule)|no longer available|^error$/i).and(page.locator(':visible')).first();
  await done.or(error).first().waitFor({timeout:20000});
  if(await error.isVisible())return {success:false,status:'submission_error'};
  if(!await done.isVisible())return {success:false,status:'submission_unknown'};
 }catch{return {success:false,status:'submission_unknown'};}
 const {appointment_date_spoken,appointment_time_spoken}=readbackFields(input,review.preferred_date);
 const service_summary=review.booking_notes?.replace(/ Customer requests to wait on site\. Scheduled as drop-off\.$/,'')||readbackFields(input,review.preferred_date).service_summary;
 return {...review,notification_method:selected,status:'booked',submitted:true,appointment_confirmed:true,
  booking_confirmation_speech:`Your appointment at Pierre Ford and Lincoln of Lynnwood is booked for ${service_summary} on ${appointment_date_spoken} at ${appointment_time_spoken}. Is there anything else I can help you with?`};
}
