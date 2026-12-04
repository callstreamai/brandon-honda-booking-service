import {isServiceDate} from './policy.js';
// One bounded first-available search. Explicit dates remain single-day requests.
export function availabilityDates(start,earliest){
 const dates=[];const first=new Date(start+'T12:00:00Z');
 for(let day=0;day<(earliest?30:1);day++){
  const date=new Date(first.getTime()+day*86400000).toISOString().slice(0,10);
  if(!earliest||isServiceDate(date))dates.push(date);
 }
 return dates;
}
export function emptyAvailabilityPreference(input,earliest){
 return {preferred_date:earliest?'none':input.preferred_date,preferred_time:'none',earliest_requested:earliest,availability_search_exhausted:earliest};
}
