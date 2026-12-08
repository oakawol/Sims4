import type { Actor, Point, Vehicle, WorldState } from '../shared/types';
import { alcoholLevel, venueOpen } from '../shared/nightlife';
import { onShift, propDistance } from '../shared/work';
import { createClubLoop } from './club-audio';

export interface AudioSettings { music:number; effects:number; mute:boolean }
const defaults:AudioSettings={music:25,effects:60,mute:false};
const bound=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n));
export function readAudioSettings():AudioSettings {
  try{const saved=JSON.parse(localStorage.getItem('indore-audio')||'{}');return {music:typeof saved.music==='number'&&Number.isFinite(saved.music)?bound(saved.music):defaults.music,effects:typeof saved.effects==='number'&&Number.isFinite(saved.effects)?bound(saved.effects):defaults.effects,mute:typeof saved.mute==='boolean'?saved.mute:false};}catch{return {...defaults};}
}
const files={music:'music.ogg',carIdle:'car-idle.ogg',carDrive:'car-drive.ogg',scooterIdle:'scooter-idle.ogg',scooterDrive:'scooter-drive.ogg',horn:'horn.ogg',siren:'siren.ogg',carSport:'car-sport.ogg',engineStart:'engine-start.ogg',engineStop:'engine-stop.ogg',doorOpen:'door-open.ogg',doorClose:'door-close.ogg',brake:'brake.ogg',accelerate:'accelerate.ogg'};
type Sound=keyof typeof files;
type Voice={source:AudioBufferSourceNode;gain:GainNode;pan:StereoPannerNode;filter:BiquadFilterNode;mode:Sound};
type Motion=Point&{zone:string;at:number;movedAt:number;speed:number};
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
  private engines=new Map<string,Voice>();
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
  private destroyed=false;
  private settingsListener=(event:Event)=>{
    const detail=(event as CustomEvent<Partial<AudioSettings>>).detail||{};
    this.settings={music:typeof detail.music==='number'&&Number.isFinite(detail.music)?bound(detail.music):this.settings.music,effects:typeof detail.effects==='number'&&Number.isFinite(detail.effects)?bound(detail.effects):this.settings.effects,mute:typeof detail.mute==='boolean'?detail.mute:this.settings.mute};
    try{localStorage.setItem('indore-audio',JSON.stringify(this.settings));}catch{}
    this.applyVolumes();this.synchronize();
  };
  private visibilityListener=()=>{if(document.hidden)this.silenceVehicles();this.synchronize();};
  private gestureListener=()=>{if(this.enabledByGesture)this.unlock();};
  constructor(){
    if(typeof window==='undefined')return;
    window.addEventListener('audio-settings',this.settingsListener);
    document.addEventListener('visibilitychange',this.visibilityListener);
    window.addEventListener('pointerdown',this.gestureListener,{passive:true});
    window.addEventListener('keydown',this.gestureListener);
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
      mix.gain.value=0;mix.gain.setTargetAtTime(1,context.currentTime,.1);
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
  }
  private silenceVehicles(){
    for(const voice of this.engines.values())this.stopVoice(voice);this.engines.clear();
    if(this.siren)this.stopVoice(this.siren);this.siren=undefined;this.sirenId='';
    for(const voice of this.oneShots)this.stopVoice(voice);this.oneShots.clear();
  }
  update(state:WorldState,player:Actor,connected:boolean,localPose?:Point&{zone:string}):void {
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
    const listener=localPose?.zone===player.zone?localPose:player;
    if(player.zone!=='town'){this.silenceVehicles();return;}
    const moving: {vehicle:Vehicle;motion:Motion;distance:number}[]=[];
    const present=new Set(state.vehicles.map(v=>v.id));for(const id of this.motion.keys())if(!present.has(id))this.motion.delete(id);
    for(const vehicle of state.vehicles){
      const position=vehicle.id===player.vehicle&&localPose?.zone==='town'?localPose:vehicle;
      let motion=this.motion.get(vehicle.id);
      if(!motion||motion.zone!==vehicle.zone){motion={x:position.x,y:position.y,zone:vehicle.zone,at:now,movedAt:-Infinity,speed:0};this.motion.set(vehicle.id,motion);}
      const travelled=distance(position,motion);
      if(travelled>.008){motion.speed=travelled<25?travelled/(bound((now-motion.at)/1000,.03,.4)||.1):0;motion.x=position.x;motion.y=position.y;motion.at=now;motion.movedAt=motion.speed>0?now:-Infinity;}
      if(now-motion.movedAt>350)motion.speed=0;
      const proximity=distance(listener,position);
      if(vehicle.zone==='town'&&vehicle.fuel>0&&vehicle.health>=5&&proximity<24&&(vehicle.driver||motion.speed>.1))moving.push({vehicle,motion,distance:proximity});
    }
    moving.sort((a,b)=>(a.vehicle.id===player.vehicle?-100:a.distance)-(b.vehicle.id===player.vehicle?-100:b.distance));
    const audible=moving.slice(0,3),engineIds=new Set(audible.map(item=>item.vehicle.id));
    for(const [id,voice]of this.engines)if(!engineIds.has(id)){this.stopVoice(voice);this.engines.delete(id);}
    for(const item of audible){
      const {vehicle,motion}=item,driving=motion.speed>.15,scooter=/scooter|bike|motorcycle/.test(vehicle.kind);
      const mode:Sound=scooter?driving?'scooterDrive':'scooterIdle':driving?(identity(vehicle.id)%3===0&&!/fire|ambulance/.test(vehicle.kind)?'carSport':'carDrive'):'carIdle';
      let voice=this.engines.get(vehicle.id);if(voice?.mode!==mode){if(voice)this.stopVoice(voice);voice=this.makeVoice(mode);if(voice)this.engines.set(vehicle.id,voice);}
      if(!voice)continue;
      const local=vehicle.id===player.vehicle,attenuation=(1-bound(item.distance/24,0,1))**2,heavy=/fire|ambulance/.test(vehicle.kind);
      const rate=(heavy?.74:scooter?1.1:.94)+(identity(vehicle.id)%9)*.014+(driving?bound(motion.speed/12,0,.35):0);
      const time=this.context.currentTime;
      voice.source.playbackRate.setTargetAtTime(rate,time,.15);voice.gain.gain.setTargetAtTime((local?.2:.105)*attenuation*(driving?1:.35),time,.1);
      voice.pan.pan.setTargetAtTime(local?0:bound((motion.x-listener.x)/16,-1,1),time,.12);
    }
    const localMotion=player.vehicle?this.motion.get(player.vehicle):undefined;
    const localMoving=!!localMotion&&localMotion.speed>1;
    if(player.vehicle&&localMotion){
      const localCar=state.vehicles.find(v=>v.id===player.vehicle),scooter=/scooter|bike|motorcycle/.test(localCar?.kind||'');
      if(localMoving&&!this.localWasMoving&&now>=this.nextAccelerationAt){this.oneShot('accelerate',scooter?.04:.065,scooter?1.25:.9);this.nextAccelerationAt=now+7000;}
      if(!localMoving&&this.localWasMoving&&this.localSpeed>3.5)this.oneShot('brake',.055,scooter?1.3:1);
    }
    this.localWasMoving=localMoving;this.localSpeed=localMotion?.speed||0;
    const response=moving.find(({vehicle})=>vehicle.driver&&/police|ambulance|fire/.test(vehicle.kind)&&state.incidents.some(i=>i.responderId===vehicle.driver&&['pursuit','responding','transporting'].includes(i.status)));
    if(!response||response.vehicle.id!==this.sirenId){if(this.siren)this.stopVoice(this.siren);this.siren=undefined;this.sirenId='';if(response){this.siren=this.makeVoice('siren',/fire/.test(response.vehicle.kind)?.76:/ambulance/.test(response.vehicle.kind)?.91:1.08);this.sirenId=response.vehicle.id;}}
    if(this.siren&&response){const time=this.context.currentTime;this.siren.gain.gain.setTargetAtTime(.13*(1-bound(response.distance/24,0,1))**2,time,.18);this.siren.pan.pan.setTargetAtTime(bound((response.motion.x-listener.x)/16,-1,1),time,.15);}
    if(now>=this.nextHornAt){const crowded=audible.find(a=>a.motion.speed>1&&a.distance<17&&moving.some(b=>b.vehicle.id!==a.vehicle.id&&distance(a.motion,b.motion)<1.7));if(crowded){const voice=this.oneShot('horn',.065*(1-crowded.distance/24),/scooter|bike|motorcycle/.test(crowded.vehicle.kind)?1.35:1,bound((crowded.motion.x-listener.x)/16,-1,1));if(voice){try{voice.source.stop(this.context.currentTime+.55);}catch{}}this.nextHornAt=now+15000;}}
  }
  getDiagnostics(){return {unlocked:this.unlocked,contextState:this.context?.state||'locked',loaded:Object.keys(this.buffers),musicLoaded:!!this.buffers.music,musicPlaying:!!this.music&&this.context?.state==='running'&&this.settings.music>0,musicMode:this.musicMode,activeEngines:this.engines.size,siren:!!this.siren,settings:{...this.settings}};}
  destroy():void {
    if(this.destroyed)return;
    this.destroyed=true;this.abort.abort();this.silenceVehicles();try{this.music?.stop();}catch{}this.music?.disconnect();
    if(this.context)void this.context.close().catch(()=>{});
    window.removeEventListener('audio-settings',this.settingsListener);document.removeEventListener('visibilitychange',this.visibilityListener);window.removeEventListener('pointerdown',this.gestureListener);window.removeEventListener('keydown',this.gestureListener);
  }
}
export const gameAudio=new GameAudio();
if(import.meta.hot)import.meta.hot.dispose(()=>gameAudio.destroy());
