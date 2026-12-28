import {namedServiceRules,selectNamedServices} from './serviceMatch.js';
const allLabels=namedServiceRules.map(([label])=>label);
const spoken={'The Works®':'The Works','Oil Change':'oil change','Tire Rotation':'tire rotation','Wipers':'wipers','Battery':'battery service','Brakes':'brake service','Wheel Alignment':'alignment','Cooling':'cooling service','Filters':'filter service','Lights':'lights','Tire Repair/Replace':'tire repair or replacement','CHECK ENGINE LAMP IS ON':'check engine light is on'};
const framing=/\b(?:uh|um|oh|ya|yeah|yep|yes|then|actually|also|please|as well)\b[,.]?/gi;
const requests=/\b(?:i(?:'ll| will) (?:also )?(?:get|need|want|do)(?: some)?|i (?:just )?(?:need|want|would like)(?: to get)?|can (?:you|i) (?:get|have)|i have)\b/gi;
const removed=x=>/^(?:(?:please|actually|just)\s+)*(?:skip|remove|cancel|no\s|not\s|don't\s|do not\s)/i.test(x);
function neutral(text){
 return text.replace(framing,' ').replace(/\s+/g,' ')
  .replace(/\b(?:while (?:i'm|i am) there|i'm not done|i am not done|too$)\b/gi,' ')
  .replace(/\bi i (?=need\b)/gi,'I ')
  .replace(/\bcan someone look at (?:my |the )?(.+)$/i,'$1 inspection')
  .replace(/\b(?:can|could|would) you (?:have|ask) (?:them|someone|the (?:team|advisor|technician)) (?:to )?/gi,'').replace(requests,' ').replace(/\bmy\s+/gi,'')
  .replace(/\bwhen i (?:hit|go over|drive over) (?:a )?bumps?\b/gi,'over bumps')
  .replace(/\bwhen i (brake|accelerate|drive|turn|stop)\b/gi,(_,verb)=>'when '+({brake:'braking',accelerate:'accelerating',drive:'driving',turn:'turning',stop:'stopping'}[verb.toLowerCase()]))
  .replace(/\b([\w]+)'s\s+(?=overheating|slipping|squeaking|rattling|leaking|shaking)/gi,'$1 ')
  .replace(/^(?:\s*(?:them|to))?\s*take a look at (?:my |the )?(.+)$/i,'$1 inspection')
  .replace(/\bif (?:we|you) can take a look at (?:that|it)\b/gi,'')
  .replace(/\s+/g,' ').trim().replace(/^(?:(?:and|plus|just|a|an|some|the(?! works\b))\s+)+/i,'').trim();
}
// Generic requests referring back to a concern are not additional service items.
// Keep them if they are the only information supplied; never discard a named
// component, symptom, negation, condition or requested correction.
function refersToExistingConcern(part){
 const x=part.toLowerCase().replace(/\s+/g,' ').trim().replace(/^so /,'').replace(/^(?:can|could|would|will) you /,'');
 const reference="(?:it|that|this|them|those|these|both(?: concerns| issues)?|(?:that|this|the) (?:issue|problem|concern))";
 const task="(?:checked(?: out| over)?|inspected|looked at|looked into|diagnosed|fixed|repaired|taken care of)";
 return new RegExp("^(?:(?:to|get|have|need|want|just) )*"+reference+" "+task+"(?: for me)?$").test(x)
  ||new RegExp("^(?:check(?: out| over)?|inspect|look at|look into|diagnose|fix|repair|take a look at) "+reference+"(?: for me)?$").test(x)
  ||new RegExp("^"+reference+" inspection$").test(x);
}
export function concernParts(value){
 const raw=String(value||'').replace(/’/g,"'")
  .replace(/\bwait[!,. ]+(?=i(?:'m| am) not done)/gi,'')
  .replace(/\b(oil change)[., ]+(?:um[., ]+)?real change\b/gi,'$1')
  .replace(/\b(oil change)\s+(?=tire rotation\b)/gi,'$1, ')
  .replace(/\bcheck engine light that's on\b/gi,'check engine light is on')
  .replace(/\b(check engine light is on)[. ]+i need that check[.! ]*$/i,'$1')
  .replace(/\bwiperblades?\b/gi,'wiper blades');
 // Keep compound names together; split independent work items.
 const parts=raw.replace(/\boil and filter\b/gi,'oil filter').split(/[.!?;]+|,|\b(?:and|plus)\b/gi)
  .map(x=>neutral(x.replace(/\boil filter change\b/gi,'oil and filter change'))).filter(x=>x&&!/^(?:nothing else|that's (?:it|all)|that is (?:it|all)|inspect both concerns|check both concerns)$/i.test(x));
 return parts.some(x=>!refersToExistingConcern(x))?parts.filter(x=>!refersToExistingConcern(x)):parts;
}
function detailsAfterLabel(part,label){
 const rule=namedServiceRules.find(([x])=>x===label)[1];
 return part.replace(rule,' ').replace(/\b(?:new|replacement|replace|change|service|package|add|back|in|only|some|check|the|a|an)\b/gi,'').replace(/[^a-z0-9]/gi,'');
}
// One analysis supplies speech/comments and the unmatched description.
// Matching maintenance never suppresses a separate customer concern.
export function serviceDescription(value,menu=allLabels){
 const active=selectNamedServices(value,menu),parts=concernParts(value);
 const ordinary=[],unmatched=[];const detailed=new Set();
 for(let part of parts){
  const mentioned=namedServiceRules.filter(([,re])=>{re.lastIndex=0;return re.test(part);}).map(([label])=>label);
  const matches=mentioned.filter(x=>active.includes(x));
  if(mentioned.length&&!matches.length){
   // Unavailable menu entries still need the manual intake; cancelled work does not.
   if(!removed(part)&&mentioned.some(x=>!menu.includes(x))){ordinary.push(part);unmatched.push(part);}
   continue;
  }
  if(matches.length){
   if(removed(part))continue;
   if(matches.some(x=>detailsAfterLabel(part,x))){ordinary.push(part);matches.forEach(x=>detailed.add(x));}
  }else{
   if(removed(part)&&!/^(?:not|no)\s/i.test(part))continue;
   if(/^it(?:'s| is) (?:just )?black$/i.test(part)&&unmatched.some(x=>/screen/i.test(x)))part='screen stays black';
   ordinary.push(part);unmatched.push(part);
  }
 }
 const named=active.filter(x=>!detailed.has(x)).map(x=>x==='Wipers'&&/\bnew\s+(?:windshield\s+)?wiper|\breplace\b/i.test(value)?'new wiper blades':spoken[x]||x);
 const summary=[...new Set([...named,...ordinary])];
 const joined=summary.length<2?summary[0]:summary.length===2?summary.join(' and '):summary.slice(0,-1).join(', ')+', and '+summary.at(-1);
 return {labels:active,unmatched:unmatched.join('; '),summary:joined||'the requested service'};
}
export function serviceSpeech(value){return serviceDescription(value).summary;}
