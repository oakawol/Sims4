import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, freshNeeds } from '../shared/world';

function town(){
  const sim=new Simulation(),player=sim.addPlayer('suspect','Saved resident','female');
  sim.state.minutes=600;sim.state.eventsEnabled=false;sim.state.animals=[];sim.state.vehicles=[];
  sim.state.gangs!.nextClashAt=1e9;
  const officer=sim.state.npcs.rajesh,victim=sim.state.npcs.sunita;
  Object.assign(player,{zone:'town',x:50,y:30,rentDue:1e9});
  Object.assign(officer,{zone:'town',x:47,y:30,facing:'right',needs:freshNeeds(),npcRoster:Array.from({length:7},()=>[0,1440])});
  Object.assign(victim,{zone:'town',x:51,y:30,needs:freshNeeds()});
  sim.state.npcs={[officer.id]:officer,[victim.id]:victim};
  return {sim,player,officer,victim};
}

describe('saved police cases and personal memories',()=>{
  it('restores an unresolved witnessed case without forgetting the witness or inventing a second crime',()=>{
    const {sim,player,officer,victim}=town();
    expect(sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id})).toContain('Stole');
    const record=structuredClone(player.crimeMemory![0]);
    expect(player.wanted).toBe(1);
    // A lost pursuit marker and an old save's missing star counter do not settle
    // the actual witnessed offence.
    sim.state.incidents[0].status='resolved';player.wanted=0;
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    restored.state.npcs={[officer.id]:restored.state.npcs[officer.id]};
    expect(saved.wanted).toBe(1);expect(saved.crimeMemory).toHaveLength(1);
    expect(saved.crimeMemory![0]).toMatchObject({id:record.id,identified:true,witnessIds:record.witnessIds});
    restored.tick(.25);
    expect(restored.state.incidents.some(row=>row.suspectId===player.id&&row.status==='pursuit'&&row.crimeMemoryId===record.id)).toBe(true);
    expect(saved.crimeMemory).toHaveLength(1);
    expect(restored.state.npcs[officer.id].relationships[player.id].memories.join(' ')).toContain('robbery');
  });

  it('settles every existing case on arrest while preserving history and permits a genuinely new offence',()=>{
    const {sim,player,officer,victim}=town();
    sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    const oldMemory={id:'old-anonymous',kind:'robbery',at:sim.state.minutes-20,identified:false,witnessIds:[victim.id]};
    player.crimeMemory!.push(oldMemory);
    sim.state.incidents.push({id:'old-report',kind:'crime',zone:'town',x:50,y:30,status:'investigating',suspectId:player.id,
      crimeKind:'robbery',crimeMemoryId:oldMemory.id,identified:false,progress:0,at:sim.state.minutes-20});
    player.zone='police';Object.assign(player,building('police')!.interior.spawn);
    expect(sim.command(player.id,{type:'surrender'})).toContain('processed');
    expect(player.crimeMemory).toHaveLength(2);
    expect(player.crimeMemory!.every(record=>record.resolvedAt!==undefined)).toBe(true);
    expect(sim.state.incidents.filter(row=>row.suspectId===player.id).every(row=>row.status==='resolved')).toBe(true);
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    restored.state.npcs={[officer.id]:restored.state.npcs[officer.id],[victim.id]:restored.state.npcs[victim.id]};
    restored.state.minutes=saved.jailUntil+.1;restored.tick(.25);
    Object.assign(saved,{zone:'town',x:50,y:30});
    Object.assign(restored.state.npcs[officer.id],{zone:'town',x:47,y:30,facing:'right'});
    restored.tick(.25);expect(saved.wanted).toBe(0);
    expect(saved.crimeMemory).toHaveLength(2);
    Object.assign(restored.state.npcs[victim.id],{zone:'town',x:51,y:30});
    restored.command(saved.id,{type:'crime',kind:'robbery',targetId:victim.id});
    expect(saved.wanted).toBe(1);expect(saved.crimeMemory).toHaveLength(3);
    expect(saved.crimeMemory!.at(-1)?.resolvedAt).toBeUndefined();
  });

  it('keeps wanted history and remaining custody time while offline and through reconnect',()=>{
    const {sim,player,victim}=town();sim.addPlayer('friend','Keeps town running','male');
    sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    const memory=structuredClone(player.crimeMemory),position={zone:player.zone,x:player.x,y:player.y};
    sim.setOnline(player.id,false);sim.tick(30);
    expect(player).toMatchObject(position);expect(player.wanted).toBe(1);expect(player.crimeMemory).toEqual(memory);
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    restored.setOnline(saved.id,true);expect(saved.wanted).toBe(1);expect(saved.crimeMemory).toEqual(memory);
    saved.zone='police';restored.command(saved.id,{type:'surrender'});
    const remaining=saved.jailUntil-restored.state.minutes;
    restored.setOnline(saved.id,false);restored.tick(30);restored.setOnline(saved.id,true);
    expect(saved.jailUntil-restored.state.minutes).toBeCloseTo(remaining);
    expect(saved.crimeMemory!.every(record=>record.resolvedAt!==undefined)).toBe(true);
  });

  it('does not identify an old anonymous suspect merely because an officer sees them elsewhere',()=>{
    const {sim,player,officer}=town();
    player.crimeMemory=[{id:'unseen-sale',kind:'robbery',at:sim.state.minutes-90,identified:false,witnessIds:[],wantedPoints:1}];
    sim.state.incidents.push({id:'old-anonymous',kind:'crime',zone:'town',x:78,y:59,status:'investigating',identified:false,
      suspectId:player.id,crimeMemoryId:'unseen-sale',crimeKind:'robbery',responderId:officer.id,progress:0,at:sim.state.minutes-90});
    // The assigned officer can see this person, but this is far from the report
    // and nobody has identified them as its offender.
    sim.tick(.25);
    expect(player.wanted).toBe(0);expect(player.crimeMemory[0].identified).toBe(false);
    expect(sim.state.incidents.find(row=>row.id==='old-anonymous')?.identified).toBe(false);
  });

  it.each(['jailed','injured'] as const)('releases an assigned %s officer without dropping the case',condition=>{
    const {sim,player,officer,victim}=town();sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    const incident=sim.state.incidents.find(row=>row.suspectId===player.id)!;
    expect(incident.responderId).toBe(officer.id);
    if(condition==='jailed')officer.jailUntil=sim.state.minutes+60;else officer.needs.health=20;
    sim.tick(.25);
    expect(incident.responderId).toBeUndefined();expect(incident.identified).toBe(true);expect(incident.status).toBe('pursuit');
    expect(officer.targetZone).toBeUndefined();expect(player.wanted).toBe(1);
  });

  it('keeps legacy served history settled on migration and exposes the witness memory to later conversations',()=>{
    const {sim,player,officer}=town();
    player.wanted=0;
    player.crimeMemory=[{id:'served-legacy',kind:'robbery',at:sim.state.minutes-1000,identified:true,witnessIds:[officer.id]}];
    officer.relationships[player.id]={trust:10,affection:0,attraction:0,status:'acquaintance',memories:['I personally saw them commit robbery.']};
    sim.state.incidents.push({id:'old-served-pursuit',kind:'crime',zone:'town',x:50,y:30,status:'resolved',identified:true,
      suspectId:player.id,crimeMemoryId:'served-legacy',crimeKind:'robbery',progress:0,at:sim.state.minutes-1000});
    const restored=new Simulation(structuredClone(sim.state)),saved=restored.state.players[player.id];
    restored.tick(.25);
    expect(saved.wanted).toBe(0);expect(saved.crimeMemory).toHaveLength(1);
    expect(saved.crimeMemory![0].resolvedAt).toBeDefined();
    const context=restored.getContext(saved.id,officer.id) as {knownCrimeHistory:{personallyWitnessed:boolean;status:string}[];knownMemories:string[]};
    expect(context.knownCrimeHistory).toContainEqual(expect.objectContaining({personallyWitnessed:true,status:expect.stringContaining('settled')}));
    expect(context.knownMemories.join(' ')).toContain('personally saw');
  });

  it('refuses surrender during a medical emergency without claiming that the case was processed',()=>{
    const {sim,player,victim}=town();sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    Object.assign(player,{zone:'police',...building('police')!.interior.spawn});player.needs.health=20;
    const result=sim.command(player.id,{type:'surrender'});
    expect(result).not.toContain('processed');expect(player.jailUntil).toBe(0);expect(player.wanted).toBe(1);
    expect(player.crimeMemory!.some(record=>record.resolvedAt===undefined)).toBe(true);
  });

  it('settles a stale injury call when a recovered suspect is taken into custody',()=>{
    const {sim,player,victim}=town();sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    sim.state.incidents.push({id:'stale-medical',kind:'injury',actorId:player.id,zone:'town',x:50,y:30,status:'reported',identified:false,progress:0,at:sim.state.minutes-5});
    Object.assign(player,{zone:'police',...building('police')!.interior.spawn});
    expect(sim.command(player.id,{type:'surrender'})).toContain('processed');
    expect(sim.state.incidents.find(row=>row.id==='stale-medical')?.status).toBe('resolved');
    sim.tick(.25);expect(player.zone).toBe('police');expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
  });
});
