import {createHmac, timingSafeEqual} from 'node:crypto';

export function validReservationName(value) {
 return typeof value==='string' && value.trim().length>0 && !/^(null|undefined|unknown|none|n\/a|na|not provided|missing)$/i.test(value.trim()) && !/\{\{.*\}\}/.test(value);
}
// Establish a stable digest for a specific request without persisting caller data.
// The digest is not an appointment ID and is never evidence of a booking.
export function bookingFingerprint(request, secret) {
 const services=[...(request.services||[])].map(s=>String(s).trim()).sort();
 const material={vehicle_year:request.vehicle_year,vehicle_make:request.vehicle_make,vehicle_model:request.vehicle_model,vehicle_mileage:String(request.vehicle_mileage),services,service_notes:request.service_notes||'',transport:request.transport,date:request.date,time:request.time,first_name:request.contact?.first_name,last_name:request.contact?.last_name,phone:request.contact?.phone,email:request.contact?.email};
 if(!secret) throw new Error('signing_secret_required');
 return createHmac('sha256',secret).update(JSON.stringify(material)).digest('hex');
}

// A valid gate permits preparation only; it never authorizes a portal write.
export function assessBookingRequest(request, secret) {
 if(!request || typeof request!=='object') return {valid:false,reason:'missing_request'};
 if(request.customer_confirmed!==true) return {valid:false,reason:'customer_confirmation_required'};
 if(!request.contact || request.contact.email_confirmed!==true) return {valid:false,reason:'reservation_email_confirmation_required'};
 if(!validReservationName(request.contact.first_name) || !validReservationName(request.contact.last_name) || !request.contact.phone || !request.contact.email) return {valid:false,reason:'missing_reservation_contact'};
 if(!request.date || !request.time || !request.vehicle_year || !request.vehicle_make || !request.vehicle_model || !request.transport || !Array.isArray(request.services) || (!request.services.length && !request.service_notes)) return {valid:false,reason:'missing_booking_details'};
 const digest=bookingFingerprint(request, secret);
 const supplied=Buffer.from(String(request.confirmed_fingerprint||'')); const expected=Buffer.from(digest);
 if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) return {valid:false,reason:'readback_stale_or_unverified'};
 return {valid:true,reason:'ready_for_safe_preparation',fingerprint:digest};
}
