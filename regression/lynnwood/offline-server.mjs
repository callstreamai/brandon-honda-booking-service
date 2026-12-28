// Isolated contract test double. No real contacts, appointments, availability or network.
// All selectors are exercised in Chromium. The sparse catalog is a fixture, not dealer data.
import {chromium} from 'playwright-core';
import {menu} from './menu.mjs';
import assert from 'node:assert/strict';
assert.ok(['reynolds-preview','reynolds-live'].includes(process.env.SCHEDULER_PROVIDER));
assert.equal(process.env.LYNNWOOD_REYNOLDS_URL,'https://r7604913.m.reyrey.net/service-portal/?token=fixture');
assert.equal(process.env.BROWSERLESS_API_KEY,'fixture');
const browser=await chromium.launch({channel:'chrome',headless:true});
chromium.connectOverCDP=async()=>{
 const ctx=await browser.newContext({timezoneId:'America/Los_Angeles',locale:'en-US',serviceWorkers:'block'});
 await ctx.route('**/*',async route=>{
  if(route.request().url()!=='https://r7604913.m.reyrey.net/service-portal/?token=fixture')return route.abort();
  return route.fulfill({status:200,contentType:'text/html',body:'<main></main><script>('+screen.toString()+')('+JSON.stringify(menu)+')</script>'});
 });
 return {newPage:()=>ctx.newPage(),close:()=>ctx.close()};
};
function screen(menu){
 const page=document.querySelector('main');
 const render=html=>{page.innerHTML=html};
 const button=label=>'<button>'+label+'</button>';
 const finish=button('Email')+button('Text')+button('Both')+'<input type="checkbox" id="disclaimerCheckbox"><button id="submit" disabled>Add Appointment</button>';
 let channel;
 const other=values=>{
  render('<button aria-haspopup="listbox">Options</button>');
  page.querySelector('button').onclick=e=>{
   e.stopPropagation();render(values.map(x=>'<div role="option">'+x+'</div>').join(''));
  };
 };
 const days=[];
 // Include next Monday when the fixture runs on a Monday.
 for(let i=0;i<=7;i++){
  const d=new Date();d.setDate(d.getDate()+i);
  if(d.getDay()%6)days.push(d);
 }
 const label=d=>d.toLocaleDateString('en-US',{dateStyle:'full'});
 const inputs=names=>names.map(n=>'<input id="'+n+'_input">').join('');
 let saved=false,returning=false,step='lookup',make,year,model,date,time,fields,selected=new Set();
 render(inputs(['phoneEmail'])+button("Let's Go"));
 function vehicle(){
  step='model';
  const models=make==='Lincoln'?['Aviator','Navigator','Navigator L','Corsair']:make==='Mazda'?['626','Protege']:
   ['Explorer','Escape','F-150','Super Duty F-250 SRW','Expedition','Maverick',...(year>=2021?['Bronco','Mustang Mach-E']:[]),...(year<=2018?['Focus']:[])];
  render('<h2>Select Model</h2>'+models.map(button).join(''));
 }
 // Reynolds shows one month at a time, with a single next arrow initially.
 const month=d=>d.toLocaleDateString('en-US',{month:'long',year:'numeric'});
 const months=[...new Set([month(new Date()),...days.map(month)])];
 let shown=0;
 function calendar(){
  step='calendar';
  render('<div class="DaySelectionHeader-module_switchHeader"><span class="DaySelectionHeader-module_headerText">'+months[shown]+'</span>'+
   (shown?button('Previous'): '')+(shown<months.length-1?button('Next'):'')+'</div>'+
   days.filter(d=>month(d)===months[shown]).map(d=>'<button class="Day-module_day">'+d.getDate()+'</button>').join(''));
 }
 page.onclick=e=>{
  const value=e.target.innerText.trim();
  switch(step){
   case 'lookup':
    returning=page.querySelector('input').value==='2065550148';
    saved=page.querySelector('input').value==='2065550146';
    step='new';
    if(returning){render('<h2>Which vehicle are you servicing?</h2>'+button('Add New Vehicle'));break;}
    if(saved){
     render('<h2>Which vehicle are you servicing?</h2><section><h4>Lincoln Corsair</h4>2022</section><section><h4>Lincoln Truck Corsair</h4>2022</section>'+button('Add New Vehicle'));
     break;
    }
    render("<p>Manage your appointment</p><p>We couldn't find you using that phone</p>"+button("I'm New Here"));break;
   case 'new':
    if(saved){
     if(value!=='Lincoln Corsair')throw Error('Expected first saved card');
     make='Lincoln';model='Corsair';year='2022';step='mileage';
     render(make+' '+model+' '+year+inputs(['mileageText'])+'<input type="checkbox" id="estMilCheckbox">'+button('Proceed'));break;
    }
    if(returning&&value!=='Add New Vehicle')throw Error('Wrong profile choice');
    step='make';render(button('Ford')+button('Other'));break;
   case 'make':
    if(value==='Other')return other(['Lincoln','Mazda']);
    make=value;step='year';render('<div hidden>2022</div>'+['2026','2025','2024','2023','2022','2021','Other'].map(button).join(''));break;
   case 'year':
    if(value==='Other')return other(['2020','2019','2018','2016','2000']);
    year=value;vehicle();break;
   case 'model':
    model=value;step='mileage';render(make+' '+model+' '+year+inputs(['mileageText'])+'<input type="checkbox" id="estMilCheckbox">'+button('Proceed'));break;
   case 'mileage':
    if(value!=='Proceed')return;
    if(saved&&(!page.querySelector('#estMilCheckbox').checked||page.querySelector('#mileageText_input').value))throw Error('Incorrect mileage');
    step='services';render(menu.map(s=>'<label><h4 id="h4Card">'+s+'</h4><input type="checkbox" id="ItemCheckbox"></label>').join('')+button('Proceed'));break;
   case 'services':
    if(value!=='Proceed')return;
    selected=Array.from(page.querySelectorAll('input:checked'),box=>box.previousElementSibling.textContent);
    if(!selected.length)throw Error('No service selected');
    calendar();break;
   case 'calendar':
    if(value==='Next'||value==='Previous'){shown+=value==='Next'?1:-1;return calendar();}
    date=label(days.find(d=>month(d)===months[shown]&&String(d.getDate())===value));step='time';
    render(button(date)+'<div class="CalendarSelectAppt_labelArea"><div>Drop Off</div></div><div class="CalendarSelectAppt_timesList">'+['08:00am','10:00am','01:00pm','03:30pm'].map(button).join('')+'</div>'+button('Proceed'));break;
   case 'time':
    if(value===date)return calendar();
    if(value!=='Proceed'){time=value;return;}
    if(saved){
     step='review';render('<h2>Review your appointment</h2>'+make+' '+model+' '+year+' '+date+' '+time+' '+selected.join(' ')+'<textarea name="comment"></textarea>' + finish);break;
    }
    step='contact';render('<h2>Almost There</h2>'+inputs(['firstName','lastName','phoneNumber','email'])+button('Proceed'));break;
   case 'contact':
    if(value==='Try Again'){page.querySelector('#conflict').remove();return;}
    if(value!=='Proceed')return;
    if(returning&&page.querySelector('#email_input').value==='sample@example.com'){
     page.insertAdjacentHTML('beforeend','<div id="conflict"><h4 hidden>Email Used</h4><h4>Email Used</h4>'+button('Try Again')+'</div>');
     return;
    }
    fields=Array.from(page.querySelectorAll('input'),i=>i.value);
    if(!fields.every(Boolean)||!time)throw Error('Missing contact or time');
    step='review';render('<h2>Review your appointment</h2>'+make+' '+model+' '+year+' '+date.replace(/ (\d), /,' 0$1, ')+' '+time+' '+selected.join(' ')+inputs(['firstName','lastName','phoneNumber','emailAddress']) + finish);
    Array.from(page.querySelectorAll('input')).forEach((el,index)=>el.value=fields[index]);break;
   case 'review':
    if(['Email','Both','Text'].includes(value)){
     channel=value;
     if(value!=='Email'){
      page.insertAdjacentHTML('beforeend','<div role="dialog"><h2>Text Message Opt In</h2><p>Express written consent to Pierre Ford of Lynnwood for messages about your vehicle and your service visit</p>'+button('No')+button('Yes')+'</div>');
     }
    }
    if(value==='Yes')page.querySelector('[role=dialog]').remove();
    if(value==='No')channel=null;
    if(value==='Add Appointment'){
     if(page.querySelector('[role=dialog]')||!channel||!page.querySelector('#disclaimerCheckbox').checked)throw Error('Missing confirmation');
     step='complete';render('<h2>Congratulations!</h2><div>Your appointment was scheduled.</div>');break;
    }
    page.querySelector('#submit').disabled=!channel||!page.querySelector('#disclaimerCheckbox').checked;
    break;
   default:throw Error('Unexpected activity after review');
  }
 };
}
// Exercise the complete summary path for the hesitant-decline replay only.
process.env.OPENAI_API_KEY='fixture';
process.env.OPENAI_MODEL='fixture';
globalThis.fetch=async(url,options)=>{
 if(url!=='https://api.openai.com/v1/responses')throw Error('Outside network disabled');
 const input=JSON.parse(options.body).input;
 if(!input.includes('pulling to one side'))return {ok:false};
 return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({summary:'vehicle pulling to one side'})}]}]});
};
await import('../../src/server.js');
