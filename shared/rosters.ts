import type { Actor, WorldState } from './types';

export const NPC_ROSTER_VERSION = 4;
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

  // Rider coverage is a fixed 6/3/6 team split (06:00/10:00/16:00 starts,
  // staggered rest pairs), assigned by rider order. It must be repaired
  // even on a current-version save: the five named couriers receive a
  // rotating crew roster during initial town creation, before the ten
  // expansion riders exist, and the saved-roster guard below then kept
  // that crew pattern forever, leaving only two riders on the 06:00 team
  // on day 0. The assignment is deterministic by order, so re-applying it
  // on reload is a no-op for a correct save and never moves rest days.
  const repairRiders=():boolean=>{
    const riders=Object.values(state.npcs).filter(a=>a.job==='Food delivery rider');
    if(riders.length<15)return false;
    let repaired=false;
    riders.forEach((actor,index)=>{
      // Established 15 keep the 6/3/6 split; 450-town extra riders
      // rotate across the three teams so no shift is starved.
      const team=index<15?(index<6?0:index<9?1:2):(index-15)%3;
      const rank=index<15?index-[0,6,9][team]:Math.floor((index-15)/3)+[6,3,6][team];
      const roster=fixed([360,600,960][team],[rank*2%7,(rank*2+1)%7]);
      const same=actor.npcRoster?.length===7&&roster.every((shift,day)=>
        shift===null?actor.npcRoster![day]===null
          :actor.npcRoster![day]?.[0]===shift[0]&&actor.npcRoster![day]?.[1]===shift[1]);
      if(!same){install(actor,roster);repaired=true;}
    });
    return repaired;
  };
  // Restaurant kitchen/floor staff keep the shift team they were hired
  // for (morning 06:00-14:00, midday 12:00-20:00, evening 16:00-24:00),
  // five duties a week with rest pairs staggered inside
  // each team. The rotating continuous-crew roster previously applied
  // to them left exactly one chef and one waiter on duty at breakfast
  // every day, so seated diners and ready plates queued for hours and
  // most table orders expired unserved. Like the riders, repair this
  // even on a current-version save; the assignment is deterministic,
  // so re-applying it on reload is a no-op for a correct save.
  const repairCafeStaff=():boolean=>{
    const teams: Array<[string, [number, number], number[]]> = [
      ['sunita', [360, 840], [5, 6]], ['priya', [360, 840], [0, 1]],
      ['aarav', [360, 840], [2, 3]], ['restaurant_server_day', [360, 840], [3, 4]],
      ['restaurant_server_day2', [360, 840], [1, 2]],
      ['kabir', [720, 1200], [0, 1]], ['mohan', [720, 1200], [2, 3]],
      ['diya', [720, 1200], [4, 5]], ['restaurant_server_evening', [960, 1440], [5, 6]],
      ['restaurant_chef_evening', [960, 1440], [1, 2]],
      ['restaurant_chef_relief', [960, 1440], [3, 4]],
    ];
    let repaired=false;
    for(const [id, shift, off] of teams){
      const actor=state.npcs[id];
      if(!actor || actor.workplace!=='cafe')continue;
      // A deliberately pinned seven-day roster (test fixtures, a
      // resident who genuinely works every day) is not the broken
      // rotating-crew pattern this repair exists to replace.
      if(actor.npcRoster?.length===7&&actor.npcRoster.every(Boolean))continue;
      const roster: Week=Array.from({length:7},(_,day)=>off.includes(day)?null:[...shift] as [number,number]);
      const same=actor.npcRoster?.length===7&&roster.every((entry,day)=>
        entry===null?actor.npcRoster![day]===null
          :actor.npcRoster![day]?.[0]===entry[0]&&actor.npcRoster![day]?.[1]===entry[1]);
      if(!same){install(actor,roster);repaired=true;}
    }
    return repaired;
  };
  if(state.npcRosterVersion===NPC_ROSTER_VERSION&&Object.values(state.npcs).every(a=>a.npcRosterVersion===NPC_ROSTER_VERSION))return repairRiders()||repairCafeStaff()||gangChanged;
  // Rosters already saved at the current version are the resident's real
  // rest days. Adding/migrating other residents on load must not rebalance
  // them away (an overnight officer mid-shift became a rest day on reload,
  // so their attendance never reached payday).
  const savedRosters=new Set(Object.values(state.npcs)
    .filter(a=>a.npcRosterVersion===NPC_ROSTER_VERSION&&a.npcRoster?.length===7).map(a=>a.id));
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
  set('civic_pujari', Array.from({ length: 7 }, () => [360, 1215] as [number, number]));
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
    { start: 1080, ids: ['pub_bartender', 'chetan', 'pub_server1', 'aangan_server', 'pub_bouncer'] },
    { start: 1200, ids: ['varun', 'club_bartender', 'club_server', 'club_bouncer', 'club_dj'] },
  ];
  for (const venue of venues) venue.ids.forEach((id, index) => set(id, fixed(venue.start, [[0, 1], [2, 3], [4, 5], [5, 6], [1, 2]][index])));
  for (const actor of Object.values(state.npcs)) {
    // School/college people: synchronized 08:30-14:30 Mon-Sat, Sunday off.
    if (actor.education) { install(actor, Array.from({ length: 7 }, (_, d) => d < 6 ? [510, 870] as [number, number] : null)); changed = true; continue; }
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
  // Rebalance whole services even when an earlier named group already installed
  // a roster, otherwise those members leave holes in daily coverage. Keep each
  // worker on the shift team they were hired for when it is one of the teams.
  const balanced=(actors:Actor[],starts:number[])=>{
    const teams:Actor[][]=starts.map(()=>[]);
    for(const a of actors){let hired=starts.indexOf(a.shift?.[0]??-1);if(hired<0&&(a.shift?.[0]??0)>=1080)hired=starts.length-1;if(hired>=0)teams[hired].push(a);}
    for(const a of actors){if(starts.includes(a.shift?.[0]??-1)||(a.shift?.[0]??0)>=1080)continue;const smallest=teams.reduce((best,team,i)=>team.length<teams[best].length?i:best,0);teams[smallest].push(a);}
    // Rest pairs start at rank 0 ([0,1],[2,3],[4,5],...) so the named
    // officers keep the rest days their teams above were designed with;
    // a +2 rotation put manav/police_relief off on day 0 and shifted
    // imtiyaz's patrol rank/beat. Coverage per day is unchanged.
    teams.forEach((team,t)=>team.forEach((a,rank)=>{
      if(savedRosters.has(a.id))return; // keep the saved rest days (see above)
      const off=[rank*2%7,(rank*2+1)%7];install(a,fixed(starts[t],off));
    }));
  };
  const all=Object.values(state.npcs);
  if(all.filter(a=>a.job==='Police officer').length===20)balanced(all.filter(a=>a.job==='Police officer'),[360,840,1320]);
  if(all.filter(a=>a.job==='Paramedic').length>=15)balanced(all.filter(a=>a.job==='Paramedic'),[360,840,1320]);
  changed=repairRiders()||changed;
  changed=repairCafeStaff()||changed;
  state.npcRosterVersion=NPC_ROSTER_VERSION;
  return changed;
}
