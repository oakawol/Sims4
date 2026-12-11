import type { Actor, Vehicle, WorldState } from './types';
import { building, TOWN } from './world';
import { entranceConnection } from './streets';
import { chooseParkingSpot, type ParkingSpot } from './parking';
import { ensureCompanyVehicle } from './vehicle-economy';

// A new town starts with only two established private commuters. Others save wages.
const commuters = ['rahul','vikram'];
const models = ['hatchback','sedan'];
const names: Record<string, string> = { hatchback:'hatchback', sedan:'sedan', scooter:'scooter', van:'delivery van', auto:'auto-rickshaw', pickup:'pickup', motorcycle:'motorcycle', suv:'SUV' };

type ParkableVehicle = Vehicle & { parking?: ParkingSpot; parkingTarget?: ParkingSpot };

function parkAt(state:WorldState,vehicle:ParkableVehicle,at:string):void {
  const spot=chooseParkingSpot(state,at,vehicle.id);
  if(!spot)return;
  vehicle.x=spot.x;vehicle.y=spot.y;vehicle.facing=spot.facing;vehicle.parking=spot;
}

/** Add the commuter fleet to new and saved towns without replacing owned progress. */
export function ensureCommuterVehicles(state:WorldState):void {
  for(const [index,id] of commuters.entries()){
    const actor=state.npcs[id],vehicleId=`commute-${id}`;
    if(!actor)continue;
    const kind=id.startsWith('food_courier')?'scooter':models[index%models.length];
    const existing=state.vehicles.find(v=>v.id===vehicleId) as ParkableVehicle|undefined;
    if(existing){
      if(existing.kind==='car'){
        existing.kind=kind;
        if(existing.name===`${actor.name.split(' ')[0]}'s car`)existing.name=`${actor.name.split(' ')[0]}'s ${names[kind]}`;
      }
      // Only relocate the old generated kerb anchor, not a player's custom parking
      // position or a journey already in progress. Fuel, damage and ownership survive.
      if(!existing.driver&&!existing.parking&&!existing.parkingTarget){
        const at=[...new Set([actor.home,actor.workplace,...TOWN.buildings.map(b=>b.id)])].find(id=>{
          const place=building(id),point=place&&entranceConnection(place);
          return point&&Math.hypot(existing.x-point.x,existing.y-point.y)<.05;
        });
        if(at)parkAt(state,existing,at);
      }
      continue;
    }
    const spot=chooseParkingSpot(state,actor.home,vehicleId);
    if(!spot)continue;
    state.vehicles.push({id:vehicleId,kind,name:`${actor.name.split(' ')[0]}'s ${id.startsWith('food_courier')?'delivery scooter':names[kind]}`,
      x:spot.x,y:spot.y,zone:'town',color:actor.color,facing:spot.facing,fuel:100,health:100,parking:spot,ownerId:actor.id} as ParkableVehicle);
  }
  // Existing saved public and commuter cars remain exactly where their owners left them.
  for(const vehicle of state.vehicles){
    if(vehicle.id.startsWith('commute-')&&!vehicle.companyId){
      const actorId=vehicle.id.slice('commute-'.length);
      if(state.npcs[actorId])vehicle.ownerId??=actorId;
    }
  }
  for(const actor of Object.values(state.npcs))if(actor.id.startsWith('food_courier')||actor.job==='Courier')ensureCompanyVehicle(state,actor);
  for(const actor of Object.values(state.players))if(actor.role==='courier')ensureCompanyVehicle(state,actor);
  state.vehicleEconomyVersion=1;
}

export function isMealJourney(activity:string):boolean {
  // Waiter service legs are meal journeys too: with only two lunch
  // waiters, walking every serving/order-taking trip at half speed made
  // seated diners wait over an hour and miss returning to work.
  return /Buying food|Buying groceries|Cooking|breakfast|lunch|dinner|meal|Serving .* at the table|Taking a table food order/i.test(activity);
}

/**
 * How a resident travels (Phase 3 vehicle-first blueprint):
 * - East journeys (either end in the east strip): own vehicle, then
 *   taxi, then iBus. Never walking between buildings.
 * - Center journeys: own vehicle, then taxi for longer trips, walking
 *   only as the last resort.
 * - West colony short trips keep the old walk/taxi choice.
 * The retired city bus stays retired; iBus is the east-corridor service.
 */
export type CommuteMode = 'walk' | 'taxi' | 'own-vehicle' | 'ibus';
export function commuteChoice(state: WorldState, actor: Actor, destination?: string | { x: number; y: number }, distance = 0): CommuteMode {
  if (state.vehicles.some(v => v.zone === 'town' && v.fuel > 0 && v.health >= 5 && !v.driver && ((v.ownerId === actor.id && !v.companyId) || v.assignedTo === actor.id))) return 'own-vehicle';
  const destX = typeof destination === 'string' ? building(destination)?.door.x
    : destination && typeof destination === 'object' ? destination.x : undefined;
  const originX = actor.zone === 'town' ? actor.x : building(actor.zone)?.door.x;
  const east = (destX !== undefined && destX >= 170) || (originX !== undefined && originX >= 170);
  const funds = Math.max(0, actor.cash) + Math.max(0, actor.bank);
  if (east) return funds >= 60 ? 'taxi' : 'ibus';
  const wx = (state.townLife as any)?.weather?.kind; const threshold = wx === 'rain' ? 8 : wx === 'fog' || wx === 'heat' ? 12 : 18;
  if (distance > threshold && funds >= 60) return 'taxi';
  return 'walk';
}
