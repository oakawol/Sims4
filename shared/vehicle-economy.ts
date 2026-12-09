import type { Actor, Point, Role, Vehicle, WorldState } from './types';
import { building } from './world';
import { chooseParkingSpot } from './parking';
import { isOpen, closestOnRoad } from './pathfinding';
import { propDistance } from './work';

export const SHOWROOM_ID = 'showroom';
export const RESTAURANT_PURCHASE_PRICE = 90000;
export const VEHICLE_CATALOGUE = [
  { id: 'city-scooter', name: 'City commuter scooter', kind: 'scooter', price: 6500, power: 12, topSpeed: 90, color: 0xd5b365, description: 'Affordable two-wheeler for everyday trips.' },
  { id: 'roadster-bike', name: 'Roadster motorcycle', kind: 'motorcycle', price: 12500, power: 45, topSpeed: 140, color: 0xa34d43, description: 'A personal motorbike for a longer commute.' },
  { id: 'city-hatchback', name: 'City hatchback', kind: 'hatchback', price: 28000, power: 110, topSpeed: 170, color: 0x6e93bb, description: 'A compact car to work toward.' },
  { id: 'family-sedan', name: 'Family sedan', kind: 'sedan', price: 42000, power: 150, topSpeed: 190, color: 0x73917c, description: 'A comfortable car bought with your savings.' },
  { id: 'performance-coupe', name: 'Performance coupe', kind: 'sports', price: 85000, power: 320, topSpeed: 240, color: 0xc0392b, description: 'A powerful turbo coupe for fast highway runs.' },
  { id: 'v8-muscle', name: 'V8 muscle car', kind: 'muscle', price: 140000, power: 510, topSpeed: 270, color: 0x222222, description: 'A thundering V8 muscle car with huge torque.' },
  { id: 'apex-supercar', name: 'Apex supercar', kind: 'supercar', price: 250000, power: 720, topSpeed: 320, color: 0xf1c40f, description: 'A flagship supercar: the most powerful car in the catalogue.' },
] as const;
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x,a.y-b.y);
export function companyVehicleForRole(role?: Role): string | undefined {
  return role === 'courier' ? 'garage' : role === 'police' ? 'police' : role === 'paramedic' ? 'hospital' : role === 'firefighter' ? 'firestation' : undefined;
}
function workplaceCompany(actor: Actor): string | undefined {
  return actor.job==='Food delivery rider' ? 'cafe' : actor.job === 'Courier' ? 'garage' : companyVehicleForRole(actor.role);
}
export function assignedCompanyVehicle(state: WorldState, actor: Actor): Vehicle | undefined {
  const companyId = workplaceCompany(actor);
  return companyId ? state.vehicles.find(v => v.companyId === companyId && v.assignedTo === actor.id && !v.ownerId) : undefined;
}
/** Match the authoritative driver's company, delivery and emergency restrictions. */
export function canDriveVehicle(state: WorldState, actor: Actor, vehicle: Vehicle): boolean {
  return (!vehicle.companyId || assignedCompanyVehicle(state,actor)?.id === vehicle.id)
    && (!actor.delivery || vehicle.id === actor.deliveryVehicleId)
    && (!['ambulance','fireengine','police'].includes(vehicle.kind)
      || ['police','paramedic','firefighter'].includes(actor.role || ''));
}
export function ensureCompanyVehicle(state: WorldState, actor: Actor): Vehicle | undefined {
  const companyId = workplaceCompany(actor);
  if (!companyId) return;
  const previous = assignedCompanyVehicle(state, actor);
  if (previous?.companyId === companyId) return previous;
  const id = 'company-' + companyId + '-' + actor.id;
  let spot = chooseParkingSpot(state, companyId, id);
  if(!spot&&companyId==='cafe'){
    const door=building('cafe')!.door;
    for(let radius=2;radius<24&&!spot;radius++)for(let dx=-radius;dx<=radius&&!spot;dx++)for(const dy of [-radius,radius]){const p={x:door.x+dx,y:door.y+dy};if(isOpen('town',p.x,p.y)&&!state.vehicles.some(v=>Math.hypot(v.x-p.x,v.y-p.y)<1.3)){spot={...p,road:closestOnRoad(p),facing:'down',buildingId:'cafe'};break;}}
  }
  if (!spot) return;
  const kind = companyId === 'garage' ? 'van' : companyId === 'cafe' ? 'scooter' : companyId === 'hospital' ? 'ambulance' : companyId === 'firestation' ? 'fireengine' : 'police';
  const vehicle: Vehicle = { id, kind, name: (building(companyId)?.name || companyId) + ' assigned ' + (kind === 'van' ? 'delivery van' : kind),
    x: spot.x, y: spot.y, zone: 'town', facing: spot.facing, color: actor.color, fuel:100, health:100,
    companyId, assignedTo:actor.id, parking:spot };
  state.vehicles.push(vehicle); return vehicle;
}
export function vehiclePurchaseStatus(state: WorldState, actor: Actor, modelId: string) {
  const model = VEHICLE_CATALOGUE.find(m => m.id === modelId);
  const blocked = (reason: string) => ({ ready:false, reason });
  if (!model) return blocked('Choose a listed showroom vehicle.');
  if (state.speed <= 0) return blocked('Resume the town before buying a vehicle.');
  if (actor.zone !== SHOWROOM_ID) return blocked('Visit the car and bike showroom to purchase.');
  const props=state.furniture[SHOWROOM_ID] || building(SHOWROOM_ID)?.interior.props || [];
  if (!props.some(p => p.kind === 'counter' && propDistance(actor,p) <= 2.5)) return blocked('Speak to the showroom sales counter.');
  if (actor.vehicle || actor.taskUntil) return blocked('Park and finish your work task before buying.');
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes) return blocked('You are unavailable to visit the showroom.');
  if (state.vehicles.some(v => v.ownerId === actor.id && v.modelId === modelId)) return blocked('You already own this model.');
  if (actor.cash + actor.bank < model.price) return blocked('Save enough cash and bank funds for this vehicle.');
  if (!chooseParkingSpot(state, SHOWROOM_ID, 'purchase-' + actor.id)) return blocked('The showroom parking area is full. Try later.');
  return { ready:true, reason:'Pay using cash, then bank savings. Collect your vehicle outside.' };
}
function spend(state: WorldState, actor: Actor, amount: number, reason: string) {
  const cash=Math.min(actor.cash,amount); actor.cash-=cash;actor.bank-=amount-cash;
  state.ledger.push({at:state.minutes,actor:actor.id,amount:-amount,reason});
}
function buy(state: WorldState, actor: Actor, modelId: string, destination=SHOWROOM_ID): Vehicle | undefined {
  const model = VEHICLE_CATALOGUE.find(m => m.id === modelId);if(!model || actor.cash+actor.bank<model.price)return;
  if(state.vehicles.some(v=>v.ownerId===actor.id&&v.modelId===modelId))return;
  const id = 'owned-' + actor.id + '-' + model.id;
  const spot=chooseParkingSpot(state,destination,id);if(!spot)return;
  const vehicle:Vehicle={id,kind:model.kind,name:actor.name.split(' ')[0]+"'s "+model.name,color:model.color,
    x:spot.x,y:spot.y,zone:'town',facing:spot.facing,fuel:100,health:100,parking:spot,ownerId:actor.id,modelId:model.id,power:model.power,topSpeed:model.topSpeed,purchasedAt:state.minutes};
  spend(state,actor,model.price,'Showroom purchase: '+model.name);state.vehicles.push(vehicle);actor.lastVehiclePurchaseDay=Math.floor(state.minutes/1440);return vehicle;
}
export function purchaseVehicle(state: WorldState, actor: Actor, modelId: string): string {
  const status=vehiclePurchaseStatus(state,actor,modelId);if(!status.ready)return status.reason;
  const vehicle=buy(state,actor,modelId);return vehicle ? 'Purchased '+vehicle.name+'. Your vehicle is parked outside the showroom.' : 'A parking space is no longer available.';
}
/** A parcel is collected only while its own workplace ride is parked at dispatch. */
export function beginDeliveryTrip(state:WorldState, actor:Actor):string|undefined {
  const vehicle=ensureCompanyVehicle(state,actor);
  if(!vehicle||!['garage','cafe'].includes(vehicle.companyId!))return 'Your workplace has no free assigned delivery vehicle. Return to dispatch.';
  if(actor.zone!==vehicle.companyId||actor.vehicle)return 'Collect deliveries on foot at your own workplace dispatch.';
  if(vehicle.driver)return 'Park your assigned workplace vehicle before collecting a delivery.';
  if(vehicle.fuel<=0||vehicle.health<5)return 'Your assigned workplace vehicle needs fuel or repairs.';
  const dispatch=building(vehicle.companyId!);
  if(vehicle.zone!=='town'||!dispatch||distance(vehicle,dispatch.door)>28)return 'Bring your assigned workplace delivery vehicle back near dispatch before collecting.';
  actor.deliveryVehicleId=vehicle.id;
  actor.deliveryTrip={vehicleId:vehicle.id,distance:0,collectedAt:state.minutes,pickup:{x:vehicle.x,y:vehicle.y}};
}
export function deliveryVehicleProblem(state:WorldState, actor:Actor, destination?:string|Point):string|undefined {
  const vehicle=assignedCompanyVehicle(state,actor),trip=actor.deliveryTrip;
  if(!vehicle||!['garage','cafe'].includes(vehicle.companyId!)||!trip||trip.vehicleId!==vehicle.id||actor.deliveryVehicleId!==vehicle.id)return 'Use your assigned workplace delivery vehicle for this parcel.';
  const minimum=trip.pickup?Math.max(2,distance(trip.pickup,vehicle)-.5):2;
  if(!Number.isFinite(trip.distance)||trip.distance<minimum||!trip.lastDrivenPosition||distance(trip.lastDrivenPosition,vehicle)>.1)return 'Drive the parcel using your assigned workplace vehicle before handing it over.';
  if(actor.vehicle||vehicle.driver||vehicle.zone!=='town')return 'Park your assigned delivery vehicle before handing over the parcel.';
  const address=destination??actor.delivery;
  const point=typeof address==='string'?building(address)?.door:address;
  if(point&&distance(vehicle,point)>28)return 'Park your assigned workplace vehicle near the delivery destination.';
}
export function recordDeliveryDrive(actor:Actor,vehicle:Vehicle,travelled:number) {
  const trip=actor.deliveryTrip;
  if(trip?.vehicleId!==vehicle.id||actor.deliveryVehicleId!==vehicle.id||!vehicle.companyId||vehicle.ownerId||vehicle.assignedTo!==actor.id||actor.vehicle!==vehicle.id||vehicle.driver!==actor.id||actor.zone!=='town'||vehicle.zone!=='town'||!Number.isFinite(travelled)||travelled<=0||travelled>=30)return;
  // The simulator calls this before updating the vehicle's old position. Reject a
  // discontinuity between steps rather than crediting a relocated saved vehicle.
  const previous=trip.lastDrivenPosition??trip.pickup;
  if(previous&&distance(previous,vehicle)>.1)return;
  trip.pickup??={x:vehicle.x,y:vehicle.y};
  trip.distance=(Number.isFinite(trip.distance)?trip.distance:0)+travelled;
  trip.lastDrivenPosition={x:actor.x,y:actor.y};
}
export function requiresDeliveryVehicle(actor:Actor,activity:string):boolean {
  return !!actor.deliveryTrip || !!actor.deliveryReturn || /Delivering|Collecting a restaurant meal delivery/i.test(activity);
}
export function journeyVehicle(state:WorldState,actor:Actor,activity:string):Vehicle|undefined {
  const emergency=state.incidents.find(i=>i.responderId===actor.id&&i.vehicleId&&!['resolved','treated','extinguished'].includes(i.status));
  const team=state.policeTeams?.find(t=>t.officerIds.includes(actor.id));
  const currentService=state.vehicles.find(v=>v.id===actor.vehicle&&v.driver===actor.id&&['police','ambulance','fireengine'].includes(v.kind));
  if(emergency&&['returning','escorting'].includes(emergency.status))return undefined;
  if(currentService)return currentService;
  if(emergency&&['dispatching','responding','transporting'].includes(emergency.status))return state.vehicles.find(v=>v.id===emergency.vehicleId);
  if(actor.job==='Police officer'&&activity.includes('Patrolling')){const patrol=state.vehicles.find(v=>v.kind==='police'&&v.assignedTo===actor.id&&(!v.driver||v.driver===actor.id)&&!state.policeTeams?.some(t=>t.vehicleIds.includes(v.id)));if(patrol)return patrol;}
  if(team&&team.officerIds.indexOf(actor.id)%2===0)return state.vehicles.find(v=>v.id===team.vehicleIds[Math.floor(team.officerIds.indexOf(actor.id)/2)]);
  const delivery=requiresDeliveryVehicle(actor,activity);
  const company=assignedCompanyVehicle(state,actor);
  if(actor.deliveryReturn)return company?.id===actor.deliveryReturn.vehicleId ? company : undefined;
  if(delivery)return company;
  const current=state.vehicles.find(v=>v.id===actor.vehicle&&v.driver===actor.id&&(v.ownerId===actor.id||v.assignedTo===actor.id));
  if(current)return current;
  // Riders bring the same vehicle back to dispatch after handing over a parcel.
  const returningToDispatch=company?.companyId===actor.workplace&&(
    actor.job==='Food delivery rider'&&activity==='Serving customers'||actor.job==='Courier'&&activity==='Sorting delivery parcels');
  if(delivery||returningToDispatch)return company;
  return state.vehicles.find(v=>v.ownerId===actor.id&&!v.companyId)||state.vehicles.find(v=>v.id==='commute-'+actor.id&&!v.companyId);
}
export function purchaseRestaurant(state:WorldState,actor:Actor):string {
  if(state.businesses?.cafe)return 'Aangan restaurant already has an owner.';
  if(actor.zone!=='cafe')return 'Visit Aangan restaurant to discuss the business purchase.';
  if(actor.cash+actor.bank<RESTAURANT_PURCHASE_PRICE)return 'The restaurant costs '+RESTAURANT_PURCHASE_PRICE+'. Save more capital first.';
  spend(state,actor,RESTAURANT_PURCHASE_PRICE,'Purchased Aangan restaurant business');
  (state.businesses||={}).cafe={ownerId:actor.id,purchasedAt:state.minutes,price:RESTAURANT_PURCHASE_PRICE,revenueCursor:state.minutes};
  return 'You now own Aangan restaurant. Staff continue serving the whole town.';
}
/** Saved wages accumulate; purchases never mint money or erase established vehicles. */
export function vehicleEconomyTick(state:WorldState) {
  const day=Math.floor(state.minutes/1440);if(state.lastVehicleEconomyDay===day)return;
  state.lastVehicleEconomyDay=day;
  const residents=Object.values(state.npcs).sort((a,b)=>a.id.localeCompare(b.id));
  for(const actor of residents){
    const earned=actor.earnedIncome||0;
    if(day<2||earned<1300||actor.debt||state.vehicles.some(v=>v.ownerId===actor.id&&!v.companyId))continue;
    const choices=VEHICLE_CATALOGUE.filter(m=>m.price<=earned+4500&&m.price+1200<=actor.cash+actor.bank);
    const model=choices.at(-1);if(!model)continue;
    if((Array.from(actor.id).reduce((n,c)=>n+c.charCodeAt(0),0)+day)%3)continue;
    const vehicle=buy(state,actor,model.id,actor.home);
    if(vehicle)state.news.push({id:'vehicle-'+actor.id+'-'+day,title:actor.name+' bought a vehicle',body:'After saving wages, '+actor.name+' bought a '+model.name+' from the town showroom.',at:state.minutes});
  }
  if(day>=14&&!state.businesses?.cafe){
    const buyer=residents.filter(a=>(a.earnedIncome||0)>=RESTAURANT_PURCHASE_PRICE&&a.cash+a.bank>=RESTAURANT_PURCHASE_PRICE+2000).sort((a,b)=>b.cash+b.bank-a.cash-a.bank)[0];
    if(buyer){spend(state,buyer,RESTAURANT_PURCHASE_PRICE,'Purchased Aangan restaurant business');(state.businesses||={}).cafe={ownerId:buyer.id,purchasedAt:state.minutes,price:RESTAURANT_PURCHASE_PRICE,revenueCursor:state.minutes};state.news.push({id:'restaurant-owner-'+day,title:'Aangan has a new local owner',body:buyer.name+' invested earned savings in the restaurant. The town still shares one restaurant.',at:state.minutes});}
  }
}
