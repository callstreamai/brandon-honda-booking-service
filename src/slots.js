export function parseTimeLabel(value){
  const text=String(value||'').trim();
  const m=text.match(/^(\d{1,2}):([0-5]\d)\s*([ap])\.?m\.?$/i);
  if(!m||Number(m[1])<1||Number(m[1])>12)return null;
  return {text,minutes:(Number(m[1])%12)*60+Number(m[2])+(m[3].toLowerCase()==='p'?720:0)};
}

const numbers=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
function words(n){return n<20?numbers[n]:['','','twenty','thirty','forty','fifty'][Math.floor(n/10)]+(n%10?' '+numbers[n%10]:'');}
// Keep canonical times for the scheduler; only speech uses these plain words.
export function timeSpeech(value){
 const text=String(value||'').trim().replace(/^(\d{1,2})\s*([ap]\.?m\.?)$/i,'$1:00 $2');
 const time=parseTimeLabel(text);if(!time)return String(value||'');
 const hour=Math.floor(time.minutes/60),minute=time.minutes%60;
 if(!minute&&hour===12)return 'noon';if(!minute&&hour===0)return 'midnight';
 return words(hour%12||12)+(minute?' '+(minute<10?'oh ':'')+words(minute):'')+(hour<12?' in the morning':hour<17?' in the afternoon':' in the evening');
}
