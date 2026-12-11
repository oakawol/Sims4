import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState, building, freshNeeds } from '../shared/world';
import type { Actor } from '../shared/types';
import {
  FESTIVALS, festivalForDay, festivalThink, isMonsoonDay, seasonForWeather,
  tickFestivals, tickRainExposure, weatherForDay, seasonForDay, SEASON_LENGTH_DAYS, RAIN_SICK_WET_MINUTES,
} from '../shared/town-life';
import { ensureRoadworks, potholeSlowdown, roadworksTick } from '../shared/roadworks';
import { taxiQuote } from '../shared/taxis';
import { renderTaxi } from '../client/taxi-ui';

const dayOf = (kind: string) => {
  for (let d = 1; d < 60; d++) if (weatherForDay(d).kind === kind) return d;
  throw new Error('no ' + kind + ' day');
};
const rainDay = dayOf('rain'), sunnyDay = dayOf('sunny');

describe('Indore seasons gaps', () => {
  it('season label follows weather; Ger and Diwali already exist once, Garba added', () => {
    expect(seasonForWeather('rain')).toBe('monsoon');
    expect(weatherForDay(rainDay).season).toBe('monsoon');
    expect(isMonsoonDay(rainDay)).toBe(true);
    const kinds = FESTIVALS.map(f => f.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds).toContain('rangpanchami'); // Rangpanchami Gair = Ger
    expect(kinds).toContain('diwali');
    expect(festivalForDay(9)?.kind).toBe('garba');
    expect(festivalForDay(37)?.kind).toBe('garba');
  });

  it('weather is season-length spells, not a fixed 5-day rotation', () => {
    const kinds = Array.from({ length: 28 }, (_, d) => weatherForDay(d).kind);
    // Old rotation repeated every 5 days; the spell calendar must not.
    expect(kinds.slice(0, 23)).not.toEqual(kinds.slice(5, 28));
    expect(SEASON_LENGTH_DAYS).toBe(7);
    expect(seasonForDay(0)).toBe('pleasant');
    expect(seasonForDay(7)).toBe('summer');
    expect(seasonForDay(14)).toBe('monsoon');
    expect(seasonForDay(21)).toBe('winter');
    expect(seasonForDay(28)).toBe('pleasant');
    // Monsoon week: majority rain with a multi-day rain spell.
    const monsoon = kinds.slice(14, 21);
    expect(monsoon.filter(k => k === 'rain').length).toBeGreaterThanOrEqual(3);
    expect(monsoon.some((k, i) => k === 'rain' && monsoon[i + 1] === 'rain')).toBe(true);
    expect(weatherForDay(14).season).toBe('monsoon');
    // Summer is mostly heat, winter mostly cold/fog, over several cycles.
    const summer = Array.from({ length: 28 * 4 }, (_, d) => d).filter(d => seasonForDay(d) === 'summer');
    expect(summer.filter(d => weatherForDay(d).kind === 'heat').length).toBeGreaterThan(summer.length / 2);
    const winter = Array.from({ length: 28 * 4 }, (_, d) => d).filter(d => seasonForDay(d) === 'winter');
    expect(winter.filter(d => ['cold', 'fog'].includes(weatherForDay(d).kind)).length).toBeGreaterThan(winter.length / 2);
    // Deterministic: same day, same sky.
    expect(weatherForDay(15)).toEqual(weatherForDay(15));
  });

  it('Navratri Garba announces, gathers off-shift NPCs, posts to IndoreGram', () => {
    const sim = new Simulation();
    sim.state.minutes = 9 * 1440 + 1200; // 20:00 garba night
    const news: string[] = [];
    const fest = tickFestivals(sim.state, { news: t => news.push(t) });
    expect(fest).toMatchObject({ kind: 'garba', active: true });
    expect(fest!.participants.length).toBeGreaterThan(0);
    expect(news[0]).toContain('Garba');
    expect(sim.state.indoreGram?.posts.some(p => p.caption.includes('Garba'))).toBe(true);
    const participant = sim.state.npcs[fest!.participants[0]];
    participant.zone = 'town'; participant.x = 10; participant.y = 90;
    delete participant.vehicle; delete participant.ridingVehicleId; delete participant.urgentNeed;
    const goals: string[] = [];
    expect(festivalThink(sim.state, participant, (_a, z, _p, act) => goals.push(z + ':' + act), false)).toBe(true);
    expect(goals[0]).toContain('garba');
    expect(festivalThink(sim.state, participant, () => {}, true)).toBe(false);
  });

  it('monsoon rain deepens potholes faster, opens a new one, waterlogs slowdown', () => {
    const sim = new Simulation();
    const rw = ensureRoadworks(sim.state);
    for (const n of Object.values(sim.state.npcs)) if (n.job === 'Road Repair Worker') n.job = 'Unemployed';
    const before = rw.potholes.map(p => ({ id: p.id, level: p.level }));
    rw.lastDay = rainDay - 1;
    sim.state.minutes = rainDay * 1440 + 720;
    const news: string[] = [];
    roadworksTick(sim.state, { news: t => news.push(t) });
    const fresh = rw.potholes.find(p => p.id === `pothole-monsoon-${rainDay}`);
    expect(fresh).toMatchObject({ level: 3, bornDay: rainDay });
    for (const b of before) {
      const now = rw.potholes.find(p => p.id === b.id)!;
      expect(now.level).toBe(Math.min(10, b.level + 2));
    }
    expect(news).toContain('Monsoon pothole');
    // Same pothole slows vehicles more while waterlogged than on a dry day.
    const p = rw.potholes[0];
    const wet = potholeSlowdown(sim.state, p.x, p.y);
    sim.state.minutes = sunnyDay * 1440 + 720;
    expect(wet).toBeLessThan(potholeSlowdown(sim.state, p.x, p.y));
  });

  it('cab fare surges in rain and the taxi app shows the surge banner', () => {
    const state = createState();
    const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger',
      job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome',
      ...building('playerhome')!.interior.spawn, needs: freshNeeds(), cash: 5000, bank: 5000, online: true };
    state.players = { passenger };
    state.minutes = sunnyDay * 1440 + 720;
    const dry = taxiQuote(state, passenger, 'office');
    expect(dry.ready).toBe(true);
    expect(renderTaxi(state, passenger)).not.toContain('data-taxi-surge');
    state.minutes = rainDay * 1440 + 720;
    const wet = taxiQuote(state, passenger, 'office');
    expect(wet.ready).toBe(true);
    expect(wet.fare).toBeGreaterThan(dry.fare);
    expect(wet.fare).toBeGreaterThanOrEqual(Math.floor(dry.fare * 1.2));
    expect(wet.reason).toContain('Monsoon Surge x1.35');
    expect(renderTaxi(state, passenger)).toContain('Monsoon Surge x1.35');
  });

  it('rain sickness: soaking without umbrella sickens, umbrella/indoor drying protects, then recovers', () => {
    const sim = new Simulation();
    const actor = Object.values(sim.state.npcs)[0];
    Object.assign(actor, { zone: 'town', activity: 'Walking', inventory: {} });
    delete actor.vehicle; delete actor.ridingVehicleId;
    actor.needs.health = 100; actor.needs.energy = 100;
    const now = rainDay * 1440 + 600;
    expect(tickRainExposure(actor, RAIN_SICK_WET_MINUTES - 1, 'rain', now)).toBe(false);
    expect(actor.rainSickness).toBeUndefined();
    expect(tickRainExposure(actor, 1, 'rain', now)).toBe(true);
    expect(actor.rainSickness?.kind).toBe('sardi-bukhar');
    expect(actor.needs.health).toBeLessThan(90);
    // No re-trigger while already sick; expiry clears it.
    expect(tickRainExposure(actor, 120, 'rain', now + 10)).toBe(false);
    tickRainExposure(actor, 1, 'sunny', actor.rainSickness!.until + 1);
    expect(actor.rainSickness).toBeUndefined();

    const covered = Object.values(sim.state.npcs)[1];
    Object.assign(covered, { zone: 'town', activity: 'Walking', inventory: { umbrella: 1 } });
    delete covered.vehicle; delete covered.ridingVehicleId;
    expect(tickRainExposure(covered, 300, 'rain', now)).toBe(false);
    expect(covered.rainSickness).toBeUndefined();

    // Short dash then drying indoors decays the soak below the threshold.
    const dasher = Object.values(sim.state.npcs)[2];
    Object.assign(dasher, { zone: 'town', activity: 'Walking', inventory: {} });
    delete dasher.vehicle; delete dasher.ridingVehicleId;
    tickRainExposure(dasher, 50, 'rain', now);
    dasher.zone = 'cafe';
    tickRainExposure(dasher, 60, 'rain', now + 50);
    dasher.zone = 'town';
    expect(tickRainExposure(dasher, 30, 'rain', now + 110)).toBe(false);
    expect(dasher.rainSickness).toBeUndefined();
  });
});
