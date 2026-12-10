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
  it('runs a complete workweek without stranded residents or exhausted shop stock',()=>{
    const s=sim();s.state.eventsEnabled=false;s.fastForward(7*1440);
    for(const n of Object.values(s.state.npcs)){expect(Number.isFinite(n.x)).toBe(true);expect(Number.isFinite(n.needs.health)).toBe(true);expect(n.cash).toBeGreaterThanOrEqual(0);expect(n.zone==='town'||!!building(n.zone)).toBe(true);}
    expect(s.state.stock.grocer.groceries).toBeGreaterThan(0);expect(s.state.ledger.some(l=>l.reason==='Daily wages')).toBe(true);
  },300000);
});
