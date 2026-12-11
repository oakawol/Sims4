import type { Actor, Animal, Point, WorldState } from './types';
import { building, STREET_PROPS } from './world';
import { findPath, isOpen, lineOfSight } from './pathfinding';
import { safePosition } from './spawning';
import { ensureDogPacks, packHome, packRoamGoal } from './dog-packs';

const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(value:number)=>Math.max(0,Math.min(100,value));

/** Pet routes are rebuilt from saved positions; ownership and home never reset. */
export class PetService {
  private routes=new Map<string,{zone:string;goal:Point;path:Point[]}>();
  private safeCache=new Map<string,{props:unknown;length:number;point:Point}>();
  // Roam goals only change on a 50-minute phase, yet safePosition rescanned
  // the street props for every animal on every step.
  private safe(zone:string,point:Point):Point{
    const props=this.props(zone),key=`${zone}|${point.x}|${point.y}`;
    const hit=this.safeCache.get(key);
    if(hit&&hit.props===props&&hit.length===props.length)return hit.point;
    const result=safePosition(zone,point,props);
    if(this.safeCache.size>512)this.safeCache.clear();
    this.safeCache.set(key,{props,length:props.length,point:result});
    return result;
  }
  constructor(private state:WorldState){
    state.animals||=[];ensureDogPacks(state.animals);
    for(const pet of state.animals){
      if(pet.zone!=='town'&&!building(pet.zone))pet.zone='town';
      pet.homeZone||='town';
      if(pet.homeZone!=='town'&&!building(pet.homeZone))pet.homeZone='town';
      pet.hunger=Number.isFinite(pet.hunger)?clamp(pet.hunger):80;
      pet.home=safePosition(pet.homeZone,pet.home||pet,this.props(pet.homeZone));
      Object.assign(pet,safePosition(pet.zone,pet,this.props(pet.zone)));
      this.updateHome(pet);
      const interacting=(pet.interactionUntil||0)>state.minutes&&['Eating','Playing','Vet checkup'].includes(pet.activity);
      if(pet.owner&&!interacting)pet.activity=this.homeActivity(pet);
    }
  }
  private actor(id?:string){return id?this.state.players[id]||this.state.npcs[id]:undefined;}
  private props(zone:string){return zone==='town'?STREET_PROPS:this.state.furniture[zone]||building(zone)?.interior.props||[];}
  private updateHome(pet:Animal){
    const owner=this.actor(pet.owner),room=owner&&building(owner.home);
    if(room){pet.homeZone=room.id;pet.home=safePosition(room.id,room.interior.spawn,this.props(room.id));}
  }
  private homeActivity(pet:Animal){return pet.zone===pet.homeZone&&distance(pet,pet.home)<=1?'Waiting at home':'Going home';}
  interact(player:Actor,id:string,mode?:string):string {
    const pet=this.state.animals.find(animal=>animal.id===id);
    if(!pet)return 'Choose a pet.';
    if(player.zone!==pet.zone||distance(player,pet)>3||!lineOfSight(player.zone,player,pet,this.props(player.zone)))return 'Move closer to the animal with a clear path between you.';
    if(player.vehicle||player.ridingVehicleId)return 'Leave your vehicle before interacting with an animal.';
    if(pet.owner&&pet.owner!==player.id)return `${pet.name} already has a home.`;
    this.routes.delete(pet.id);
    if(!pet.owner){
      pet.owner=player.id;this.updateHome(pet);pet.activity=this.homeActivity(pet);
      return `${pet.name} is now your companion and will stay at home. Visit with pet food to feed them.`;
    }
    if(mode==='vet'){
      const door=building('hospital')?.door;
      const atVet=player.zone==='hospital'||(player.zone==='town'&&!!door&&distance(player,door)<=6);
      if(!atVet)return `Bring ${pet.name} beside Community Hospital for a vet checkup.`;
      const fee=200;
      if(player.cash+player.bank<fee)return `Vet checkup ke ₹${fee} lagenge — paise kam hain.`;
      const paidCash=Math.min(Math.max(0,player.cash),fee);player.cash-=paidCash;player.bank-=fee-paidCash;
      this.state.ledger.push({at:this.state.minutes,actor:player.id,amount:-fee,reason:`Vet checkup for ${pet.name} at Community Hospital`});
      const day=Math.floor(this.state.minutes/1440);this.state.businessRevenue??={};
      const key=day+':hospital';this.state.businessRevenue[key]=(this.state.businessRevenue[key]||0)+fee;
      const stock=this.state.stock?.hospital;if(stock)stock.cash=(stock.cash||0)+fee;
      pet.hunger=clamp(Math.max(pet.hunger,85));pet.activity='Vet checkup';pet.interactionUntil=this.state.minutes+10;
      player.needs.social=clamp(player.needs.social+8);
      return `Vet ne ${pet.name} ko check kiya — sab theek hai, khana bhi khila diya. ₹${fee} lage.`;
    }
    pet.interactionUntil=this.state.minutes+2;
    const hasFood=Number.isSafeInteger(player.inventory.petfood)&&player.inventory.petfood>=1;
    if(mode==='feed'&&!hasFood)return `Bag me pet food nahi hai. Gupta Kirana se ${pet.name} ke liye khana lao.`;
    if(mode!=='play'&&hasFood){player.inventory.petfood--;pet.hunger=100;player.needs.social=clamp(player.needs.social+15);pet.activity='Eating';return `${pet.name} enjoyed the food.`;}
    pet.activity='Playing';player.needs.social=clamp(player.needs.social+6);
    return mode==='play'?`You play with ${pet.name} — tail wagging, dil khush.`:`You spend some time with ${pet.name}. Buy pet food at Gupta Kirana.`;
  }
  tick(minutes:number){
    if(minutes<=0||this.state.speed<=0)return;
    for(const pet of this.state.animals){
      const owner=this.actor(pet.owner);this.updateHome(pet);
      // Preserve care progress while offline, but still let an away pet return home.
      if(owner?.online!==false)pet.hunger=clamp(pet.hunger-minutes*.025);
      if((pet.interactionUntil||0)>this.state.minutes)continue;
      delete pet.interactionUntil;
      let zone=pet.homeZone||'town',goal:Point=pet.home;
      if(pet.owner){
        pet.activity=this.homeActivity(pet);
      }else if(pet.kind==='dog'&&pet.packId){
        // Jhund saath ghoomta hai, saath sota hai — akela kutta kahin nahi.
        const night=((this.state.minutes%1440)+1440)%1440<360;
        goal=this.safe(zone,night?packHome(pet):packRoamGoal(pet,this.state.minutes));
        pet.activity=night?(distance(pet,goal)<=1.2?'Sleeping with the pack':'Going to sleep with the pack')
          :pet.hunger<25?'Looking for food with the pack':'Roaming with the pack';
        if(pet.activity==='Sleeping with the pack')continue;
      }else{
        const phase=Math.floor(this.state.minutes/50);
        goal=this.safe(zone,{x:pet.home.x+Math.sin(phase+pet.id.length)*3,y:pet.home.y+Math.cos(phase*.7)*3});
        pet.activity=((this.state.minutes%1440)+1440)%1440<360?'Sleeping':pet.hunger<25?'Looking for food':'Exploring';
      }
      if(pet.activity==='Sleeping')continue;
      if(pet.zone!==zone){
        if(pet.zone!=='town'){
          const current=building(pet.zone);
          if(!current)continue;
          if(distance(pet,current.interior.spawn)<=.85){pet.zone='town';Object.assign(pet,safePosition('town',current.door,this.props('town')));this.routes.delete(pet.id);}
          else this.walk(pet,current.interior.spawn,minutes,.3);
        }else{
          const destination=building(zone);if(!destination)continue;
          if(distance(pet,destination.door)<=.85){pet.zone=zone;Object.assign(pet,safePosition(zone,destination.interior.spawn,this.props(zone)));this.routes.delete(pet.id);}
          else this.walk(pet,destination.door,minutes,.3);
        }
      }else this.walk(pet,goal,minutes,1);
    }
  }
  private walk(pet:Animal,target:Point,minutes:number,stopDistance:number){
    if(distance(pet,target)<=stopDistance){this.routes.delete(pet.id);return;}
    const props=this.props(pet.zone),goal=this.safe(pet.zone,target);
    let route=this.routes.get(pet.id);
    if(!route||route.zone!==pet.zone||distance(route.goal,goal)>1.2||!route.path.length){
      route={zone:pet.zone,goal,path:findPath(pet.zone,pet,goal,props)};this.routes.set(pet.id,route);
    }
    let remaining=minutes*1.8;
    while(route.path.length&&remaining>0&&distance(pet,target)>stopDistance){
      const next=route.path[0],length=distance(pet,next);
      if(length<.03){route.path.shift();continue;}
      const step=Math.min(length,remaining),dx=(next.x-pet.x)/length,dy=(next.y-pet.y)/length;
      const point={x:pet.x+dx*step,y:pet.y+dy*step};
      if(!isOpen(pet.zone,point.x,point.y,props)||!lineOfSight(pet.zone,pet,point,props)){this.routes.delete(pet.id);return;}
      pet.facing=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';
      Object.assign(pet,point);remaining-=step;if(step>=length-.001)route.path.shift();
    }
  }
}
