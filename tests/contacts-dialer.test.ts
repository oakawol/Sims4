import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, WorldState } from '../shared/types';
import {
  contactAvailability, dialerHtml, dialerKeyPress, dialerUiState, emergencyForNumber,
  favouriteContacts, filterContacts, groupContacts, recentItems, t9Digits, t9Matches,
} from '../client/dialer-app';

const actor = (over: Partial<Actor>): Actor => ({
  id: 'npc1', name: 'Meera Chauhan', gender: 'female', x: 10, y: 10, zone: 'town',
  home: 'home_office', job: 'Doctor', workplace: 'hospital', color: 1, skin: 1, hair: 1,
  facing: 'down', activity: 'Walking', cash: 0, bank: 0,
  needs: { hunger: 80, water: 80, health: 90, energy: 80, social: 50, hygiene: 80 },
  inventory: {}, relationships: {}, contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0,
  ...over,
} as Actor);

const player = actor({
  id: 'p1', name: 'Aviral', gender: 'male', job: 'Unemployed',
  contacts: ['npc1', 'npc2', 'npc3'],
  rental: { landlordId: 'npc2' } as Actor['rental'],
  relationships: { npc1: { trust: 90, affection: 80, status: 'Partner' } } as unknown as Actor['relationships'],
});
const meera = actor({ relationships: { p1: { trust: 90, affection: 80, status: 'Partner' } } as unknown as Actor['relationships'] });
const landlord = actor({ id: 'npc2', name: 'Ramesh Gupta', gender: 'male', job: 'Landlord', home: 'home_shop', activity: 'Sleeping' });
const cop = actor({ id: 'npc3', name: 'Arjun Rathore', gender: 'male', job: 'Police officer', home: 'home_police', zone: 'police', activity: 'On patrol' });
const stranger = actor({ id: 'npc9', name: 'Zoya Khan', job: 'Teacher', home: 'home_river' });
const actors = [meera, landlord, cop, stranger];
const state = {
  minutes: 600, messages: [
    { id: 'm1', from: 'npc1', to: 'p1', text: 'Chai piyoge?', at: 590, channel: 'phone' },
    { id: 'm2', from: 'p1', to: 'npc3', text: 'Sir, report karni hai', at: 595, channel: 'phone' },
  ],
  emergencyCalls: [{ id: 'e1', callerId: 'p1', service: 'police', zone: 'town', point: { x: 1, y: 1 }, at: 580, status: 'responding', severity: 1 }],
  socialPlans: [], invitations: [], incidents: [],
} as unknown as WorldState;

beforeEach(() => { dialerUiState.tab = 'contacts'; dialerUiState.query = ''; dialerUiState.number = ''; dialerUiState.expandedId = ''; });

describe('contacts dialer search', () => {
  it('filters by name, role/job and home/place', () => {
    const known = [meera, landlord, cop];
    expect(filterContacts(player, known, 'meera').map(a => a.id)).toEqual(['npc1']);
    expect(filterContacts(player, known, 'doctor').map(a => a.id)).toEqual(['npc1']);
    expect(filterContacts(player, known, 'landlord').map(a => a.id)).toEqual(['npc2']);
    expect(filterContacts(player, known, 'mehta house').map(a => a.id)).toEqual(['npc1']);
    expect(filterContacts(player, known, 'police').map(a => a.id)).toEqual(['npc3']);
    expect(filterContacts(player, known, '')).toHaveLength(3);
    expect(filterContacts(player, known, 'zzzz')).toEqual([]);
  });
  it('groups A-Z and puts partner/landlord in favourites first', () => {
    expect(groupContacts([cop, meera, landlord]).map(g => g.letter)).toEqual(['A', 'M', 'R']);
    expect(favouriteContacts(player, [cop, landlord, meera]).map(a => a.id)).toEqual(['npc1', 'npc2', 'npc3']);
  });
  it('availability ring: sleeping grey, free green', () => {
    expect(contactAvailability(landlord, 600)).toBe('sleeping');
    expect(contactAvailability(meera, 600)).toBe('busy'); // doctor on morning duty
    expect(contactAvailability(actor({ activity: 'Walking' }), 1320)).toBe('free');
  });
});

describe('contacts dialer keypad', () => {
  it('T9 digits match contact names', () => {
    expect(t9Digits('Meera')).toBe('63372');
    expect(t9Matches('633', [meera, landlord, cop]).map(a => a.id)).toEqual(['npc1']);
    expect(t9Matches('', [meera])).toEqual([]);
  });
  it('emergency codes 100/108/101 resolve, others do not', () => {
    expect(emergencyForNumber('100')).toBe('police');
    expect(emergencyForNumber('108')).toBe('ambulance');
    expect(emergencyForNumber('101')).toBe('fire');
    expect(emergencyForNumber('12345')).toBeUndefined();
  });
  it('key presses append, cap and backspace', () => {
    let n = '';
    for (const k of ['1', '0', '0']) n = dialerKeyPress(n, k);
    expect(n).toBe('100');
    expect(dialerKeyPress(n, 'backspace')).toBe('10');
    expect(dialerKeyPress('123456789012345', '6')).toHaveLength(15);
    expect(dialerKeyPress('12', 'x')).toBe('12');
  });
});

describe('contacts dialer render', () => {
  it('contacts tab: search pill, emergency chips, nightlife, favourites, A-Z, no mohalla hero', () => {
    const html = dialerHtml(state, player, actors);
    expect(html).toContain('data-input="dialer-search"');
    expect(html).toContain('Search contacts, jobs, houses');
    expect(html).toContain('data-action="emergency-call" data-service="police"');
    expect(html).toContain('🚔 100 · Police');
    expect(html).toContain('data-action="emergency-call" data-service="ambulance"');
    expect(html).toContain('🚑 108 · Ambulance');
    expect(html).toContain('data-action="dialer-fire"');
    expect(html).toContain('data-action="waypoint" data-id="nightclub"');
    expect(html).not.toContain('data-app="nightlife"');
    expect(html).toContain('Favourites');
    expect(html).toContain('data-actor-portrait="npc1"');
    expect(html).toContain('Around the mohalla');
    expect(html).toContain('they share their number once they trust you');
    expect(html).not.toContain('The mohalla.</h2>');
    for (const tab of ['recents', 'contacts', 'keypad']) expect(html).toContain(`data-tab="${tab}"`);
  });
  it('expanded card shows activity, trust meter and preserved actions', () => {
    dialerUiState.expandedId = 'npc1';
    const html = dialerHtml(state, player, actors);
    expect(html).toContain('dialer-drawer');
    expect(html).toContain('Trust 90');
    expect(html).toContain('data-action="open-chat" data-id="npc1"');
    expect(html).toContain('data-action="call-contact" data-id="npc1"');
    expect(html).toContain('data-action="locate-resident" data-id="npc1"');
    expect(html).toContain('data-action="social-influence" data-social="hangout" data-id="npc1"');
  });
  it('search query in state filters the rendered list and survives re-render', () => {
    dialerUiState.query = 'doctor';
    const html = dialerHtml(state, player, actors);
    expect(html).toContain('value="doctor"');
    expect(html).toContain('Meera Chauhan');
    expect(html).not.toContain('Ramesh Gupta');
    expect(html).toContain('data-action="dialer-clear-search"');
  });
  it('recents tab lists chats and emergency calls newest first', () => {
    dialerUiState.tab = 'recents';
    const html = dialerHtml(state, player, actors);
    expect(html).toContain('Arjun Rathore');
    expect(html).toContain('100 · Police');
    expect(recentItems(state, player, actors).map(i => i.kind)).toEqual(['chat', 'chat', 'emergency']);
  });
  it('keypad tab keeps typed number, shows T9 matches and green call', () => {
    dialerUiState.tab = 'keypad';
    dialerUiState.number = '633';
    const html = dialerHtml(state, player, actors);
    expect(html).toContain('Meera Chauhan');
    expect(html).toContain('data-action="dialer-call"');
    expect(html).toContain('data-key="backspace"');
    dialerUiState.number = '100';
    expect(dialerHtml(state, player, actors)).toContain('Police emergency');
  });
});
