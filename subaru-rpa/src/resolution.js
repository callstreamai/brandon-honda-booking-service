import {randomInt,randomUUID} from 'node:crypto';

export const key=value=>String(value??'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const blank=s=>!String(s??'').trim()||/^(?:null|undefined|none|unknown|n\/a|\{\{.*\}\})$/i.test(String(s).trim());
const words={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const numbers=s=>s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi,w=>words[w.toLowerCase()]);
export function vehicleAliases(x){
 const make=key(x.vehicle_make);
 let model=String(x.vehicle_model||'').trim();
 const label=key(model);
 if(make==='honda'&&['hrb','hrvee','aitcharvee','hrv'].includes(label))model='HR-V';
 if(make==='honda'&&['crvee','crv'].includes(label))model='CR-V';
 if(make==='subaru'&&['crosstrick','crosstrack','crosstrek'].includes(label))model='Crosstrek';
 if(make==='subaru'&&['forster','forrester'].includes(label))model='Forester';
 return numbers(model.toLowerCase());
}
export function uniqueModel(candidates,options){
 for(const name of candidates){
  const exact=options.find(o=>o.trim().toLowerCase()===name);
  if(exact)return exact;
  const same=options.filter(o=>key(o)===key(name));
  if(same.length===1)return same[0];
 }
 // Permit one internal spelling error only for long alphabetic names, never similar model numbers or powertrains.
 for(const name of candidates){
  const a=key(name);
  if(!/^[a-z]{6,}$/.test(a))continue;
  const close=options.filter(o=>{
   const b=key(o);
   if(!/^[a-z]+$/.test(b)||a.slice(0,2)!==b.slice(0,2)||a.at(-1)!==b.at(-1))return false;
   if(a.length===b.length)return [...a].filter((c,i)=>c!==b[i]).length===1;
   const [long,short]=a.length>b.length?[a,b]:[b,a];
   return [...long].some((_,i)=>long.slice(0,i)+long.slice(i+1)===short);
  });
  if(close.length===1)return close[0];
 }
 return null;
}
const labels=['Oil and Filter Change','Rotate And Balance','Air Filter','Cabin Filter','Check Engine Light','A/C Concern','Wiper Replacement','Battery Service','Tire Repair','4 Wheel Alignment','Brake Concern','Recall','*Rotate Tires'];
const aliases=[
 [/^(?:oil(?: and (?:oil )?filter)? change|change (?:the )?oil|oil service)$/i,labels[0]],
 [/^(?:tire )?(?:balance and (?:tire )?rotation|rotation and balance|rotate and balance)$/i,labels[1]],
 [/^(?:air conditioning|a\/?c)(?: check| concern| diagnosis| not cooling)?$/i,labels[5]],
 [/^(?:check engine light(?: diagnosis)?|cel)$/i,labels[4]],
 [/^(?:tire (?:rotation|rotate)|rotate (?:my |the )?tires|rotation)$/i,labels[12]],
 [/^(?:wheel |four wheel |4 wheel )?alignment$/i,labels[9]],
 [/^(?:new wiper blades|wiper blade replacement)$/i,labels[6]],
 [/^(?:flat tire|tire puncture|nail in (?:the )?tire)$/i,labels[8]],
 [/^(?:factory |safety )?recall$/i,labels[11]]
];
export function mapWork(x){
 if(!Array.isArray(x.services)||x.services.some(s=>typeof s!=='string'))return x;
 const requested=x.services.filter(s=>!blank(s));
 const work=String(x.service_notes||'').trim();
 const general=blank(x.general_service_notes)?'':String(x.general_service_notes).trim();
 const selected=new Set(),other=[];
 const classify=s=>labels.find(l=>key(l)===key(s))||aliases.find(([re])=>re.test(s))?.[1];
 const parts=requested.length?requested:(blank(work)?[]:work.split(/[,;]|\s+and\s+(?=new tires?|tire rotation|wiper blade|air conditioning|alignment|oil change)/i).filter(s=>!blank(s)));
 for(const part of parts){
  const cleaned=part.trim().replace(/[.!]+$/,'').replace(/&/g,'and');
  const match=classify(cleaned);
  if(match)selected.add(match);
  else if(!/^(?:other|misc|general(?: service| concern)?)$/i.test(cleaned))other.push(part);
 }
 const notes=[general];
 // An optional checkbox must not erase the primary work in the service request.
 if(selected.size===1&&selected.has('Wiper Replacement')&&!blank(work)){
  for(const item of work.split(/[.;]/).map(s=>s.trim()).filter(Boolean)){
   if(/\b(no|not|decline[ds]?|without|shuttle|drop off|wipers?|blades?)\b/i.test(item))continue;
   const match=classify(item)||(/^oil change\b/i.test(item)?labels[0]:null);
   if(match)selected.add(match);
   else if(!general&&!other.length&&!/^(new tires?|replacement tires?)$/i.test(item))notes.push(item);
  }
 }
 // The scheduler has no separate new-tire checkbox. Retain that work even in a combined visit.
 if(selected.size && /(?:^|[.,;]|\band\b)\s*(?:i (?:also )?(?:need|want) )?(?:new tires?|tire installation|replacement tires?)\b/i.test(work) &&
   !/new tires?|tire installation|replacement tires?/i.test(general))notes.push('New tires');
 if(!selected.size&&!general&&other.length)notes.push(blank(work)?other.join(', '):work);
 if(!selected.size&&general&&other.length)notes.push(...other.filter(s=>!general.toLowerCase().includes(s.toLowerCase())));
 if(!selected.size&&!general&&!other.length&&!blank(work)&&!blank(requested[0]))notes.push(work);
 if(selected.size&&other.length)notes.push(...other.filter(s=>!notes.join(' ').toLowerCase().includes(s.toLowerCase())));
 const comment=notes.filter(Boolean).join('. ');
 return {...x,services:[...selected],service_notes:blank(work)?comment:work,general_service_notes:comment};
}

export function matchSpoken(slots,phrase){
 const text=numbers(String(phrase||'').toLowerCase().replace(/\./g,''));
 if(/\b(no|not|instead|or|except|before|after|later|earlier|around|between|from|until)\b/.test(text))return null;
 const days=text.match(/\b(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/g)||[];
 const times=[...text.matchAll(/\b(\d{1,2})(?::(\d\d))?\s*([ap]m)\b|\b(noon)\b/g)];
 if(times.length!==1||days.length>1)return null;
 const [,hour,minute,ampm,noon]=times[0];
 const time=noon?'12:00 pm':Number(hour)+':'+(minute||'00')+' '+ampm;
 const found=slots.filter(s=>s.time.toLowerCase()===time&&(!days.length||s.weekday.toLowerCase()===days[0]));
 return found.length===1?found[0]:null;
}

export class OfferedSlots{
 constructor(){this.records=new Map()}
 record(owner,rows,now=Date.now()){
  const id=randomUUID(),start=randomInt(1000,9700);
  const slots=rows.map((s,i)=>({...s,ref:'slot-'+id.slice(0,8)+'-'+String(start+i)}));
  for(const [token,r] of this.records)if(r.until<now||r.owner===owner)this.records.delete(token);
  if(this.records.size>=512)this.records.delete(this.records.keys().next().value);
  this.records.set(id,{owner,slots,until:now+900000});
  return {offer_set:id,slots};
 }
 active(x,now=Date.now()){
  const m=this.records.get(x.offer_set);
  return Boolean(x.call_id&&m&&m.owner===x.call_id&&now<=m.until);
 }
 resolve(x,now=Date.now()){
  const m=this.records.get(x.offer_set);
  if(!this.active(x,now))return null;
  const byRef=m.slots.find(s=>s.ref===String(x.slot_ref));
  const bySpeech=matchSpoken(m.slots,x.slot_phrase);
  const byPair=m.slots.find(s=>s.date===x.date&&s.time===x.time);
  const choice=byRef||bySpeech||byPair;
  if(choice&&((!blank(x.date)&&x.date!==choice.date)||(!blank(x.time)&&x.time!==choice.time)))return null;
  if(!choice||[byRef,bySpeech,byPair].some(s=>s&&choice!==s))return null;
  return choice;
 }
}

export async function recover(run,x){
 if(x.submit)return run(x);
 try{return await run(x)}
 catch(err){
  if(!/^scheduler_stage_(calendar|calendar_next|calendar_wait|transport|select_slot|slot_dialog|advance_to_confirm|confirm_dialog|confirm_navigation|confirm_review|services|guest|vehicle|start)$/.test(err.message))throw err;
  console.warn('RETRY_BEFORE_SUBMISSION',err.message);
  return run({...x,fresh:true});
 }
}

// Use only one explicitly supplied ten-digit callback. Never infer it from ANI.
export function contactFromSpeech(value){
 const digits=String(value||'').toLowerCase().replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g,w=>String(words[w]||0));
 if(/\b(vin|account number|old number|do not use|don't use|instead|extension)\b/.test(digits))return null;
 const groups=digits.match(/(?:\d[\s,.()\-]*){10,}/g)||[];
 if(groups.length!==1)return null;
 const phone=groups[0].replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
 return /^\d{10}$/.test(phone)?phone:null;
}
