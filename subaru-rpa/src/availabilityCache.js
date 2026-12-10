import {createHash,randomUUID} from 'node:crypto';

// A patience message must resume the existing search, never launch it again.
export class PendingSearches {
 constructor(waitMs=10000,ttl=120000){this.waitMs=waitMs;this.ttl=ttl;this.jobs=new Map();}
 async start(owner,work){
  if(!owner)return {success:false,has_slots:false,error:'missing_call_id'};
  if(this.jobs.size>=128)return {success:false,has_slots:false,error:'search_capacity'};
  const id=randomUUID();
  const promise=Promise.resolve().then(work).catch(error=>{const stage=/^scheduler_stage_[a-z_]+$/.test(error?.message||'')?error.message:'connection_or_unknown';console.error('AVAILABILITY_FAILED',stage);return {success:false,has_slots:false,error:'scheduler_unavailable'};});
  const job={owner,promise};this.jobs.set(id,job);
  const expiry=setTimeout(()=>this.jobs.delete(id),this.ttl);expiry.unref?.();
  let timer;
  const result=await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve({pending:true,search_id:id}),this.waitMs);})]);
  clearTimeout(timer);if(!result.pending)this.jobs.delete(id);
  return result;
 }
 async resume(owner,id){
  const job=this.jobs.get(id);
  if(!job||job.owner!==owner)return {success:false,has_slots:false,error:'search_expired'};
  let timer;
  const result=await Promise.race([job.promise,new Promise(resolve=>{timer=setTimeout(()=>resolve({success:false,has_slots:false,error:'scheduler_timeout'}),105000);})]);
  clearTimeout(timer);return result;
 }
}

export function optionsAcrossDays(slots, max=160) {
 const groups=new Map();
 for(const slot of slots){if(!groups.has(slot.date))groups.set(slot.date,[]);groups.get(slot.date).push(slot);}
 const dates=[...groups.keys()].sort(); if(!dates.length)return [];
 const quota=Math.max(1,Math.floor(max/dates.length));
 const out=[];
 for(const date of dates){for(const s of groups.get(date).slice(0,quota)){
  const weekday=new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
  out.push({date,time:s.time,weekday});
 }}
 return out.slice(0,max);
}
export class AvailabilityCache {
 constructor(ttl=120000){this.ttl=ttl;this.entries=new Map();}
 key(x){return createHash('sha256').update(JSON.stringify([x.vehicle_year,x.vehicle_make,x.vehicle_model,String(x.vehicle_mileage),[...x.services].sort(),x.service_notes||'',x.general_service_notes??null,x.parts_arrived??null,x.transport])).digest('hex');}
 put(x,result,now=Date.now()){
  if(!result.success||!result.coverage_start||!result.coverage_end||!result.slots?.length)return;
  const k=this.key(x), prior=(this.entries.get(k)||[]).filter(e=>now-e.at<this.ttl);
  prior.push({at:now,start:result.coverage_start,end:result.coverage_end,slots:result.slots});
  this.entries.set(k,prior.slice(-4));
  if(this.entries.size>64)this.entries.delete(this.entries.keys().next().value);
 }
 get(x,now=Date.now()){
  const entries=(this.entries.get(this.key(x))||[]).filter(e=>now-e.at<this.ttl);
  for(const e of entries.reverse()){
   if(x.from_date<e.start||x.from_date>e.end||(x.to_date&&x.to_date>e.end))continue;
   const slots=e.slots.filter(s=>s.date>=x.from_date&&(!x.to_date||s.date<=x.to_date));
   if(slots.length)return {success:true,slots:optionsAcrossDays(slots),has_slots:true,from_cache:true};
  }
  return null;
 }
}


