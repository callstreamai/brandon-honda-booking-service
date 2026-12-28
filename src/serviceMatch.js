// Narrow aliases for explicitly named maintenance; unresolved symptoms never become unrelated work.
export function matchNamedServices(concern,menu){
 const exact=menu.filter(label=>String(concern||'').trim().toLowerCase()===label.toLowerCase());
 if(exact.length===1)return exact;
 let text=String(concern||'').toLowerCase();const found=[];
 const rules=[['The Works®',/\bthe works\b[®]?/g],['Oil Change',/\b(?:oil (?:and filter )?change|change (?:the )?oil)\b/g],['Tire Rotation',/\b(?:tire rotation|rotate (?:the |my )?tires)\b/g],['Battery',/\b(?:battery replacement|replace (?:the |my )?battery|new battery|battery service)\b/g],['Wheel Alignment',/\b(?:wheel alignment|alignment)\b/g],['Wipers',/\b(?:wiper replacement|replace (?:the |my )?wipers|new wipers|wipers)\b/g],['CHECK ENGINE LAMP IS ON',/\b(?:check engine (?:light|lamp)(?: is on)?)\b/g]];
 for(const[label,re]of rules){if(re.test(text)){if(!menu.includes(label))return [];found.push(label);re.lastIndex=0;text=text.replace(re,' ');}}
 if(found.includes('The Works®'))text=text.replace(/\bpackage\b|\boil service\b/g,' ');
 const remainder=text.replace(/^wait[!,.]\s*|\bi(?:'m| am) not done[.!]?\s*/g,'').replace(/\bi have a few things[,.]?(?: but)?\b/g,'').replace(/\b(?:and|also|plus|just|only|nothing|else|please|i|need|want|a|an|the|to|for|my|service|appointment|would|like)\b/g,'').replace(/[^a-z0-9]/g,'');
 return !remainder&&found.length?found:[];
}

// An appointment intent is not work to submit to the scheduler.
export function hasServiceConcern(value){
 const text=String(value||'').trim().toLowerCase().replace(/[.!?,]/g,'').replace(/\s+/g,' ');
 return !!text&&!/^(?:none|null|undefined|schedule|service|appointment|(?:i (?:want|need|would like) to |i(?:'m| am) calling to )?(?:schedule|book|make|set up)(?: an?| my| the)?(?: service)?(?: appointment| visit)?|(?:an? |my |the )?(?:service )?appointment)$/.test(text);
}

// These are scheduler intake categories, not diagnoses or authorization to
// perform a repair. The complete customer concern is retained in booking notes.
export function closestServiceCategories(concern,menu){
 const text=String(concern||'').toLowerCase();
 const rules=[['The Works®',/\bthe works\b/],['Oil Change',/\boil\b/],['Tire Rotation',/rotat\w*.*tires?|tires?.*rotat/],['Battery',/\bbatter(?:y|ies)\b/],['Wheel Alignment',/\balign\w*/],['Wipers',/\bwipers?\b/],['Brakes',/\bbrak\w*/],['Cooling',/\bcoolant\b|cooling system/],['Filters',/\bfilters?\b/],['Lights',/\b(?:bulbs?|headlights?|taillights?)\b/],['Tire Repair/Replace',/flat tire|tire repair|tire replacement|new tires/]];
 let selected=rules.filter(([label,re])=>menu.includes(label)&&re.test(text)).map(([label])=>label);
 if(selected.includes('The Works®'))selected=selected.filter(label=>!['Oil Change','Tire Rotation'].includes(label));
 return selected;
}

// Match each explicitly named service independently. Unmatched conversational
// words or another concern must not erase the services that do match. The full
// concern is retained separately in the advisor's notes.
export const namedServiceRules=[
  ['The Works®',/\bthe works\b/gi],
  ['Oil Change',/\b(?:oil (?:and filter )?(?:change|service)|change (?:the |my )?oil)\b/gi],
  ['Tire Rotation',/\b(?:(?:tire )?rotation|rotat(?:e|ing) (?:the |my )?tires)\b/gi],
  ['Wipers',/\b(?:windshield )?wiper(?:s|\s*blades?)?\b/gi],
  ['Battery',/\bbattery\b/gi],
  ['Brakes',/\bbrakes?\b/gi],
  ['Wheel Alignment',/\b(?:wheel )?alignment\b/gi],
  ['Cooling',/\b(?:cooling(?: system)?|coolant)\b/gi],
  ['Filters',/\b(?:(?:cabin|air|engine air) filters?|filters)\b/gi],
  ['Lights',/\b(?:headlights?|taillights?|light bulbs?|lights)\b/gi],
  ['Tire Repair/Replace',/\b(?:flat tire|tire repair|tire replacement|new tires|replace (?:the |my )?tires)\b/gi],
  ['CHECK ENGINE LAMP IS ON',/\bcheck engine (?:light|lamp)(?: is on)?\b/gi]
 ];
export function selectNamedServices(concern,menu){
 const text=String(concern||'').replace(/’/g,"'");const selected=[];
 for(const[label,re]of namedServiceRules){
  if(!menu.includes(label))continue;
  re.lastIndex=0;
  let wanted=false;
  for(const match of text.matchAll(re)){
   const prefix=text.slice(0,match.index).split(/[.!?;,]|\b(?:but|and|instead)\b/i).at(-1);
   const suffix=text.slice(match.index+match[0].length).split(/[.!?;,]|\b(?:but|and|instead)\b/i)[0];
   wanted=!/\b(?:no|not|don.t|do not|skip|remove|cancel|without)\b/i.test(prefix)&&!/^\s+(?:(?:is|are) fine|(?:is|are) (?:not needed|okay|ok)\b)/i.test(suffix);
  }
  if(wanted)selected.push(label);
 }
 return selected.includes('The Works®')?selected.filter(x=>!['Oil Change','Tire Rotation'].includes(x)):selected;
}
