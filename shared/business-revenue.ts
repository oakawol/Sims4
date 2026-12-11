import { recordBusinessRevenue } from './community-aid';
import type { WorldState } from './types';

/**
 * Daily business revenue for every private business in town.
 *
 * Customer purchases (meals, drinks, shopping) already record revenue at
 * the till, but several real businesses had NO earning path at all:
 * Narmada Tech paid ₹8,400/day in coder salaries and earned exactly ₹0,
 * same for the bank, school, college and hospital. Their tills simply
 * went negative, which is money from thin air in reverse.
 *
 * Every business below earns from a named, real source: clients outside
 * town (software projects, wholesale orders), patients/students from
 * nearby villages, tourists and passing trade. Revenue is tied to the
 * staff actually on the roster that day (salary bill × sector margin),
 * with a deterministic day-to-day variation, credited to the till and
 * recorded in the business-tax base like any other sale. Public
 * departments (police, fire, cleaner, road depot, utility, election,
 * mayor house, Community Aid, mandir, masjid) are NOT here: they are
 * funded by the Community Aid fund, not by profit.
 */
export const BUSINESS_REVENUE_SOURCES: Record<string, { label: string; margin: number; fixed?: number }> = {
  office:     { label: 'Narmada Tech client projects (outside-town software clients)', margin: 2.2 },
  bank:       { label: 'Nagar Bank loan interest and service fees', margin: 2.0 },
  hospital:   { label: 'Hospital patients from Indore and nearby villages', margin: 1.6 },
  school:     { label: 'Indore Public School fees', margin: 1.8 },
  college:    { label: 'Holkar / DAVV College fees', margin: 2.0 },
  cafe:       { label: 'Aangan catering and outside orders', margin: 0.6 },
  bar:        { label: 'Sarafa Social evening trade', margin: 1.2 },
  pub:        { label: 'Nagar Taproom evening trade', margin: 1.2 },
  nightclub:  { label: 'Pulse Nightclub weekend crowd', margin: 1.2 },
  grocer:     { label: 'Gupta Kirana wholesale supply to nearby villages', margin: 1.5 },
  pharmacy:   { label: 'Sehat Pharmacy medicine sales', margin: 1.5 },
  tailor:     { label: 'Rang Tailors stitching orders', margin: 1.5 },
  gunshop:    { label: 'Malwa Sporting Arms licensed sales', margin: 1.5 },
  poha:       { label: 'Joshi Jewellery and craft orders', margin: 1.5 },
  garage:     { label: 'Patel Motors outside repair jobs', margin: 0.8 },
  petrol:     { label: 'Petrol pump highway traffic', margin: 2.0 },
  multiplex:  { label: 'Indore Multiplex tickets and snacks', margin: 0, fixed: 6000 },
  indoregram_hq: { label: 'IndoreGram ad and creator revenue', margin: 2.2, fixed: 30000 },
  dilse_labs: { label: 'DilSe premium subscriptions', margin: 2.2, fixed: 30000 },
  indore_maps_hq: { label: 'Indore Maps business listings and routing API', margin: 2.2, fixed: 30000 },
  dominos:    { label: "Domino's franchise delivery orders", margin: 0.6, fixed: 8000 },
  wendys:     { label: "Wendy's franchise counter and delivery orders", margin: 0.6, fixed: 8000 },
  supermart:  { label: 'Indore Supermart wholesale and retail sales', margin: 0.8, fixed: 15000 },
  pharmacy2:  { label: 'Sehat Pharmacy East medicine sales', margin: 1.5, fixed: 6000 },
};

/** Deterministic ±15% daily variation so revenue is not a flat print. */
function dayFactor(business: string, day: number): number {
  let h = day * 2654435761;
  for (const c of business) h = (h ^ c.charCodeAt(0)) * 16777619;
  return 0.85 + ((h >>> 0) % 31) / 100; // 0.85 .. 1.15
}

export function businessDailyRevenue(state: WorldState, business: string, day: number): number {
  const src = BUSINESS_REVENUE_SOURCES[business];
  if (!src) return 0;
  const salaryBill = Object.values(state.npcs)
    .filter(n => n.workplace === business)
    .reduce((t, n) => t + (n.salary || 0), 0);
  // `fixed` is the outside-town customer floor (franchise orders, ads,
  // subscriptions) before local staff are rostered; once staffed, the
  // salary-bill margin takes over when it is larger.
  const base = Math.max(src.fixed || 0, salaryBill * src.margin);
  if (base <= 0) return 0;
  return Math.round(base * dayFactor(business, day));
}

/**
 * Settle revenue for every completed day not yet settled. Called from
 * the economy tick just before the business-tax settlement, so the
 * same tick taxes yesterday's revenue. Idempotent via
 * state.businessRevenueSettledDay; catch-up after downtime settles
 * each missed day once.
 */
export function settleBusinessRevenue(state: WorldState, currentDay: number): Record<string, number> {
  const settled: Record<string, number> = {};
  const from = (state.businessRevenueSettledDay ?? -1) + 1;
  for (let day = Math.max(0, from); day < currentDay; day++) {
    for (const business of Object.keys(BUSINESS_REVENUE_SOURCES)) {
      const revenue = businessDailyRevenue(state, business, day);
      if (revenue <= 0) continue;
      const stock = state.stock?.[business];
      if (stock) stock.cash = (stock.cash || 0) + revenue;
      recordBusinessRevenue(state, business, revenue, day);
      settled[business] = (settled[business] || 0) + revenue;
    }
    state.businessRevenueSettledDay = day;
  }
  return settled;
}
