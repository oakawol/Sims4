import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { findPath, isOpen } from '../shared/pathfinding';

describe('safe player arrivals and saved positions',()=>{
  it('gives all four co-op residents open floor and an unobstructed route to the exit',()=>{
    const sim=new Simulation(),room=building('playerhome')!;
    const players=Array.from({length:4},(_,index)=>sim.addPlayer(`p${index}`,`Resident ${index}`,'female'));
    for(const player of players){
      expect(isOpen(player.zone,player.x,player.y,sim.state.furniture[player.zone]),player.id).toBe(true);
      expect(findPath(player.zone,player,room.interior.spawn,sim.state.furniture[player.zone]).length,player.id).toBeGreaterThan(0);
    }
    expect(new Set(players.map(player=>`${player.x},${player.y}`)).size).toBe(4);
  });

  it('repairs blocked saved and reconnect positions without resetting housing, money or personal history',()=>{
    const sim=new Simulation(),player=sim.addPlayer('saved','Saved resident','male');
    const desk=sim.state.furniture.playerhome.find(prop=>prop.kind==='desk')!;
    Object.assign(player,{x:desk.x+.5,y:desk.y+.5,activity:'Sleeping',cash:1234,bank:4321,inventory:{petfood:2},debt:87});
    player.relationships.rahul={trust:72,affection:12,attraction:0,status:'friend',memories:['Met on our first day.']};
    const history=structuredClone({cash:player.cash,bank:player.bank,inventory:player.inventory,debt:player.debt,relationships:player.relationships,home:player.home});
    expect(isOpen(player.zone,player.x,player.y,sim.state.furniture[player.zone])).toBe(false);
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    expect(isOpen(saved.zone,saved.x,saved.y,restored.state.furniture[saved.zone])).toBe(true);
    expect(saved).toMatchObject(history);
    Object.assign(saved,{x:desk.x+.5,y:desk.y+.5});
    restored.setOnline(saved.id,false);restored.setOnline(saved.id,true);
    expect(isOpen(saved.zone,saved.x,saved.y,restored.state.furniture[saved.zone])).toBe(true);
    expect(saved).toMatchObject(history);
  });

  it('recovers an invalid saved room and non-finite coordinates at the existing home',()=>{
    const sim=new Simulation(),player=sim.addPlayer('invalid','Returning resident','female');
    Object.assign(player,{zone:'missing-room',x:NaN,y:Infinity});
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    expect(saved.zone).toBe(saved.home);
    expect(Number.isFinite(saved.x)&&Number.isFinite(saved.y)).toBe(true);
    expect(isOpen(saved.zone,saved.x,saved.y,restored.state.furniture[saved.zone])).toBe(true);
  });

  it('keeps prop-aware town routes separate from previously cached empty-street routes',()=>{
    const from={x:49,y:30},to={x:55,y:30};
    const emptyRoute=findPath('town',from,to);
    expect(emptyRoute.length).toBeGreaterThan(0);
    const obstacle={id:'temporary-street-barrier',kind:'wall',name:'Roadworks',x:51,y:29,w:2,h:3};
    const props=[obstacle],route=findPath('town',from,to,props);
    expect(route.length).toBeGreaterThan(0);
    expect(route.every(point=>isOpen('town',point.x,point.y,props))).toBe(true);
    expect(route.some(point=>point.y!==30)).toBe(true);
  });
});
