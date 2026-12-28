// Use the same Lynnwood recovery model as the phone agent without copying its OpenAI key.
export function previewVehicleHelper(secret, request=fetch){
 if(!secret)return undefined;
 return async ({call_id,state,utterance})=>{
  const {vehicle_make,vehicle_model,vehicle_year,vehicle_type}=state;
  const response=await request('https://lynwood-rpa-custom.onrender.com/conversation/help',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(4200),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},
   body:JSON.stringify({call_id,state:{vehicle_make,vehicle_model,vehicle_year,vehicle_type},utterance})
  });
  if(!response.ok)return null;
  const {recovery_question,recovery_advice}=await response.json();
  return {recovery_question,recovery_advice};
 };
}
