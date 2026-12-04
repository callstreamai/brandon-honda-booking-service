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
export function createServiceCollection(file){
 const calls=new Map(file&&fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]);
 const persist=()=>{if(!file)return;fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const temp=file+'.tmp';const fd=fs.openSync(temp,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify([...calls]));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);};
 const restore=input=>{
  if(!hasServiceConcern(input.service_concern)||!calls.has(String(input.call_id||'')))return {};
  const service_concern=retainConcernDetails(calls.get(String(input.call_id||''))?.concern,input.service_concern);
  return service_concern!==input.service_concern?{service_concern}:{};
 };
 const collect=function(input,now=Date.now()){
 if(Number(input.service_collection_contract)!==1)return {};
 for(const [k,v]of calls)if(now-v.at>3600000)calls.delete(k);
 const key=String(input.call_id||'');if(!key)return {service_complete:false};
 const prior=calls.get(key)||{complete:false,concern:null};
 const concern=hasServiceConcern(input.service_concern)?(restore(input).service_concern||input.service_concern):null;
 const reply=String(input.last_user_message||'').trim();
 if(!concern)prior.complete=false;
 if(input.intake_field==='service_additions'&&reply&&!reply.includes('{{')){
  const noMore=/^(?:no(?:pe)?\b|nothing else\b|that(?:'s| is) (?:all|it)\b)/i.test(reply);
  if(noMore||(concern&&concern!==prior.concern))prior.complete=true;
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
