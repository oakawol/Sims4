import type { Actor, WorldState } from './types';

/**
 * Every resident has a real Indian first + last name. Job titles
 * (Paramedic, Police officer, ...) live only in `actor.job`, never in
 * `actor.name` — so DilSe cards, chat, news and the ledger always show a
 * person, not a role with a number.
 *
 * Ids are stable identity (relationships, beds, ledger actor fields all
 * key on id), so renaming is a pure display migration: nothing else moves.
 */
export const REAL_NAMES: Readonly<Record<string, string>> = {
  // Food delivery riders
  delivery_rider_1: 'Danish Ansari', delivery_rider_2: 'Komal Rathore',
  delivery_rider_3: 'Faizan Sheikh', delivery_rider_4: 'Payal Verma',
  delivery_rider_5: 'Suraj Pal', delivery_rider_6: 'Anjali Kushwah',
  delivery_rider_7: 'Gaurav Solanki', delivery_rider_8: 'Shreya Patil',
  delivery_rider_9: 'Mohit Chouhan', delivery_rider_10: 'Kajal Baghel',
  // Civic workers (gender matches the long-standing spawn parity)
  civic_safai_1: 'Savita Bairagi', civic_safai_2: 'Bholaram Ahirwar',
  civic_road_1: 'Phoolmati Gond', civic_road_2: 'Santosh Maravi',
  civic_bijli_1: 'Deepika Uikey', civic_clerk_1: 'Prakash Holkar',
  // Police officers
  police_officer_1: 'Rajendra Sisodiya', police_officer_2: 'Vandana Tomar',
  police_officer_3: 'Shailendra Rajput', police_officer_4: 'Preeti Chauhan',
  police_officer_5: 'Ashok Gurjar', police_officer_6: 'Mamta Solanki',
  police_officer_7: 'Vijayendra Parihar', police_officer_8: 'Seema Kushwah',
  police_officer_9: 'Harendra Yadav', police_officer_10: 'Jyoti Malviya',
  police_officer_11: 'Bhupendra Thakur',
  // Paramedics
  paramedic_1: 'Sachin Waskel', paramedic_2: 'Asha Bhuriya',
  paramedic_3: 'Yogesh Dawar', paramedic_4: 'Manisha Kanesh',
  paramedic_5: 'Arvind Mujalda', paramedic_6: 'Priyanka Alawa',
  paramedic_7: 'Kamlesh Ninama', paramedic_8: 'Sunaina Barde',
  paramedic_9: 'Devendra Rawat', paramedic_10: 'Lalita Meda',
  // freelancer_1 is Meera Chauhan (elections); freelancer_2 was numbered.
  freelancer_2: 'Ishita Nagar',
  // Election candidates (same names elections.ts assigns).
  civic_mayor: 'Rakesh Malviya', freelancer_1: 'Meera Chauhan',
  // Gang members whose surname was just the gang name.
  malwa_lab3: 'Ritu Baghel', malwa_runner3: 'Dev Sisodiya',
  sarafa_lab3: 'Ira Menon', sarafa_runner3: 'Omkar Verma',
  // Single-name / stage-name residents from the canonical roster.
  petrol_day1: 'Suresh Rawat', bus_day1: 'Imran Ansari', club_dj: 'Naman Verma',
};

/** Deterministic spare names for any future generic spawn / outsider. */
const SPARE: Record<'male' | 'female', string[]> = {
  male: ['Salim Qureshi', 'Rafiq Mansoori', 'Wasim Akhtar', 'Nadeem Siddiqui',
    'Tariq Aziz', 'Shahid Raza', 'Irfan Pathan', 'Javed Akram',
    'Mukesh Sahu', 'Rameshwar Prasad', 'Chandrabhan Singh', 'Laxman Das',
    'Tejpal Singh', 'Narendra Bais', 'Kailash Chandra', 'Omkar Nath'],
  female: ['Shabana Parveen', 'Nasreen Bano', 'Farida Khatoon', 'Ruksana Begum',
    'Shahnaz Fatima', 'Afsana Khanam', 'Rubina Shaikh', 'Heena Kausar',
    'Sarojini Devi', 'Kamla Bai', 'Gulab Bai', 'Savitri Devi',
    'Parvati Bai', 'Durga Prasad', 'Laxmi Narayan', 'Anita Rani'],
};

const GENERIC = /^(?:.*\b\d+\b.*|unknown outsider|dj\s+\w+)$/i;
export const isGenericName = (name: string): boolean =>
  !name || GENERIC.test(name.trim()) || name.trim().split(/\s+/).length < 2;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** A real name for an id: canonical map first, else a deterministic spare. */
export function realNameFor(id: string, gender: Actor['gender'] = 'male', taken?: ReadonlySet<string>): string {
  if (REAL_NAMES[id] && !taken?.has(REAL_NAMES[id])) return REAL_NAMES[id];
  const pool = SPARE[gender === 'female' ? 'female' : 'male'];
  const start = hash(id) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const name = pool[(start + i) % pool.length];
    if (!taken?.has(name)) return name;
  }
  return pool[start];
}

/**
 * Migration for existing saves: rename every generic/numbered/single-word
 * NPC name (and any duplicate full name) to a unique real name, and rewrite
 * the old generic names inside saved text (news, ledger reasons, chat,
 * gram/dating posts, bed labels) so no surface keeps showing
 * "Paramedic 2". Ids, relationships, beds and money are untouched.
 * Idempotent and deterministic.
 */
export function ensureRealNames(state: WorldState): boolean {
  const npcs = Object.values(state.npcs || {});
  const renames = new Map<string, string>(); // old display name -> new
  const taken = new Set<string>();
  let changed = false;
  // First pass: keep every already-real, unique name.
  for (const actor of npcs) {
    if (!isGenericName(actor.name) && !taken.has(actor.name)) taken.add(actor.name);
  }
  // Current name -> holder ids, kept in step with renames below so the
  // duplicate test stays exact without rescanning every resident per actor.
  const holders = new Map<string, Set<string>>();
  for (const actor of npcs) {
    const set = holders.get(actor.name) || new Set<string>();
    set.add(actor.id); holders.set(actor.name, set);
  }
  for (const actor of [...npcs].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))) {
    const needs = isGenericName(actor.name) || (REAL_NAMES[actor.id] !== undefined && actor.name !== REAL_NAMES[actor.id]);
    const duplicate = !isGenericName(actor.name)
      && [...(holders.get(actor.name) || [])].some(id => id !== actor.id && id < actor.id);
    if (!needs && !duplicate) continue;
    const next = realNameFor(actor.id, actor.gender, taken);
    if (next === actor.name) { taken.add(next); continue; }
    if (actor.name && !renames.has(actor.name)) renames.set(actor.name, next);
    holders.get(actor.name)?.delete(actor.id);
    actor.name = next;
    const set = holders.get(next) || new Set<string>();
    set.add(actor.id); holders.set(next, set);
    taken.add(next);
    changed = true;
  }
  if (!renames.size) return changed;
  // Rewrite saved text surfaces. Keys that hold ids are never touched;
  // only string values, and only whole old-name occurrences.
  const olds = [...renames.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(olds.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const seen = new Set<object>();
  const walk = (value: unknown, depth: number): unknown => {
    if (typeof value === 'string') return value.replace(pattern, m => renames.get(m) || m);
    if (!value || typeof value !== 'object' || depth > 12 || seen.has(value as object)) return value;
    seen.add(value as object);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = walk(value[i], depth + 1);
    } else {
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (key === 'id' || key.endsWith('Id') || key.endsWith('Ids')) continue;
        (value as Record<string, unknown>)[key] = walk(entry, depth + 1);
      }
    }
    return value;
  };
  // NPC records themselves were renamed above; their activity/memories may
  // still quote the old name, so they are included in the walk. Player
  // records are walked for quoted text only — a player's own chosen name
  // is never rewritten because it cannot equal a generic NPC name.
  walk(state, 0);
  return true;
}
