import {validEmail} from './emailRecovery.js';
import crypto from 'node:crypto';
const clean=x=>typeof x==='string'&&!['none','unknown','null'].includes(x.trim().toLowerCase())&&!x.includes('{{')?x.trim().slice(0,1600):'';
export function requestDetails(i){return Object.fromEntries(['existing_action','customer_account_type','business_name','customer_name','caller_phone','customer_email','vehicle_year','vehicle_make','vehicle_model','existing_appointment','appointment_id','service_concern','requested_change','transport_option','request_notes'].map(k=>[k,clean(i[k])]));}
export function missingRequest(i){const d=requestDetails(i);if(d.customer_email&&!validEmail(d.customer_email))return 'customer_email';if(d.customer_email&&![true,'true'].includes(i.email_confirmed))return 'email_confirmed';if(!['cancel','reschedule'].includes(d.existing_action))return 'existing_action';if(!['individual','business'].includes(d.customer_account_type))return 'customer_account_type';if(d.customer_account_type==='business'&&!d.business_name)return 'business_name';for(const k of ['customer_name','caller_phone','vehicle_year','vehicle_make','vehicle_model','existing_appointment','service_concern'])if(!d[k])return k;if(!/^\+?[\d ()-]{10,20}$/.test(d.caller_phone)||d.caller_phone.replace(/\D/g,'').length<10)return 'caller_phone';if(d.existing_action==='reschedule'&&!d.requested_change)return 'requested_change';if(d.existing_action==='reschedule'&&!d.transport_option)return 'transport_option';return null;}
export const requestFingerprint=i=>crypto.createHash('sha256').update(JSON.stringify(requestDetails(i))).digest('hex');
const digitWords=['zero','one','two','three','four','five','six','seven','eight','nine'];
export const spokenPhone=p=>{const d=String(p).replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return d.length===10?[d.slice(0,3),d.slice(3,6),d.slice(6)].map(g=>g.split('').map(x=>digitWords[Number(x)]).join(' ')).join(', '):p;};
export const spokenDate=s=>String(s).replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})(?!\d|st|nd|rd|th)/gi,(_,m,n)=>{const v=Number(n),suffix=v%100>=11&&v%100<=13?'th':({1:'st',2:'nd',3:'rd'}[v%10]||'th');return m+' '+n+suffix;});
function spokenRequest(d){
 const when=spokenDate(d.existing_appointment);
 const service=d.service_concern.replace(/[.!?]+$/,'').replace(/\bthe works\b/gi,'The Works');
 const visit=`your ${d.vehicle_model} appointment for ${service}`;
 if(d.existing_action==='cancel')return `Just to confirm, you'd like to cancel ${visit} on ${when}. Is that right?`;
 const preference={wait:", and you'd like to wait",dropoff:", and you'll drop it off",pickup:", and you'd like pickup"}[d.transport_option]||'';
 return `Just to confirm, you'd like to move ${visit} from ${when} to ${spokenDate(d.requested_change)}${preference}. Is that right?`;
}
export function prepareChangeRequest(i){
 const missing=missingRequest(i);if(missing)return {status:'details_required',missing_field:missing,request_sent:false};
 const d=requestDetails(i);
 const summary=i.reynolds?spokenRequest(d):`For ${d.customer_name}, your ${d.vehicle_year} ${d.vehicle_make} ${d.vehicle_model} is scheduled for ${d.service_concern} at ${spokenDate(d.existing_appointment)}. Your request is to ${d.existing_action==='cancel'?'cancel that appointment':'reschedule it to '+spokenDate(d.requested_change)}. ${d.transport_option?'Transportation: '+d.transport_option+'. ':''}${d.appointment_id?'Reservation number: '+d.appointment_id+'. ':''}${d.request_notes?'Notes: '+d.request_notes+'. ':''}These are the details you provided. The appointment remains unchanged until the dealership confirms. May I send this request to the service team?`;
 return {status:'request_ready',request_sent:false,request_summary:summary,request_fingerprint:requestFingerprint(i)};
}
// Alpha Labs consumes the final disposition from the completed inbound call.
// request_sent is the existing Bland handoff status. Only Alpha Labs sends mail.
export async function sendChangeRequest(i){
 if([true,'true'].includes(i.request_abandoned))return {status:'request_abandoned',request_sent:false};
 const missing=missingRequest(i);if(missing)return {status:'details_required',missing_field:missing,request_sent:false};
 if(i.prepare_only===true||i.prepare_only==='true')return prepareChangeRequest(i);
 if(i.confirmed_fingerprint!==requestFingerprint(i))return {status:'fresh_readback_required',request_sent:false};
 if(i.request_confirmed!==true&&i.request_confirmed!=='true')return {status:'confirmation_required',request_sent:false};
 const id=clean(i.call_id);if(!id)return {status:'call_id_required',request_sent:false};
 // The test agent records the confirmed disposition without marking an email sent.
 if(i.reynolds&&i.record_only===true)return {status:'request_recorded',request_sent:false,email_id:null};
 return {status:'request_sent',request_sent:true,delivery_channel:'alpha_labs',email_id:null};
}
