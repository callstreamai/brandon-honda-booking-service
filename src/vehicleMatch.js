import {recover} from './recovery.js';
import {equivalentModel} from './schedulerChoices.js';

const key=x=>String(x||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const unique=xs=>xs.length===1?xs[0]:null;
const makes={vw:'volkswagen',chevy:'chevrolet',mercedes:'mercedesbenz',benz:'mercedesbenz'};
const fields=['vehicle_make','vehicle_year','vehicle_model','vehicle_type'];
export const vehicleKey=i=>JSON.stringify(fields.map(f=>key(i[f])));
export function menuMatch(field,i,choices){
 const wanted=key(i[field]);
 if(!wanted)return null;
 const same=choices.filter(c=>key(c)===wanted);
 if(same.length)return unique(same);
 if(field==='vehicle_make')return unique(choices.filter(c=>key(c)===makes[wanted]));
 if(field!=='vehicle_model')return null;
 const make=key(i.vehicle_make);
 const model=make&&wanted.startsWith(make)?wanted.slice(make.length):wanted;
 const exact=equivalentModel(i.vehicle_model,choices)||unique(choices.filter(c=>key(c)===model));
 if(exact)return exact;
 // Only strip explicit equipment designations. Sport, Max, Connect, etc. can be distinct models.
 const base=model.replace(/^(f(?:250|350|450|550|600))superduty$/,'$1').replace(/^superduty(f(?:250|350|450|550|600))$/,'$1')
  .replace(/^(?:mustang)?mache$/,'mustangmache');
 return unique(choices.filter(c=>key(c)===base));
}

const label={vehicle_make:'make',vehicle_model:'model',vehicle_year:'model year',vehicle_type:'fuel type'};
const safe=x=>String(x||'').replace(/[^a-zA-Z0-9 .-]/g,' ').slice(0,60);
const yes=/^(?:yes|yep|yeah|correct|right|that's right|that is correct|it is|uh huh)\b/i;
const no=/\b(no|nope|wrong|instead|actually|not)\b/i;
function mentioned(text,options){
 const words=' '+text.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' ';
 const hits=options.filter(x=>words.includes(' '+x.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' '));
 return unique(hits.filter(x=>!hits.some(y=>x!==y&&key(y).includes(key(x)))));
}
// The helper can propose a question, never commit a selection. Exclude caller/contact data.
export async function clarifyVehicle(field,i,options,helper=recover){
 const choices=options.map(x=>x.trim()).filter(x=>x&&!/^(select|choose|loading|make$|model$|year$|vehicle type$)/i.test(x));
 const state=Object.fromEntries(fields.map(f=>[f,safe(i[f])]));
 const issue={field,state,choices,question:'What is the '+label[field]+' of your vehicle?'};
 const utterance='Vehicle recognition failed for '+label[field]+'. Caller vehicle sounds: '+state.vehicle_make+' '+state.vehicle_model+', '+state.vehicle_type+'. What make and model might the caller mean? Available '+label[field]+' choices: '+choices.join(', ').slice(0,1400)+'. Consider speech recognition errors. If confident, name one likely make and model in the question. Never guess a year or substitute a different vehicle.';
 let timer;
 try{
  const answer=await Promise.race([helper({call_id:'vehicle-'+i.call_id,state,utterance}),new Promise(resolve=>{timer=setTimeout(resolve,4500);})]).catch(()=>null);
  const text=answer?.recovery_question||answer?.recovery_advice||'';
  // A repeated phonetic Mach-E transcription with explicit electric fuel can
  // suggest a question even when the helper times out. Never auto-select it.
  const soundsLikeMachE=field==='vehicle_make'&&state.vehicle_type==='Electric'&&/^(?:mackie|machi|mache|macke|macky)$/.test(key(state.vehicle_make))&&/^(?:magi|mackie|machi|mache|macke|macky)$/.test(key(state.vehicle_model));
  const candidate=mentioned(text,choices)||mentioned(answer?.recovery_advice||'',choices)||(soundsLikeMachE&&choices.find(c=>c==='FORD'));
  if(candidate&&field!=='vehicle_year'){
   issue.candidate=candidate;
   const model=field==='vehicle_make'&&candidate==='FORD'&&(soundsLikeMachE||/\bmach[ -]?e\b/i.test(text+' '+answer?.recovery_advice))?'Mustang Mach-E':'';
   if(model)issue.model=model;
   issue.question=field==='vehicle_make'?
    (model?'Did you mean a Ford Mustang Mach-E? What model year is it?':'Did you mean '+candidate+'? What year and model is it?'):
    'Did you mean '+candidate+' for the '+label[field]+'?';
  }
 }catch{/* A missing suggestion still permits a caller correction. */}
 finally{clearTimeout(timer);}
 return issue;
}

export function correctedVehicle(issue,i){
 const reply=String(i.last_user_message||'').trim();
 const {field,state,candidate,choices,model}=issue;
 const patch={};
 const explicit=mentioned(reply,choices);
 const accepted=candidate&&!no.test(reply)&&(yes.test(reply)||explicit===candidate||model&&/\bmach[ -]?e\b/i.test(reply));
 const extracted=key(i[field])!==key(state[field])?menuMatch(field,i,choices):null;
 const value=extracted||(!no.test(reply)&&explicit)||(accepted?candidate:null);
 if(value)patch[field]=value;
 const year=reply.match(/\b(?:19|20)\d{2}\b/)?.[0];
 if(year)patch.vehicle_year=year;
 if(field==='vehicle_make'&&accepted&&model&&(!i.vehicle_model||key(i.vehicle_model)===key(state.vehicle_model)||/^(?:mustang)?mache$/i.test(key(i.vehicle_model)))){
  patch.vehicle_model=model;
  if(!year&&key(i.vehicle_year)===key(state.vehicle_year))patch.vehicle_year=null;
 }
 return patch;
}
