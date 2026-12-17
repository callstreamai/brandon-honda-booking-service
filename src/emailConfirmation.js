import {validEmail,fillerFor,isFiller} from './emailRecovery.js';
const yes=v=>v===true||v==='true';
// One helper-returned candidate is both read aloud and committed on explicit acceptance.
// A second LLM extraction is never the authority for the accepted spelling.
export function confirmedEmailState(input){
 if(Number(input.contact_contract_version)>=3&&input.call_id&&!['cancel','reschedule'].includes(input.existing_action)){
  if(yes(input.email_declined)||isFiller(input.customer_email)){
   const alias=fillerFor(input.call_id);
   return {customer_email:alias,email_candidate:alias,email_accepted:true,email_confirmed:true,email_declined:false};
  }
  if(validEmail(input.customer_email)&&input.email_confirmed==null)return {customer_email:input.customer_email,email_confirmed:true};
 }
 if(yes(input.email_declined))return {customer_email:Number(input.contact_contract_version)>=2?'none':null,email_confirmed:Number(input.contact_contract_version)>=2?false:true};
 if(yes(input.email_accepted)&&yes(input.email_confirmed)&&validEmail(input.email_candidate)&&input.customer_email===input.email_candidate)return {customer_email:input.email_candidate,email_confirmed:true};
 return {};
}
