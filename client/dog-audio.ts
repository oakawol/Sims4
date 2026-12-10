/**
 * Asli kutte ki woof-woof, bina sample file ke synthesized.
 * Purani awaaz square-wave beep thi (420Hz) — video game jaisi lagti thi.
 * Asli bhonkna: gala (glottis) ki garaj ~120-180Hz + munh ke formant
 * (500/1100Hz) + saans ka noise, tez attack aur chhota decay (~0.18s).
 * Jhund ke 2-3 kutte ek ke baad ek, alag pitch par bhonkte hain.
 */
export interface BarkVoice { delay:number; pitch:number; gain:number }
export function dogBarkVoices(dogs=3,seed=1):BarkVoice[]{
  const count=Math.max(1,Math.min(3,Math.round(dogs)||1));
  let state=(seed>>>0)||1;
  const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  const voices:BarkVoice[]=[];
  for(let i=0;i<count;i++){
    // Har kutta do baar bhonkta hai: woof-woof, jhund me thoda aage-peeche.
    const base=i*.13+rand()*.07,pitch=.85+rand()*.4;
    voices.push({delay:base,pitch,gain:1-i*.18});
    voices.push({delay:base+.24+rand()*.05,pitch:pitch*(.96+rand()*.08),gain:.82-i*.15});
  }
  return voices.sort((a,b)=>a.delay-b.delay);
}

let noiseBuffer:AudioBuffer|undefined;
function breathNoise(context:AudioContext):AudioBuffer{
  if(noiseBuffer&&noiseBuffer.sampleRate===context.sampleRate)return noiseBuffer;
  const length=Math.floor(context.sampleRate*.3),buffer=context.createBuffer(1,length,context.sampleRate);
  const data=buffer.getChannelData(0);
  for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/length,1.6);
  return noiseBuffer=buffer;
}

/** Ek woof: sawtooth gala do formant bandpass se, upar saans ka noise. */
function woof(context:AudioContext,destination:AudioNode,at:number,voice:BarkVoice,volume:number,pan:number){
  const out=context.createGain(),panner=context.createStereoPanner();
  out.gain.value=volume*voice.gain;panner.pan.value=Math.max(-1,Math.min(1,pan));
  out.connect(panner);panner.connect(destination);
  const dur=.19;
  const envelope=context.createGain();
  envelope.gain.setValueAtTime(0,at);
  envelope.gain.linearRampToValueAtTime(1,at+.012);            // tez attack
  envelope.gain.setValueAtTime(.85,at+.06);
  envelope.gain.exponentialRampToValueAtTime(.001,at+dur);     // chhota decay
  envelope.connect(out);
  // Gala: pitch upar se neeche girta hai, jaise asli bhonkne me hota hai.
  const throat=context.createOscillator();throat.type='sawtooth';
  throat.frequency.setValueAtTime(165*voice.pitch,at);
  throat.frequency.exponentialRampToValueAtTime(105*voice.pitch,at+dur);
  for(const [freq,q,gain] of [[520,2.2,1],[1150,3,.55],[2400,4,.22]] as const){
    const formant=context.createBiquadFilter();formant.type='bandpass';
    formant.frequency.setValueAtTime(freq*voice.pitch,at);
    formant.frequency.exponentialRampToValueAtTime(freq*voice.pitch*.78,at+dur);
    formant.Q.value=q;
    const formantGain=context.createGain();formantGain.gain.value=gain;
    throat.connect(formant);formant.connect(formantGain);formantGain.connect(envelope);
  }
  throat.start(at);throat.stop(at+dur+.03);
  // Saans/ghurahat ka noise upar se — beep ko asli awaaz banata hai.
  const breath=context.createBufferSource();breath.buffer=breathNoise(context);
  const breathFilter=context.createBiquadFilter();breathFilter.type='bandpass';
  breathFilter.frequency.setValueAtTime(950*voice.pitch,at);
  breathFilter.frequency.exponentialRampToValueAtTime(480*voice.pitch,at+dur);
  breathFilter.Q.value=1.1;
  const breathGain=context.createGain();breathGain.gain.value=.5;
  breath.connect(breathFilter);breathFilter.connect(breathGain);breathGain.connect(envelope);
  breath.start(at);breath.stop(at+dur+.03);
  window.setTimeout(()=>{out.disconnect();panner.disconnect();envelope.disconnect();},(at-context.currentTime+dur+.2)*1000);
}

export function playDogBark(context:AudioContext,destination:AudioNode,volume:number,pan:number,dogs=3,seed=1):void{
  if(volume<=0)return;
  const t0=context.currentTime;
  for(const voice of dogBarkVoices(dogs,seed))woof(context,destination,t0+voice.delay,voice,Math.min(.85,volume),pan);
}
