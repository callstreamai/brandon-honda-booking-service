import test from 'node:test';import assert from 'node:assert/strict';
import {availabilityDates,emptyAvailabilityPreference} from '../src/availabilityWindow.js';
import {createAvailabilityPrefetch,searchInput} from '../src/availabilityPrefetch.js';
const base={call_id:'first-available-regression',anticipatory_availability:true,completion_fallbacks:true,scheduling_contract_version:1,customer_account_type:'individual',vehicle_year:'2022',vehicle_make:'Ford',vehicle_model:'Bronco',vehicle_type:'Gas',vehicle_mileage:'30000',service_concern:'oil change and AC blowing hot air',transport_option:'wait',earliest_requested:true};
test('first available includes later dates beyond the old five-day search within two weeks',()=>{
 const dates=availabilityDates('2026-12-04',true);assert.equal(dates[0],'2026-12-04');assert.ok(dates.includes('2026-12-11'));assert.ok(dates.includes('2026-12-17'));assert.equal(dates.at(-1),'2026-12-17');assert.equal(dates.length,10);
 assert.equal(availabilityDates('2026-12-25',true).at(-1),'2027-01-07');
 assert.deepEqual(availabilityDates('2026-12-16',false),['2026-12-16']);
});
test('an exhausted earliest search never converts its last checked day into a customer preference',()=>{
 const result=emptyAvailabilityPreference({...base,preferred_date:'none'},true);assert.equal(result.preferred_date,'none');assert.equal(result.availability_search_exhausted,true);assert.equal(searchInput({...base,...result}).earliest_requested,true);
 assert.equal(emptyAvailabilityPreference({preferred_date:'2026-12-16'},false).preferred_date,'2026-12-16');
});
test('the no-openings result is reused for transfer offering, never another identical calendar search',async()=>{
 let reads=0;const p=createAvailabilityPrefetch(async()=>{reads++;return {success:true,status:'no_availability',available_slots:[],searched_dates:availabilityDates('2026-12-04',true),...emptyAvailabilityPreference(base,true)};});
 const a=await p.consume(base),b=await p.consume({...base,...a});
 assert.equal(reads,1);assert.equal(b.availability_search_exhausted,true);assert.equal(b.preferred_date,'none');assert.equal(b.searched_dates.length,10);
});
