import type { Actor, Animal, WorldState } from '../shared/types';
import { lineOfSight } from '../shared/pathfinding';
import { building, STREET_PROPS } from '../shared/world';

export const petFoodCount=(player:Actor):number=>Number.isSafeInteger(player.inventory.petfood)?Math.max(0,player.inventory.petfood):0;
export const petHunger=(pet:Animal):number=>Number.isFinite(pet.hunger)?Math.max(0,Math.min(100,Math.round(pet.hunger))):80;
export const petAction=(player:Actor,pet:Animal):'Adopt'|'Feed'|'Play'=>!pet.owner?'Adopt':petFoodCount(player)>0?'Feed':'Play';

/** Phone and world interactions use the same physical reach as the server. */
export function petInteractionProblem(state:WorldState,player:Actor,pet:Animal,connected:boolean):string {
  if(pet.owner&&pet.owner!==player.id)return 'This companion already has a home.';
  if(!connected||player.online===false)return 'Reconnect to spend time with your companion.';
  if(state.speed<=0)return 'Resume time to interact with animals.';
  if(player.jailUntil>state.minutes)return 'Finish your sentence before visiting your companion.';
  if(player.hospitalUntil>state.minutes||player.needs.health<6||(player.intoxication?.blackoutUntil||0)>state.minutes)return 'Recover before interacting with animals.';
  if(player.vehicle||player.ridingVehicleId)return 'Leave your vehicle before interacting with animals.';
  const props=player.zone==='town'?STREET_PROPS:state.furniture[player.zone]||building(player.zone)?.interior.props||[];
  if(pet.zone!==player.zone||Math.hypot(pet.x-player.x,pet.y-player.y)>3)return 'Move beside your companion to interact.';
  if(!lineOfSight(player.zone,player,pet,props))return 'Move around the obstacle to reach your companion.';
  return '';
}
