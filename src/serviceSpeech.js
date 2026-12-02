// Speech only. The original concern and all explicit corrections remain in the
// booking payload and advisor notes. Do not infer repairs from symptoms.
export function serviceSpeech(value){
 const phrases=String(value||'').replace(/\b(?:uh|um|oh|yeah|yep)\b[,.]?/gi,' ')
  .replace(/\b(?:i(?:'ll| will) (?:get|need|want|do)(?: some)?|i (?:need|want|would like)(?: to get)?|can (?:you|i) (?:get|have)|please (?:add|check)|as well|also)\b/gi,' ')
  .replace(/\b(?:and a|and an)\b/gi,'and').replace(/\s+/g,' ').trim()
  .split(/[.!;]+|,|\band\b/).map(x=>x.trim().replace(/^(?:and\s+)?(?:a|an|some)\s+/i,'').trim()).filter(Boolean);
 const unique=[...new Set(phrases)];
 if(unique.length<2)return unique[0]||'the requested service';
 return unique.length===2?unique.join(' and '):unique.slice(0,-1).join(', ')+', and '+unique.at(-1);
}
