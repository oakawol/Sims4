import type { Actor, Point, Role, Vehicle, WorldState } from './types';
import { building } from './world';
import { chooseParkingSpot, rememberParkedVehicle } from './parking';
import { propDistance } from './work';
import { SHOWROOM_ID, VEHICLE_CATALOGUE } from './vehicle-catalogue';
import { showroomDisplayPropId } from './showroom-display';
import { vehicleUnavailableToOwner } from './vehicle-theft';
import { recordBusinessRevenue } from './community-aid';
export { SHOWROOM_ID, VEHICLE_CATALOGUE };
export const RESTAURANT_PURCHASE_PRICE = 90000;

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
  return (!vehicle.companyId || (vehicle.companyId === 'taxi' ? actor.job === 'Taxi driver' : assignedCompanyVehicle(state,actor)?.id === vehicle.id))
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
  // Overflow to a farther marked lot, never a roadside spawn.
  if (!spot) spot = chooseParkingSpot(state, companyId, id, 70);
  if (!spot) return;
  const kind = companyId === 'garage' ? 'van' : companyId === 'cafe' ? 'scooter' : companyId === 'hospital' ? 'ambulance' : companyId === 'firestation' ? 'fireengine' : 'police';
  const vehicle: Vehicle = { id, kind, name: (building(companyId)?.name || companyId) + ' assigned ' + (kind === 'van' ? 'delivery van' : kind),
    x: spot.x, y: spot.y, zone: 'town', facing: spot.facing, color: actor.color, fuel:100, health:100,
    companyId, assignedTo:actor.id, parking:spot };
  state.vehicles.push(vehicle); rememberParkedVehicle(state, vehicle, spot); return vehicle;
}
export function vehiclePurchaseStatus(state: WorldState, actor: Actor, modelId: string) {
  const model = VEHICLE_CATALOGUE.find(m => m.id === modelId);
  const blocked = (reason: string) => ({ ready:false, reason });
  if (!model) return blocked('Choose a listed showroom vehicle.');
  if (state.speed <= 0) return blocked('Resume the town before buying a vehicle.');
  if (actor.zone !== SHOWROOM_ID) return blocked('Visit the car and bike showroom to purchase.');
  const props=state.furniture[SHOWROOM_ID] || building(SHOWROOM_ID)?.interior.props || [];
  if (!props.some(p => (p.kind === 'counter' || p.id === showroomDisplayPropId(modelId)) && propDistance(actor,p) <= 2.5)) return blocked('Speak to the showroom sales counter or stand beside this display model.');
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
  spend(state,actor,model.price,'Showroom purchase: '+model.name);
  // Showroom sales are business revenue in the Community Aid tax base.
  recordBusinessRevenue(state, SHOWROOM_ID, model.price);
  const till=state.stock?.[SHOWROOM_ID]; if(till)till.cash=(till.cash||0)+model.price;
  state.vehicles.push(vehicle);rememberParkedVehicle(state,vehicle,spot);actor.lastVehiclePurchaseDay=Math.floor(state.minutes/1440);return vehicle;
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
  if(activity.startsWith('Returning ')&&['police','paramedic','firefighter'].includes(actor.role||'')){
    const kind=actor.role==='paramedic'?'ambulance':actor.role==='firefighter'?'fireengine':'police';
    return state.vehicles.find(v=>v.kind===kind&&v.assignedTo===actor.id&&(!v.driver||v.driver===actor.id));
  }
  if(emergency&&['returning','escorting'].includes(emergency.status))return undefined;
  if(currentService)return currentService;
  if(emergency&&['dispatching','responding','transporting'].includes(emergency.status))return state.vehicles.find(v=>v.id===emergency.vehicleId);
  if(actor.job==='Police officer'&&activity.includes('Patrolling')){const patrol=state.vehicles.find(v=>v.kind==='police'&&v.assignedTo===actor.id&&(!v.driver||v.driver===actor.id)&&!state.policeTeams?.some(t=>t.vehicleIds.includes(v.id)));if(patrol)return patrol;}
  if(team&&team.officerIds.indexOf(actor.id)%2===0)return state.vehicles.find(v=>v.id===team.vehicleIds[Math.floor(team.officerIds.indexOf(actor.id)/2)]);
  if(activity.startsWith('Refuelling'))return state.vehicles.find(v=>v.assignedTo===actor.id&&(!v.driver||v.driver===actor.id))||(actor.job==='Taxi driver'?state.vehicles.filter(v=>v.companyId==='taxi'&&(!v.driver||v.driver===actor.id)&&v.zone==='town').sort((x,y)=>(y.driver===actor.id?1:0)-(x.driver===actor.id?1:0)||x.fuel-y.fuel)[0]:undefined)||state.vehicles.find(v=>v.ownerId===actor.id&&!v.companyId&&!vehicleUnavailableToOwner(state,v));
  // Repair trip wahi dented/wrecked gaadi legi jiske liye actor zimmedar hai
  // (apni / assigned company / taxi / jo chala raha hai) — taxi samet.
  if(activity.startsWith('Taking vehicle to Patel Motors'))return state.vehicles
    .filter(v=>v.zone==='town'&&v.health<66&&(!v.driver||v.driver===actor.id)
      &&((v.ownerId===actor.id&&!v.companyId)||v.assignedTo===actor.id
        ||(actor.job==='Taxi driver'&&v.companyId==='taxi')||v.driver===actor.id))
    .sort((x,y)=>(y.driver===actor.id?1:0)-(x.driver===actor.id?1:0)||x.health-y.health)[0];
  const delivery=requiresDeliveryVehicle(actor,activity);
  // A taxi driver on duty stays with a city cab: after a drop-off he drives
  // the same cab back to Patel Motors (or to fuel/repairs) instead of
  // abandoning it in a bay and walking across town to the garage. Off-duty
  // journeys (home, leisure) never take a cab.
  if(actor.job==='Taxi driver'&&/Waiting for taxi fares|Returning taxi to Patel Motors|Repairing taxi|Refuelling|Serving customers/.test(activity)){
    const current=state.vehicles.find(v=>v.id===actor.vehicle&&v.driver===actor.id&&v.companyId==='taxi');
    if(current)return current;
    const reserved=new Set((state.taxiRides||[]).filter(r=>!['completed','cancelled','failed'].includes(r.stage)&&r.driverId!==actor.id).map(r=>r.vehicleId));
    return state.vehicles.filter(v=>v.companyId==='taxi'&&!v.driver&&v.zone==='town'&&v.fuel>0&&v.health>65&&!reserved.has(v.id))
      .sort((x,y)=>distance(actor,x)-distance(actor,y)||x.id.localeCompare(y.id))[0];
  }
  const company=assignedCompanyVehicle(state,actor);
  if(actor.deliveryReturn)return company?.id===actor.deliveryReturn.vehicleId ? company : undefined;
  if(delivery)return company;
  const current=state.vehicles.find(v=>v.id===actor.vehicle&&v.driver===actor.id&&(v.ownerId===actor.id||v.assignedTo===actor.id));
  if(current)return current;
  // Riders bring the same vehicle back to dispatch after handing over a parcel.
  const returningToDispatch=company?.companyId===actor.workplace&&(
    actor.job==='Food delivery rider'&&activity==='Serving customers'||actor.job==='Courier'&&activity==='Sorting delivery parcels');
  if(delivery||returningToDispatch)return company;
  // Dented/wrecked apni gaadi aam trip par nahi jayegi — sirf Patel Motors.
  return state.vehicles.find(v=>v.ownerId===actor.id&&!v.companyId&&v.health>65&&!vehicleUnavailableToOwner(state,v))||state.vehicles.find(v=>v.id==='commute-'+actor.id&&!v.companyId&&v.health>65&&!vehicleUnavailableToOwner(state,v));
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

/** Working capital the restaurant till always keeps for wages/restock. */
export const RESTAURANT_TILL_RESERVE = 500;
/** Owner's share of yesterday's after-tax revenue. */
export const RESTAURANT_OWNER_SHARE = 0.5;

/**
 * Daily owner payout, settled with yesterday's business tax: the owner
 * receives half of the cafe's after-tax revenue, paid out of the real till
 * (never minted) and capped so the till keeps its working reserve for
 * wages and restock. Idempotent per revenue day via lastPayoutDay.
 */
export function restaurantOwnerPayout(state: WorldState, revenueDay: number, revenue: number, tax: number): number {
  const business = state.businesses?.cafe;
  if (!business || revenue <= 0) return 0;
  if ((business.lastPayoutDay ?? -1) >= revenueDay) return 0;
  business.lastPayoutDay = revenueDay;
  const owner = state.players[business.ownerId] || state.npcs[business.ownerId];
  if (!owner) return 0;
  const till = state.stock?.cafe;
  const available = Math.max(0, Math.floor((till?.cash ?? 0) - RESTAURANT_TILL_RESERVE));
  const payout = Math.min(available, Math.floor(Math.max(0, revenue - tax) * RESTAURANT_OWNER_SHARE));
  if (payout <= 0) return 0;
  if (till) till.cash = (till.cash || 0) - payout;
  owner.bank += payout;
  owner.earnedIncome = (owner.earnedIncome || 0) + payout;
  business.totalPayout = (business.totalPayout || 0) + payout;
  state.ledger.push({ at: state.minutes, actor: owner.id, amount: payout, reason: 'Aangan restaurant owner payout (day ' + (revenueDay + 1) + ' profit share)' });
  state.ledger = state.ledger.slice(-500);
  return payout;
}
