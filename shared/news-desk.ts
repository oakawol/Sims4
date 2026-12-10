import type { News, WorldState } from './types';
import { building } from './world';

export interface NewsDeskEvent { id: string; at: number; kind: string; summary: string }
export interface NewsDeskStory { kind: 'khabar' | 'afwah'; title: string; body: string; basedOn: string[] }

const clean = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Real, already-happened in-game events only. AI stories are never fed back in. */
export function collectNewsEvents(state: WorldState, limit = 12): NewsDeskEvent[] {
  const used = new Set(state.news.flatMap(item => item.sourceEventIds || []));
  const since = state.minutes - 1440;
  const events: NewsDeskEvent[] = [];
  for (const item of state.news) {
    if (item.aiGenerated || item.at < since || used.has(item.id)) continue;
    events.push({ id: item.id, at: item.at, kind: item.suspect ? 'police' : 'town', summary: `${item.title}. ${item.body}` });
  }
  for (const incident of state.incidents || []) {
    const id = `incident:${incident.id}:${incident.status}`;
    if (incident.at < since || used.has(id)) continue;
    const place = building(incident.zone)?.name || 'a town street';
    const suspect = incident.identified && incident.suspectId
      ? (state.npcs[incident.suspectId] || state.players[incident.suspectId])?.name : undefined;
    events.push({
      id, at: incident.at, kind: incident.kind,
      summary: `${incident.kind} incident at ${place}; status ${incident.status}${suspect ? `; identified suspect ${suspect}` : '; no suspect identified'}.`,
    });
  }
  for (const plan of state.socialPlans || []) {
    const id = `social:${plan.id}:${plan.phase}`;
    if (plan.startedAt < since || used.has(id) || plan.phase === 'cancelled') continue;
    const from = (state.npcs[plan.hostId] || state.players[plan.hostId])?.name, to = (state.npcs[plan.guestId] || state.players[plan.guestId])?.name;
    if (from && to) events.push({ id, at: plan.startedAt, kind: 'social', summary: `${from} and ${to} made a ${plan.kind} plan${plan.buildingId ? ` at ${building(plan.buildingId)?.name || plan.buildingId}` : ''}.` });
  }
  const weather = state.townLife?.weather, townEvent = state.townLife?.event;
  const day = Math.floor(state.minutes / 1440);
  if (weather && !used.has(`weather:${day}`)) events.push({ id: `weather:${day}`, at: state.minutes, kind: 'weather', summary: `Today's weather is ${weather.kind}, ${weather.tempC}°C.` });
  if (townEvent && !used.has(`town-event:${day}`)) events.push({ id: `town-event:${day}`, at: state.minutes, kind: 'event', summary: `Town event today: ${townEvent.name}.` });
  return events.sort((a, b) => b.at - a.at).slice(0, limit);
}

export function validateNewsStories(value: unknown, events: NewsDeskEvent[]): NewsDeskStory[] {
  const allowed = new Set(events.map(event => event.id));
  const rows = Array.isArray((value as any)?.stories) ? (value as any).stories : [];
  const stories: NewsDeskStory[] = [];
  for (const row of rows.slice(0, 4)) {
    const kind = row?.kind === 'afwah' ? 'afwah' : row?.kind === 'khabar' ? 'khabar' : undefined;
    const title = clean(row?.title, 110), body = clean(row?.body, 420);
    const basedOn: string[] = Array.isArray(row?.basedOn) ? [...new Set<string>(row.basedOn.filter((id: unknown): id is string => typeof id === 'string' && allowed.has(id)))] : [];
    if (!kind || !title || !body || !basedOn.length) continue;
    if (kind === 'afwah' && !/afwah|rumou?r|charcha|suna hai|unconfirmed/i.test(`${title} ${body}`)) continue;
    stories.push({ kind, title, body, basedOn });
  }
  return stories;
}

/** Authored edition when Kilo is unavailable; clearly not labelled AI. */
export function fallbackNewsStories(events: NewsDeskEvent[]): NewsDeskStory[] {
  const [first, second] = events;
  if (!first) return [];
  const stories: NewsDeskStory[] = [{
    kind: 'khabar', title: 'Mohalle ki taaza khabar', basedOn: [first.id],
    body: first.summary,
  }];
  const rumourBase = second || first;
  stories.push({
    kind: 'afwah', title: 'Afwah: chai ki dukaan par charcha', basedOn: [rumourBase.id],
    body: `Unconfirmed afwah hai ki is baat ka asar poore mohalle par padega: ${rumourBase.summary} The Indore Post has not verified the extra chatter.`,
  });
  return stories;
}

export function applyNewsStories(state: WorldState, stories: NewsDeskStory[], aiGenerated: boolean): News[] {
  const existing = new Set(state.news.map(item => item.title.toLowerCase()));
  const added: News[] = [];
  for (const story of stories) {
    if (existing.has(story.title.toLowerCase())) continue;
    const item: News = {
      id: `newsdesk-${Math.floor(state.minutes)}-${added.length}-${story.kind}`,
      title: story.title, body: story.body, at: state.minutes,
      kind: story.kind, aiGenerated, sourceEventIds: story.basedOn,
    };
    state.news.unshift(item); added.push(item); existing.add(story.title.toLowerCase());
  }
  state.news = state.news.slice(0, 80);
  return added;
}
