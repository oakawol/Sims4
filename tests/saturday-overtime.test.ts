import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  employmentDailyPay, employmentTick, saturdayOvertimeOffered, saturdayOvertimeRoll,
} from '../shared/employment';
import { onShift } from '../shared/work';
import { workUnitPay } from '../shared/work-rewards';
import { clothingKey, uniformForRole } from '../shared/clothing';
import type { Actor, Role } from '../shared/types';

function hooks(sim: Simulation) {
  return {
    transaction: (p: Actor, amount: number, reason: string) => {
      p.cash += amount;
      sim.state.ledger.push({ at: sim.state.minutes, actor: p.id, amount, reason });
    },
    say: () => {},
  };
}

/** First week whose deterministic roll offers this player Saturday overtime. */
function offeredWeek(playerId: string): number {
  for (let week = 0; week < 500; week++) if (saturdayOvertimeOffered(playerId, week)) return week;
  throw new Error('no offered week found');
}

/** Employed player standing on the offered Saturday at 08:05, offer in inbox. */
function saturdayOffer(role: Role, playerId = 'worker') {
  const sim = new Simulation();
  const p = sim.addPlayer(playerId, 'Worker', 'male');
  const week = offeredWeek(playerId);
  const saturday = week * 7 + 5;
  sim.state.minutes = saturday * 1440 + 470; // Saturday 07:50
  sim.state.eventsEnabled = false;
  expect(sim.command(p.id, { type: 'job', role })).toContain('Hired');
  p.inventory[clothingKey(uniformForRole(role)!.id)] = 1;
  p.rentDue = sim.state.minutes + 365 * 1440; p.electricityDue = sim.state.minutes + 365 * 1440;
  sim.state.minutes = saturday * 1440 + 485; // Saturday 08:05
  employmentTick(sim.state, 15, hooks(sim));
  const email = sim.state.workEmails!.find(e => e.kind === 'overtime');
  return { sim, p, week, saturday, email };
}

describe('Saturday overtime offer', () => {
  it('rolls ~20% over many Saturdays, deterministically per player/week', () => {
    let offered = 0;
    const total = 200 * 100; // 200 players x 100 Saturdays
    for (let i = 0; i < 200; i++)
      for (let week = 0; week < 100; week++)
        if (saturdayOvertimeOffered(`player-${i}`, week)) offered++;
    const rate = offered / total;
    expect(rate).toBeGreaterThan(0.17);
    expect(rate).toBeLessThan(0.23);
    // Same seed always gives the same roll: no re-roll on reload/tick.
    expect(saturdayOvertimeRoll('worker', 7)).toBe(saturdayOvertimeRoll('worker', 7));
    expect(saturdayOvertimeOffered('worker', 7)).toBe(saturdayOvertimeOffered('worker', 7));
  });

  it('emails the offer on Saturday even on a rest day, exactly once', () => {
    // Bartender works 5 days (Mon-Fri): Saturday is the weekly off.
    const { sim, p, email } = saturdayOffer('bartender');
    expect(p.workdays).toBe(5);
    expect(email).toBeTruthy();
    expect(email!.subject).toContain('Saturday overtime');
    expect(email!.body).toContain('1.5');
    expect(email!.body).toContain('chutti');
    expect(email!.overtime).toMatchObject({ status: 'offered', payMultiplier: 1.5 });
    // Repeated ticks that Saturday never duplicate the offer.
    for (let i = 0; i < 5; i++) employmentTick(sim.state, 30, hooks(sim));
    expect(sim.state.workEmails!.filter(e => e.kind === 'overtime')).toHaveLength(1);
    // Without accepting, the rest day stays a rest day.
    expect(onShift(p, sim.state.minutes - sim.state.minutes % 1440 + 17 * 60)).toBe(false);
  });

  it('accepting on a rest day grants a real shift paid at 1.5x in the ledger', () => {
    const { sim, p, saturday, email } = saturdayOffer('bartender');
    expect(sim.command(p.id, { type: 'overtimeRespond', emailId: email!.id, accept: true }))
      .toContain('Overtime accepted');
    expect(email!.overtime!.status).toBe('accepted');
    // Saturday 17:00 is now on shift despite the weekly off.
    sim.state.minutes = saturday * 1440 + 17 * 60;
    expect(onShift(p, sim.state.minutes)).toBe(true);
    const counter = sim.state.furniture.bar?.find(prop => prop.kind === 'counter')
      || (sim as any).props('bar').find((prop: any) => prop.kind === 'counter');
    Object.assign(p, { zone: 'bar', x: counter.x + 2, y: counter.y + (counter.h || 1) + 0.8 });
    const cash = p.cash;
    expect(sim.command(p.id, { type: 'work' })).toContain('Task started');
    sim.tick(12.25);
    const expected = workUnitPay(Math.floor(employmentDailyPay('bartender') * 1.5), 1);
    const entries = sim.state.ledger.filter(l => l.actor === p.id && l.reason.includes('overtime'));
    expect(entries).toHaveLength(1);
    // Ledger credits net: gross overtime wage minus salary tax and 2% PF.
    expect(entries[0].amount).toBe(expected - Math.round(expected * sim.state.communityAid.salaryTaxRate) - Math.round(expected * .02));
    expect(entries[0].reason).toContain(`gross ₹${expected}`);
    expect(p.cash - cash).toBeGreaterThanOrEqual(entries[0].amount);
    expect(p.employment!.overtime!.tasksDone).toBe(1);
    // A second accept/decline cannot change the decision.
    expect(sim.command(p.id, { type: 'overtimeRespond', emailId: email!.id, accept: false }))
      .toContain('already accepted');
  });

  it('full accepted Saturday pays 1.5x daily wage across six tasks', () => {
    const { sim, p, saturday, email } = saturdayOffer('coder');
    expect(sim.command(p.id, { type: 'overtimeRespond', emailId: email!.id, accept: true }))
      .toContain('Overtime accepted');
    sim.state.minutes = saturday * 1440 + 600; // 10:00, inside 09:00-19:00
    Object.assign(p, { zone: 'office', x: 3, y: 5.7 });
    for (let i = 0; i < 6; i++) {
      expect(sim.command(p.id, { type: 'work' })).toContain('Task started');
      sim.tick(12.25);
    }
    const overtimePay = sim.state.ledger
      .filter(l => l.actor === p.id && l.reason.includes('overtime'))
      .reduce((sum, l) => sum + l.amount, 0);
    const grossOvertime = Math.floor(employmentDailyPay('coder') * 1.5);
    expect(Math.abs(overtimePay - (grossOvertime - Math.round(grossOvertime * sim.state.communityAid.salaryTaxRate) - Math.round(grossOvertime * .02)))).toBeLessThanOrEqual(6);
    expect(p.employment!.tasks).toBe(6);
  });

  it('declining keeps the day off with no penalty, reply text also works', () => {
    const { sim, p, saturday, email } = saturdayOffer('bartender');
    expect(sim.command(p.id, { type: 'workEmailReply', emailId: email!.id, text: 'nahi, aaj decline karta hoon' }))
      .toContain('sent');
    expect(email!.overtime!.status).toBe('declined');
    sim.state.minutes = saturday * 1440 + 17 * 60;
    expect(onShift(p, sim.state.minutes)).toBe(false);
    expect(p.employment!.misses).toBe(0);
    expect(sim.state.ledger.filter(l => l.reason.includes('overtime'))).toHaveLength(0);
  });
});
