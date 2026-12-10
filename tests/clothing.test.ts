import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { Simulation } from '../shared/sim';
import { clothingKey, currentOutfit, OUTFITS, ownedOutfits, syncWorkOutfit, uniformForRole } from '../shared/clothing';
import { employmentTick, UNIFORM_FINE } from '../shared/employment';
import { CAREERS, createState } from '../shared/world';
import type { Actor, Role } from '../shared/types';

function tailorTown() {
  const sim=new Simulation();pinWorkplaceOnDuty(sim.state,'tailor');sim.state.minutes=800;sim.state.eventsEnabled=false;
  const player=sim.addPlayer('buyer','Buyer','female',0x518681);
  const desk=sim.state.furniture.tailor.find(prop=>prop.kind==='desk')!;
  Object.assign(player,{zone:'tailor',x:desk.x,y:desk.y+(desk.h||1)+.7});
  Object.assign(sim.state.npcs.rekha,{zone:'tailor',workdays:7,needs:{...sim.state.npcs.rekha.needs,health:100}});
  return {sim,player};
}
function hooks(sim:Simulation){return {transaction:(player:Actor,amount:number,reason:string)=>{player.cash+=amount;sim.state.ledger.push({at:sim.state.minutes,actor:player.id,amount,reason});},say:()=>{}};}
function clock(sim:Simulation,minutes:number){sim.state.minutes+=minutes;employmentTick(sim.state,minutes,hooks(sim));}

describe('purchased clothing and shift uniforms',()=>{
  it.each(['counter','shelf'])('sells clothing beside the public %s without requiring a visit to the back workstations',kind=>{
    const {sim,player}=tailorTown(),outfit=OUTFITS.find(item=>item.id==='denim-shirt')!;
    const display=sim.state.furniture.tailor.find(prop=>prop.kind===kind)!;
    Object.assign(player,{x:display.x+(display.w||1)/2,y:kind==='counter'?display.y+(display.h||1)+.7:display.y-.7});
    const cash=player.cash;
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('Bought');
    expect(player.cash).toBe(cash-outfit.price);
    expect(player.inventory[clothingKey(outfit.id)]).toBe(1);
    expect(sim.state.ledger.filter(row=>row.actor===player.id&&row.reason===`Clothing: ${outfit.name}`)).toHaveLength(1);
  });

  it('uses each working tailor\'s rotating day off when serving weekend customers',()=>{
    const {sim,player}=tailorTown();sim.state.minutes=6*1440+900;
    for(const actor of Object.values(sim.state.npcs))if(actor.workplace==='tailor')actor.zone=actor.home;
    Object.assign(sim.state.npcs.pihu,{zone:'tailor',workdays:6});
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:'denim-shirt'})).toContain('Bought');
  });

  it('starts with an empty wardrobe and requires a paid public tailor visit before wearing clothes',()=>{
    const {sim,player}=tailorTown(),outfit=OUTFITS.find(item=>!item.role)!;
    expect(ownedOutfits(player)).toEqual([]);expect(currentOutfit(player)).toBeUndefined();
    const cash=player.cash;
    expect(sim.command(player.id,{type:'clothingWear',outfitId:outfit.id})).toContain('Buy');
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:'invented'})).toContain('listed');
    expect(player.cash).toBe(cash);
    player.zone='playerhome';expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('Visit');
    player.zone='tailor';player.underworldAccess=true;expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('public');
    delete player.underworldAccess;player.cash=outfit.price-1;
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('need');
    player.cash=cash;expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('Bought');
    expect(player.cash).toBe(cash-outfit.price);expect(player.inventory[clothingKey(outfit.id)]).toBe(1);
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('already');
    expect(player.cash).toBe(cash-outfit.price);
    expect(sim.command(player.id,{type:'clothingWear',outfitId:outfit.id})).toContain('Wearing');
    expect(currentOutfit(player)?.id).toBe(outfit.id);
    const restored=new Simulation(structuredClone(sim.state));
    expect(ownedOutfits(restored.state.players.buyer).map(item=>item.id)).toEqual([outfit.id]);
    expect(currentOutfit(restored.state.players.buyer)?.id).toBe(outfit.id);
  });

  it('blocks free recolouring and tailor purchases when paused, far from displays or without staff',()=>{
    const {sim,player}=tailorTown(),color=player.color,outfit=OUTFITS.find(item=>item.id==='denim-shirt')!;
    expect(sim.command(player.id,{type:'appearance',color:outfit.color})).toContain('Buy');expect(player.color).toBe(color);
    sim.state.speed=0;expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('paused');
    sim.state.speed=1;Object.assign(player,{x:20,y:17});
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('Move beside');
    const desk=sim.state.furniture.tailor.find(prop=>prop.kind==='desk')!;Object.assign(player,{x:desk.x,y:desk.y+(desk.h||1)+.7});
    for(const actor of Object.values(sim.state.npcs))if(actor.workplace==='tailor')actor.zone=actor.home;
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:outfit.id})).toContain('closed');
    expect(player.inventory[clothingKey(outfit.id)]).toBeUndefined();
  });

  it.each(Object.keys(CAREERS) as Role[])('buys and automatically wears the %s uniform only on its shift, preserving the casual outfit',role=>{
    const {sim,player}=tailorTown(),casual=OUTFITS.find(item=>item.id==='brick-kurta')!,uniform=uniformForRole(role)!;
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:casual.id})).toContain('Bought');
    expect(sim.command(player.id,{type:'clothingWear',outfitId:casual.id})).toContain('Wearing');
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:uniform.id})).toContain('Bought');
    expect(sim.command(player.id,{type:'job',role})).toContain('Hired');sim.state.minutes=Math.max(sim.state.minutes,player.shift![0]+20);
    expect(syncWorkOutfit(player,sim.state.minutes)).toBe(true);expect(currentOutfit(player)?.id).toBe(uniform.id);
    expect(sim.command(player.id,{type:'clothingWear',outfitId:casual.id})).toContain('automatically');
    expect(sim.command(player.id,{type:'appearance',color:casual.color})).toContain('automatically');
    expect(currentOutfit(player)?.id).toBe(uniform.id);
    sim.state.minutes=player.shift![1];employmentTick(sim.state,.25,hooks(sim));
    expect(currentOutfit(player)?.id).toBe(casual.id);expect(player.color).toBe(casual.color);
    expect(sim.state.workEmails!.find(email=>email.kind==='welcome')?.body).toContain(uniform.name);
  });

  it('warns once and applies one ₹60 uniform fine after actual duty time, with debt and reload protection',()=>{
    let {sim,player}=tailorTown();sim.command(player.id,{type:'job',role:'coder'});
    player.zone='office';player.cash=25;
    clock(sim,10);expect(player.cash).toBe(25);expect(player.employment!.uniformCheck?.missingMinutes).toBe(10);
    expect(sim.state.workEmails!.filter(email=>email.subject==='Uniform required before work')).toHaveLength(1);
    const snapshot=structuredClone(sim.state);sim=new Simulation(snapshot);player=sim.state.players.buyer;
    clock(sim,5);expect(player.cash).toBe(0);expect(player.debt).toBe(UNIFORM_FINE-25);
    expect(player.employment!.fines).toBe(UNIFORM_FINE);
    clock(sim,60);expect(player.employment!.fines).toBe(UNIFORM_FINE);
    expect(sim.state.workEmails!.filter(email=>email.subject.startsWith('Uniform deduction'))).toHaveLength(1);
    const uniform=uniformForRole('coder')!;player.inventory[clothingKey(uniform.id)]=1;
    clock(sim,1);expect(currentOutfit(player)?.id).toBe(uniform.id);
    expect(player.employment!.fines).toBe(UNIFORM_FINE);
  });

  it('does not charge for time at home, on pause, disconnected, on days off or in hospital',()=>{
    const {sim,player}=tailorTown();sim.command(player.id,{type:'job',role:'coder'});const cash=player.cash;
    player.zone=player.home;clock(sim,20);expect(player.employment!.uniformCheck).toBeUndefined();
    player.zone='office';sim.state.speed=0;clock(sim,20);expect(player.employment!.uniformCheck).toBeUndefined();
    sim.state.speed=1;player.online=false;clock(sim,20);expect(player.employment!.uniformCheck).toBeUndefined();
    player.online=true;player.hospitalUntil=sim.state.minutes+100;clock(sim,20);expect(player.employment!.uniformCheck).toBeUndefined();
    player.hospitalUntil=0;sim.state.minutes=6*1440+800;clock(sim,20);expect(player.employment!.uniformCheck).toBeUndefined();
    expect(player.cash).toBe(cash);
  });

  it('stops the grace period when the required uniform is purchased and skips arbitrary old attendance state',()=>{
    const {sim,player}=tailorTown();sim.command(player.id,{type:'job',role:'coder'});
    player.zone='office';clock(sim,10);expect(player.employment!.uniformCheck?.missingMinutes).toBe(10);
    const desk=sim.state.furniture.tailor.find(prop=>prop.kind==='desk')!;
    Object.assign(player,{zone:'tailor',x:desk.x,y:desk.y+(desk.h||1)+.7});
    expect(sim.command(player.id,{type:'clothingBuy',outfitId:uniformForRole('coder')!.id})).toContain('Bought');
    player.zone='office';clock(sim,60);
    expect(player.employment!.uniformCheck?.missingMinutes).toBe(10);expect(player.employment!.uniformCheck?.fined).toBe(false);
    expect(sim.state.ledger.some(row=>row.reason==='Workplace uniform fine')).toBe(false);
  });
});
