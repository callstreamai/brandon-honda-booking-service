import test from 'node:test';
import assert from 'node:assert/strict';
import {AvailabilityCache,optionsAcrossDays} from '../src/availabilityCache.js';
const slots=[...Array.from({length:8},(_,i)=>({date:'2026-12-04',time:`${i}:00 AM`})),{date:'2026-12-05',time:'8:00 AM'},{date:'2026-12-07',time:'9:00 AM'}];
const request={vehicle_year:'2025',vehicle_make:'Subaru',vehicle_model:'Outback',vehicle_mileage:'10000',services:['Oil and Filter Change'],transport:'Wait at Dealership',from_date:'2026-12-04'};
test('options include multiple actual dates with correct weekdays',()=>{const out=optionsAcrossDays(slots);assert.deepEqual([...new Set(out.map(s=>s.date))],['2026-12-04','2026-12-05','2026-12-07']);assert.equal(out.find(s=>s.date==='2026-12-07').weekday,'Monday');assert.ok(out.length<=12)});
test('cache only serves matching requests within covered dates and freshness',()=>{const cache=new AvailabilityCache(1000);cache.put(request,{success:true,coverage_start:'2026-12-04',coverage_end:'2026-12-07',slots},100);assert.equal(cache.get({...request,from_date:'2026-12-05'},200).slots[0].date,'2026-12-05');assert.equal(cache.get({...request,from_date:'2026-12-08'},200),null);assert.equal(cache.get({...request,transport:'Drop Off Vehicle'},200),null);assert.equal(cache.get(request,1200),null)});
