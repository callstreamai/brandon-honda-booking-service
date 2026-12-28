import {randomUUID} from 'node:crypto';
import {inputFingerprint,policyDecision,isServiceDate} from './policy.js';
import {calendarFingerprint} from './appointmentPreferences.js';
import {readbackFields} from './schedulerChoices.js';
import {normalizeResponseState} from './responseValues.js';
import {hasServiceConcern} from './serviceMatch.js';
const yes=v=>v===true||v==='true';
export function preparationInput(input,policy){
 if(!yes(input.completion_fallbacks)||!input.call_id||['cancel','reschedule'].includes(input.existing_action)||
    policy.action!=='schedule')return null;
 // The first scheduling webhook can arrive before the account question.
 // Open only the entry page until we know which intake to use.
 if(!['individual','business'].includes(input.customer_account_type)){
  return input.reynolds?{call_id:input.call_id,reynolds:true,background_prepare:true,early_form:true}:null;
 }
 const fuel=['Gas','Hybrid','Diesel','Electric'].includes(input.vehicle_type)?input.vehicle_type:null;
 const early=(!input.reynolds&&(!fuel||input.vehicle_mileage==null))||!input.vehicle_model||!input.vehicle_year||!input.vehicle_make;
 return {...input,background_prepare:true,early_form:early,vehicle_type:fuel,transport_option:'dropoff',
  ...(early||!yes(input.service_complete)?{service_complete:false,service_concern:null,service_free_text:null,initial_request:null}:{})};
}
export function searchInput(input){
 const out=normalizeResponseState(input);
 for(const key of ['preferred_date','preferred_time'])if(['none','null','undefined',''].includes(String(out[key]??'').trim().toLowerCase()))out[key]=null;
 if(yes(out.anticipatory_availability)&&!out.preferred_date)out.earliest_requested=true;
 if(yes(out.completion_fallbacks)&&/^\d{4}-\d{2}-\d{2}$/.test(String(out.preferred_date||'')))out.earliest_requested=false;
 return out;
}
export function canPrefetch(input){
 return yes(input.anticipatory_availability)&&input.call_id&&
 !['cancel','reschedule'].includes(input.existing_action)&&
 (input.reynolds||input.vehicle_mileage!=null&&String(input.vehicle_mileage).trim()!=='')&&
 (!input.reynolds||Number(input.service_collection_contract)!==1||yes(input.service_complete))&&
 (input.reynolds||!!input.vehicle_type)&&['vehicle_year','vehicle_make','vehicle_model'].every(k=>input[k])&&hasServiceConcern(input.service_concern)&&
 ['individual','business'].includes(input.customer_account_type)&&
 ['wait','dropoff','pickup'].includes(input.transport_option)&&
 (isServiceDate(input.preferred_date)||yes(input.earliest_requested))&&
 policyDecision(input).action==='schedule';
}
export const searchKey=i=>JSON.stringify([i.reynolds?i.caller_phone:null,calendarFingerprint(i),i.preferred_date||null,yes(i.earliest_requested),i.preferred_time||null,i.service_recovery_answer||null,i.time_preference||null]);
export function createAvailabilityPrefetch(run,{now=Date.now,ttlMs=90000,capacity=20,noticeMs=15000}={}){
 const jobs=new Map();
 const prune=()=>{for(const [id,j]of jobs)if(j.finished!==null&&now()-j.finished>ttlMs)jobs.delete(id);};
 function start(raw){
  prune();const input=searchInput(raw),id=input.call_id,key=searchKey(input);let prior=jobs.get(id);
  if(prior?.key===key&&(prior.finished===null||now()-prior.finished<=ttlMs))return prior;
  if(!prior&&jobs.size>=capacity)return null;
  const job={key,started:now(),finished:null,result:null,promise:null};
  // Different requests for one caller must never drive the same browser concurrently.
  job.promise=(async()=>{if(prior)await prior.promise;try{job.result=await run('availability',{...input});}catch{job.result={success:false,status:'availability_error'};}job.finished=now();return job.result;})();
  jobs.set(id,job);return job;
 }
 return {
  start(input){if(!canPrefetch(searchInput(input)))return {status:'not_started'};const job=start(input);return {status:job?(job.finished!==null?'ready':'searching'):'capacity'};},
  async consume(input){
   const id=input.call_id,prior=jobs.get(id);
   const timed=yes(input.availability_progress);
   const token=timed&&input.availability_ticket;
   const defaults=timed?{availability_ticket:'none'}:{};
   // Resume by call and opaque ticket only. Never redo a search after a timeout.
   if((yes(input.availability_resume)&&!token)||(token&&(!prior||prior.ticket!==token)))return {...defaults,success:false,status:'availability_superseded',available_slots:[]};
   const job=token?prior:start(input);
   if(!job)return {...defaults,success:false,status:'capacity'};
   const t=now();
   let timer,result;
   try{
    result=timed&&!token&&job.finished===null?
      await Promise.race([job.promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),noticeMs);})]):
      await job.promise;
   }finally{clearTimeout(timer);}
   if(jobs.get(id)!==job)return {...defaults,success:false,status:'availability_superseded',available_slots:[]};
   if(result===null&&job.finished===null){
    job.ticket??=randomUUID();
    return {success:true,status:'still_searching',availability_ticket:job.ticket,
      preferred_date:input.preferred_date||'none',preferred_time:input.preferred_time||'none',
      time_preference:input.time_preference||'none',earliest_requested:input.earliest_requested,
      service_labels:input.service_labels,booking_notes:input.booking_notes,readback_confirmed:false};
   }
   result??=job.result;
   return {...defaults,...result,...(yes(input.completion_fallbacks)&&result.success&&/^\d{4}-\d{2}-\d{2}$/.test(String(result.preferred_date||''))?
    readbackFields({...input,preferred_time:result.preferred_time||input.preferred_time},result.preferred_date):{}),
    ...(input.reynolds&&result.service_summary?{service_summary:result.service_summary,service_summary_source:result.service_summary_source}:{}),
    prefetch_used:prior===job,prefetch_wait_ms:now()-t,prefetch_total_ms:job.finished-job.started};
  },
  clearVehicleQuestion(id){
   const job=jobs.get(id);
   if(job?.result?.status==='vehicle_clarification_required')jobs.delete(id);
  },
  async close(id){const job=jobs.get(id);if(job)await job.promise;jobs.delete(id);},
  size(){prune();return jobs.size;}
 };
}
