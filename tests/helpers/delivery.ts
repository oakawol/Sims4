import type { Simulation } from '../../shared/sim';
import { assignedCompanyVehicle } from '../../shared/vehicle-economy';
import { chooseParkingSpot, parkingConnector } from '../../shared/parking';
import { closestOnRoad, findPath } from '../../shared/pathfinding';
import { building } from '../../shared/world';
import { movementSpeed, vehicleSpeed } from '../../shared/movement';

/** Drive with real authoritative movement commands; never set a trip distance. */
export function driveCompanyDelivery(sim: Simulation, actorId: string, destination: string): void {
  const actor=sim.state.players[actorId],vehicle=assignedCompanyVehicle(sim.state,actor);
  if(!vehicle||vehicle.driver)throw new Error('A parked assigned company vehicle is required.');
  for(const resident of Object.values(sim.state.npcs)){
    Object.assign(resident,{engagedUntil:sim.state.minutes+500});
    resident.lastMeal=Math.floor(sim.state.minutes/1440)*3+2;
  }
  const parking=chooseParkingSpot(sim.state,destination,vehicle.id),road=vehicle.parking?.road??closestOnRoad(vehicle);
  if(!parking)throw new Error('No destination parking available.');
  const pullout=parkingConnector(vehicle,road),street=findPath('town',road,parking.road,undefined,true),arrival=parkingConnector(parking.road,parking);
  if(!pullout.length||!street.length||!arrival.length)throw new Error('No real road route to the delivery destination.');
  Object.assign(actor,{zone:'town',x:vehicle.x,y:vehicle.y});
  if(!sim.command(actor.id,{type:'vehicle',vehicleId:vehicle.id})?.includes('Driving'))throw new Error('Could not board assigned company vehicle.');
  for(const point of [...pullout,...street,...arrival]){
    let guard=0;
    while(Math.hypot(actor.x-point.x,actor.y-point.y)>.02){
      if(guard++>1000)throw new Error('Delivery drive became blocked.');
      const dx=point.x-actor.x,dy=point.y-actor.y,d=Math.hypot(dx,dy);
      sim.command(actor.id,{type:'move',dx:dx/d,dy:dy/d});
      sim.tick(Math.min(.1,d/vehicleSpeed(vehicle.kind)));
    }
  }
  sim.command(actor.id,{type:'move',dx:0,dy:0});
  if(!sim.command(actor.id,{type:'vehicle'})?.includes('parked'))throw new Error('Could not park the delivery vehicle.');
  const door=building(destination)?.door,walk=door&&findPath('town',actor,door);
  if(!walk?.length)throw new Error('No footpath from the bay to the destination.');
  for(const point of walk){
    let guard=0;
    while(Math.hypot(actor.x-point.x,actor.y-point.y)>.02){
      if(guard++>1000)throw new Error('Walk from delivery parking became blocked.');
      const dx=point.x-actor.x,dy=point.y-actor.y,d=Math.hypot(dx,dy);
      sim.command(actor.id,{type:'move',dx:dx/d,dy:dy/d});sim.tick(Math.min(.1,d/movementSpeed(actor)));
    }
  }
  sim.command(actor.id,{type:'move',dx:0,dy:0});
  if(!sim.command(actor.id,{type:'enter',buildingId:destination})?.includes('Entered'))throw new Error('Could not enter the delivery address.');
}
