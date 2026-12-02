// A deliberately unconnected coordinator. A real adapter and durable journal
// must be verified before it can be used to submit a real appointment.
// The trusted service must assign a stable operationId for one requested visit.
// Never accept a caller/model-supplied replacement while its outcome is unknown.
export async function coordinateBooking({journal,key,fingerprint,operationId,adapter}) {
 const reservation=journal.begin(key,fingerprint,operationId);
 if(reservation.decision==='conflict') return {success:false,status:'idempotency_conflict'};
 if(reservation.decision==='existing') return {success:false,status:'previous_attempt',previous_state:reservation.state};
 let preflight;
 try {preflight=await adapter.prepare();} catch (_) {journal.finish(key,'not_submitted');return {success:false,status:'not_submitted'};}
 if(preflight?.ready!==true) {journal.finish(key,'not_submitted');return {success:false,status:'not_submitted'};}
 // From this point forward any error or ambiguity is treated as an unknown
 // outcome. If the process dies, in_progress remains blocked on restart.
 let result;
 try {result=await adapter.submit();} catch (_) {journal.finish(key,'outcome_unknown');return {success:false,status:'outcome_unknown'};}
 if(result?.confirmed===true && result?.independent_evidence_verified===true && typeof result.evidence==='string' && result.evidence.trim()) {
  journal.finish(key,'confirmed',result.evidence);return {success:true,status:'confirmed',evidence:result.evidence};
 }
 journal.finish(key,'outcome_unknown');return {success:false,status:'outcome_unknown'};
}
