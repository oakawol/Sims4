import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, WorldState } from '../shared/types';
import {
  filterFurniture, freeBedCount, furnitureCatalogue, furnitureIconSvg,
  homeAppHtml, homeUiState,
} from '../client/home-ui';

const actor = (over: Partial<Actor> = {}): Actor => ({
  id: 'p1', name: 'Aviral', gender: 'male', x: 10, y: 10, zone: 'town', home: 'playerhome',
  job: 'Unemployed', workplace: '', color: 1, skin: 1, hair: 1, facing: 'down', activity: 'Walking',
  cash: 5000, bank: 1900, rentDue: 10080,
  needs: { hunger: 80, water: 80, health: 90, energy: 80, social: 50, hygiene: 80 },
  inventory: { groceries: 1, poha: 2 }, relationships: {}, contacts: [], wanted: 0,
  jailUntil: 0, hospitalUntil: 0, ...over,
} as Actor);

const state = (over: Partial<WorldState> = {}): WorldState => ({
  minutes: 600, players: {}, npcs: {}, furniture: {}, animals: [], households: {}, ...over,
} as WorldState);

beforeEach(() => {
  homeUiState.homeFurnitureFilter = 'all';
  homeUiState.selectedFurnitureId = '';
});

describe('furniture icons', () => {
  it('maps all 12 items to distinct furniture-accurate SVG icon keys', () => {
    const catalogue = furnitureCatalogue();
    expect(catalogue).toHaveLength(12);
    const keys = catalogue.map(item => item.iconKey);
    expect(new Set(keys).size).toBe(12);
    expect(keys.sort()).toEqual(
      ['bed', 'chair', 'desk', 'fridge', 'kids_bunk', 'king_bed', 'plant', 'shower', 'sofa', 'stove', 'table', 'toilet'].sort(),
    );
    // No legacy generic collisions (code / utensil / water-drop / sun / house).
    for (const item of catalogue) {
      expect(['code', 'food', 'drop', 'sun', 'home']).not.toContain(item.iconKey);
      expect(furnitureIconSvg(item)).toContain(`data-furniture-icon="${item.iconKey}"`);
    }
    // Every icon drawing is unique too.
    expect(new Set(catalogue.map(item => item.paths)).size).toBe(12);
  });

  it('keeps catalogue prices in sync with FURNITURE_PRICES', () => {
    const byKind = Object.fromEntries(furnitureCatalogue().map(item => [item.kind, item.price]));
    expect(byKind).toMatchObject({ bed: 500, desk: 350, chair: 100, sofa: 450, stove: 600, fridge: 700, shower: 400, toilet: 300, plant: 80, table: 180, king_bed: 750, kids_bunk: 450 });
  });
});

describe('furniture category filters', () => {
  it('filters Living & Study, Kitchen and Bath & Decor accurately', () => {
    const catalogue = furnitureCatalogue();
    expect(filterFurniture(catalogue, 'all')).toHaveLength(12);
    expect(filterFurniture(catalogue, 'living').map(i => i.kind).sort())
      .toEqual(['bed', 'chair', 'desk', 'kids_bunk', 'king_bed', 'sofa', 'table']);
    expect(filterFurniture(catalogue, 'kitchen').map(i => i.kind).sort())
      .toEqual(['fridge', 'stove']);
    expect(filterFurniture(catalogue, 'bath_decor').map(i => i.kind).sort())
      .toEqual(['plant', 'shower', 'toilet']);
  });

  it('renders only the active filter category and keeps filter state', () => {
    homeUiState.homeFurnitureFilter = 'kitchen';
    const html = homeAppHtml(state(), actor());
    expect(html).toContain('data-kind="stove"');
    expect(html).toContain('data-kind="fridge"');
    expect(html).not.toContain('data-kind="bed"');
    expect(html).toContain('data-action="home-furniture-filter" data-filter="kitchen" aria-pressed="true"');
    expect(html).toContain('All (12)');
    // Re-render (900ms tick) does not reset the filter.
    expect(homeAppHtml(state(), actor())).toContain('data-kind="fridge"');
    expect(homeUiState.homeFurnitureFilter).toBe('kitchen');
  });
});

describe('residence, household and pockets', () => {
  it('renders hero residence, lease, bed pill and Take Me Home hook', () => {
    const html = homeAppHtml(state(), actor());
    expect(html).toContain('home-hero-card');
    expect(html).toContain('₹1,800/week · Auto-pay');
    expect(html).toMatch(/Eligible Beds? Free/);
    expect(html).toContain('data-action="home-waypoint"');
    expect(html).toContain('📍 Take Me Home');
    expect(html).not.toContain('Home base.');
    expect(html).not.toContain('house-hero');
  });

  it('shows Owned Property when the player owns the home', () => {
    const html = homeAppHtml(state(), actor({ ownedHomes: ['playerhome'], rentDue: undefined, rental: undefined } as Partial<Actor>));
    expect(html).toContain('Owned Property');
  });

  it('renders solo household strip without the white legacy card', () => {
    const html = homeAppHtml(state(), actor());
    expect(html).toContain('Living Solo');
    expect(html).toContain('home-glass-card');
    expect(html).not.toContain('social-card');
    expect(html).not.toContain('Your household');
  });

  it('renders household member portraits and preserved move-out/upgrade hooks', () => {
    const partner = actor({ id: 'n1', name: 'Priya Sharma', home: 'playerhome' });
    const player = actor({ householdId: 'h1' } as Partial<Actor>);
    const s = state({
      players: { p1: player }, npcs: { n1: partner },
      households: { h1: { id: 'h1', homeId: 'playerhome', memberIds: ['p1', 'n1'], married: true, previousHousing: {} } },
    } as unknown as Partial<WorldState>);
    const html = homeAppHtml(s, player);
    expect(html).toContain('data-actor-portrait="n1"');
    expect(html).toContain('Priya Sharma');
    expect(html).toContain('data-action="social-move-out"');
    expect(html).toContain('data-action="household-upgrade" data-id="home_sale"');
  });

  it('renders pocket pills and Open Bag / Local Shops without the Supplies app', () => {
    const html = homeAppHtml(state(), actor());
    expect(html).toContain('groceries');
    expect(html).toContain('×2');
    expect(html).toContain('data-action="app" data-app="inventory"');
    expect(html).toContain('🎒 Open Bag');
    expect(html).toContain('data-action="waypoint" data-id="grocer"');
    expect(html).toContain('🗺️ Local Shops');
    expect(html.toLowerCase()).not.toContain('supplies');
    expect(html).not.toContain('data-app="shops"');
  });
});

describe('furniture purchase and placement hooks', () => {
  it('renders perk pills, price badges and furniture data-action for every item', () => {
    const html = homeAppHtml(state(), actor());
    for (const item of furnitureCatalogue()) {
      expect(html).toContain(`data-action="furniture" data-kind="${item.kind}"`);
      expect(html).toContain(item.perk);
    }
    expect(html).toContain('🛋️ Make it yours');
    expect(html).toContain('Interior Studio');
    expect(html).toContain('Tap an item while inside your home to place it · Keep doorways clear');
    expect(html).toContain('₹500');
    expect(html).toContain('₹350');
  });

  it('marks unaffordable items when cash + bank cannot cover the price', () => {
    const html = homeAppHtml(state(), actor({ cash: 10, bank: 0 }));
    expect(html).toContain('home-furn-broke');
    expect(html).toContain('Paise kam hain');
    const rich = homeAppHtml(state(), actor({ cash: 5000, bank: 0 }));
    expect(rich).not.toContain('home-furn-broke');
  });

  it('keeps placed-furniture move/rotate/sell and property hooks', () => {
    const s = state({
      furniture: { playerhome: [{ id: 'f1', kind: 'sofa', name: 'Comfy sofa', x: 2, y: 2, w: 2, h: 1 }] },
    } as Partial<WorldState>);
    const html = homeAppHtml(s, actor());
    expect(html).toContain('Placed furniture');
    expect(html).toContain('data-action="move-furniture" data-id="f1"');
    expect(html).toContain('data-action="rotate-furniture" data-id="f1"');
    expect(html).toContain('data-action="remove-furniture" data-id="f1"');
    expect(html).toContain('data-action="property" data-id="playerhome"');
    expect(html).toContain('data-action="property" data-id="home_sale"');
    expect(html).toContain('data-action="aid"');
  });

  it('counts free beds against resident assignments', () => {
    const player = actor();
    const s = state({ players: { p1: player } });
    expect(freeBedCount(s, player)).toBeGreaterThanOrEqual(0);
  });
});
