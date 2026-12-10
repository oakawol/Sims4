import { describe, expect, it } from 'vitest';
import { ensureGangWorld, GANGS, UNDERGROUND_ROOMS } from '../shared/gang-world';
import { assignedBed, bedFoot } from '../shared/beds';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import { building, createState, TOWN } from '../shared/world';
import { buildingWaypoint, gangWaypoint, navigationView, resolveWaypoint, townPoint } from '../client/navigation';
import { propDistance } from '../shared/work';
import { Simulation } from '../shared/sim';
import { LocalMovement } from '../client/movement';
import { sleepingBed } from '../shared/beds';

describe('underground gang homes',()=>{
  it('adds dedicated crews and rooms once without moving associates, replenishing stock or touching saved surface furniture',()=>{
    const state=createState(),associates=structuredClone(['dev','rohan','deepak','ravi'].map(id=>state.npcs[id]));
    const surface=structuredClone(state.furniture),population=Object.keys(state.npcs).length;
    state.players.p={...structuredClone(state.npcs.rahul),id:'p',gang:'malwa',online:true};
    expect(ensureGangWorld(state)).toBe(true);
    expect(Object.keys(state.npcs)).toHaveLength(population+16);
    for(const [id,props]of Object.entries(surface))expect(state.furniture[id],id).toEqual(props);
    expect(['dev','rohan','deepak','ravi'].map(id=>state.npcs[id])).toEqual(associates);
    expect(state.players.p.gangCareer).toBeUndefined();
    const room=GANGS.malwa.roomId;
    state.stock[room].ingredients=0;state.npcs.malwa_lab.cash=17;
    state.furniture[room].push({id:'custom-decor',kind:'plant',name:'Saved decoration',x:18,y:19});
    const saved=structuredClone(state);
    expect(ensureGangWorld(state)).toBe(false);expect(state).toEqual(saved);
    expect(ensureGangWorld(saved)).toBe(false);
    expect(saved.stock[room].ingredients).toBe(0);expect(saved.npcs.malwa_lab.cash).toBe(17);
  });

  it('keeps hatches off surface plots and provides reachable individual beds, lab, kitchen, bathroom and return routes',()=>{
    const state=createState();ensureGangWorld(state);
    for(const gang of Object.values(GANGS)){
      const room=building(gang.roomId)!,props=state.furniture[room.id],crew=Object.values(state.npcs).filter(actor=>actor.gangResident?.gang===gang.id);
      expect(TOWN.buildings.some(place=>place.id===room.id)).toBe(false);
      expect(UNDERGROUND_ROOMS).toContain(room);
      expect(isOpen('town',gang.entrance.x,gang.entrance.y)).toBe(true);
      expect(findPath('town',building('garage')!.door,gang.entrance).length).toBeGreaterThan(0);
      expect(room.door).toEqual(gang.entrance);expect(crew).toHaveLength(8);
      // Intentional 8/8 design: leader + 4 lab = 5 makers, 3 runners sell.
      expect(crew.filter(actor=>actor.gangResident?.duty==='runner')).toHaveLength(3);
      expect(crew.filter(actor=>actor.gangResident?.duty!=='runner')).toHaveLength(5);
      expect(new Set(crew.map(actor=>assignedBed(actor,props,crew)?.id)).size).toBe(8);
      for(const actor of crew){
        const bed=assignedBed(actor,props,crew)!;
        expect(findPath(room.id,room.interior.spawn,bedFoot(bed),props).length,bed.id).toBeGreaterThan(0);
        expect(actor.salary).toBe(1400);expect(actor.home).toBe(room.id);expect(actor.shift).toEqual([1200,1800]);
      }
      for(const kind of ['workbench','counter','stove','fridge','sink','toilet','shower']){
        const prop=props.find(prop=>prop.kind===kind)!;
        const approach=standAt(room.id,{x:prop.x,y:prop.y+(prop.h||1)+.7},props);
        expect(findPath(room.id,room.interior.spawn,approach,props).length,`${room.id}:${kind}`).toBeGreaterThan(0);
      }
      const player={...state.npcs[gang.recruiterId],id:'visitor',zone:room.id,x:16,y:17};
      expect(townPoint(player)).toEqual(gang.entrance);
      expect(gangWaypoint(gang.id)?.buildingId).toBe(room.id);
      expect(buildingWaypoint(room.id)?.x).toBe(gang.entrance.x);
      const toTown=navigationView(state,player,{x:60,y:57,zone:'town',label:'Street'});
      expect(toTown.route.length).toBeGreaterThan(0);expect(toTown.instruction).toMatch(/Exit/);
    }
  });

  it('matches predicted walking with server collision through stairs and against concrete partitions',()=>{
    const sim=new Simulation();const player=sim.addPlayer('walker','Basement walker','female');
    sim.state.eventsEnabled=false;sim.state.speed=1;sim.state.minutes=500;sim.state.npcs={};
    const cases=[
      {x:16,y:22,dx:0,dy:-1,open:true},
      {x:11,y:6,dx:1,dy:0,open:false},
      {x:22,y:7,dx:0,dy:-1,open:false},
    ];
    for(const gang of Object.values(GANGS))for(const entry of cases){
      Object.assign(player,{zone:gang.roomId,x:entry.x,y:entry.y});
      for(let step=0;step<12;step++){
        const predicted=new LocalMovement();predicted.receive(player,sim.state,0);
        predicted.update(sim.state,entry.dx,entry.dy,100,100,true);
        sim.command(player.id,{type:'move',dx:entry.dx,dy:entry.dy});sim.tick(.1);
        expect(predicted.pose!.x).toBeCloseTo(player.x,6);expect(predicted.pose!.y).toBeCloseTo(player.y,6);
      }
      if(entry.open)expect(player.y).toBeLessThan(20);
      else if(entry.dx)expect(player.x).toBeLessThan(11.75);
      else expect(player.y).toBeGreaterThan(5.9);
    }
  });

  it('enables the Work shortcut for a gang career and routes through the secret hatch to the job counter or active lab',()=>{
    const state=createState();ensureGangWorld(state);
    const gang=GANGS.malwa,room=building(gang.roomId)!;
    const player={...structuredClone(state.npcs.rahul),id:'gang-worker',role:undefined,workplace:gang.roomId,gangCareer:{gang:gang.id,joinedAt:1300},
      discoveredGangs:[gang.id],zone:'town',x:96,y:45};
    const exterior=navigationView(state,player);
    expect(exterior.workWaypoint).toMatchObject({buildingId:gang.roomId,kind:'work',followJob:true});
    expect(exterior.work).toEqual(gang.entrance);
    expect(resolveWaypoint(exterior.workWaypoint,state,player)).toMatchObject({buildingId:gang.roomId});
    expect(resolveWaypoint(gangWaypoint('sarafa'),state,player)).toBeUndefined();
    expect(navigationView(state,player,exterior.workWaypoint).instruction).toMatch(/concealed hatch/);
    Object.assign(player,{zone:gang.roomId,...room.interior.spawn});
    const inside=navigationView(state,player,exterior.workWaypoint),stash=state.furniture[gang.roomId].find(prop=>prop.id.endsWith(':stash'))!;
    expect(inside.workWaypoint).toBeDefined();expect(inside.route.length).toBeGreaterThan(0);
    expect(propDistance(inside.route.at(-1)!,stash)).toBeLessThan(2.5);
    const labPlayer={...player,gangMission:{id:'lab',kind:'lab' as const,gang:gang.id,night:0,startedAt:1300,expiresAt:1700,reward:300,progress:0,package:false,buyerReserved:0}};
    const lab=state.furniture[gang.roomId].find(prop=>prop.id.endsWith(':lab'))!;
    expect(propDistance(navigationView(state,labPlayer,exterior.workWaypoint).route.at(-1)!,lab)).toBeLessThan(2.5);
  });

  it('physically sleeps every dedicated crew member in their own daytime bunk after saving and loading',()=>{
    let sim=new Simulation();sim.addPlayer('observer','Crew observer','male');
    sim.state.eventsEnabled=false;sim.state.minutes=8*60;
    sim.state.npcs=Object.fromEntries(Object.entries(sim.state.npcs).filter(([,actor])=>actor.gangResident));
    sim.tick(3);
    const beds=new Map(Object.values(sim.state.npcs).map(actor=>{
      expect(actor.activity,actor.id).toBe('Sleeping');
      const bed=sleepingBed(actor,sim.state.furniture[actor.home],Object.values(sim.state.npcs));
      expect(bed,actor.id).toBeDefined();
      return [actor.id,bed!.id];
    }));
    expect(new Set(beds.values()).size).toBe(16);
    sim=new Simulation(structuredClone(sim.state));sim.tick(3);
    for(const [id,bedId]of beds){
      const actor=sim.state.npcs[id];expect(actor.activity,id).toBe('Sleeping');
      expect(sleepingBed(actor,sim.state.furniture[actor.home],Object.values(sim.state.npcs))?.id).toBe(bedId);
    }
  });
});
