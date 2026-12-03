// Interpret explicit synonyms only. Ambiguous/negated replies remain unresolved.
export const canonicalChoices={vehicle_type:['Gas','Hybrid','Diesel','Electric'],customer_account_type:['individual','business'],transport_option:['dropoff','wait','pickup'],confirmation_method:['Text','Email','Both','None','Phone']};
const aliases={
 vehicle_type:{gas:'Gas',gasoline:'Gas',petrol:'Gas','gasoline only':'Gas','gas only':'Gas',hybrid:'Hybrid','plug in hybrid':'Hybrid',phev:'Hybrid',diesel:'Diesel',electric:'Electric','fully electric':'Electric','all electric':'Electric',bev:'Electric'},
 customer_account_type:{individual:'individual',personal:'individual',private:'individual','my own':'individual',business:'business',fleet:'business','business/fleet':'business',commercial:'business'},
 transport_option:{dropoff:'dropoff','drop off':'dropoff','leave it with you':'dropoff','drop the vehicle off':'dropoff',wait:'wait',waiting:'wait',waiter:'wait','wait there':'wait','stay there':'wait',pickup:'pickup','pick up':'pickup','pickup and delivery':'pickup','pick up and delivery':'pickup',valet:'pickup'},
 confirmation_method:{text:'Text',sms:'Text',email:'Email',both:'Both','text and email':'Both',none:'None',neither:'None',phone:'Phone'}
};
export function canonicalValue(field,value){let key=String(value??'').trim().toLowerCase().replace(/[-_]/g,' ').replace(/[.!]$/,'').replace(/\s+/g,' ');if(field==='vehicle_type')key=key.replace(/^(?:it(?:'s| is)|my vehicle is|it uses|it takes)\s+/,'');return aliases[field]?.[key]??null;}
export function normalizeResponseState(state){const out={...state};for(const field of Object.keys(aliases)){const value=canonicalValue(field,state?.[field]);if(value)out[field]=value;}return out;}

// A clear current transportation choice overrides a stale extraction. Match
// complete affirmative replies only; service interruptions and negations aren't choices.
export function explicitTransportReply(value){
 const s=String(value||'').trim().toLowerCase().replace(/’/g,"'").replace(/[.!?]+$/,'').replace(/^(?:(?:yes|no|actually)[, ]+)+/,'').replace(/\s+/g,' ').replace(/ (?:instead|after all)$/,'');
 if(/^(?:i(?:'ll| will| want to| would like to|'d like to| prefer to)|let me) (?:wait|stay)(?: (?:there|here|at (?:the )?dealership|with (?:the |my )?(?:car|vehicle)))?$/.test(s))return 'wait';
 if(/^i(?:'ll| will| can| want to| would like to|'d like to| prefer to) drop (?:(?:it|the (?:car|vehicle)) off|off(?: (?:the |my )?(?:car|vehicle))?)$/.test(s))return 'dropoff';
 if(/^i (?:need|want|would like|prefer) (?:a )?(?:pick[ -]?up(?: and delivery)?|valet)$/.test(s))return 'pickup';
 return null;
}

// Opt-in scheduling policy approved by the client: an explicitly unknown fuel
// answer uses Gas. Missing answers and explicit corrections remain distinct.
export function completionDefaults(state){
 const out=normalizeResponseState(state);
 if(![true,'true'].includes(out.completion_fallbacks))return out;
 const reply=String(out.last_user_message||'').trim();
 const transport=explicitTransportReply(reply);
 if(transport)out.transport_option=transport;
 if(['vehicle_type','fuel_gas_confirmation'].includes(out.intake_field)&&reply&&!reply.includes('{{')){
  const fuel=canonicalValue('vehicle_type',reply);
  if(fuel)out.vehicle_type=fuel;
  else if(out.intake_field==='fuel_gas_confirmation'&&/^(yes|yeah|yep|correct|right|that's right)[.!]?$/i.test(reply))out.vehicle_type='Gas';
  else if(/^(?:i (?:really )?(?:do not|don't|dont) know|not sure|i(?:'m| am) not sure|no idea)[.!]?$/i.test(reply))out.vehicle_type='unknown';
 }
 if(/^wait[!,.]|\b(?:i(?:'m| am) not done|hold on)\b/i.test(reply)&&!/(?:i(?:'ll| will| am going to)|want to) wait\b|wait (?:there|with|at)/i.test(reply))out.transport_option=null;
 const unknown=/^(unknown|not sure|unsure|i (?:do not|don't|dont) know|don't know|dont know)$/i.test(String(out.vehicle_type||'').trim());
 if(unknown){out.vehicle_type='Gas';out.fuel_defaulted=true;}
 else if(out.vehicle_type&&out.vehicle_type!=='Gas')out.fuel_defaulted=false;
 const digits=v=>String(v||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
 if(Number(out.contact_contract_version)>=3){
  // An incomplete alternate number is caller input, not missing ANI. Retain
  // its digits so the next turn can finish it instead of restoring caller ID.
  const phone=digits(out.caller_phone);
  if(phone){
   out.caller_phone=phone;
   if(phone.length!==10)out.caller_phone_confirmed=false;
   else if(out.intake_field==='caller_phone'&&!reply.includes('BEGIN AUTO-GENERATED-CONTENT')&&digits(reply)&&phone.endsWith(digits(reply)))out.caller_phone_confirmed=true;
  }
  else if(/^\d{10}$/.test(digits(out.caller_id)))out.caller_phone=digits(out.caller_id);
 }else if(!/^\d{10}$/.test(digits(out.caller_phone))&&/^\d{10}$/.test(digits(out.caller_id)))out.caller_phone=digits(out.caller_id);
 return out;
}
