import type { Actor, Point, Vehicle, WorldState } from '../shared/types';
import { alcoholLevel, venueOpen } from '../shared/nightlife';
import { onShift, propDistance } from '../shared/work';
import { building } from '../shared/world';
import { nightSoundVolume } from '../shared/night-events';
import { gunshotVolume } from '../shared/gunfire';
import { createClubLoop } from './club-audio';
import { engineAttenuation, engineProfile, engineState } from './engine-audio';
import { playDogBark } from './dog-audio';
import { aartiAudioPlan, aartiTrackUrl, type AartiTrack, type PrayerWindow } from '../shared/prayer';

export interface AudioSettings { music:number; effects:number; mute:boolean }
const defaults:AudioSettings={music:25,effects:60,mute:false};
const bound=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n));
export function readAudioSettings():AudioSettings {
  try{const saved=JSON.parse(localStorage.getItem('indore-audio')||'{}');return {music:typeof saved.music==='number'&&Number.isFinite(saved.music)?bound(saved.music):defaults.music,effects:typeof saved.effects==='number'&&Number.isFinite(saved.effects)?bound(saved.effects):defaults.effects,mute:typeof saved.mute==='boolean'?saved.mute:false};}catch{return {...defaults};}
}
const files={music:'music.ogg',carIdle:'car-idle.ogg',carDrive:'car-drive.ogg',scooterIdle:'scooter-idle.ogg',scooterDrive:'scooter-drive.ogg',horn:'horn.ogg',siren:'siren.ogg',carSport:'car-sport.ogg',engineStart:'engine-start.ogg',engineStop:'engine-stop.ogg',doorOpen:'door-open.ogg',doorClose:'door-close.ogg',brake:'brake.ogg',accelerate:'accelerate.ogg'};
type Sound=keyof typeof files;
type Voice={source:AudioBufferSourceNode;gain:GainNode;pan:StereoPannerNode;filter:BiquadFilterNode;mode:Sound};
type Motion=Point&{zone:string;at:number;movedAt:number;speed:number;accel:number};
type EngineVoice=Voice&{osc:OscillatorNode;sub:OscillatorNode;synthGain:GainNode;synthFilter:BiquadFilterNode};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const identity=(id:string)=>Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);

/** Sample-based town audio, independent of Phaser's disabled global audio manager. */
export class GameAudio {
  private settings=readAudioSettings();
  private context?:AudioContext;
  private musicGain?:GainNode;
  private effectsGain?:GainNode;
  private compressor?:DynamicsCompressorNode;
  private music?:AudioBufferSourceNode;
  private musicMix?:GainNode;
  private musicMode:'town'|'club'='town';
  private clubMusic=false;
  private clubBuffer?:AudioBuffer;
  private buffers:Partial<Record<Sound,AudioBuffer>>={};
  private engines=new Map<string,EngineVoice>();
  private oneShots=new Set<Voice>();
  private localVehicle?:string;
  private localVehicleInitialized=false;
  private localWasMoving=false;
  private localSpeed=0;
  private nextAccelerationAt=0;
  private siren?:Voice;
  private sirenId='';
  private motion=new Map<string,Motion>();
  private loading?:Promise<void>;
  private abort=new AbortController();
  private enabledByGesture=false;
  private unlocked=false;
  private activeWanted=false;
  private lastState?:WorldState;
  private snapshotAt=0;
  private nextHornAt=0;
  private heardNightSounds=new Set<string>();
  private heardShots=new Set<string>();
  private shotsPrimed=false;
  private noiseBuffer?:AudioBuffer;
  private activeShots=0;
  private nextRepairSoundAt=0;
  private aartiOn=false; private aartiGain?:GainNode; private aartiNextAt=0; private aartiStep=0;
  private aartiWindow:PrayerWindow['id']|null=null; private aartiTrack:AartiTrack|null=null;
  private aartiSource?:AudioBufferSourceNode; private aartiBuffers:Partial<Record<AartiTrack,AudioBuffer>>={};
  private aartiTrackState:Partial<Record<AartiTrack,'loading'|'ready'|'missing'>>={};
  private nightSoundsPrimed=false;
  private destroyed=false;
  private settingsListener=(event:Event)=>{
    const detail=(event as CustomEvent<Partial<AudioSettings>>).detail||{};
    this.settings={music:typeof detail.music==='number'&&Number.isFinite(detail.music)?bound(detail.music):this.settings.music,effects:typeof detail.effects==='number'&&Number.isFinite(detail.effects)?bound(detail.effects):this.settings.effects,mute:typeof detail.mute==='boolean'?detail.mute:this.settings.mute};
    try{localStorage.setItem('indore-audio',JSON.stringify(this.settings));}catch{}
    this.applyVolumes();this.synchronize();
  };
  private visibilityListener=()=>{if(document.hidden)this.silenceVehicles();this.synchronize();};
  private gestureListener=()=>{if(this.enabledByGesture)this.unlock();};
  private hornListener=(event:KeyboardEvent)=>{
    if(event.repeat||event.key.toLowerCase()!=='h'||!this.localVehicle||!this.unlocked||this.settings.mute||this.settings.effects<=0)return;
    const target=event.target as HTMLElement|null;
    if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.isContentEditable))return;
    const kind=this.lastState?.vehicles.find(v=>v.id===this.localVehicle)?.kind||'';
    const voice=this.oneShot('horn',.16,/scooter|bike|motorcycle/.test(kind)?1.4:/muscle|supercar|sports/.test(kind) ? 0.82 : 1);
    if(voice&&this.context){try{voice.source.stop(this.context.currentTime+.7);}catch{}}
  };
  constructor(){
    if(typeof window==='undefined')return;
    window.addEventListener('audio-settings',this.settingsListener);
    document.addEventListener('visibilitychange',this.visibilityListener);
    window.addEventListener('pointerdown',this.gestureListener,{passive:true});
    window.addEventListener('keydown',this.gestureListener);window.addEventListener('keydown',this.hornListener);
  }
  /** Call inside the initial new/join/resume event, before any network await. */
  unlock():void {
    if(this.destroyed||typeof window==='undefined')return;
    this.enabledByGesture=true;
    if(!this.context){
      const Audio=window.AudioContext||(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!Audio)return;
      try{
        const context=this.context=new Audio();
        this.musicGain=context.createGain();this.effectsGain=context.createGain();this.compressor=context.createDynamicsCompressor();
        this.compressor.threshold.value=-14;this.compressor.knee.value=20;this.compressor.ratio.value=4;
        this.musicGain.connect(this.compressor);this.effectsGain.connect(this.compressor);this.compressor.connect(context.destination);
        this.applyVolumes();
        this.loading=Promise.allSettled((Object.keys(files) as Sound[]).map(async key=>{
          const response=await fetch(`/assets/audio/${files[key]}`,{signal:this.abort.signal});
          if(!response.ok)return;
          const buffer=await context.decodeAudioData(await response.arrayBuffer());
          if(!this.destroyed)this.buffers[key]=buffer;
        })).then(()=>{if(!this.destroyed)this.synchronize();});
      }catch{return;}
    }
    void this.context.resume().then(()=>{this.unlocked=true;this.synchronize();}).catch(()=>{});
  }
  private applyVolumes(){
    if(!this.context)return;
    const now=this.context.currentTime;
    this.musicGain?.gain.setTargetAtTime(this.settings.mute?0:this.settings.music/100*.35,now,.08);
    this.effectsGain?.gain.setTargetAtTime(this.settings.mute?0:this.settings.effects/100*.65,now,.08);
  }
  private synchronize(){
    const context=this.context;if(!context||this.destroyed)return;
    const active=this.unlocked&&this.activeWanted&&!document.hidden&&!this.settings.mute&&(this.settings.music>0||this.settings.effects>0);
    if(!active){if(context.state==='running')void context.suspend().catch(()=>{});return;}
    if(context.state==='suspended')void context.resume().catch(()=>{});
    const mode=this.clubMusic?'club':'town';
    if(this.music&&this.musicMode!==mode){
      this.musicMix?.gain.setTargetAtTime(0,context.currentTime,.08);
      try{this.music.stop(context.currentTime+.4);}catch{}
      this.music=undefined;this.musicMix=undefined;
    }
    const buffer=this.clubMusic?(this.clubBuffer??=createClubLoop(context)):this.buffers.music;
    if(!this.music&&buffer&&this.musicGain){
      const music=context.createBufferSource(),mix=context.createGain();
      music.buffer=buffer;music.loop=true;music.loopEnd=buffer.duration;
      mix.gain.value=0;mix.gain.setTargetAtTime(this.aartiOn?0:1,context.currentTime,.1); // aarti ke time background music pause
      music.connect(mix);mix.connect(this.musicGain);music.onended=()=>{music.disconnect();mix.disconnect();};
      music.start();this.music=music;this.musicMix=mix;this.musicMode=mode;
    }
  }
  private makeVoice(mode:Sound,rate=1,loop=true):Voice|undefined {
    const context=this.context,buffer=this.buffers[mode];if(!context||!buffer||!this.effectsGain)return;
    const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner(),filter=context.createBiquadFilter();
    source.buffer=buffer;source.loop=loop;source.playbackRate.value=rate;gain.gain.value=0;filter.type='lowpass';filter.frequency.value=mode==='siren'?4500:2800;
    source.connect(filter);filter.connect(gain);gain.connect(pan);pan.connect(this.effectsGain);
    source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();pan.disconnect();};
    source.start();return {source,gain,pan,filter,mode};
  }
  private oneShot(mode:Sound,volume:number,rate=1,pan=0):Voice|undefined {
    const voice=this.makeVoice(mode,rate,false);if(!voice)return;
    voice.gain.gain.value=volume;voice.pan.pan.value=bound(pan,-1,1);this.oneShots.add(voice);
    const cleanup=voice.source.onended;voice.source.onended=event=>{cleanup?.call(voice.source,event);this.oneShots.delete(voice);};return voice;
  }
  private stopVoice(voice:Voice){
    if(!this.context)return;
    const now=this.context.currentTime;voice.gain.gain.cancelScheduledValues(now);voice.gain.gain.setTargetAtTime(0,now,.04);
    try{voice.source.stop(now+.18);}catch{}
    const engine=voice as EngineVoice;
    if(engine.osc){engine.synthGain.gain.cancelScheduledValues(now);engine.synthGain.gain.setTargetAtTime(0,now,.04);
      try{engine.osc.stop(now+.18);engine.sub.stop(now+.18);}catch{}}
  }
  /** Continuous engine: looped sample + synthesized harmonic layer whose
   *  pitch tracks RPM, so it never restarts/clicks between idle and drive. */
  private makeEngine(kind:string):EngineVoice|undefined {
    const profile=engineProfile(kind),voice=this.makeVoice(profile.sample,profile.idleRate);
    const context=this.context;if(!voice||!context||!this.effectsGain)return;
    const osc=context.createOscillator(),sub=context.createOscillator(),synthGain=context.createGain(),synthFilter=context.createBiquadFilter();
    osc.type='sawtooth';osc.frequency.value=profile.idleHz;
    sub.type='square';sub.frequency.value=profile.idleHz/2;
    synthFilter.type='lowpass';synthFilter.frequency.value=700;synthGain.gain.value=0;
    osc.connect(synthFilter);sub.connect(synthFilter);synthFilter.connect(synthGain);synthGain.connect(voice.pan);
    osc.start();sub.start();
    const cleanup=voice.source.onended;
    voice.source.onended=event=>{cleanup?.call(voice.source,event);osc.disconnect();sub.disconnect();synthFilter.disconnect();synthGain.disconnect();};
    return {...voice,osc,sub,synthGain,synthFilter};
  }
  private silenceVehicles(){
    for(const voice of this.engines.values())this.stopVoice(voice);this.engines.clear();
    if(this.siren)this.stopVoice(this.siren);this.siren=undefined;this.sirenId='';
    for(const voice of this.oneShots)this.stopVoice(voice);this.oneShots.clear();
  }
  /** Raat ki awaazein bina file ke: jhund ki asli woof-woof aur ghar alarm. */
  private nightSound(kind:'bark'|'alarm',volume:number,pan:number,dogs=3,seed=1){
    const context=this.context;if(!context||!this.effectsGain)return;
    const t0=context.currentTime;
    const tone=(freq:number,start:number,dur:number,type:OscillatorType,peak:number,slideTo?:number)=>{
      const osc=context.createOscillator(),gain=context.createGain(),panner=context.createStereoPanner();
      osc.type=type;osc.frequency.setValueAtTime(freq,t0+start);
      if(slideTo)osc.frequency.exponentialRampToValueAtTime(slideTo,t0+start+dur);
      gain.gain.setValueAtTime(0,t0+start);gain.gain.linearRampToValueAtTime(peak*volume,t0+start+.015);
      gain.gain.exponentialRampToValueAtTime(.0001,t0+start+dur);
      panner.pan.value=bound(pan,-1,1);
      osc.connect(gain);gain.connect(panner);panner.connect(this.effectsGain!);
      osc.start(t0+start);osc.stop(t0+start+dur+.05);
      osc.onended=()=>{osc.disconnect();gain.disconnect();panner.disconnect();};
    };
    if(kind==='bark'){playDogBark(context,this.effectsGain,volume,pan,dogs,seed);return;}
    else {tone(880,0,.18,'triangle',.55,660);tone(880,.24,.18,'triangle',.55,660);tone(880,.48,.22,'triangle',.5,660);}
  }
  private playNightSounds(state:WorldState,player:Actor){
    for(const sound of state.nightEvents?.sounds||[]){
      if((sound.kind as string)==='whistle')continue; // seeti ki awaaz band hai, purane save me bhi nahi bajegi
      if(this.heardNightSounds.has(sound.id))continue;
      this.heardNightSounds.add(sound.id);
      if(this.heardNightSounds.size>80)this.heardNightSounds=new Set([...this.heardNightSounds].slice(-40));
      // Pehli snapshot ki purani awaazein nahi bajani; uske baad 10 game-
      // minute tak taazi maano (5x speed par snapshot gap me awaaz na mare).
      if(!this.nightSoundsPrimed&&state.minutes-sound.at>2)continue;
      if(state.minutes-sound.at>10)continue;
      const listener=player.zone==='town'?player:(building(player.zone)?.door||player);
      const d=distance(listener as Point,sound);
      const volume=nightSoundVolume(sound.kind,d,player.zone!=='town');
      if(volume<=0)continue;
      this.nightSound(sound.kind,volume,bound((sound.x-(listener as Point).x)/16,-1,1),sound.dogs??3,sound.seed??1);
    }
    this.nightSoundsPrimed=true;
  }

  /** Real thud-thud gunshot, synthesized: supersonic crack + low chest
   *  thump + short echo tail. Distance dulls it, pan places it, and a
   *  concurrency cap + the master compressor stop burst clipping. */
  private gunshot(volume:number,pan:number,delayMs:number,side:string){
    const context=this.context;if(!context||!this.effectsGain||this.activeShots>=8)return;
    this.activeShots++;
    const t0=context.currentTime+Math.max(0,delayMs)/1000;
    if(!this.noiseBuffer){
      const len=Math.floor(context.sampleRate*.5),buf=context.createBuffer(1,len,context.sampleRate),data=buf.getChannelData(0);
      for(let i=0;i<len;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.2);
      this.noiseBuffer=buf;
    }
    const out=context.createGain(),panner=context.createStereoPanner();
    out.gain.value=Math.min(.9,volume);panner.pan.value=bound(pan,-1,1);
    out.connect(panner);panner.connect(this.effectsGain);
    const noise=(start:number,dur:number,freq:number,type:BiquadFilterType,peak:number)=>{
      const src=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain();
      src.buffer=this.noiseBuffer!;filter.type=type;filter.frequency.value=freq;
      gain.gain.setValueAtTime(peak,t0+start);gain.gain.exponentialRampToValueAtTime(.0001,t0+start+dur);
      src.connect(filter);filter.connect(gain);gain.connect(out);
      src.start(t0+start);src.stop(t0+start+dur+.05);
      src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect();};
    };
    // Crack (bright, very short), body blast, then the low thud.
    noise(0,.07,5200,'highpass',.9);
    noise(0,.22,1400,'bandpass',.85);
    noise(.02,.4,320,'lowpass',.95);
    const thump=context.createOscillator(),thumpGain=context.createGain();
    thump.type='sine';thump.frequency.setValueAtTime(side==='police'?150:125,t0);
    thump.frequency.exponentialRampToValueAtTime(42,t0+.28);
    thumpGain.gain.setValueAtTime(.95,t0);thumpGain.gain.exponentialRampToValueAtTime(.0001,t0+.34);
    thump.connect(thumpGain);thumpGain.connect(out);thump.start(t0);thump.stop(t0+.4);
    thump.onended=()=>{thump.disconnect();thumpGain.disconnect();};
    // Distant echo slap so far shots still read as gunfire, not a pop.
    noise(.16,.3,700,'lowpass',.22);
    window.setTimeout(()=>{this.activeShots=Math.max(0,this.activeShots-1);out.disconnect();panner.disconnect();},delayMs+700);
  }
  private playGunshots(state:WorldState,player:Actor){
    for(const shot of state.gunfire?.shots||[]){
      if(this.heardShots.has(shot.id))continue;
      this.heardShots.add(shot.id);
      if(this.heardShots.size>160)this.heardShots=new Set([...this.heardShots].slice(-80));
      if(!this.shotsPrimed&&state.minutes-shot.at>2)continue;
      if(state.minutes-shot.at>6)continue;
      const sameZone=shot.zone===player.zone;
      const listener=player.zone==='town'?player:(building(player.zone)?.door||player);
      const d=sameZone?distance(player,shot):distance(listener as Point,shot)+14;
      const volume=gunshotVolume(d,!sameZone);
      if(volume<=0)continue;
      this.gunshot(volume,bound((shot.x-player.x)/16,-1,1),shot.delayMs||0,shot.side);
    }
    this.shotsPrimed=true;
  }
  /** Patel Motors thak-thuk: hammer ki metallic takkar + paana ki khanak,
   *  bina audio file ke synthesized. Sirf paas khade player ko sunegi. */
  private playRepairSounds(state:WorldState,player:Actor,now:number){
    const context=this.context;if(!context||!this.effectsGain||now<this.nextRepairSoundAt)return;
    const job=(state.patelRepairs||[]).find(j=>j.status==='repairing');
    if(!job||player.zone!=='town')return;
    const d=distance(player,job.bay);if(d>22)return;
    this.nextRepairSoundAt=now+820;
    const volume=Math.max(.05,.8*(1-d/22)**1.4),pan=bound((job.bay.x-player.x)/16,-1,1),t0=context.currentTime;
    const hit=(start:number,freq:number,peak:number)=>{
      const osc=context.createOscillator(),gain=context.createGain(),panner=context.createStereoPanner();
      osc.type='square';osc.frequency.setValueAtTime(freq,t0+start);
      osc.frequency.exponentialRampToValueAtTime(freq*.45,t0+start+.07);
      gain.gain.setValueAtTime(peak*volume,t0+start);
      gain.gain.exponentialRampToValueAtTime(.0001,t0+start+.09);
      panner.pan.value=pan;
      osc.connect(gain);gain.connect(panner);panner.connect(this.effectsGain!);
      osc.start(t0+start);osc.stop(t0+start+.12);
      osc.onended=()=>{osc.disconnect();gain.disconnect();panner.disconnect();};
    };
    hit(0,1150,.5);hit(.16,880,.42);hit(.34,1320,.34);
  }
  private setBackgroundMusicPaused(paused:boolean){
    if(!this.context||!this.musicMix)return;
    this.musicMix.gain.setTargetAtTime(paused?0:1,this.context.currentTime,paused?.12:.35);
  }
  private stopAartiTrack(){
    if(!this.aartiSource)return;
    try{this.aartiSource.stop(this.context?this.context.currentTime+.15:undefined);}catch{}
    this.aartiSource=undefined;
  }
  private loadAartiTrack(track:AartiTrack){
    const ctx=this.context;if(!ctx||this.aartiTrackState[track])return;
    this.aartiTrackState[track]='loading';
    fetch(aartiTrackUrl(track),{signal:this.abort.signal}).then(async response=>{
      if(!response.ok)throw new Error('missing');
      const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
      if(this.destroyed)return;
      this.aartiBuffers[track]=buffer;this.aartiTrackState[track]='ready';
    }).catch(()=>{this.aartiTrackState[track]='missing';}); // file na ho to synth fallback
  }
  /** Aarti: subah/shaam alag file (public/audio/aarti-morning.mp3,
   *  aarti-evening.mp3) agar maujood ho, warna synthesized bell+harmonium.
   *  Sirf mandir ke andar + prayer window me; tab background music pause,
   *  bahar nikalte/window khatm hote hi aarti band aur music resume. */
  updateMandirAarti(shouldPlay:boolean,windowId:PrayerWindow['id']|null=null):void{
    const ctx=this.context;
    if(!shouldPlay||!ctx||!this.unlocked||this.settings.mute||this.settings.music<=0||document.hidden){
      if(this.aartiOn&&ctx&&this.aartiGain){this.aartiGain.gain.setTargetAtTime(0,ctx.currentTime,.12);}
      this.stopAartiTrack();this.aartiOn=false;this.aartiWindow=null;this.aartiTrack=null;
      this.setBackgroundMusicPaused(false);return;
    }
    if(!this.aartiGain){this.aartiGain=ctx.createGain();this.aartiGain.gain.value=0;this.aartiGain.connect(this.musicGain??ctx.destination);}
    const track=windowId==='morning'?'morning':windowId==='afternoon'||windowId==='evening'?'evening':null;
    if(this.aartiWindow!==windowId){this.stopAartiTrack();this.aartiStep=0;this.aartiNextAt=0;}
    this.aartiWindow=windowId;this.aartiTrack=track;
    this.aartiGain.gain.setTargetAtTime(.5,ctx.currentTime,.4);this.aartiOn=true;
    this.setBackgroundMusicPaused(true);
    if(track){
      this.loadAartiTrack(track);
      const buffer=this.aartiBuffers[track];
      if(buffer){
        if(!this.aartiSource){
          const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
          source.connect(this.aartiGain);source.onended=()=>{source.disconnect();if(this.aartiSource===source)this.aartiSource=undefined;};
          source.start();this.aartiSource=source;
        }
        return; // file wali aarti chal rahi hai, synth nahi
      }
      if(this.aartiTrackState[track]==='loading')return; // file load hote hi shuru, beech me synth shor nahi
    }
    const now=ctx.currentTime;if(now<this.aartiNextAt)return;
    this.aartiNextAt=now+.92;
    const scale=windowId==='evening'?[261.63,293.66,329.63,392,440,523.25,392,329.63]:[293.66,329.63,369.99,440,493.88,587.33,440,369.99];
    const freq=scale[this.aartiStep++%scale.length];
    const note=(f:number,type:OscillatorType,peak:number,dur:number,delay=0)=>{
      const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=f;
      g.gain.setValueAtTime(0,now+delay);g.gain.linearRampToValueAtTime(peak,now+delay+.04);
      g.gain.exponentialRampToValueAtTime(.0001,now+delay+dur);
      o.connect(g);g.connect(this.aartiGain!);o.start(now+delay);o.stop(now+delay+dur+.05);
      o.onended=()=>{o.disconnect();g.disconnect();};
    };
    note(freq,'triangle',.16,.9);note(freq*2,'sine',.05,.7);
    note(146.83,'sine',.07,.92);note(220,'sine',.045,.92);
    if(this.aartiStep%2===0){note(1567.98,'sine',.06,1.1);note(2093,'sine',.025,.8);}
  }
  update(state:WorldState,player:Actor,connected:boolean,localPose?:Point&{zone:string}):void {
    const aarti=connected?aartiAudioPlan(player.zone,state.minutes):null;this.updateMandirAarti(!!aarti?.play,aarti?.windowId??null);
    if(this.destroyed)return;
    const now=performance.now();if(state!==this.lastState){
      this.lastState=state;this.snapshotAt=now;
      const booth=state.furniture.nightclub?.find(prop=>prop.kind==='dj');
      this.clubMusic=player.zone==='nightclub'&&venueOpen('nightclub',state.minutes)&&Object.values(state.npcs).some((staff,index)=>
        staff.workplace==='nightclub'&&staff.zone==='nightclub'&&!!booth&&propDistance(staff,booth)<=3
        &&(staff.job==='DJ'&&staff.activity==='Mixing music at the nightclub DJ booth'||staff.activity==='Covering the nightclub DJ booth')
        &&!staff.urgentNeed&&(staff.diningUntil||0)<=state.minutes&&staff.needs.health>=30&&staff.jailUntil<=state.minutes&&staff.hospitalUntil<=state.minutes&&alcoholLevel(staff,state.minutes)<20&&onShift(staff,state.minutes,index));
    }
    this.activeWanted=connected&&state.speed>0&&player.online!==false&&now-this.snapshotAt<1500;
    this.synchronize();
    if(!this.activeWanted||document.hidden||this.settings.mute||!this.context||!this.unlocked||this.settings.effects<=0){this.silenceVehicles();return;}
    if(!this.localVehicleInitialized){this.localVehicle=player.vehicle;this.localVehicleInitialized=true;}
    else if(this.localVehicle!==player.vehicle){
      const old=state.vehicles.find(v=>v.id===this.localVehicle),next=state.vehicles.find(v=>v.id===player.vehicle);
      if(old){this.oneShot('engineStop',.09,/scooter|bike|motorcycle/.test(old.kind)?1.25:1);if(!/scooter|bike|motorcycle/.test(old.kind))this.oneShot('doorOpen',.08);}
      if(next){this.oneShot('engineStart',.12,/scooter|bike|motorcycle/.test(next.kind)?1.25:1);if(!/scooter|bike|motorcycle/.test(next.kind))this.oneShot('doorClose',.08);}
      this.localVehicle=player.vehicle;this.localWasMoving=false;this.localSpeed=0;
    }
    this.playNightSounds(state,player);
    this.playGunshots(state,player);
    this.playRepairSounds(state,player,now);
    const listener=localPose?.zone===player.zone?localPose:player;
    if(player.zone!=='town'){this.silenceVehicles();return;}
    const moving: {vehicle:Vehicle;motion:Motion;distance:number}[]=[];
    const present=new Set(state.vehicles.map(v=>v.id));for(const id of this.motion.keys())if(!present.has(id))this.motion.delete(id);
    for(const vehicle of state.vehicles){
      const position=vehicle.id===player.vehicle&&localPose?.zone==='town'?localPose:vehicle;
      let motion=this.motion.get(vehicle.id);
      if(!motion||motion.zone!==vehicle.zone){motion={x:position.x,y:position.y,zone:vehicle.zone,at:now,movedAt:-Infinity,speed:0,accel:0};this.motion.set(vehicle.id,motion);}
      const travelled=distance(position,motion);
      if(travelled>.008){const dt=bound((now-motion.at)/1000,.03,.4)||.1,nextSpeed=travelled<25?travelled/dt:0;motion.accel=motion.accel*.65+bound((nextSpeed-motion.speed)/dt,-8,8)*.35;motion.speed=nextSpeed;motion.x=position.x;motion.y=position.y;motion.at=now;motion.movedAt=motion.speed>0?now:-Infinity;}
      if(now-motion.movedAt>350){motion.accel=motion.accel*.6+(0-motion.speed)*.4;motion.speed=0;}
      const proximity=distance(listener,position);
      if(vehicle.zone==='town'&&vehicle.fuel>0&&vehicle.health>=5&&proximity<30&&(vehicle.driver||motion.speed>.1))moving.push({vehicle,motion,distance:proximity});
    }
    moving.sort((a,b)=>(a.vehicle.id===player.vehicle?-100:a.distance)-(b.vehicle.id===player.vehicle?-100:b.distance));
    const audible=moving.slice(0,5),engineIds=new Set(audible.map(item=>item.vehicle.id));
    for(const [id,voice]of this.engines)if(!engineIds.has(id)){this.stopVoice(voice);this.engines.delete(id);}
    for(const item of audible){
      const {vehicle,motion}=item,profile=engineProfile(vehicle.kind);
      let voice=this.engines.get(vehicle.id);
      if(voice?.mode!==profile.sample){if(voice)this.stopVoice(voice);voice=this.makeEngine(vehicle.kind);if(voice)this.engines.set(vehicle.id,voice);}
      if(!voice)continue;
      const local=vehicle.id===player.vehicle,attenuation=local?1:engineAttenuation(item.distance);
      const eng=engineState(profile,motion.speed,motion.accel),time=this.context.currentTime;
      const variation=1+(identity(vehicle.id)%9-4)*.006;
      voice.source.playbackRate.setTargetAtTime(eng.rate*variation,time,.09);
      voice.gain.gain.setTargetAtTime((local?.3:.17)*eng.volume*attenuation,time,.08);
      voice.filter.frequency.setTargetAtTime(eng.cutoff,time,.09);
      voice.osc.frequency.setTargetAtTime(eng.synthHz*variation,time,.07);
      voice.sub.frequency.setTargetAtTime(eng.synthHz*variation/2,time,.07);
      voice.synthFilter.frequency.setTargetAtTime(500+eng.cutoff*.45,time,.09);
      voice.synthGain.gain.setTargetAtTime(eng.synthVolume*(local?1:.7)*attenuation,time,.08);
      voice.pan.pan.setTargetAtTime(local?0:bound((motion.x-listener.x)/16,-1,1),time,.1);
    }
    const localMotion=player.vehicle?this.motion.get(player.vehicle):undefined;
    const localMoving=!!localMotion&&localMotion.speed>1;
    if(player.vehicle&&localMotion){
      const localCar=state.vehicles.find(v=>v.id===player.vehicle),scooter=/scooter|bike|motorcycle/.test(localCar?.kind||'');
      if(localMoving&&!this.localWasMoving&&now>=this.nextAccelerationAt){this.oneShot('accelerate',scooter?.04:.065,scooter?1.25:.9);this.nextAccelerationAt=now+7000;}
      if(!localMoving&&this.localWasMoving&&this.localSpeed>3.5)this.oneShot('brake',.055,scooter?1.3:1);
    }
    this.localWasMoving=localMoving;this.localSpeed=localMotion?.speed||0;
    const response=moving.find(({vehicle})=>vehicle.driver&&/police|ambulance|fire/.test(vehicle.kind)&&vehicle.pursuit||state.incidents.some(i=>i.responderId===vehicle.driver&&['pursuit','responding','transporting'].includes(i.status)));
    if(!response||response.vehicle.id!==this.sirenId){if(this.siren)this.stopVoice(this.siren);this.siren=undefined;this.sirenId='';if(response){this.siren=this.makeVoice('siren',/fire/.test(response.vehicle.kind)?.76:/ambulance/.test(response.vehicle.kind)?.91:1.08);this.sirenId=response.vehicle.id;}}
    if(this.siren&&response){const time=this.context.currentTime;this.siren.gain.gain.setTargetAtTime(.13*(1-bound(response.distance/24,0,1))**2,time,.18);this.siren.pan.pan.setTargetAtTime(bound((response.motion.x-listener.x)/16,-1,1),time,.15);}
    if(now>=this.nextHornAt){const crowded=audible.find(a=>a.motion.speed>1&&a.distance<17&&moving.some(b=>b.vehicle.id!==a.vehicle.id&&distance(a.motion,b.motion)<1.7));if(crowded){const voice=this.oneShot('horn',.065*(1-crowded.distance/24),/scooter|bike|motorcycle/.test(crowded.vehicle.kind)?1.35:1,bound((crowded.motion.x-listener.x)/16,-1,1));if(voice){try{voice.source.stop(this.context.currentTime+.55);}catch{}}this.nextHornAt=now+15000;}}
  }
  getDiagnostics(){return {unlocked:this.unlocked,contextState:this.context?.state||'locked',loaded:Object.keys(this.buffers),musicLoaded:!!this.buffers.music,musicPlaying:!!this.music&&!this.aartiOn&&this.context?.state==='running'&&this.settings.music>0,aartiPlaying:this.aartiOn,aartiWindow:this.aartiWindow,aartiTrack:this.aartiTrack,backgroundMusicPaused:this.aartiOn,musicMode:this.musicMode,activeEngines:this.engines.size,siren:!!this.siren,settings:{...this.settings}};}
  destroy():void {
    if(this.destroyed)return;
    this.destroyed=true;this.abort.abort();this.stopAartiTrack();this.silenceVehicles();try{this.music?.stop();}catch{}this.music?.disconnect();
    if(this.context)void this.context.close().catch(()=>{});
    window.removeEventListener('audio-settings',this.settingsListener);document.removeEventListener('visibilitychange',this.visibilityListener);window.removeEventListener('pointerdown',this.gestureListener);window.removeEventListener('keydown',this.gestureListener);window.removeEventListener('keydown',this.hornListener);
  }
}
export const gameAudio=new GameAudio();
if(import.meta.hot)import.meta.hot.dispose(()=>gameAudio.destroy());
