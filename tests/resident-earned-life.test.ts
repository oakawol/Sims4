import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { homeActivityThink, homeActivityTick, homeDesk, npcCareerTick } from '../shared/resident-life';
import type { Actor } from '../shared/types';
import { isOpen } from '../shared/pathfinding';

function fixture() {
  const sim = new Simulation(); sim.state.minutes = 600; sim.state.eventsEnabled = false;
  const pay = (a: Actor, amount: number, reason: string) => {
    a.cash += amount; sim.state.ledger.push({ at: sim.state.minutes, actor: a.id, amount, reason });
  };
  return { sim, pay };
}

describe('productive NPC earnings and home activities', () => {
  it('does not repay a legacy completed shift when career records are first introduced', () => {
    const { sim, pay } = fixture(), a = sim.state.npcs.rahul;
    a.npcRoster = Array.from({ length: 7 }, () => [540, 1020]);
    Object.assign(a, { zone: 'office', lastPaidDay: 0 }); delete a.npcCareer;
    const cash = a.cash; npcCareerTick(sim.state, a, 72, true, pay);
    expect(a.cash).toBe(cash); expect(sim.state.npcs[a.id].npcCareer?.tasks).toBe(6);
    // A save introduced mid-shift can earn subsequent units, but cannot claim
    // a perfect full-shift bonus or an absence fine for unseen earlier time.
    a.lastPaidDay = -1; delete a.npcCareer;
    npcCareerTick(sim.state, a, 12, true, pay);
    expect(sim.state.npcs[a.id].npcCareer?.reviewEligible).toBe(false);
    const earned = a.cash; sim.state.minutes = 1021;
    npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.cash).toBe(earned); expect(a.bills || []).toHaveLength(0);
    const full = fixture(), first = full.sim.state.npcs.rahul;
    first.npcRoster = Array.from({ length: 7 }, () => [540, 1020]);
    first.lastPaidDay = -1; delete first.npcCareer;
    full.sim.state.minutes = 500; npcCareerTick(full.sim.state, first, 1, false, full.pay);
    expect(full.sim.state.npcs[first.id].npcCareer?.reviewEligible).toBe(false);
    full.sim.state.minutes = 540; npcCareerTick(full.sim.state, first, 1, false, full.pay);
    expect(full.sim.state.npcs[first.id].npcCareer?.reviewEligible).toBe(true);
  });
  it('pays daily wages once after six earned units, counts no routine waiting, and never repays saved receipts', () => {
    const { sim, pay } = fixture(), a = sim.state.npcs.rahul;
    a.npcRoster = Array.from({ length: 7 }, () => [540, 1020]);
    Object.assign(a, { zone: 'office', lastPaidDay: -1, cash: 0 });
    Object.assign(a, { x: 1.5, y: 15, target: { x: 10, y: 10 }, targetZone: 'office', activity: 'Walking · Coding at laptop' });
    expect((sim as any).npcOnDuty(a)).toBe(false);
    for (const kind of ['counter', 'stove']) {
      const worker = Object.values(sim.state.npcs).find(n => kind === 'stove' ? n.job === 'Restaurant chef' : n.job === 'Grocer')!;
      expect(worker).toBeDefined();
      worker.npcRoster = Array.from({ length: 7 }, () => [540, 1020]);
      Object.assign(worker, { zone: worker.workplace, activity: kind === 'stove' ? 'Preparing restaurant meals' : 'Serving customers', target: undefined, vehicle: undefined, urgentNeed: undefined });
      const props = sim.state.furniture[worker.zone], station = props.find(p => p.kind === kind)!;
      const edges = [{ x: station.x + .5, y: station.y - .65 }, { x: station.x + .5, y: station.y + (station.h || 1) + .65 }, { x: station.x - .65, y: station.y + .5 }, { x: station.x + (station.w || 1) + .65, y: station.y + .5 }];
      const point = edges.find(p => isOpen(worker.zone, p.x, p.y, props))!;
      expect(point).toBeDefined(); Object.assign(worker, point);
      expect((sim as any).npcOnDuty(worker), `${kind} staff at workstation`).toBe(true);
    }
    delete a.target; delete a.targetZone;
    npcCareerTick(sim.state, a, 24, false, pay);
    expect(a.cash).toBe(0); expect(a.npcCareer?.attendance).toBe(24);
    npcCareerTick(sim.state, a, 11, true, pay); expect(a.cash).toBe(0); expect(a.npcCareer?.tasks).toBe(0);
    npcCareerTick(sim.state, a, 1, true, pay); expect(a.npcCareer?.tasks).toBe(1);
    // Payroll is daily wages, not per-unit receipts: a completed unit is
    // recorded in pendingPay (worth dailyRate/6) but pays no cash by itself.
    expect(a.cash).toBe(0);
    expect(a.npcCareer?.pendingPay).toBe(Math.floor(a.npcCareer!.dailyRate / 6));
    expect(sim.state.ledger.filter(row => row.actor === a.id)).toHaveLength(0);
    npcCareerTick(sim.state, a, 60, true, pay);
    expect(a.npcCareer?.tasks).toBe(6); expect(a.npcCareer?.pendingPay).toBe(a.npcCareer!.dailyRate);
    // Six units alone do not trigger pay: attendance is 96 of the 120
    // minutes of real duty daily wages require.
    expect(a.npcCareer?.attendance).toBe(96); expect(a.cash).toBe(0); expect(a.lastPaidDay).toBe(-1);
    npcCareerTick(sim.state, a, 23, false, pay);
    expect(a.npcCareer?.attendance).toBe(119); expect(a.npcCareer?.tasks).toBe(6); expect(a.cash).toBe(0);
    npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.npcCareer?.attendance).toBe(120); expect(a.cash).toBe(a.salary); expect(a.lastPaidDay).toBe(0);
    expect(a.npcCareer?.pendingPay).toBe(0);
    const wages = sim.state.ledger.filter(row => row.actor === a.id && row.reason === 'Daily wages');
    expect(wages).toHaveLength(1); expect(wages[0].amount).toBe(a.salary); expect(wages[0].incomeKind).toBe('work');
    expect(sim.state.ledger.filter(row => row.reason === 'NPC completed work unit')).toHaveLength(0);
    const cash = a.cash, ledger = structuredClone(sim.state.ledger);
    const restored = new Simulation(structuredClone(sim.state)), saved = restored.state.npcs[a.id];
    npcCareerTick(restored.state, saved, 72, true, (actor, amount) => { actor.cash += amount; });
    expect(saved.cash).toBe(cash); expect(restored.state.ledger).toEqual(ledger);
    expect(sim.state.workEmails?.some(email => email.playerId === a.id) || false).toBe(false);
  });

  it('two housemates complete separate physical freelance tasks with saved interrupted progress and a daily ₹200 cap', () => {
    // Freelance is for unemployed residents only. In the live town
    // freelancer_1 is the Congress Opposition Leader (shared/elections.ts,
    // salaried with a 9-5 shift), so this fixture explicitly puts both
    // housemates back into unemployed status with no shift/roster; a
    // salaried resident must not also earn the freelance cap on duty.
    const unemployed = (a: Actor) => { Object.assign(a, { job: 'Unemployed', workplace: '', shift: undefined, npcRoster: Array(7).fill(null) }); delete a.role; return a; };
    const { sim, pay } = fixture(), residents = ['freelancer_1', 'freelancer_2'].map(id => unemployed(sim.state.npcs[id]));
    const cash = residents.map(a => a.cash);
    for (const a of residents) {
      const desk = sim.state.furniture[a.home].find(p => p.id === `${a.home}:freelance-${a.id}`)!;
      Object.assign(a, { zone: a.home, x: desk.x + .5, y: desk.y + 1.5, activity: 'Freelancing at home laptop', target: undefined,
        freelance: { day: 0, tasks: 0, progress: 0, deskId: desk.id } });
      homeActivityTick(sim.state, a, 20, pay); expect(a.freelance?.progress).toBe(20);
      sim.state.minutes = 500; homeActivityTick(sim.state, a, 30, pay); expect(a.freelance?.progress).toBe(20);
      sim.state.minutes = 1261; homeActivityTick(sim.state, a, 30, pay); expect(a.freelance?.progress).toBe(20);
      sim.state.minutes = 600;
      a.zone = 'town'; homeActivityTick(sim.state, a, 30, pay); expect(a.freelance?.progress).toBe(20); a.zone = a.home;
    }
    const saved = structuredClone(sim.state);
    for (let i = 0; i < residents.length; i++) {
      const a = saved.npcs[residents[i].id];
      const credit = (actor: Actor, amount: number, reason: string) => { actor.cash += amount; saved.ledger.push({ at: saved.minutes, actor: actor.id, amount, reason }); };
      homeActivityTick(saved, a, 100, credit); homeActivityTick(saved, a, 60, credit);
      expect(a.freelance?.tasks).toBe(4); expect(a.cash - cash[i]).toBe(200);
      expect(saved.ledger.filter(row => row.actor === a.id && row.incomeKind === 'freelance')).toHaveLength(4);
    }
    expect(residents[0].freelance?.deskId).not.toBe(residents[1].freelance?.deskId);
    const live = new Simulation(); live.addPlayer('freelance-observer', 'Observer', 'male');
    live.state.minutes = 600; live.state.eventsEnabled = false;
    const housemates = ['freelancer_1', 'freelancer_2'].map(id => unemployed(live.state.npcs[id]));
    live.state.npcs = Object.fromEntries(housemates.map(a => [a.id, a]));
    const before = housemates.map(a => a.cash);
    // Today's ₹400 unemployment support is already paid (covered by the
    // economy-income tests), isolating the ₹200 freelance cap in cash.
    for (const a of housemates) { a.lastMeal = 1e9; a.rentDue = 1e9; a.lastSupportDay = 0; }
    // Both housemates now live at Community Aid Bhavan, where the morning
    // routine (shared bathroom queue, bath, dressing, chai) takes over an
    // hour before freelancing starts; four 30-minute tasks then need two
    // more hours. The cap assertions below are unchanged.
    for (let minute = 0; minute < 300 && housemates.some(a => (a.freelance?.tasks || 0) < 4); minute++) live.tick(1);
    for (const [index, a] of housemates.entries()) {
      expect(a.freelance?.tasks, a.id).toBe(4); expect(a.cash - before[index], a.id).toBe(200);
      const earned = live.state.ledger.filter(row => row.actor === a.id && row.incomeKind === 'freelance');
      expect(earned, a.id).toHaveLength(4); expect(earned.reduce((sum, row) => sum + row.amount, 0), a.id).toBe(200);
    }
    const remote = live.state.players['freelance-observer'];
    Object.assign(remote, { home: housemates[0].home, zone: housemates[0].home, activity: 'Coding at home laptop', taskUntil: 900 });
    const laptop = live.state.furniture[remote.home].find(p => p.kind === 'desk')!;
    remote.taskStationId = laptop.id; remote.homeDeskId = laptop.id;
    expect(homeDesk(live.state, housemates[0], true, laptop.id)).toBeUndefined();
    expect(homeDesk(live.state, housemates[1], true, laptop.id)).toBeUndefined();
  });

  it('urgent needs and leaving the home interrupt television and freelance progress', () => {
    const { sim, pay } = fixture(), a = sim.state.npcs.freelancer_1;
    const tv = sim.state.furniture[a.home].find(p => p.kind === 'television')!;
    sim.state.minutes = 1080;
    Object.assign(a, { zone: a.home, x: tv.x, y: tv.y + 1.5, activity: 'Watching television',
      freelance: { day: 0, tasks: 4, progress: 0 }, homeActivity: { day: 0, watched: 0, until: 1125, televisionId: tv.id } });
    homeActivityTick(sim.state, a, 20, pay); expect(a.homeActivity?.watched).toBe(20);
    const viewers = ['freelancer_1', 'freelancer_2', 'rohan'].map(id => sim.state.npcs[id]);
    const goal = (n: Actor, zone: string, point: {x:number;y:number}, activity: string) => Object.assign(n, { zone, target: point, activity });
    for (const viewer of viewers) {
      Object.assign(viewer, { home: a.home, zone: a.home, job: 'Unemployed', npcRoster: Array(7).fill(null), activity: 'Relaxing at home',
        freelance: { day: 0, tasks: 4, progress: 0 }, homeActivity: { day: 0, watched: 0 } });
      expect(homeActivityThink(sim.state, viewer, goal, false)).toBe(true);
    }
    expect(new Set(viewers.map(n => JSON.stringify(n.homeActivity!.seat))).size).toBe(3);
    a.homeActivity!.watched = 20;
    a.needs.water = 0;
    homeActivityTick(sim.state, a, 20, pay); expect(a.homeActivity?.watched).toBe(20);
    a.urgentNeed = undefined; a.needs.water = 85; a.zone = 'town';
    homeActivityTick(sim.state, a, 20, pay); expect(a.homeActivity?.watched).toBe(20);
  });

  it('reviews actual roster attendance for perfect bonuses, promotions and capped debt-backed fines', () => {
    const { sim, pay } = fixture(), a = sim.state.npcs.rajesh;
    a.npcRoster = Array.from({ length: 7 }, () => [360, 840]);
    npcCareerTick(sim.state, a, 1, false, pay);
    Object.assign(a.npcCareer!, { day: 0, attendance: 480, uniformMinutes: 480, scheduledMinutes: 480, reviewEligible: true, tasks: 6, points: 100, qualifyingShifts: 14, perfectShifts: 8 });
    const cash = a.cash; sim.state.minutes = 841;
    npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.cash).toBeGreaterThan(cash); expect(a.npcCareer?.level).toBe(1);
    expect(a.job).toBe('Police officer');
    const missed = a.npcCareer!; a.cash = 0;
    for (let day = 1; day <= 5; day++) {
      Object.assign(missed, { day, attendance: 0, tasks: 0, reviewed: false, excused: false });
      sim.state.minutes = day * 1440 + 841; npcCareerTick(sim.state, a, 1, false, pay);
    }
    const fines = a.bills?.filter(b => b.category === 'workplace_fine') || [];
    expect(fines.slice().sort((x, y) => x.createdAt - y.createdAt).map(b => b.amount)).toEqual([80, 160, 240, 240]);
    expect(a.debt).toBe(720); expect(fines.every(b => b.outstanding === b.amount)).toBe(true);
    const count = fines.length;
    Object.assign(missed, { day: 6, attendance: 0, reviewed: false, excused: true });
    sim.state.minutes = 6 * 1440 + 841; npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.bills?.filter(b => b.category === 'workplace_fine')).toHaveLength(count);
    // A short hospital stay excuses only that interval; remaining missed duty
    // still counts for attendance review. Full-shift treatment is excused.
    Object.assign(missed, { day: 7, attendance: 0, tasks: 0, reviewed: false, excused: true, excusedMinutes: 30, scheduledMinutes: 480, reviewEligible: true });
    sim.state.minutes = 7 * 1440 + 841; npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.bills?.filter(b => b.category === 'workplace_fine')).toHaveLength(count + 1);
    Object.assign(missed, { day: 8, attendance: 0, tasks: 0, reviewed: false, excused: true, excusedMinutes: 480, scheduledMinutes: 480, reviewEligible: true });
    sim.state.minutes = 8 * 1440 + 841; npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.bills?.filter(b => b.category === 'workplace_fine')).toHaveLength(count + 1);
    Object.assign(missed, { day: 9, attendance: 60, tasks: 3, reviewed: false, excused: true, excusedMinutes: 360, scheduledMinutes: 480, reviewEligible: true });
    sim.state.minutes = 9 * 1440 + 841; npcCareerTick(sim.state, a, 1, false, pay);
    expect(a.bills?.filter(b => b.category === 'workplace_fine')).toHaveLength(count + 1);
  });
});
