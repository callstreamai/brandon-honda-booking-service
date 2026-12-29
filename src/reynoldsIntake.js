import {normalizeTransport} from './policy.js';
const yes=v=>v===true||v==='true';
const clean=v=>String(v||'').trim().replace(/’/g,"'");
export function reynoldsIntake(i){
 const reply=clean(i.last_user_message),transport=normalizeTransport(i.transport_option);
 if(!['individual','business'].includes(i.customer_account_type))
  i.customer_account_type=/\b(?:fleet|company|business|commercial)\b/i.test(reply)||i.business_name&&!/^(none|unknown|null)$/i.test(i.business_name)?'business':'individual';
 if(['reschedule','cancel'].includes(i.existing_action))return;
 // Keep the customer's preference separate from the dealer's drop-off calendar.
 if(transport!=='pickup'){
  if(/\b(?:i(?:'ll| will| can| prefer to| want to)|just) drop (?:it |the car )?off\b|\b(?:won't|can't|cannot|don't want to) wait\b/i.test(reply))i.wait_requested=false;
  else if(transport==='wait'||/\b(?:want to|need to|going to|gonna|can i|let me|i'll|have to) wait\b/i.test(reply))i.wait_requested=true;
  else i.wait_requested=yes(i.wait_requested);
  if(transport==='wait'||i.wait_requested||i.intake_field==='dropoff'&&/^(?:yes|sure|ok|okay|yep|yeah|that works|that's fine|fine|correct)\b/i.test(reply))i.transport_option='dropoff';
 }
 // "None" can be stripped as an empty field in Bland. A declined or unclear
 // opt-in never authorizes a text. Only the consent question can set it.
 if(i.intake_field==='text_consent'){
  const accepted=yes(i.sms_consent)&&!/(?:\bno\b|don't|do not|only email|email only|decline)/i.test(reply);
  i.sms_consent=accepted;
  i.confirmation_method=accepted?(i.confirmation_method==='Both'?'Both':'Text'):'Email';
 }
 // A bare S250 can be a misheard truck. Do not infer Mercedes from it.
 if(['vehicle_identity','saved_vehicle'].includes(i.intake_field)&&/^s[- ]?[2-6]50$/i.test(i.vehicle_model||'')&&
    /\bs[- ]?[2-6]50\b/i.test(reply)&&! /\b(?:ford|mercedes|benz)\b/i.test(reply))i.vehicle_make=null;
 if(i.vehicle_make==='Ford'&&/^s[- ]?[2-6]50$/i.test(i.vehicle_model||''))i.vehicle_model=i.vehicle_model.replace(/^s/i,'F');
}
export function reynoldsState(i){
 const waiting=yes(i.wait_requested);
 return {customer_account_type:i.customer_account_type,wait_requested:waiting,
  wait_notice:waiting?'This is a drop-off appointment. I’ll note your request to wait, but waiting isn’t guaranteed.':'',
  advisor_note:waiting?'Customer requests to wait on site. Scheduled as drop-off.':'',
  ...(i.confirmation_method?{confirmation_method:i.confirmation_method,sms_consent:yes(i.sms_consent)}:{})};
}
