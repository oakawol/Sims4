import type { Actor, WorldState } from './types';
import type { CommunityAid } from './community-aid';
import { recordAidIncome } from './community-aid';

/**
 * Phase 2 of the 450-resident town blueprint: workplaces, food venues,
 * retail/medical capacity and the business tax that funds the dormitory
 * and pensions. This module is deliberately data + pure logic only, keyed
 * by stable venue ids, so the Phase 1 map work can add the physical lots
 * (buildings with these ids) in parallel and everything here lights up
 * without a merge rewrite. Until a lot exists, stock/tills for the venue
 * are still seeded (ensurePhase2Stock) and delivery falls back to the
 * Aangan dispatch point; the moment building(id) exists it is used.
 */

export type Phase2Party = 'bjp' | 'congress';

/* ---------------- Tech offices: 4 offices x 30 slots, dual shifts ------- */

export interface TechShift { label: 'Shift A' | 'Shift B'; start: number; end: number; slots: number }
export interface TechOffice {
  id: string; name: string; roles: [string, string];
  shifts: [TechShift, TechShift]; totalSlots: number; salary: number;
}
const office = (id: string, name: string, roles: [string, string], start: number, salary: number): TechOffice => ({
  id, name, roles, salary, totalSlots: 30,
  shifts: [
    { label: 'Shift A', start, end: start + 480, slots: 15 },
    { label: 'Shift B', start: start + 480, end: start + 960, slots: 15 },
  ],
});
export const TECH_OFFICES: readonly TechOffice[] = [
  office('indoregram_hq', 'IndoreGram HQ', ['Feed Engineer', 'Trust & Safety Specialist'], 360, 1900),
  office('dilse_labs', 'DilSe Labs', ['Matchmaking Engineer', 'Community Safety Specialist'], 375, 1850),
  office('indore_maps_hq', 'Indore Maps', ['GIS Engineer', 'Traffic Systems Engineer'], 390, 1850),
  // Narmada Tech keeps its established building id so existing residents,
  // saves, parking and revenue history stay attached to the same venue.
  office('office', 'Narmada Tech', ['Software Developer', 'Software Architect'], 405, 1800),
];
export const techOffice = (id?: string) => TECH_OFFICES.find(o => o.id === id);

export interface TechSlot { officeId: string; shiftIndex: 0 | 1; role: string; start: number; end: number }
/** All 30 slots of an office: 15 per shift, roles split 8/7 per shift so
 * each role totals exactly 15 across the day. */
export function techSlots(officeId: string): TechSlot[] {
  const o = techOffice(officeId); if (!o) return [];
  const slots: TechSlot[] = [];
  o.shifts.forEach((shift, shiftIndex) => {
    const firstRoleCount = shiftIndex === 0 ? 8 : 7;
    for (let i = 0; i < shift.slots; i++) slots.push({
      officeId, shiftIndex: shiftIndex as 0 | 1,
      role: o.roles[i < firstRoleCount ? 0 : 1], start: shift.start, end: shift.end,
    });
  });
  return slots;
}
/** Residents (NPC + player) currently holding a slot on one shift. */
export function techShiftOccupancy(state: WorldState, officeId: string, shiftIndex: 0 | 1, exceptId?: string): number {
  const o = techOffice(officeId); if (!o) return 0;
  const shift = o.shifts[shiftIndex];
  return [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(a => a.id !== exceptId && a.workplace === officeId && a.shift?.[0] === shift.start && a.shift?.[1] === shift.end)
    .length;
}
export function techShiftOpenSlots(state: WorldState, officeId: string, shiftIndex: 0 | 1, exceptId?: string): number {
  const o = techOffice(officeId); if (!o) return 0;
  return Math.max(0, o.shifts[shiftIndex].slots - techShiftOccupancy(state, officeId, shiftIndex, exceptId));
}

/* ---------------- Food venues: Aangan, Domino's, Wendy's ---------------- */

export interface Phase2MenuItem {
  id: string; name: string; category: string; price: number; hunger: number;
  water?: number; venueId: string; veg: boolean;
}
const item = (venueId: string, id: string, name: string, category: string, price: number, hunger: number, veg = true, water?: number): Phase2MenuItem =>
  ({ id, name, category, price, hunger, venueId, veg, ...(water ? { water } : {}) });

export const DOMINOS_MENU: readonly Phase2MenuItem[] = [
  item('dominos', 'dom_margherita', 'Margherita', 'Pizza', 199, 65),
  item('dominos', 'dom_farmhouse', 'Farmhouse', 'Pizza', 299, 72),
  item('dominos', 'dom_peppy_paneer', 'Peppy Paneer', 'Pizza', 329, 72),
  item('dominos', 'dom_veggie_paradise', 'Veggie Paradise', 'Pizza', 299, 68),
  item('dominos', 'dom_garlic_breadsticks', 'Garlic Breadsticks', 'Sides', 129, 42),
  item('dominos', 'dom_thick_shake_oreo', 'Oreo Thick Shake', 'Thick Shakes', 149, 30, true, 35),
  item('dominos', 'dom_thick_shake_kitkat', 'KitKat Thick Shake', 'Thick Shakes', 149, 30, true, 35),
  item('dominos', 'dom_thick_shake_chocolate', 'Chocolate Thick Shake', 'Thick Shakes', 139, 30, true, 35),
  item('dominos', 'dom_thick_shake_strawberry', 'Strawberry Thick Shake', 'Thick Shakes', 139, 28, true, 35),
];
export const WENDYS_MENU: readonly Phase2MenuItem[] = [
  // Non-veg (red dot): beef/chicken burgers and nuggets.
  item('wendys', 'wen_daves_single', "Dave's Single", 'Burgers', 249, 70, false),
  item('wendys', 'wen_daves_double', "Dave's Double", 'Burgers', 349, 85, false),
  item('wendys', 'wen_baconator', 'Baconator', 'Burgers', 399, 88, false),
  item('wendys', 'wen_spicy_chicken', 'Spicy Chicken Sandwich', 'Chicken', 229, 66, false),
  item('wendys', 'wen_crispy_nuggets', 'Crispy Chicken Nuggets', 'Chicken', 179, 52, false),
  // Veg (green dot).
  item('wendys', 'wen_sea_salt_fries', 'Sea Salt Fries', 'Sides', 119, 40),
  item('wendys', 'wen_chocolate_frosty', 'Chocolate Frosty', 'Frosty', 129, 30, true, 30),
  item('wendys', 'wen_vanilla_frosty', 'Vanilla Frosty', 'Frosty', 129, 30, true, 30),
  item('wendys', 'wen_pretzel_veggie_burger', 'Pretzel Veggie Burger', 'Burgers', 199, 62),
  item('wendys', 'wen_apple_pecan_salad', 'Apple Pecan Salad', 'Salads', 219, 48),
];
export const PHASE2_MENU: readonly Phase2MenuItem[] = [...DOMINOS_MENU, ...WENDYS_MENU];

export interface FoodVenue {
  id: string; name: string; tagline: string; pureVeg: boolean;
  /** Dining tables (Aangan) / counter seats; staffSlots is the roster size. */
  tables: number; staffSlots: number; staffRoles: string[];
}
export const FOOD_VENUES: readonly FoodVenue[] = [
  { id: 'cafe', name: 'Aangan Family Restaurant', tagline: 'Indori thali, poha, dosa', pureVeg: false, tables: 12, staffSlots: 14,
    staffRoles: ['Restaurant chef', 'Restaurant server', 'Barista', 'Food delivery rider'] },
  { id: 'dominos', name: "Domino's", tagline: 'Pizza, garlic breadsticks, thick shakes', pureVeg: true, tables: 8, staffSlots: 11,
    staffRoles: ['Pizza maker', 'Counter crew', 'Food delivery rider'] },
  { id: 'wendys', name: "Wendy's", tagline: 'Burgers, nuggets, Frosty', pureVeg: false, tables: 8, staffSlots: 11,
    staffRoles: ['Grill crew', 'Counter crew', 'Food delivery rider'] },
];
export const foodVenue = (id?: string) => FOOD_VENUES.find(v => v.id === id);
export const isFoodVenueId = (id?: string) => !!foodVenue(id);

/** Menu of one venue; Aangan items are supplied by restaurant.ts (FOOD_MENU
 * rows carry venueId 'cafe'), Domino's/Wendy's rows live here. */
export function filterVenueMenu<T extends { name: string; category: string; veg?: boolean }>(
  menu: readonly T[], query = '', category = 'All', pureVegOnly = false,
): T[] {
  const q = query.trim().toLowerCase();
  return menu.filter(entry => {
    if (pureVegOnly && entry.veg === false) return false;
    if (category === 'Pure Veg' && entry.veg === false) return false;
    if (category === 'Quick Bites' && !('hunger' in entry && (entry as { hunger: number }).hunger <= 35)) return false;
    if (!['All', 'Pure Veg', 'Quick Bites'].includes(category) && entry.category !== category) return false;
    return !q || entry.name.toLowerCase().includes(q) || entry.category.toLowerCase().includes(q);
  });
}

/* ---------------- Retail + medical capacity ----------------------------- */

export interface CapacityPlan {
  id: string; name: string; staffSlots: number; staffRoles: string[];
  /** Daily restock: cap per line and units added per morning delivery. */
  restockCap: number; restockAdd: number; beds?: number;
}
export const CAPACITY_PLANS: readonly CapacityPlan[] = [
  { id: 'supermart', name: 'Indore Supermart', staffSlots: 14, staffRoles: ['Store manager', 'Shelf assistant', 'Cashier', 'Stock runner'],
    restockCap: 400, restockAdd: 120 },
  { id: 'pharmacy2', name: 'Sehat Pharmacy — East', staffSlots: 6, staffRoles: ['Pharmacist', 'Pharmacy assistant'],
    restockCap: 300, restockAdd: 90 },
  { id: 'hospital', name: 'Indore Community Hospital', staffSlots: 24, beds: 12,
    staffRoles: ['Doctor', 'Nurse', 'Paramedic'], restockCap: 240, restockAdd: 60 },
];
export const capacityPlan = (id?: string) => CAPACITY_PLANS.find(p => p.id === id);
/** Doctor/paramedic/nurse slot split inside the expanded hospital roster. */
export const HOSPITAL_SLOTS = { beds: 12, doctors: 6, nurses: 8, paramedics: 10 } as const;

/* ---------------- Business tax: BJP 25% / Congress 38% ------------------ */

export const PHASE2_BUSINESS_TAX_RATE: Record<Phase2Party, number> = { bjp: 0.25, congress: 0.38 };
/** Venues whose revenue is taxed at the sitting party's Phase 2 rate into
 * the Municipal Treasury / Community Aid fund (dormitory + pensions). */
export const PHASE2_TAXABLE_VENUES: readonly string[] = [
  ...TECH_OFFICES.map(o => o.id), 'dominos', 'wendys', 'cafe', 'supermart',
];
export const isPhase2Taxable = (id?: string) => !!id && PHASE2_TAXABLE_VENUES.includes(id);
export const phase2TaxRate = (party: Phase2Party) => PHASE2_BUSINESS_TAX_RATE[party];
export const phase2TaxDue = (party: Phase2Party, revenue: number) =>
  Math.round(Math.max(0, revenue) * phase2TaxRate(party));

/**
 * Settle one day of Phase 2 business tax. Money is never created: the tax
 * is debited from the venue till (which may go negative, exactly like the
 * existing business-tax settlement — wages drain tills before settlement)
 * and credited to Community Aid with a ledger entry naming the Municipal
 * Treasury purpose. Returns the tax actually settled.
 */
export function settlePhase2BusinessTax(
  state: WorldState, aid: CommunityAid, party: Phase2Party, venueId: string, revenue: number, day: number,
): number {
  if (!isPhase2Taxable(venueId) || !(revenue > 0)) return 0;
  const tax = phase2TaxDue(party, revenue);
  if (tax <= 0) return 0;
  const stock = state.stock?.[venueId];
  if (stock) stock.cash = (stock.cash || 0) - tax;
  aid.balance = (aid.balance ?? 0) + tax;
  recordAidIncome(aid, day, tax);
  (aid.ledger ??= []).push({
    day, source: venueId, destination: 'community-aid', amount: tax,
    reason: `Business revenue tax ${Math.round(phase2TaxRate(party) * 100)}% (${party === 'bjp' ? 'BJP' : 'Congress'}) — Municipal Treasury / Community Aid (dormitory + pension)`,
  });
  return tax;
}

/* ---------------- Stock seeding for venues without lots yet ------------- */

export const PHASE2_VENUE_IDS: readonly string[] = [
  ...TECH_OFFICES.map(o => o.id), ...FOOD_VENUES.map(v => v.id),
  ...CAPACITY_PLANS.map(p => p.id),
];
const openingCash = (id: string) => id === 'supermart' ? 60000 : isFoodVenueId(id) ? 30000 : 80000;
/** Seed till + menu/grocery/medicine stock for every Phase 2 venue that has
 * no stock record yet (fresh town, old save, or lot not merged yet).
 * Idempotent; never overwrites an existing till or line. */
export function ensurePhase2Stock(state: WorldState): boolean {
  state.stock ||= {};
  let changed = false;
  for (const id of PHASE2_VENUE_IDS) {
    if (!state.stock[id]) { state.stock[id] = { cash: openingCash(id), ingredients: 250, water: 150 }; changed = true; }
    const stock = state.stock[id];
    for (const entry of PHASE2_MENU.filter(m => m.venueId === id))
      if (!Number.isFinite(stock[entry.id])) { stock[entry.id] = 80; changed = true; }
    if (id === 'supermart') for (const key of ['groceries', 'petfood', 'water', 'chai', 'coffee', 'umbrella'])
      if (!Number.isFinite(stock[key])) { stock[key] = 200; changed = true; }
    if (id === 'pharmacy2' && !Number.isFinite(stock.medicine)) { stock.medicine = 200; changed = true; }
  }
  return changed;
}

/** Staff-slot occupancy for a food/retail/medical venue (roster planning
 * and WorkPlace display; NPC assignment itself is population work). */
export function venueStaffCount(state: WorldState, venueId: string): number {
  return [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter((a: Actor) => a.workplace === venueId).length;
}
