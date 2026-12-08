import type { Actor, WorldState } from './types';

export const NPC_ROSTER_VERSION = 2;
type Week = Array<[number, number] | null>;
type ShiftName = 'E' | 'L' | 'N' | null;
/** Five duties, two consecutive rest days and at least sixteen hours between duties. */
const CONTINUOUS: ShiftName[][] = [
  [null, null, 'E', 'E', 'E', 'E', 'E'],
  ['L', 'L', null, null, 'L', 'L', 'L'],
  ['N', 'N', 'N', 'N', null, null, 'N'],
  ['E', 'E', 'L', 'L', 'N', null, null],
  ['N', 'N', null, null, 'N', 'N', 'N'],
];
const EIGHT_HOUR = { E: [360, 840], L: [840, 1320], N: [1320, 1800] } as const;
const FOOD_HOURS = { E: [360, 840], L: [720, 1200], N: [960, 1440] } as const;
const hash = (id: string) => Array.from(id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
const fixed = (start: number, off: number[]): Week => Array.from({ length: 7 }, (_, day) => off.includes(day) ? null : [start, start + 480]);
const crew = (index: number, food = false): Week => CONTINUOUS[index % 5].map(name => name ? [...(food ? FOOD_HOURS : EIGHT_HOUR)[name]] : null);

function install(actor: Actor, roster: Week) {
  actor.npcRoster = roster;
  actor.npcRosterVersion = NPC_ROSTER_VERSION;
  actor.workdays = roster.filter(Boolean).length;
  const first = roster.find((shift): shift is [number, number] => !!shift);
  if (first) actor.shift = [...first];
}

/** Explicit identity groups keep new residents from moving everyone else's rest days. */
export function applyNpcRosters(state: WorldState): boolean {
  // Enforcer duty changes are independent of civilian and emergency roster versions.
  const enforcers=Object.values(state.npcs).filter(a=>a.gangResident?.duty==='enforcer');
  const gangChanged=enforcers.some(a=>a.npcGangRosterVersion!==1);
  if(gangChanged){
    for(const actor of enforcers)if(actor.npcGangRosterVersion!==1){
      const rank=Math.max(0,Number(actor.id.match(/(\d+)$/)?.[1]||1)-1)%4;
      install(actor,fixed(rank%2?1320:1200,[[0,1],[2,3],[4,5],[5,6]][rank]));actor.npcGangRosterVersion=1;
    }
    state.gangRosterVersion=1;
  }

  if(state.npcRosterVersion===NPC_ROSTER_VERSION&&Object.values(state.npcs).every(a=>a.npcRosterVersion===NPC_ROSTER_VERSION))return gangChanged;
  let changed = gangChanged;
  const set = (id: string, roster: Week) => {
    const actor = state.npcs[id];
    if (!actor || actor.npcRosterVersion === NPC_ROSTER_VERSION && actor.npcRoster?.length === 7) return;
    install(actor, roster); changed = true;
  };
  const group = (ids: string[], food = false) => ids.forEach((id, index) => set(id, crew(index, food)));
  group(['imran', 'pooja', 'harish', 'simran', 'paramedic_relief']);
  group(['suresh', 'meena', 'vinod', 'geeta', 'fire_relief']);
  group(['neha', 'farah', 'viren', 'ward_nurse_day', 'ward_nurse_night']);
  group(['priya', 'mohan', 'aarav', 'restaurant_chef_evening', 'restaurant_chef_relief'], true);
  group(['food_courier', 'food_courier2', 'food_courier3', 'food_courier4', 'food_courier_relief'], true);
  group(['sunita', 'kabir', 'restaurant_server_day', 'restaurant_server_evening', 'restaurant_server_day2'], true);
  set('diya', fixed(600, [2, 3]));
  group(['taxi_day1', 'taxi_day2', 'taxi_night1', 'taxi_night2', 'taxi_relief']);
  set('aangan_taxi', fixed(1320, [0, 6]));

  // Three teams, each with disjoint rest-day pairs: at least two duty officers.
  [['rajesh', 'alok', 'manav'], ['kavita', 'sneha', 'aparna'], ['arjun', 'imtiyaz', 'police_relief']].forEach((ids, team) => {
    ids.forEach((id, index) => set(id, fixed(360 + team * 480, [[0, 1], [2, 3], [4, 5]][index])));
  });
  ['rahul', 'ananya', 'vikram', 'yash', 'tanya', 'aditi', 'isha', 'sonal'].forEach(id => set(id, fixed(540, [5, 6])));
  for (const ids of [['rekha', 'pihu'], ['aisha', 'bhavna'], ['dev', 'arms_assistant'], ['rhea', 'showroom_relief'], ['lata', 'pushpa'], ['ravi', 'anil']]) {
    ids.forEach((id, index) => set(id, fixed(ids[0] === 'lata' ? 360 : 600, index ? [2, 3] : [0, 1])));
  }
  ['amit', 'om', 'kushal', 'aangan_grocer'].forEach((id, index) => set(id, fixed(600, [[0, 1], [2, 3], [4, 5], [5, 6]][index])));
  ['rohan', 'manoj', 'ritu', 'deepak', 'jatin'].forEach((id, index) => set(id, fixed(600, [[0, 1], [2, 3], [4, 5], [5, 6], [1, 2]][index])));
  const venues = [
    { start: 960, ids: ['ajay', 'bar_bartender', 'bar_server1', 'bar_server2'] },
    { start: 1080, ids: ['chetan', 'pub_bartender', 'pub_server1', 'aangan_server', 'pub_bouncer'] },
    { start: 1200, ids: ['varun', 'club_bartender', 'club_server', 'club_bouncer', 'club_dj'] },
  ];
  for (const venue of venues) venue.ids.forEach((id, index) => set(id, fixed(venue.start, [[0, 1], [2, 3], [4, 5], [5, 6], [1, 2]][index])));
  for (const actor of Object.values(state.npcs)) {
    if (actor.npcRosterVersion === NPC_ROSTER_VERSION && actor.npcRoster?.length === 7) continue;
    if (actor.gangResident) {
      const duty = actor.gangResident.duty, second = actor.id.endsWith('2');
      const off = duty === 'leader' ? [0, 1] : duty === 'lab' ? [2, 3] : second ? [4, 5] : [0, 1];
      set(actor.id, fixed(second ? 1320 : 1200, off));
    } else if (actor.workplace && actor.job !== 'Unemployed') {
      const first = hash(actor.id) % 7;
      set(actor.id, fixed(Math.min(1200, actor.shift?.[0] ?? 540), [first, (first + 1) % 7]));
    } else set(actor.id, Array.from({ length: 7 }, () => null));
  }
  // Fixed shifts and balanced, non-consecutive rest days keep daily coverage.
  const balanced=(actors:Actor[],starts:number[])=>actors.forEach((a,index)=>{const team=index%starts.length,rank=Math.floor(index/starts.length),size=actors.filter((_,i)=>i%starts.length===team).length;
    const off=[rank*2%7,(rank*2+1)%7];install(a,fixed(starts[team],off));});
  const all=Object.values(state.npcs);
  if(all.filter(a=>a.job==='Police officer').length===27)balanced(all.filter(a=>a.job==='Police officer'),[360,840,1320]);
  if(all.filter(a=>a.job==='Paramedic').length===15)balanced(all.filter(a=>a.job==='Paramedic'),[360,840,1320]);
  const riders=all.filter(a=>a.job==='Food delivery rider');
  const teams=[riders.slice(0,6),riders.slice(6,9),riders.slice(9,15)];
  if(riders.length===15)teams.forEach((actors,team)=>actors.forEach((a,i)=>install(a,fixed([360,600,960][team],[i*2%7,(i*2+1)%7]))));
  state.npcRosterVersion=NPC_ROSTER_VERSION;
  return changed;
}
