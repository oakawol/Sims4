import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { movementSpeed } from '../shared/movement';
import { monsoonTaxiSurge, rainVehicleFactor, cureFever } from '../shared/seasons';
import { tickFestivals, festivalForDay, weatherForDay } from '../shared/town-life';
import { OUTFITS } from '../shared/clothing';
import { createGramPost } from '../shared/indoregram';
import { ensureRoadworks, roadworksTick } from '../shared/roadworks';

const rainDay = (() => { for (let d = 1; d < 60; d++) if (weatherForDay(d).kind === 'rain') return d; throw new Error('no rain'); })();

describe('Indore seasons & festivals (spec)', () => {
  it('monsoon: open two-wheelers 22% slower, enclosed cab surge 1.35 only', () => {
    expect(rainVehicleFactor('bike', 'rain')).toBe(0.78);
    expect(rainVehicleFactor('scooter', 'rain')).toBe(0.78);
    expect(rainVehicleFactor('auto', 'rain')).toBe(0.78);
    expect(rainVehicleFactor('sedan', 'rain')).toBe(0.88);
    expect(monsoonTaxiSurge('mini', 'rain')).toBe(1.35);
    expect(monsoonTaxiSurge('premier', 'rain')).toBe(1.35);
    expect(monsoonTaxiSurge('bike', 'rain')).toBe(1);
    expect(monsoonTaxiSurge('auto', 'rain')).toBe(1);
    const sim = new Simulation();
    const actor = Object.values(sim.state.npcs)[0];
    actor.zone = 'town'; actor.needs.energy = 100;
    const bike: any = { id: 'b', kind: 'bike', fuel: 100, health: 100, zone: 'town', x: 0, y: 0, name: 'bike', color: 0, facing: 'right' };
    const dry = movementSpeed(actor, bike, false, 'sunny');
    expect(movementSpeed(actor, bike, false, 'rain')).toBeCloseTo(dry * 0.78, 5);
  });

  it('rain fever cures with medicine/doctor helper', () => {
    const sim = new Simulation();
    const actor = Object.values(sim.state.npcs)[0];
    actor.rainSickness = { kind: 'sardi-bukhar', since: 0, until: 99999 };
    actor.hasFever = true; actor.rainExposure = { wetMinutes: 80 };
    expect(cureFever(actor)).toBe(true);
    expect(actor.hasFever).toBe(false);
    expect(actor.rainSickness).toBeUndefined();
    expect(cureFever(actor)).toBe(false);
  });

  it('monsoon potholes + road-worker overtime paid from Community Aid', () => {
    const sim = new Simulation();
    const rw = ensureRoadworks(sim.state);
    const worker = Object.values(sim.state.npcs).find(n => n.job === 'Road Repair Worker');
    expect(worker).toBeTruthy();
    const bankBefore = worker!.bank;
    rw.lastDay = rainDay - 1;
    sim.state.minutes = rainDay * 1440 + 720;
    roadworksTick(sim.state, { news: () => {} });
    expect(rw.potholes.some(p => p.id === `pothole-monsoon-${rainDay}`)).toBe(true);
    expect(worker!.bank).toBeGreaterThan(bankBefore);
    expect(sim.state.communityAid.ledger.some((l: any) => l.reason === 'Monsoon road-worker overtime')).toBe(true);
  });

  it('festival outfits at Rang Tailors catalogue + advance announcement', () => {
    const names = OUTFITS.map(o => o.name).join(' | ');
    expect(names).toContain('kurta pajama');
    expect(names).toContain('Chaniya choli');
    expect(names).toContain('sherwani');
    expect(names).toContain('Rangpanchami white kurta');
    const sim = new Simulation();
    sim.state.minutes = 8 * 1440 + 600; // day before Garba (cycle 9)
    const news: string[] = [];
    tickFestivals(sim.state, { news: t => news.push(t) });
    expect(news.some(t => t.includes('Kal hai Navratri Garba'))).toBe(true);
    tickFestivals(sim.state, { news: t => news.push(t) });
    expect(news.filter(t => t.includes('Kal hai'))).toHaveLength(1);
  });

  it('IndoreGram festival post gets hashtag + like/follower boost; venue footfall recorded', () => {
    const sim = new Simulation();
    sim.state.minutes = 9 * 1440 + 1200;
    const fest = tickFestivals(sim.state, { news: () => {} });
    expect(fest?.venueRevenueBoost).toBeGreaterThan(1);
    expect(fest?.venueFootfall).toBeGreaterThan(0);
    expect(sim.state.townLife.activeFestival).toBe('garba');
    const author = Object.values(sim.state.players)[0] || Object.values(sim.state.npcs)[0];
    author.outfitId = 'festival-chaniya-choli';
    const post = createGramPost(sim.state, author, { caption: 'Garba ready!' });
    expect(post.caption).toContain('#GarbaNight');
    expect(post.likes.length).toBeGreaterThan(5);
    expect(festivalForDay(5)?.hashtag).toBe('#RangpanchamiIndore');
    expect(festivalForDay(12)?.hashtag).toBe('#IndoreDiwali');
  });
});
