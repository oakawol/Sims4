import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {dispatchPolice,backfillPoliceWeapons,POLICE_DISPATCH_CAP} from '../shared/police-dispatch';
describe('capped police dispatch',()=>{
  it('caps by severity and never over half on-duty, nearest first, assignedIncident set',()=>{
    const sim=new Simulation();sim.state.minutes=1220;
    const officers=Object.values(sim.state.npcs).filter(n=>n.job==='Police officer').slice(0,8);
    officers.forEach((o,i)=>Object.assign(o,{zone:'town',x:100+i*5,y:74,inventory:{}}));
    sim.state.npcs=Object.fromEntries(officers.map(o=>[o.id,o]));
    expect(POLICE_DISPATCH_CAP).toEqual({minor:2,standard:3,severe:4});
    const picked=dispatchPolice(sim.state,{incidentId:'inc1',point:{x:100,y:74},severity:'severe',onDuty:()=>true});
    expect(picked).toHaveLength(4); // min(4, 8/2)
    expect(picked[0].id).toBe(officers[0].id);
    expect(picked.every(o=>o.assignedIncident==='inc1'&&o.inventory.pistol>=1&&o.inventory.ammo>=18)).toBe(true);
    const minor=dispatchPolice(sim.state,{incidentId:'inc2',point:{x:100,y:74},severity:'minor',onDuty:()=>true});
    expect(minor.length).toBeLessThanOrEqual(2);
    // Only 3 on duty -> at most 1 dispatched.
    const sim2=new Simulation();const off2=Object.values(sim2.state.npcs).filter(n=>n.job==='Police officer').slice(0,3);
    sim2.state.npcs=Object.fromEntries(off2.map(o=>[o.id,o]));
    expect(dispatchPolice(sim2.state,{incidentId:'x',point:{x:0,y:0},severity:'severe',onDuty:()=>true})).toHaveLength(1);
  });
  it('backfills pistol for every police service member',()=>{
    const sim=new Simulation();
    for(const o of Object.values(sim.state.npcs))if(/police/i.test(o.job))o.inventory={};
    backfillPoliceWeapons(sim.state);
    for(const o of Object.values(sim.state.npcs))if(/police/i.test(o.job))expect(o.inventory.pistol).toBeGreaterThanOrEqual(1);
  });
});
import {hasActiveEmergencyLock,reliefHandover} from '../shared/police-dispatch';
describe('emergency duty lock',()=>{
  it('locked officer does not go home at bedtime; released officer sleeps',()=>{
    const sim=new Simulation();sim.state.minutes=23*60+30;
    const officer=Object.values(sim.state.npcs).find(n=>n.job==='Police officer')!;
    Object.assign(officer,{zone:'town',x:100,y:74,assignedIncident:'clash1',activity:'Police responding to gang clash - sirens on'});
    officer.needs.energy=5;
    expect(hasActiveEmergencyLock(officer,sim.state)).toBe(true);
    sim.fastForward(10);
    expect(officer.activity).not.toBe('Sleeping');
    expect(officer.assignedIncident).toBe('clash1');
    delete officer.assignedIncident;officer.activity='Off duty';
    expect(hasActiveEmergencyLock(officer,sim.state)).toBe(false);
    for(let i=0;i<30&&officer.activity!=='Sleeping';i++)sim.fastForward(10);
    expect(officer.activity).not.toContain('responding to gang clash');expect(officer.assignedIncident).toBeUndefined();
  });
  it('relief handover transfers incident to fresh on-duty officer',()=>{
    const sim=new Simulation();
    const officers=Object.values(sim.state.npcs).filter(n=>n.job==='Police officer').slice(0,2);
    const [tired,fresh]=officers;
    Object.assign(tired,{zone:'town',x:100,y:74,assignedIncident:'clash9',activity:'Police responding to gang clash - sirens on'});
    tired.needs.energy=8;
    Object.assign(fresh,{zone:'town',x:104,y:74});fresh.needs.energy=90;delete fresh.assignedIncident;
    const relief=reliefHandover(sim.state,tired,{onDuty:o=>o.id===fresh.id});
    expect(relief?.id).toBe(fresh.id);
    expect(fresh.assignedIncident).toBe('clash9');
    expect(tired.assignedIncident).toBeUndefined();
    expect(hasActiveEmergencyLock(tired,sim.state)).toBe(false);
  });
  it('paramedic and firefighter locked on active incident',()=>{
    const sim=new Simulation();
    const medic=Object.values(sim.state.npcs).find(n=>n.job==='Paramedic')!;
    medic.medicalIncidentId='med1';
    expect(hasActiveEmergencyLock(medic,sim.state)).toBe(true);
    const fire=Object.values(sim.state.npcs).find(n=>n.job==='Firefighter')!;
    sim.state.incidents.push({id:'fire1',kind:'fire',zone:'town',x:10,y:10,status:'burning',identified:true,responderId:fire.id,progress:0,at:sim.state.minutes} as any);
    expect(hasActiveEmergencyLock(fire,sim.state)).toBe(true);
  });
});
