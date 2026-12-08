import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { PetService } from '../shared/pets';
import { building } from '../shared/world';
import { isOpen, lineOfSight } from '../shared/pathfinding';

function town(){
  const sim=new Simulation(),player=sim.addPlayer('owner','Companion owner','female');
  sim.state.minutes=600;sim.state.eventsEnabled=false;sim.state.npcs={};sim.state.vehicles=[];
  sim.state.gangs!.nextClashAt=1e9;
  sim.state.animals=sim.state.animals.slice(0,1);
  const pet=sim.state.animals[0];
  Object.assign(player,{zone:'town',x:50,y:30,rentDue:1e9,inventory:{petfood:2}});
  Object.assign(pet,{zone:'town',x:51,y:30,hunger:20});
  return {sim,player,pet};
}

describe('physical in-game companions',()=>{
  it('adopts once, preserves ownership through reload, and feeds exactly one carried portion',()=>{
    const {sim,player,pet}=town(),other=sim.addPlayer('other','Neighbour','male');
    Object.assign(other,{zone:player.zone,x:player.x,y:player.y,inventory:{petfood:1}});
    expect(sim.command(player.id,{type:'pet',animalId:pet.id})).toContain('companion');
    expect(pet.owner).toBe(player.id);
    expect(sim.command(other.id,{type:'pet',animalId:pet.id})).toContain('already has a home');
    expect(other.inventory.petfood).toBe(1);
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id],companion=restored.state.animals[0];
    restored.state.npcs={};restored.state.vehicles=[];
    expect(companion.owner).toBe(player.id);
    expect(restored.command(saved.id,{type:'pet',animalId:companion.id})).toContain('enjoyed');
    expect(saved.inventory.petfood).toBe(1);expect(companion.hunger).toBe(100);expect(companion.activity).toBe('Eating');
    restored.tick(.25);expect(companion.activity).toBe('Eating');
    const eatingReload=new Simulation(structuredClone(restored.state));
    expect(eatingReload.state.animals[0].activity).toBe('Eating');
    eatingReload.tick(.25);expect(eatingReload.state.animals[0].activity).toBe('Eating');
    restored.state.speed=0;
    restored.command(saved.id,{type:'pet',animalId:companion.id});expect(saved.inventory.petfood).toBe(1);
  });

  it('requires an unobstructed physical interaction instead of adopting or feeding through a wall',()=>{
    const {sim,player,pet}=town();
    Object.assign(player,{zone:'gang_malwa',x:13,y:6});Object.assign(pet,{zone:'gang_malwa',x:11.3,y:6});
    expect(lineOfSight(player.zone,player,pet,sim.state.furniture[player.zone])).toBe(false);
    sim.command(player.id,{type:'pet',animalId:pet.id});expect(pet.owner).toBeUndefined();
    Object.assign(player,{x:11.3,y:7.5});
    sim.command(player.id,{type:'pet',animalId:pet.id});expect(pet.owner).toBe(player.id);
    Object.assign(player,{x:13,y:6});
    sim.command(player.id,{type:'pet',animalId:pet.id});expect(player.inventory.petfood).toBe(2);expect(pet.hunger).toBe(20);
    Object.assign(player,{x:11.3,y:7.5});
    sim.command(player.id,{type:'pet',animalId:pet.id});expect(player.inventory.petfood).toBe(1);expect(pet.hunger).toBe(100);
  });

  it('stays at home when the owner walks away, visits a cafe, drives or takes a taxi',()=>{
    const {sim,player,pet}=town();
    sim.command(player.id,{type:'pet',animalId:pet.id});
    Object.assign(pet,{zone:player.home,...pet.home});
    const service=new PetService(sim.state),home={zone:pet.zone,x:pet.x,y:pet.y};
    for(const away of [
      {zone:'town',x:50,y:30},
      {zone:'cafe',x:16,y:24},
      {zone:'town',x:80,y:60,vehicle:'owned-car'},
      {zone:'town',x:90,y:60,ridingVehicleId:'taxi'},
    ]){
      delete player.vehicle;delete player.ridingVehicleId;
      Object.assign(player,away);
      for(let i=0;i<40;i++){sim.state.minutes+=.25;service.tick(.25);}
      expect({zone:pet.zone,x:pet.x,y:pet.y}).toEqual(home);
      expect(pet.activity).not.toMatch(/following/i);
    }
  });

  it('walks through the home entrance after adoption instead of following the owner into a cafe',()=>{
    const {sim,player,pet}=town(),home=building(player.home)!;
    sim.command(player.id,{type:'pet',animalId:pet.id});
    expect(pet.homeZone).toBe(home.id);
    expect(pet.activity).not.toMatch(/following/i);
    Object.assign(player,{zone:'cafe',...building('cafe')!.interior.spawn});
    Object.assign(pet,{zone:'town',x:home.door.x-8,y:home.door.y});
    expect(isOpen(pet.zone,pet.x,pet.y)).toBe(true);
    const service=new PetService(sim.state);
    service.tick(.25);expect(pet.zone).toBe('town');
    for(let i=0;i<150&&pet.zone!==home.id;i++){
      const old={zone:pet.zone,x:pet.x,y:pet.y};service.tick(.25);
      if(old.zone===pet.zone)expect(Math.hypot(pet.x-old.x,pet.y-old.y)).toBeLessThanOrEqual(.451);
    }
    expect(pet.zone).toBe(home.id);
    expect(isOpen(pet.zone,pet.x,pet.y,sim.state.furniture[pet.zone])).toBe(true);
    expect(Math.hypot(pet.x-pet.home.x,pet.y-pet.home.y)).toBeLessThan(3);
    expect(player.zone).toBe('cafe');
  });

  it('sends an old saved following pet toward home through the real room exit without resetting care',()=>{
    const {sim,player,pet}=town(),room=building('cafe')!;
    sim.command(player.id,{type:'pet',animalId:pet.id});
    Object.assign(player,{zone:room.id,...room.interior.spawn});
    Object.assign(pet,{zone:room.id,x:2,y:24,activity:'Following '+player.name,hunger:62});
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.animals[0];
    expect(saved.owner).toBe(player.id);expect(saved.hunger).toBe(62);
    expect(saved.zone).toBe(room.id);expect(saved.activity).not.toMatch(/following/i);
    const service=new PetService(restored.state);
    service.tick(.25);expect(saved.zone).toBe(room.id);
    for(let i=0;i<150&&saved.zone===room.id;i++){
      const old={zone:saved.zone,x:saved.x,y:saved.y};service.tick(.25);
      if(old.zone===saved.zone)expect(Math.hypot(saved.x-old.x,saved.y-old.y)).toBeLessThanOrEqual(.451);
    }
    expect(saved.zone).toBe('town');
    expect(Math.hypot(saved.x-room.door.x,saved.y-room.door.y)).toBeLessThan(3);
    expect(saved.homeZone).toBe(restored.state.players[player.id].home);
    expect(saved.hunger).toBeLessThan(62);
  });

  it('returns home while its owner is offline without consuming hunger through reload',()=>{
    const {sim,player,pet}=town(),home=building(player.home)!;
    sim.command(player.id,{type:'pet',animalId:pet.id});
    sim.addPlayer('friend','Keeps town running','male');
    Object.assign(pet,{zone:'town',x:home.door.x-8,y:home.door.y});
    sim.setOnline(player.id,false);
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.animals[0],hunger=saved.hunger;
    const service=new PetService(restored.state);
    for(let i=0;i<150&&saved.zone!==home.id;i++)service.tick(.25);
    expect(saved.zone).toBe(home.id);expect(saved.hunger).toBe(hunger);
    expect(saved.activity).not.toMatch(/following/i);
    restored.setOnline(player.id,true);service.tick(1);
    expect(saved.hunger).toBeLessThan(hunger);
  });
});
