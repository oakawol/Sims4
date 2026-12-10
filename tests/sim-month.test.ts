import { describe, it, expect } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';

// Long-horizon stability tests, split out of sim.test.ts so vitest can
// run them in a parallel worker alongside the short simulation tests.
// They advance whole days with Simulation.fastForward (coarse 10-minute
// steps); the short tests in sim.test.ts keep gameplay-resolution
// advance() for arrival/handoff timing assertions. Timeouts are wall
// clock: the workweek is ~35 CPU-seconds and the month ~140, but on a
// heavily shared machine wall time runs several times CPU time.
function sim(){const s=new Simulation();s.addPlayer('p1','Aviral','male');return s;}

describe('persistent Indore simulation (long horizon)',()=>{
  it('keeps thirty days of hardship recoverable and all residents simulated',()=>{
    const s=sim(),residentIds=Object.keys(s.state.npcs).sort();s.state.eventsEnabled=false;s.fastForward(30*1440);
    expect(Object.keys(s.state.npcs).sort()).toEqual(residentIds);expect(s.state.players.p1.debt).toBeGreaterThan(0);expect(s.state.stock.grocer.groceries).toBeGreaterThan(0);
    for(const n of Object.values(s.state.npcs)){
      expect(n.needs.health,n.id).toBeGreaterThan(0);
      if(n.job==='Unemployed'){expect(n.cash+n.bank,n.id).toBeGreaterThanOrEqual(0);expect(s.state.ledger.some(l=>l.actor===n.id&&l.reason==='Daily wages'),n.id).toBe(false);}
      else expect(n.cash+n.bank,n.id).toBeGreaterThan(0);
    }
    const p=s.state.players.p1;p.zone='playerhome';p.cash=0;p.bank=0;p.needs.hunger=1;p.needs.health=5;expect(s.command(p.id,{type:'aid'})).toMatch(/support|₹400\/day active/);expect(p.needs.hunger).toBeGreaterThan(50);
  // Multi-day stability runs at fastForward's coarse 10-minute step
  // resolution (see Simulation.fastForward): every resident, wage,
  // meal and bill still simulates, but a month at gameplay resolution
  // took tens of CPU-minutes. Assertions are unchanged.
  },900000);
});
