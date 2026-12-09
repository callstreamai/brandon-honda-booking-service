import {createHash} from 'node:crypto';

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


