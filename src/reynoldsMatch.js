import {clarifyVehicle} from './vehicleMatch.js';
const key=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const unique=a=>a.length===1?a[0]:null;
const machSound=/^(?:mackie|machi|mache|macke|macky|magi|mustangmache)$/;
export const machSpeech=i=>i.vehicle_type==='Electric'&&machSound.test(key(i.vehicle_model))&&
 (machSound.test(key(i.vehicle_make))||key(i.vehicle_make)==='ford');

// Small spelling differences are only actionable with a single independent
// helper match. Preserve numeric designations and distinct model variants.
function near(a,b){
 if(a.length<4||b.length<4||Math.abs(a.length-b.length)>1||a.replace(/\D/g,'')!==b.replace(/\D/g,''))return false;
 if(a.length>b.length)return near(b,a);
 let k=0;while(k<a.length&&a[k]===b[k])k++;
 return a.slice(k+(a.length===b.length?1:0))===b.slice(k+1);
}
export async function closestVehicle(field,i,options,helper){
 const choices=[...new Set(options.map(c=>c.trim()).filter(Boolean))];
 const issue=await clarifyVehicle(field,i,choices,helper);
 const from=key(i[field]);
 if(machSpeech(i)){
  if(field==='vehicle_make'){
   const ford=unique(choices.filter(c=>key(c)==='ford'));
   if(ford){
    Object.assign(issue,{candidate:ford,model:'Mustang Mach-E',question:'That sounds like a Ford Mustang Mach-E. What model year is it?'});
    if(Number(i.vehicle_year)>=2021)return {value:ford,model:issue.model,issue};
   }
  }else if(field==='vehicle_model'){
   const value=unique(choices.filter(c=>key(c)==='mustangmache'));
   if(value)return {value,issue};
  }
 }
 if(field==='vehicle_model'&&key(i.vehicle_make)==='ford'&&/^s[23456]50$/.test(from)){
  const number=from.slice(1);
  const matches=choices.filter(c=>key(c).replace('superduty','').replace(/(?:srw|drw)$/,'')==='f'+number);
  const value=unique(matches);
  if(value&&(!issue.candidate||issue.candidate===value))return {value,issue};
  if(matches.length>1)return {issue};
 }
 const similar=unique(choices.filter(c=>near(from,key(c))));
 return {value:similar&&similar===issue.candidate?similar:null,issue};
}
