import {createHmac, timingSafeEqual} from 'node:crypto';

// Pure evidence check, also serialized into the browser while details hydrate.
// Email is reservation contact data, never evidence of booking success.
export function inspectConfirmation({expected,text,report=false}) {
 const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
 const body=norm(text===undefined?document.body.innerText:text);
 const has=s=>Boolean(norm(s))&&body.includes(norm(s));
 const checks={confirmed:/appointment confirmed!/i.test(body),date:has(expected.dateLabel),time:has(expected.time),transport:has(expected.transport),vehicle:has(expected.vehicle),services:expected.services.every(has),first:has(expected.first),last:has(expected.last)};
 return report?checks:Object.values(checks).every(Boolean);
}

export function addBusinessDays(date,days) {
 const d=new Date(date+'T12:00:00Z');
 while(days>0){d.setUTCDate(d.getUTCDate()+1);if(![0,6].includes(d.getUTCDay()))days--;}
 return d.toISOString().slice(0,10);
}

export function schedulingPolicy(x, now=new Date()) {
 const work=[...(Array.isArray(x.services)?x.services:[]),x.service_notes||'',x.general_service_notes||''].join(' ').toLowerCase();
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const recall=/\brecall\b/.test(work);
 const min_date=recall?addBusinessDays(today,3):today;
 const shuttle=/\bshuttle\b/.test(work);
 const weekday_only=shuttle||/\b(detail(?:ing)?|water leak|dent(?:s)?(?: repair)?)\b/.test(work);
 const requires_dropoff=weekday_only;
 let blocked=null;
 if(/\b(state inspections?|emissions? inspections?|scratch(?:es)?|car wash(?:es)?)\b/.test(work)) blocked='That service is not offered by the dealership. Please clarify any other work you would like to schedule.';
 if(/\b(windshield|glass work|side window|auto butler|paint sealant|ceramic coating|we owe)\b/.test(work)) blocked='Our service team handles that work. Please offer a transfer.';
 if(/\b(special[- ]order(?:ed)? parts?|new key|key programming)\b/.test(work)&&x.parts_arrived!=='yes') blocked='Please confirm Parts or Service notified the customer that the part or key has arrived; otherwise offer Service assistance.';
 return {min_date,weekday_only,requires_dropoff,shuttle,blocked};
}

export function allowedServiceDate(date,policy) {
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return date>=policy.min_date&&(!policy.weekday_only||(day!==0&&day!==6));
}

export function allowedServiceSlot(slot,policy) {
 if(!allowedServiceDate(slot.date,policy))return false;
 if(!policy.shuttle)return true;
 const m=/^(\d{1,2}):(\d{2}) ([AP]M)$/.exec(slot.time||'');
 if(!m)return false;
 const minutes=(Number(m[1])%12+(m[3]==='PM'?12:0))*60+Number(m[2]);
 return minutes>=8*60&&minutes<16*60;
}

export function validReservationName(value) {
 return typeof value==='string' && value.trim().length>0 && !/^(null|undefined|unknown|none|n\/a|na|not provided|missing)$/i.test(value.trim()) && !/\{\{.*\}\}/.test(value);
}
// Establish a stable digest for a specific request without persisting caller data.
// The digest is not an appointment ID and is never evidence of a booking.
export function bookingFingerprint(request, secret) {
 const services=[...(request.services||[])].map(s=>String(s).trim()).sort();
 const material={vehicle_year:request.vehicle_year,vehicle_make:request.vehicle_make,vehicle_model:request.vehicle_model,vehicle_mileage:String(request.vehicle_mileage),services,service_notes:request.service_notes||'',general_service_notes:request.general_service_notes??null,parts_arrived:request.parts_arrived??null,transport:request.transport,date:request.date,time:request.time,first_name:request.contact?.first_name,last_name:request.contact?.last_name,phone:request.contact?.phone,email:request.contact?.email};
 if(!secret) throw new Error('signing_secret_required');
 return createHmac('sha256',secret).update(JSON.stringify(material)).digest('hex');
}

// A valid gate permits preparation only; it never authorizes a portal write.
export function assessBookingRequest(request, secret) {
 if(!request || typeof request!=='object') return {valid:false,reason:'missing_request'};
 if(request.customer_confirmed!==true) return {valid:false,reason:'customer_confirmation_required'};
 if(!request.contact) return {valid:false,reason:'missing_reservation_contact'};
 if(!validReservationName(request.contact.first_name) || !validReservationName(request.contact.last_name) || !request.contact.phone || !request.contact.email) return {valid:false,reason:'missing_reservation_contact'};
 if(!request.date || !request.time || !request.vehicle_year || !request.vehicle_make || !request.vehicle_model || !request.transport || !Array.isArray(request.services) || (!request.services.length && !request.service_notes)) return {valid:false,reason:'missing_booking_details'};
 const digest=bookingFingerprint(request, secret);
 const supplied=Buffer.from(String(request.confirmed_fingerprint||'')); const expected=Buffer.from(digest);
 if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) return {valid:false,reason:'readback_stale_or_unverified'};
 return {valid:true,reason:'ready_for_safe_preparation',fingerprint:digest};
}


