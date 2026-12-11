import { describe, expect, it } from 'vitest';
import {
  CAPACITY_PLANS, DOMINOS_MENU, FOOD_VENUES, HOSPITAL_SLOTS, PHASE2_TAXABLE_VENUES,
  TECH_OFFICES, WENDYS_MENU, ensurePhase2Stock, phase2TaxDue, settlePhase2BusinessTax,
  techShiftOpenSlots, techSlots,
} from '../shared/town-phase2';
import { ALL_FOOD_MENU, filterFoodMenu, venueMenu } from '../shared/restaurant';
import { createCommunityAid } from '../shared/community-aid';
import { building, createState } from '../shared/world';
import { Simulation, restockShop } from '../shared/sim';
import { techOfficesHtml } from '../client/workplace-ui';
import { foodAppHtml, foodUiState, resetFoodUiState } from '../client/food-ui';

describe('Phase 2 tech offices: 4 offices, 30 slots, dual staggered shifts', () => {
  it('has the exact offices, roles and shift windows', () => {
    expect(TECH_OFFICES.map(o => [o.id, o.name, o.roles, o.shifts.map(s => [s.start, s.end])])).toEqual([
      ['indoregram_hq', 'IndoreGram HQ', ['Feed Engineer', 'Trust & Safety Specialist'], [[360, 840], [840, 1320]]],
      ['dilse_labs', 'DilSe Labs', ['Matchmaking Engineer', 'Community Safety Specialist'], [[375, 855], [855, 1335]]],
      ['indore_maps_hq', 'Indore Maps', ['GIS Engineer', 'Traffic Systems Engineer'], [[390, 870], [870, 1350]]],
      ['office', 'Narmada Tech', ['Software Developer', 'Software Architect'], [[405, 885], [885, 1365]]],
    ]);
  });

  it('every office has 30 slots: 15 + 15, each role totalling 15', () => {
    for (const office of TECH_OFFICES) {
      const slots = techSlots(office.id);
      expect(slots).toHaveLength(30);
      expect(slots.filter(s => s.shiftIndex === 0)).toHaveLength(15);
      expect(slots.filter(s => s.shiftIndex === 1)).toHaveLength(15);
      for (const role of office.roles)
        expect(slots.filter(s => s.role === role)).toHaveLength(15);
      expect(office.totalSlots).toBe(30);
    }
  });

  it('player can choose office, shift and role; a full shift rejects', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('p1', 'Tester', 'female');
    const result = sim.command('p1', { type: 'job', role: 'coder', venueId: 'dilse_labs', shiftIndex: 1, jobTitle: 'Community Safety Specialist' });
    expect(result).toContain('DilSe Labs');
    expect(player.workplace).toBe('dilse_labs');
    expect(player.job).toBe('Community Safety Specialist');
    expect(player.shift).toEqual([855, 1335]);
    expect(player.employment?.venueId).toBe('dilse_labs');
    expect(player.employment?.shiftChoice).toEqual([855, 1335]);

    // Fill IndoreGram Shift A with 15 residents: the 16th application fails.
    const state = sim.state;
    for (let i = 0; i < 15; i++) {
      const npc = Object.values(state.npcs)[i];
      npc.workplace = 'indoregram_hq'; npc.shift = [360, 840];
    }
    expect(techShiftOpenSlots(state, 'indoregram_hq', 0)).toBe(0);
    expect(sim.command('p1', { type: 'job', role: 'coder', venueId: 'indoregram_hq', shiftIndex: 0 }))
      .toContain('full (15/15)');
    expect(player.workplace).toBe('dilse_labs'); // unchanged after rejection
  });

  it('WorkPlace lists every office with shift choice, roles and a pin', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('p1', 'Tester', 'male');
    const html = techOfficesHtml(sim.state, player);
    for (const office of TECH_OFFICES) {
      expect(html).toContain(`data-tech-office="${office.id}"`);
      expect(html).toContain(`data-action="waypoint" data-id="${office.id}"`);
      for (const role of office.roles) expect(html).toContain(role.replace('&', '&amp;'));
    }
    expect(html).toContain('06:00–14:00');
    expect(html).toContain('14:45–22:45');
    expect(html).toContain('data-action="tech-job"');
  });
});

describe('Phase 2 food venues and menus', () => {
  it("Domino's menu is exactly the specified pure-veg line-up", () => {
    expect(DOMINOS_MENU.map(m => m.name)).toEqual([
      'Margherita', 'Farmhouse', 'Peppy Paneer', 'Veggie Paradise', 'Garlic Breadsticks',
      'Oreo Thick Shake', 'KitKat Thick Shake', 'Chocolate Thick Shake', 'Strawberry Thick Shake',
    ]);
    expect(DOMINOS_MENU.every(m => m.veg && m.venueId === 'dominos')).toBe(true);
  });

  it("Wendy's menu splits non-veg burgers/nuggets from veg items", () => {
    const nonVeg = WENDYS_MENU.filter(m => !m.veg).map(m => m.name);
    const veg = WENDYS_MENU.filter(m => m.veg).map(m => m.name);
    expect(nonVeg).toEqual(["Dave's Single", "Dave's Double", 'Baconator', 'Spicy Chicken Sandwich', 'Crispy Chicken Nuggets']);
    expect(veg).toEqual(['Sea Salt Fries', 'Chocolate Frosty', 'Vanilla Frosty', 'Pretzel Veggie Burger', 'Apple Pecan Salad']);
  });

  it('pure-veg filter hides every non-veg dish in each venue', () => {
    for (const venue of FOOD_VENUES) {
      const pure = filterFoodMenu('', 'All', venue.id, true);
      expect(pure.length).toBeGreaterThan(0);
      expect(pure.every(m => m.veg)).toBe(true);
      expect(filterFoodMenu('', 'Pure Veg', venue.id).every(m => m.veg)).toBe(true);
    }
    expect(venueMenu('wendys')).toHaveLength(10);
    expect(ALL_FOOD_MENU.filter(m => !m.veg).map(m => m.id)).toContain('biryani');
  });

  it('Aangan expanded to 12 tables and 14 staff slots; Domino/Wendy 11 staff', () => {
    const tables = building('cafe')!.interior.props.filter(p => p.kind === 'table');
    expect(tables).toHaveLength(12);
    expect(FOOD_VENUES.map(v => [v.id, v.staffSlots])).toEqual([['cafe', 14], ['dominos', 11], ['wendys', 11]]);
  });

  it('Indore Eats shows venue tabs, pure-veg toggle and counter entry', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('p1', 'Tester', 'female');
    resetFoodUiState();
    foodUiState.kitchenId = 'wendys';
    player.zone = 'wendys';
    const html = foodAppHtml(sim.state, player, {
      quote: { distance: 40, fee: 22 }, problem: '', cart: new Map(), submitting: false, icon: () => '📍',
    });
    for (const venue of FOOD_VENUES) expect(html).toContain(`data-action="food-venue" data-id="${venue.id}"`);
    expect(html).toContain('data-action="food-pureveg"');
    expect(html).toContain('Baconator');
    expect(html).toContain('food-nonveg');
    expect(html).toContain('data-action="counter-service"');
    resetFoodUiState();
  });

  it("a Domino's delivery order debits Domino's stock and records its revenue", () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('p1', 'Tester', 'male');
    player.zone = 'town'; player.x = 150; player.y = 76; player.cash = 5000;
    sim.state.minutes = 720;
    const before = sim.state.stock.dominos.dom_farmhouse;
    const result = sim.command('p1', {
      type: 'foodOrder', kitchenId: 'dominos',
      items: [{ item: 'dom_farmhouse', quantity: 1 }],
    });
    expect(result).toContain("Domino's");
    expect(sim.state.stock.dominos.dom_farmhouse).toBe(before - 1);
    expect(sim.state.foodOrders?.at(-1)?.kitchenId).toBe('dominos');
    const revenue = Object.entries(sim.state.businessRevenue || {})
      .filter(([key]) => key.endsWith(':dominos')).reduce((sum, [, v]) => sum + Number(v), 0);
    expect(revenue).toBeGreaterThan(0);
    // Cross-venue items are rejected, never silently swapped.
    const sim2 = new Simulation(createState());
    const p2 = sim2.addPlayer('p2', 'Tester', 'female');
    p2.zone = 'town'; p2.x = 150; p2.y = 76; p2.cash = 5000; sim2.state.minutes = 720;
    expect(sim2.command('p2', { type: 'foodOrder', kitchenId: 'dominos', items: [{ item: 'wen_baconator', quantity: 1 }] }))
      .toContain("Domino's menu");
  });
});

describe('Phase 2 retail, pharmacy and hospital capacity', () => {
  it('supermart and second pharmacy have high restock plans', () => {
    const supermart = CAPACITY_PLANS.find(p => p.id === 'supermart')!;
    const pharmacy2 = CAPACITY_PLANS.find(p => p.id === 'pharmacy2')!;
    expect(supermart.restockAdd).toBeGreaterThanOrEqual(100);
    expect(pharmacy2.restockAdd).toBeGreaterThanOrEqual(80);

    const stock = { cash: 100000, groceries: 10, petfood: 10, water: 10, chai: 10, coffee: 10, umbrella: 10 };
    restockShop('supermart', stock, 200);
    expect(stock.groceries).toBe(130); // +120 morning delivery
    const meds = { cash: 100000, medicine: 10 };
    restockShop('pharmacy2', meds, 200);
    expect(meds.medicine).toBe(100); // +90
  });

  it('hospital expanded to 12 treatment beds with doctor/paramedic slots', () => {
    const beds = building('hospital')!.interior.props.filter(p => p.kind === 'medical');
    expect(beds).toHaveLength(HOSPITAL_SLOTS.beds);
    expect(HOSPITAL_SLOTS).toEqual({ beds: 12, doctors: 6, nurses: 8, paramedics: 10 });
  });

  it('phase 2 stock seeding is idempotent and never overwrites a till', () => {
    const state = createState();
    expect(state.stock.dominos.dom_margherita).toBe(80);
    expect(state.stock.supermart.groceries).toBe(200);
    expect(state.stock.pharmacy2.medicine).toBe(200);
    state.stock.dominos.cash = 123;
    expect(ensurePhase2Stock(state)).toBe(false);
    expect(state.stock.dominos.cash).toBe(123);
  });
});

describe('Phase 2 business tax: BJP 25% / Congress 38%, no thin air', () => {
  it('taxes tech, Domino, Wendy, Aangan and Supermart revenue', () => {
    expect(PHASE2_TAXABLE_VENUES).toEqual(expect.arrayContaining([
      'indoregram_hq', 'dilse_labs', 'indore_maps_hq', 'office', 'dominos', 'wendys', 'cafe', 'supermart',
    ]));
    expect(phase2TaxDue('bjp', 100000)).toBe(25000);
    expect(phase2TaxDue('congress', 100000)).toBe(38000);
  });

  it('settlement debits the venue till and credits Community Aid with a ledger entry', () => {
    const state = createState();
    const aid = createCommunityAid();
    const tillBefore = state.stock.dominos.cash, balanceBefore = aid.balance;
    const tax = settlePhase2BusinessTax(state, aid, 'congress', 'dominos', 10000, 3);
    expect(tax).toBe(3800);
    expect(state.stock.dominos.cash).toBe(tillBefore - 3800);
    expect(aid.balance).toBe(balanceBefore + 3800);
    const entry = aid.ledger.at(-1)!;
    expect(entry).toMatchObject({ day: 3, source: 'dominos', destination: 'community-aid', amount: 3800 });
    expect(entry.reason).toContain('38% (Congress)');
    expect(entry.reason).toContain('Municipal Treasury / Community Aid (dormitory + pension)');

    const bjpTax = settlePhase2BusinessTax(state, aid, 'bjp', 'indoregram_hq', 20000, 3);
    expect(bjpTax).toBe(5000);
    expect(aid.ledger.at(-1)?.reason).toContain('25% (BJP)');
    // Non-taxable / zero revenue settles nothing and creates no money.
    expect(settlePhase2BusinessTax(state, aid, 'bjp', 'grocer', 10000, 3)).toBe(0);
    expect(settlePhase2BusinessTax(state, aid, 'bjp', 'wendys', 0, 3)).toBe(0);
  });
});
