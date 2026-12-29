import {concernParts,serviceDescription} from './serviceSpeech.js';
import {hasServiceConcern} from './serviceMatch.js';
import fs from 'node:fs';
import path from 'node:path';
// Preserve an earlier condition when an extractor shortens the same concern.
// New facts (including negation, "always", or a different condition) win.
const detailTokens=value=>new Set((String(value).toLowerCase().replace(/\b(?:the|a|an|and|is|are|it|when|only|check|checked|please)\b/g,' ').match(/[a-z0-9]+/g)||[]).map(word=>word.length>4?word.replace(/(?:ing|s)$/,'').replace(/e$/,''):word));
export function retainConcernDetails(previous,current){
 if(!previous||!current||previous===current)return current;
 const before=serviceDescription(previous).unmatched.split('; ').filter(Boolean);
 const after=serviceDescription(current).unmatched.split('; ').filter(Boolean);
 const replacements=new Map();
 for(const part of after){
  const tokens=detailTokens(part);if(tokens.size<2)continue;
  const candidates=before.filter(old=>{if(/\b(?:not|never|no)\b|n['’]t\b/i.test(old)!==/\b(?:not|never|no)\b|n['’]t\b/i.test(part))return false;const prior=detailTokens(old);return prior.size>tokens.size&&[...tokens].every(t=>prior.has(t));});
  if(candidates.length===1)replacements.set(part,candidates[0]);
 }
 if(!replacements.size)return current;
 return concernParts(current).map(part=>replacements.get(part)||part).join('. ');
}
// The existing policy resolver owns list completion. An extractor marking the
// first service complete must not skip the opportunity to add other work.
// Apply incremental edits to the last complete list when the extractor sends
// just the correction, or repeats the previous list. Never merge two callers.
export function reviseWork(previous,extracted,reply){
 if(!previous||!reply)return extracted;
 const text=reply.trim().replace(/^(?:(?:actually|please|oh|okay|and)[, ]+)+/i,'');
 if(!/^(?:skip|remove|cancel|add|leave off|take off|put back|include)\b/i.test(text))return extracted;
 const delta=text.replace(/^(?:leave off|take off)\b/i,'remove').replace(/^put back\b/i,'add');
 const item=delta.replace(/^(?:skip|remove|cancel|add|include)\s+(?:the\s+)?/i,'');
 if(!serviceDescription(item).labels.length)return extracted;
 if(extracted&&extracted!==previous&&extracted!==reply&&extracted!==item&&extracted!==text)return extracted;
 return previous+', '+delta;
}
// Bland can send the complete list, only the latest item, or the old list.
// Use this merge only while collecting additions. Replacements and removals
// still go through the edit path, including corrections after a slot was offered.
function cleanWork(value){
 return value?.replace(/\bi have (?:a few|several|some) things[, ]+(?:but )?(?=i need)/gi,'')
  .replace(/\b(?:no[,! ]+)+(?=i (?:need|want) you to (?:add|include)\b)/gi,'')
  .replace(/\bi (?:need|want) you to (?:add|include)\b/gi,'add').trim();
}
function additions(previous,current,reply){
 if(!previous||!reply)return current||previous;
 if(/^(?:no[.! ]*$|nothing else\b|that(?:'s| is) (?:all|it)\b)/i.test(reply))return previous;
 if(/\b(?:instead|only|just need|skip|remove|cancel|without|leave off|take off|replace .+ with|don.t (?:need|want)|do not (?:need|want))\b/i.test(reply))return current;
 if(/(?:how much|what(?:'s| is) the (?:cost|price)|pricing)/i.test(reply)&&!/(?:add|need|include|want)\b/i.test(reply))return previous;
 if(!current||current===previous){
  if(!serviceDescription(reply).labels.length||/\b(?:price|cost|how much|not|no)\b/i.test(reply))return previous;
  current=reply;
 }
 if(current.toLowerCase().startsWith(previous.toLowerCase()))return current;
 const before=serviceDescription(previous),after=serviceDescription(current);
 if(!before.unmatched&&before.labels.every(x=>after.labels.includes(x)))return current;
 if(!after.unmatched&&!after.labels.length)return previous;
 return previous+'. '+current;
}
export function createServiceCollection(file){
 const calls=new Map(file&&fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]);
 const persist=()=>{if(!file)return;fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const temp=file+'.tmp';const fd=fs.openSync(temp,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify([...calls]));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);};
 const restore=input=>{
  const stored=calls.get(String(input.call_id||''));
  if(!stored)return {};
  if(!hasServiceConcern(input.service_concern)){
   return input.reynolds&&stored.recoveredAddition?{service_concern:stored.concern}:{};
  }
  if(input.reynolds&&stored?.original===input.service_concern)return {service_concern:stored.concern};
  const service_concern=retainConcernDetails(stored?.concern,input.service_concern);
  return service_concern!==input.service_concern?{service_concern}:{};
 };
 const collect=function(input,now=Date.now()){
 if(Number(input.service_collection_contract)!==1)return {};
 for(const [k,v]of calls)if(now-v.at>3600000)calls.delete(k);
 const key=String(input.call_id||'');if(!key)return {service_complete:false};
 const prior=calls.get(key)||{complete:false,concern:null};
 let concern=hasServiceConcern(input.service_concern)?(restore(input).service_concern||input.service_concern):null;
 let reply=String(input.last_user_message||'').trim();
 if(input.reynolds&&input.intake_field==='service_additions'){
  // Ignore leading hesitation, but keep work after "no, actually add ...".
  reply=reply.replace(/’/g,"'").replace(/^(?:(?:ah+|uh+|um+|oh|well|yeah|okay)\b[\s,!.–—-]*)+/i,'')
   .replace(/^no[\s,!.]+(?=(?:actually |please |also )*(?:add|include|remove|skip|take off|put back)\b)/i,'');
  if(/^(?:(?:no|nope|nah|nothing else|that(?:'s| is| was) (?:all|it)|thanks|thank you|i said|for now|we're good|i'm good)\b[\s,!.?]*)+$/i.test(reply)
     &&/^(?:no\b|nope\b|nah\b|nothing else|that|we're good|i'm good)/i.test(reply)){
   concern=prior.concern||concern;
   reply='No';
  }
 }
 if(input.reynolds&&prior.reply!==reply){
  const turn=cleanWork(reply);
  concern=reviseWork(prior.concern,cleanWork(concern),turn);
  if(input.intake_field==='service_additions'){
   if(/^(?:i\s+)?(?:also|and|plus|yes|yeah|one more thing|i also need)[.!?, ]*$/i.test(turn||'')){
    concern=prior.concern;prior.complete=false;
   }else if(/^(?:i )?(?:just need|only want|only need) (?:the )?/i.test(turn||'')&&serviceDescription(turn).labels.length){
    concern=turn.replace(/^(?:i )?(?:just need|only want|only need) (?:the )?/i,'');
   }else concern=additions(prior.concern,concern,turn);
  }
 }
 if(!concern)prior.complete=false;
 if(input.intake_field==='service_additions'&&reply&&!reply.includes('{{')){
  const noMore=/^(?:no(?:pe)?\b|nothing else\b|that(?:'s| is) (?:all|it)\b)/i.test(reply);
  if(noMore||(concern&&concern!==prior.concern))prior.complete=true;
 }
 if(input.reynolds){
  prior.recoveredAddition=!!concern&&!hasServiceConcern(input.service_concern)&&
    (input.intake_field==='service_additions'||prior.recoveredAddition);
  prior.original=concern!==input.service_concern?input.service_concern:null;
  // Keep only edit commands. Email and other off-topic turns are not service data.
  prior.reply=concern&&concern!==input.service_concern&&/\b(?:skip|remove|add|take off|leave off|put back|include)\b/i.test(reply)?reply:null;
 }
 prior.concern=concern;prior.at=now;calls.set(key,prior);persist();
 return {service_complete:prior.complete,...(concern&&concern!==input.service_concern?{service_concern:concern}:{})};
 };
 collect.restore=restore;return collect;
}
let collect;
function collector(){
 collect??=createServiceCollection(process.env.BOOKING_STORE_PATH?path.join(path.dirname(process.env.BOOKING_STORE_PATH),'service-collection.json'):null);
 return collect;
}

export function serviceCollection(input,now=Date.now()){return collector()(input,now);}
export function restoredServiceDetails(input){return collector().restore(input);}
