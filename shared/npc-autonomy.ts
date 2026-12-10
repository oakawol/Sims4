import type { Building } from './types';

export type AutonomyKind =
  | 'go_to_place_and_wait' | 'go_to_place' | 'follow_player' | 'meet_at'
  | 'go_home' | 'visit_player_home' | 'eat_together' | 'take_break'
  | 'skip_work' | 'call_taxi' | 'drive_to' | 'sit' | 'wait_minutes'
  | 'return_to_work' | 'refuse';

export interface AutonomyIntent {
  kind: AutonomyKind;
  buildingId?: string;
  placeText?: string;
  waitMinutes?: number;
  transport?: 'walk' | 'taxi' | 'drive';
  reason?: string;
}

export const AUTONOMY_KINDS: AutonomyKind[] = [
  'go_to_place_and_wait','go_to_place','follow_player','meet_at','go_home',
  'visit_player_home','eat_together','take_break','skip_work','call_taxi',
  'drive_to','sit','wait_minutes','return_to_work','refuse',
];

export const AUTONOMY_TRUST: Record<AutonomyKind, number> = {
  refuse: 0, return_to_work: 0, sit: 35, wait_minutes: 40, go_home: 30,
  eat_together: 50, meet_at: 55, follow_player: 55, go_to_place: 55,
  take_break: 55, visit_player_home: 60, call_taxi: 60, drive_to: 60,
  go_to_place_and_wait: 65, skip_work: 65,
};

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['the','a','an','at','to','in','on','house','home','building','bhavan']);

/** Natural-language place resolution against every town building: exact
 *  name/id, longest contained name, then distinctive-token overlap
 *  ("Sharma house" -> Sharma House, "bijli" -> Bijli Vibhag). */
export function resolvePlace(text: string, buildings: Building[]): Building | undefined {
  const t = ` ${norm(text)} `;
  if (!t.trim()) return undefined;
  let best: Building | undefined; let bestScore = 0;
  for (const b of buildings) {
    const name = norm(b.name), id = norm(b.id.replace(/_/g, ' '));
    let score = 0;
    if (t.includes(` ${name} `) || t.trim() === name) score = 100 + name.length;
    else if (id && t.includes(` ${id} `)) score = 90 + id.length;
    else {
      const tokens = name.split(' ').filter(w => w.length > 2 && !STOP.has(w));
      const hit = tokens.filter(w => t.includes(` ${w} `) || t.includes(` ${w}s `));
      if (hit.length) score = hit.length * 20 + Math.max(...hit.map(w => w.length))
        + (name.split(' ').some(w => STOP.has(w) && t.includes(` ${w} `)) ? 8 : 0);
      if (hit.length < tokens.length && tokens.length > 1 && hit.length === 1 && hit[0].length < 5) score = 0;
    }
    if (score > bestScore) { bestScore = score; best = b; }
  }
  return bestScore >= 24 ? best : undefined;
}

function waitMinutesFrom(t: string): number | undefined {
  const m = t.match(/(\d{1,3})\s*(minute|min|ghante|hour|hr)/);
  if (m) return Math.min(480, Number(m[1]) * (/ghante|hour|hr/.test(m[2]) ? 60 : 1));
  if (/aadha ghanta|half an hour/.test(t)) return 30;
  if (/ek ghanta|one hour|an hour/.test(t)) return 60;
  return undefined;
}

/** Authored fallback parser: understands movement/wait requests in
 *  English/Hinglish even when no exact command was coded, by combining a
 *  generic verb with any resolved town place. */
export function parseAutonomyRequest(text: string, buildings: Building[]): AutonomyIntent | undefined {
  const t = norm(text);
  if (!t) return undefined;
  const wait = waitMinutesFrom(t);
  const place = resolvePlace(text, buildings);
  const wantsWait = /\b(wait|stand|stay|ruk|rukna|ruko|khade|khada|intezaar|thehro|thehar)\b/.test(t);
  const wantsGo = /\b(go|walk|come|reach|head|chal|chalo|jao|ja|aa|aao|pahunch|nikal|bhaag|run)\b/.test(t);
  const wantsMeet = /\b(meet|milna|milte|milo|milenge)\b/.test(t);

  if (/\b(return|wapas|back)\b.*\b(work|office|duty|kaam)\b|\b(work|office|duty|kaam)\b.*\b(wapas|return|back)\b/.test(t))
    return { kind: 'return_to_work' };
  if (/skip work|don t go to work|kaam (par|pe) mat|chhutti le|holiday le|leave le/.test(t))
    return { kind: 'skip_work' };
  if (/take (a )?break|break le|aaram kar|rest kar lo/.test(t) && !place)
    return { kind: 'take_break', waitMinutes: wait };
  if (/\b(follow me|mere saath chalo|mere peeche|come with me|saath chalo)\b/.test(t))
    return { kind: 'follow_player', waitMinutes: wait };
  if (/(mere|my) (ghar|house|home)/.test(t) && (wantsGo || wantsMeet || wantsWait))
    return { kind: 'visit_player_home', waitMinutes: wait };
  if (/eat together|khana (saath|khaate)|dinner together|lunch together|saath khana/.test(t))
    return { kind: 'eat_together', buildingId: place?.id, placeText: place?.name };
  if (/\b(taxi| cab)\b/.test(t) && (place || wantsGo))
    return { kind: 'call_taxi', buildingId: place?.id, placeText: place?.name, transport: 'taxi', waitMinutes: wait };
  if (/\b(drive|gaadi se|car se|bike se)\b/.test(t) && place)
    return { kind: 'drive_to', buildingId: place.id, placeText: place.name, transport: 'drive', waitMinutes: wait };
  if (/\b(go home|ghar jao|ghar chale jao|apne ghar)\b/.test(t) && !place)
    return { kind: 'go_home', waitMinutes: wait };
  if (place && wantsWait && (wantsGo || wantsMeet || /\b(there|wahan|wahin|par|pe)\b/.test(t)))
    return { kind: 'go_to_place_and_wait', buildingId: place.id, placeText: place.name, waitMinutes: wait ?? 120 };
  if (place && wantsMeet)
    return { kind: 'meet_at', buildingId: place.id, placeText: place.name, waitMinutes: wait ?? 120 };
  if (place && wantsGo)
    return { kind: wantsWait ? 'go_to_place_and_wait' : 'go_to_place', buildingId: place.id, placeText: place.name, waitMinutes: wait };
  if (/\b(sit|baith|baitho|baith jao)\b/.test(t))
    return { kind: 'sit', buildingId: place?.id, placeText: place?.name, waitMinutes: wait ?? 30 };
  if (wantsWait)
    return { kind: 'wait_minutes', buildingId: place?.id, placeText: place?.name, waitMinutes: wait ?? 30 };
  return undefined;
}

/** Normalise an AI-supplied intent (structured output) into a safe intent. */
export function sanitiseIntent(raw: unknown, buildings: Building[]): AutonomyIntent | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const kind = String(r.kind || r.action || '') as AutonomyKind;
  if (!AUTONOMY_KINDS.includes(kind)) return undefined;
  const placeText = typeof r.placeText === 'string' ? r.placeText.slice(0, 80)
    : typeof r.place === 'string' ? r.place.slice(0, 80) : undefined;
  let buildingId = typeof r.buildingId === 'string' ? r.buildingId.slice(0, 80) : undefined;
  if (buildingId && !buildings.some(b => b.id === buildingId)) {
    buildingId = resolvePlace(buildingId, buildings)?.id;
  }
  if (!buildingId && placeText) buildingId = resolvePlace(placeText, buildings)?.id;
  const wait = Number(r.waitMinutes);
  return {
    kind, buildingId, placeText,
    waitMinutes: Number.isFinite(wait) ? Math.max(5, Math.min(480, Math.round(wait))) : undefined,
    transport: r.transport === 'taxi' || r.transport === 'drive' || r.transport === 'walk' ? r.transport : undefined,
    reason: typeof r.reason === 'string' ? r.reason.slice(0, 160) : undefined,
  };
}
