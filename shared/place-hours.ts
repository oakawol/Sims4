/**
 * Real opening hours per place, shared by the phone Indore Maps and the
 * full-screen M map so the two can never disagree. Hours come from the
 * systems that actually run each place: nightlife venues, school timings,
 * prayer windows, Aangan's 06:00–24:00 kitchen, staff shifts for civic
 * offices, and shop counters. No place falls back to a generic
 * 06:00–22:00 — every known building/kind has its own hours.
 */
export interface PlaceHours { open: boolean; label: string; hours: string }

const clock = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

interface Window { start: number; end: number; note?: string; days?: number[] }

/** [start, end) in minutes; end may exceed 1440 for after-midnight closing.
 *  days: weekday indexes allowed (Mon=0 … Sat=5, Sun=6), default all. */
const HOURS: Record<string, Window> = {
  // Emergency / fuel: genuinely round the clock in the sim (refuel and
  // emergency duty have no hour gate).
  hospital: { start: 0, end: 1440, note: 'Open 24 hours' },
  police: { start: 0, end: 1440, note: 'Open 24 hours' },
  firestation: { start: 0, end: 1440, note: 'Open 24 hours' },
  petrol: { start: 0, end: 1440, note: 'Open 24 hours · fuel anytime' },
  // Food: Aangan is the town's restaurant, kitchen 06:00 to midnight.
  cafe: { start: 360, end: 1440 },
  // Nightlife venues (shared/nightlife.ts NIGHTLIFE_VENUES).
  bar: { start: 960, end: 1440 },
  pub: { start: 1080, end: 1560 },
  nightclub: { start: 1200, end: 1680 },
  // Education: school + college 08:30–14:30, Monday–Saturday.
  school: { start: 510, end: 870, days: [0, 1, 2, 3, 4, 5] },
  college: { start: 510, end: 870, days: [0, 1, 2, 3, 4, 5] },
  multiplex: { start: 600, end: 1380 },
  // Civic / offices follow their staff shifts.
  bank: { start: 540, end: 1020, note: 'ATM 24 hours' },
  office: { start: 540, end: 1140 },
  utility: { start: 540, end: 1020 },
  cleaner: { start: 360, end: 840 },
  road_depot: { start: 480, end: 1020 },
  community_aid: { start: 480, end: 1200 },
  election_bhavan: { start: 480, end: 1080, note: 'polling 08:00–18:00 on election day' },
  mayor_house: { start: 540, end: 1020, note: 'Mayor residence · Z+ security 24 hours' },
  // Shops & services.
  grocer: { start: 420, end: 1320 },
  poha: { start: 480, end: 1320, note: 'Jewellery & craft market' },
  pharmacy: { start: 480, end: 1320 },
  tailor: { start: 600, end: 1260 },
  gunshop: { start: 600, end: 1200 },
  garage: { start: 480, end: 1200 },
  showroom: { start: 600, end: 1200 },
  sarafa: { start: 480, end: 1320 },
  rajwada: { start: 300, end: 1320, note: 'Courtyard garden' },
};

const KIND_HOURS: Record<string, Window> = {
  shop: { start: 540, end: 1260 },
  cafe: { start: 360, end: 1440 },
  bar: { start: 960, end: 1440 },
  pub: { start: 1080, end: 1560 },
  nightclub: { start: 1200, end: 1680 },
  bank: { start: 540, end: 1020, note: 'ATM 24 hours' },
  office: { start: 540, end: 1140 },
  utility: { start: 540, end: 1020 },
  landmark: { start: 480, end: 1320 },
  gunshop: { start: 600, end: 1200 },
  garage: { start: 480, end: 1200 },
  petrol: { start: 0, end: 1440, note: 'Open 24 hours · fuel anytime' },
  hospital: { start: 0, end: 1440, note: 'Open 24 hours' },
  police: { start: 0, end: 1440, note: 'Open 24 hours' },
  firestation: { start: 0, end: 1440, note: 'Open 24 hours' },
  aid: { start: 480, end: 1200 },
  election: { start: 480, end: 1080 },
  multiplex: { start: 600, end: 1380 },
  school: { start: 510, end: 870, days: [0, 1, 2, 3, 4, 5] },
  college: { start: 510, end: 870, days: [0, 1, 2, 3, 4, 5] },
};

export const PRAYER_WINDOWS: [number, number][] = [[390, 570], [750, 930], [1140, 1320]];
export const PRAYER_HOURS_LABEL = '06:30–09:30, 12:30–15:30, 19:00–22:00';

function windowLabel(w: Window): string {
  if (w.start === 0 && w.end >= 1440) return w.note || 'Open 24 hours';
  const base = `${clock(w.start)}–${w.end === 1440 ? '24:00' : clock(w.end)}`;
  const days = w.days ? ' · Mon–Sat' : '';
  return w.note ? `${base}${days} · ${w.note}` : `${base}${days}`;
}

function windowOpen(w: Window, minutes: number): boolean {
  const day = Math.floor(minutes / 1440);
  const minute = ((minutes % 1440) + 1440) % 1440;
  if (w.days && !w.days.includes(((day % 7) + 7) % 7)) {
    // After-midnight tail of a previous allowed day still counts.
    if (!(w.end > 1440 && minute < w.end - 1440 && w.days.includes((((day - 1) % 7) + 7) % 7))) return false;
    return true;
  }
  return (minute >= w.start && minute < Math.min(1440, w.end))
    || (w.end > 1440 && minute < w.end - 1440);
}

/** Open/closed + a label carrying this place's real hours. */
export function placeHours(id: string, kind: string, minutes: number): PlaceHours {
  if (id === 'mandir' || id === 'masjid' || kind === 'mandir' || kind === 'masjid') {
    const minute = ((minutes % 1440) + 1440) % 1440;
    const open = PRAYER_WINDOWS.some(([a, b]) => minute >= a && minute < b);
    return {
      open,
      hours: PRAYER_HOURS_LABEL,
      label: `${open ? 'Prayer window open' : 'Between prayer windows'} · ${PRAYER_HOURS_LABEL}`,
    };
  }
  const w = HOURS[id] || KIND_HOURS[kind] || { start: 540, end: 1260 };
  const open = windowOpen(w, minutes);
  const hours = windowLabel(w);
  if (w.start === 0 && w.end >= 1440) return { open: true, hours, label: hours };
  return { open, hours, label: `${open ? 'Open now' : 'Closed'} · ${hours}` };
}
