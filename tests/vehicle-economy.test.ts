import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, freshNeeds } from '../shared/world';
import { assignedCompanyVehicle, beginDeliveryTrip, deliveryVehicleProblem, ensureCompanyVehicle, journeyVehicle, recordDeliveryDrive, RESTAURANT_PURCHASE_PRICE, VEHICLE_CATALOGUE, vehicleEconomyTick } from '../shared/vehicle-economy';
import { workstationApproach } from '../shared/workplace';
import { driveCompanyDelivery } from './helpers/delivery';

function town(){const s=new Simulation();s.addPlayer('p','Vehicle buyer','female');s.state.minutes=800;s.state.eventsEnabled=false;return s;}
function dispatch(s:Simulation){
  const p=s.state.players.p;s.command(p.id,{type:'job',role:'courier'});
  const desk=s.state.furniture.garage.find(p=>p.kind==='desk')!;
  Object.assign(p,{zone:'garage',...building('garage')!.interior.spawn});
  Object.assign(p,workstationApproach(s.state,p,desk,'garage'));
  return p;
}
function atSalesCounter(s:Simulation){
  const p=s.state.players.p,counter=s.state.furniture.showroom.find(p=>p.kind==='counter')!;
  Object.assign(p,{zone:'showroom',...building('showroom')!.interior.spawn});
  Object.assign(p,workstationApproach(s.state,p,counter,'showroom'));return p;
}

describe('earned vehicle and business ownership',()=>{
  it.each(VEHICLE_CATALOGUE)('sells only the listed $name for its exact catalog price and preserves the purchase on reload',model=>{
    const s=town(),p=atSalesCounter(s);p.cash=1000;p.bank=model.price+500;
    const total=p.cash+p.bank;
    expect(s.command(p.id,{type:'vehiclePurchase',modelId:model.id})).toContain('Purchased');
    expect(p.cash+p.bank).toBe(total-model.price);expect(p.cash).toBe(0);
    const owned=s.state.vehicles.find(v=>v.ownerId===p.id)!;
    expect(owned).toMatchObject({kind:model.kind,modelId:model.id,parking:{buildingId:'showroom'}});
    expect(owned.companyId).toBeUndefined();
    expect(s.command(p.id,{type:'vehiclePurchase',modelId:model.id})).toContain('already own');
    const saved=new Simulation(structuredClone(s.state));expect(saved.state.vehicles.filter(v=>v.ownerId===p.id)).toEqual([owned]);
    expect(s.state.ledger.filter(l=>l.actor===p.id&&l.reason.startsWith('Showroom purchase:'))).toEqual([expect.objectContaining({amount:-model.price})]);
  });
  it('requires a showroom visit, the sales counter, a real model, and sufficient money',()=>{
    const s=town(),p=s.state.players.p,vehicleCount=s.state.vehicles.length,total=p.cash+p.bank;
    expect(s.command(p.id,{type:'vehiclePurchase',modelId:'free-car'})).toContain('listed');
    expect(s.command(p.id,{type:'vehiclePurchase',modelId:'city-scooter'})).toContain('Visit');
    Object.assign(p,{zone:'showroom',x:23,y:15});
    expect(s.command(p.id,{type:'vehiclePurchase',modelId:'city-scooter'})).toContain('counter');
    atSalesCounter(s);expect(s.command(p.id,{type:'vehiclePurchase',modelId:'city-scooter'})).toContain('Save enough');
    expect(s.state.vehicles.length).toBe(vehicleCount);expect(p.cash+p.bank).toBe(total);
  });
  it('starts with two private commuters and cannot turn a large starting balance into unearned NPC purchases',()=>{
    const s=town(),privateFleet=s.state.vehicles.filter(v=>v.ownerId&&!v.companyId);
    expect(privateFleet.map(v=>v.ownerId).sort()).toEqual(['rahul','vikram']);
    for(const a of Object.values(s.state.npcs)){a.cash=1000000;a.bank=0;a.earnedIncome=0;}
    for(let day=0;day<20;day++){s.state.minutes=day*1440+800;vehicleEconomyTick(s.state);}
    expect(s.state.vehicles.filter(v=>v.ownerId&&!v.companyId)).toEqual(privateFleet);
    expect(s.state.businesses?.cafe).toBeUndefined();
  });
  it('converts saved wages into one affordable personal vehicle, leaving a reserve and the company fleet intact',()=>{
    const s=town(),a=s.state.npcs.ananya,company=structuredClone(s.state.vehicles.filter(v=>v.companyId));
    a.cash=10000;a.bank=0;a.earnedIncome=2000;
    for(let day=0;day<2;day++){s.state.minutes=day*1440+800;vehicleEconomyTick(s.state);}
    expect(s.state.vehicles.some(v=>v.ownerId===a.id)).toBe(false);
    for(let day=2;day<8;day++){s.state.minutes=day*1440+800;vehicleEconomyTick(s.state);}
    expect(s.state.vehicles.filter(v=>v.ownerId===a.id)).toEqual([expect.objectContaining({modelId:'city-scooter',ownerId:a.id})]);
    expect(a.cash+a.bank).toBe(3500);expect(a.earnedIncome).toBe(2000);
    expect(s.state.vehicles.filter(v=>v.companyId)).toEqual(company);
    expect(s.state.ledger.filter(l=>l.actor===a.id&&l.reason.startsWith('Showroom purchase:'))).toHaveLength(1);
  });
  it('records real daily wages before a resident can buy, without minting a purchase balance',()=>{
    const s=town(),a=s.state.npcs.ananya;
    for(const n of Object.values(s.state.npcs))Object.assign(n,{engagedUntil:100000,lastMeal:999});
    Object.assign(a,{zone:'office',x:3,y:5.7,cash:3500,bank:3000,earnedIncome:0});
    for(let day=0;day<3;day++){
      s.state.minutes=day*1440+600;
      // This fixture jumps over evenings and nights. Start each sampled shift
      // rested and fed so only real duty wages fund the vehicle purchase.
      a.needs=freshNeeds();delete a.urgentNeed;
      for(let part=0;part<4;part++)s.tick(60);
    }
    expect(a.earnedIncome).toBe(4200); // 3 days at the raised ₹1,400/day office salary
    expect(s.state.ledger.filter(l=>l.actor===a.id&&l.reason==='Daily wages').reduce((sum,l)=>sum+l.amount,0)).toBe(4200);
    for(let day=3;day<7;day++){s.state.minutes=day*1440+800;vehicleEconomyTick(s.state);}
    expect(s.state.vehicles.filter(v=>v.ownerId===a.id)).toHaveLength(1);
    expect(a.cash+a.bank).toBe(4200); // initial 6500 + earned 4200 - showroom 6500
  });
  it('allows one restaurant investment only after earned capital and the progression gate',()=>{
    const s=town(),a=s.state.npcs.ananya;a.cash=RESTAURANT_PURCHASE_PRICE+5000;a.bank=0;a.earnedIncome=RESTAURANT_PURCHASE_PRICE;
    s.state.minutes=13*1440+800;vehicleEconomyTick(s.state);expect(s.state.businesses?.cafe).toBeUndefined();
    // Keep this investor focused on the business by giving her an established ride.
    s.state.vehicles.push({...structuredClone(s.state.vehicles.find(v=>v.ownerId==='rahul')!),id:'investor-car',ownerId:a.id});
    a.cash=RESTAURANT_PURCHASE_PRICE+5000;
    s.state.minutes=14*1440+800;vehicleEconomyTick(s.state);
    expect(s.state.businesses?.cafe).toMatchObject({ownerId:a.id,price:RESTAURANT_PURCHASE_PRICE});expect(a.cash).toBe(5000);
    s.state.minutes+=1440;vehicleEconomyTick(s.state);expect(a.cash).toBe(5000);
    expect(s.state.ledger.filter(l=>l.reason==='Purchased Aangan restaurant business')).toHaveLength(1);
  });
});

describe('assigned workplace delivery rides',()=>{
  it('requires the assigned ride parked at dispatch before collecting, without replacing a distant or broken ride',()=>{
    const s=town(),p=dispatch(s),v=assignedCompanyVehicle(s.state,p)!,count=s.state.vehicles.length,original={x:v.x,y:v.y};
    Object.assign(v,{x:125,y:95});expect(s.command(p.id,{type:'work'})).toContain('back near dispatch');expect(p.delivery).toBeUndefined();
    Object.assign(v,original);v.fuel=0;expect(s.command(p.id,{type:'work'})).toContain('fuel or repairs');
    expect(ensureCompanyVehicle(s.state,p)).toBe(v);expect(s.state.vehicles.length).toBe(count);
  });
  it('rejects personal, stolen, and other workers vehicles for a collected parcel',()=>{
    const s=town(),p=dispatch(s);expect(s.command(p.id,{type:'work'})).toContain('Parcel collected');
    const own={...structuredClone(s.state.vehicles.find(v=>v.id==='hatchback')!),id:'personal',ownerId:p.id};s.state.vehicles.push(own);
    for(const v of [own,s.state.vehicles.find(v=>v.id==='scooter')!,s.state.vehicles.find(v=>v.companyId==='cafe')!]){
      Object.assign(p,{zone:'town',x:v.x,y:v.y});
      expect(s.command(p.id,{type:'vehicle',vehicleId:v.id})).toMatch(/assigned/);expect(p.vehicle).toBeUndefined();
    }
    expect(journeyVehicle(s.state,p,'Delivering a restaurant meal')).toBe(assignedCompanyVehicle(s.state,p));
  });
  it('does not credit walking, an unassigned driver, forged distance, or teleporting a parked vehicle',()=>{
    const s=town(),p=dispatch(s);s.command(p.id,{type:'work'});const v=assignedCompanyVehicle(s.state,p)!;
    recordDeliveryDrive(p,v,20);expect(p.deliveryTrip!.distance).toBe(0);
    p.deliveryTrip!.distance=1000;expect(deliveryVehicleProblem(s.state,p)).toContain('Drive the parcel');p.deliveryTrip!.distance=0;
    Object.assign(p,{zone:'town',x:v.x,y:v.y,vehicle:v.id});v.driver='another-worker';recordDeliveryDrive(p,v,5);expect(p.deliveryTrip!.distance).toBe(0);
    delete p.vehicle;delete v.driver;
    const pickup={x:v.x,y:v.y};v.x+=5;Object.assign(p,{zone:'town',x:v.x,y:v.y,vehicle:v.id});v.driver=p.id;recordDeliveryDrive(p,v,5);expect(p.deliveryTrip!.distance).toBe(0);
    Object.assign(v,pickup);delete p.vehicle;delete v.driver;
    driveCompanyDelivery(s,p.id,p.delivery!);expect(deliveryVehicleProblem(s.state,p)).toBeUndefined();
    const parked={x:v.x,y:v.y};v.x+=.5;expect(deliveryVehicleProblem(s.state,p)).toContain('Drive the parcel');Object.assign(v,parked);
    v.driver='other';expect(deliveryVehicleProblem(s.state,p)).toContain('Park your assigned');delete v.driver;
  });
  it('does not allow retaining a former employers company vehicle after changing jobs',()=>{
    const s=town(),p=dispatch(s),v=assignedCompanyVehicle(s.state,p)!;
    s.command(p.id,{type:'job',role:'coder'});Object.assign(p,{zone:'town',x:v.x,y:v.y});
    expect(assignedCompanyVehicle(s.state,p)).toBeUndefined();expect(s.command(p.id,{type:'vehicle',vehicleId:v.id})).toContain('another employee');
    Object.assign(p,{zone:'garage'});expect(beginDeliveryTrip(s.state,p)).toContain('no free assigned');
  });
});
