import {reynoldsIntake,reynoldsState} from './reynoldsIntake.js';
import {searchKnowledge} from './knowledgeSearch.js';
import {audioOperation,checkEmail,audioStats,closeAudio} from './audioRecovery.js';
import {valetReview,pickupCorrectionState} from './valet.js';
import http from 'node:http';
import {appointmentPreferences} from './appointmentPreferences.js';
import {createChangeDraftHandler} from './changeDraft.js';
import {nextSchedulingStep,schedulingDecision} from './schedulingResume.js';
import {lookupProfile as fordLookup} from './profileLookup.js';
import {previewVehicleHelper} from './previewVehicleHelper.js';
import {hasServiceConcern} from './serviceMatch.js';
import {prepareServiceSummary} from './serviceSummary.js';
import {createReynolds} from './reynolds.js';
import {ingestReceipt} from './receiptIntake.js';
import {registerManagementLink,cancelOperation,canReconcileCancellation} from './cancellation.js';
import {allowedTestCaller,bookingStore,publicRecord} from './bookingStore.js';
import crypto from 'node:crypto';
import {dealer,policyDecision,normalizeTransport} from './policy.js';
import * as ford from './fordDriver.js';
const preview=process.env.SCHEDULER_PROVIDER==='reynolds-preview';
const liveReynolds=process.env.SCHEDULER_PROVIDER==='reynolds-live';
const reynolds=preview||liveReynolds;
const {operate,shutdown,browserStats,lookupProfile=fordLookup,profileStep,savedContact,vehicleIntake=()=>null}=reynolds?createReynolds({vehicleHelper:previewVehicleHelper(process.env.LYNNWOOD_HELPER_SECRET)}):ford;
import {recover} from './recovery.js';
import {normalizeResponseState,completionDefaults} from './responseValues.js';
import {createAvailabilityPrefetch,searchInput,preparationInput} from './availabilityPrefetch.js';
import {confirmedEmailState} from './emailConfirmation.js';
import {serviceCollection,restoredServiceDetails} from './serviceCollection.js';
import {contactCorrection} from './contactCorrection.js';
const availabilityPrefetch=createAvailabilityPrefetch(operate,reynolds?{capacity:Infinity}:{});
const handleChangeDraft=createChangeDraftHandler();
const secret=process.env.WEBHOOK_SECRET||'';
function authorized(req){const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+secret);return !!secret&&a.length===b.length&&crypto.timingSafeEqual(a,b);}
function scrub(v){if(typeof v==='string'&&(/^\s*\{\{.*\}\}\s*$/.test(v)||v==='none'))return null;if(Array.isArray(v))return v.map(scrub);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,scrub(x)]));return v;}
const server=http.createServer(async(req,res)=>{
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  if(req.method==='GET'&&req.url==='/health')return send(200,{status:'ok',dealer:dealer.name,dealer_code:dealer.code,browserless_configured:!!process.env.BROWSERLESS_API_KEY,scheduler_provider:reynolds?process.env.SCHEDULER_PROVIDER:'ford',booking_enabled:!preview&&(liveReynolds||!!process.env.BOOKING_STORE_PATH)&&!!process.env.BROWSERLESS_API_KEY,booking_scope:preview?'review_only':'all_callers',durable_store_configured:!!process.env.BOOKING_STORE_PATH,recovery_configured:!!process.env.OPENAI_API_KEY&&process.env.EXTERNAL_RECOVERY_ENABLED==='true',...browserStats(),...audioStats()});
  if(!authorized(req))return send(401,{success:false,status:'unauthorized'});
  if(reynolds&&/^\/(?:cancel(?:\/|$)|appointments\/|receipts\/)/.test(req.url))return send(200,{success:false,status:'use_existing_change_flow'});
  const paths={'/prepare':'prepare','/availability':'availability','/book':'book','/sessions/close':'close','/booking/review':'review','/booking/state':'inspect'};
  if(req.method!=='POST'||(!paths[req.url]&&!['/speech/open','/speech/recover','/speech/close','/speech/check-email','/knowledge/search','/valet/review','/appointment-change/request','/profile/lookup','/policy','/conversation/help','/appointments/lookup','/appointments/link','/receipts/gmail','/appointments/reconcile-cancel','/appointments/receipt','/cancel/review','/cancel','/cancel/state'].includes(req.url)))return send(404,{success:false,status:'not_found'});
  let raw='';try{
    for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>32768){send(413,{success:false,status:'too_large'});return;}}
    const parsed=JSON.parse(raw),input=scrub(parsed);if(!input||Array.isArray(input)||typeof input!=='object')return send(400,{success:false,status:'invalid_body'});
    // Preserve a literal "none" in an email answer, not unresolved variables elsewhere.
    if(req.url==='/conversation/help'&&input.scope==='email'&&parsed.last_user_message==='none')input.last_user_message='none';
    input.reynolds=reynolds;input.saved_contact=false;
    input.transport_option=normalizeTransport(input.transport_option);
    Object.assign(input,completionDefaults(input));
    if(reynolds)reynoldsIntake(input);
    if(req.url==='/policy')Object.assign(input,appointmentPreferences(input));
    Object.assign(input,searchInput(input));
    Object.assign(input,confirmedEmailState(input));
    Object.assign(input,req.url==='/policy'?serviceCollection(input):restoredServiceDetails(input));
    const pickupCorrection=pickupCorrectionState(input);Object.assign(input,pickupCorrection);
    if(input.state)input.state=normalizeResponseState(input.state);
    if(req.url==='/speech/check-email')return send(200,checkEmail(input));
    if(['/speech/open','/speech/recover','/speech/close'].includes(req.url))return send(200,await audioOperation(req.url.split('/').pop(),input));
    if(req.url==='/knowledge/search')return send(200,await searchKnowledge(input));
    if(req.url==='/appointment-change/request'){
      const change=await handleChangeDraft(input);
      // This number is outside the Alpha Labs feed. Let the existing failure
      // branch offer Service instead of claiming a notification was delivered.
      if(reynolds&&change.request_sent&&process.env.ALPHA_LABS_FEED_ENABLED!=='true')
        return send(200,{status:'delivery_unavailable',request_sent:false});
      return send(200,change);
    }
    if(req.url==='/receipts/gmail'){if(!allowedTestCaller(input))return send(403,{accepted:false});const store=bookingStore(),record=input.appointment_id?store.byId(input.appointment_id):input.booking_call_id?store.byCall(input.booking_call_id):null;if(!record||record.phone!==String(input.caller_phone).replace(/\D/g,''))return send(404,{accepted:false});return send(200,ingestReceipt(input.email,store,input.appointment_id,input.booking_call_id));}
    if(req.url==='/appointments/reconcile-cancel'){if(!allowedTestCaller(input))return send(403,{success:false});const store=bookingStore(),r=store.byId(input.appointment_id);if(!r||r.phone!==String(input.caller_phone).replace(/\D/g,'')||!canReconcileCancellation(r,input.confirmation))return send(400,{success:false,status:'confirmation_required'});store.update(r,{status:'cancelled',cancel_status:'cancelled',cancel_verification:'operator-reviewed actual provider confirmation'});return send(200,{success:true,status:'cancelled',...publicRecord(r)});}
    if(req.url==='/appointments/receipt'){if(!allowedTestCaller(input))return send(200,{success:false,status:'test_phone_required'});const r=bookingStore().byId(input.appointment_id);return send(200,r&&r.phone===String(input.caller_phone).replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')?{success:true,record:r}:{success:false,status:'appointment_not_found'});}
    if(req.url==='/appointments/link')return send(200,registerManagementLink(input));
    if(['/cancel/review','/cancel','/cancel/state'].includes(req.url))return send(200,await cancelOperation(req.url==='/cancel'?'commit':req.url==='/cancel/state'?'state':'review',input));
    if(req.url==='/appointments/lookup'){if(!allowedTestCaller(input))return send(200,{success:false,status:'test_phone_required'});const rows=bookingStore().active(input.caller_phone);return send(200,{success:true,status:rows.length?'appointment_found':'no_appointment',appointments:rows.map(publicRecord)});}
    if(req.url==='/profile/lookup')return send(200,await lookupProfile(input));
    if(req.url==='/valet/review')return send(200,valetReview(input));
    if(req.url==='/policy'){const emailChange=await contactCorrection(input);if(emailChange)Object.assign(input,emailChange);const policy=policyDecision(input);
      if(reynolds&&policy.action==='schedule'&&!['cancel','reschedule'].includes(input.existing_action)&&hasServiceConcern(input.service_concern))
       void prepareServiceSummary(input);
      if(input.intake_field==='vehicle_correction')availabilityPrefetch.clearVehicleQuestion(input.call_id);
      const correction=!emailChange&&policy.action==='schedule'&&!['cancel','reschedule'].includes(input.existing_action)&&vehicleIntake(input);
      const preparation=!correction&&preparationInput(input,policy);
      if(preparation)await operate('prepare',preparation);
      const suggestion=reynolds&&!correction&&!emailChange&&policy.action==='schedule'&&profileStep(input);
      if(suggestion?.vehicle_model)Object.assign(input,suggestion);
      if(reynolds)input.saved_contact=savedContact(input);
      const step=(suggestion?.next_step?suggestion:null)||correction|| (emailChange?{...emailChange,...(emailChange.email_helper_status==='accepted'?schedulingDecision(input,policy):{next_step:emailChange.email_helper_status==='required_unavailable'?'account_support':'email_recovery_confirm'})}:[true,'true'].includes(input.upfront_intake)?schedulingDecision(input,policy):{next_step:nextSchedulingStep(input,policy)});const prefetch=correction?{status:"not_started"}:availabilityPrefetch.start(input);return send(200,{success:true,policy,...(reynolds?{...reynoldsState(input),service_concern:input.service_concern}:{}),vehicle_make:input.vehicle_make??null,vehicle_model:input.vehicle_model??null,vehicle_year:input.vehicle_year??null,...step,service_complete:input.service_complete??false,vehicle_type:input.vehicle_type??null,fuel_defaulted:input.fuel_defaulted??false,caller_phone:input.caller_phone??null,caller_phone_confirmed:input.caller_phone_confirmed??false,customer_email:input.customer_email??null,email_confirmed:input.email_confirmed??false,...(Number(input.contact_contract_version)>=2?{pickup_address:input.pickup_address,pickup_access:input.pickup_access,vehicle_operable:input.vehicle_operable,pickup_address_confirmed:input.pickup_address_confirmed??false,...pickupCorrection,...step}:{}),transport_option:input.transport_option,earliest_requested:input.earliest_requested||false,prefetch_status:prefetch.status,...(Number(input.scheduling_contract_version)>=1?{preferred_date:input.preferred_date||'none',time_preference:input.time_preference||'none'}:{}),available_slots:[],preferred_time:[true,'true'].includes(input.completion_fallbacks)?(input.preferred_time||'none'):'none',readback_confirmed:false});}
    if(req.url==='/availability'&&[true,'true'].includes(input.anticipatory_availability))return send(200,await availabilityPrefetch.consume(input));
    if(req.url==='/sessions/close')await availabilityPrefetch.close(input.call_id);
    const result=req.url==='/conversation/help'?await recover(input):await operate(paths[req.url],input);
    send(200,result);
  }catch{send(400,{success:false,status:'invalid_request'});}
});
server.listen(Number(process.env.PORT||10000),'0.0.0.0');
process.on('SIGTERM',()=>{closeAudio();server.close();void shutdown().finally(()=>process.exit(0));});
