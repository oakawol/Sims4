import type { Actor, WorldState } from './types';
import { building, freshNeeds } from './world';
import { recordPlayerBill } from './bills';

export const SCHOOL_FEE_WEEKLY = 250;
export const COLLEGE_FEE_WEEKLY = 500;
const NAMES: [string,'male'|'female'][] = [['Aarush','male'],['Ishita','female'],['Vihaan','male'],['Anvi','female'],['Kabir','male'],['Myra','female'],['Arjun','male'],['Saanvi','female'],['Reyansh','male'],['Aadhya','female'],['Advait','male'],['Kiara','female']];
export const surnameOf = (a: Actor) => a.familySurname || a.name.trim().split(/\s+/).at(-1) || 'Indore';
export function ensureFamily(state: WorldState): void {
  for (const a of [...Object.values(state.players), ...Object.values(state.npcs)]) {
    a.familySurname ||= surnameOf(a); a.generationNumber ||= 1; a.childrenIds ||= [];
    a.parentIds = [...new Set([...(a.parentIds || []), ...(a.parents || [])])];
    a.parents = [...a.parentIds];
    a.schoolEnrollment ||= a.hasDegree ? 'graduated' : a.education?.kind === 'school' ? 'school' : a.education?.kind === 'college' ? 'college' : 'none';
  }
  for (const a of [...Object.values(state.players), ...Object.values(state.npcs)])
    for (const pid of a.parentIds || []) { const p = state.players[pid] || state.npcs[pid]; if (p && !p.childrenIds!.includes(a.id)) p.childrenIds!.push(a.id); }
}
export const childrenOf = (state: WorldState, a: Actor) => [...new Set([...(a.childrenIds || []), ...Object.values(state.npcs).filter(n => n.parentIds?.includes(a.id) || n.parents?.includes(a.id)).map(n => n.id)])].map(id => state.npcs[id] || state.players[id]).filter(Boolean) as Actor[];
export function spareBed(state: WorldState, player: Actor): boolean {
  const beds = (state.furniture[player.home] || building(player.home)?.interior.props || []).filter(p => p.kind === 'bed').length;
  const residents = [...Object.values(state.players), ...Object.values(state.npcs)].filter(a => a.home === player.home).length;
  return beds > residents; // couples share, so this is conservative-free-slot
}
export function childEligibility(state: WorldState, player: Actor): { ready: boolean; reason: string } {
  ensureFamily(state);
  const spouse = player.marriedTo ? (state.players[player.marriedTo] || state.npcs[player.marriedTo]) : undefined;
  if (!spouse) return { ready:false, reason:'Pehle shaadi karo — baccha married couple ke saath aata hai.' };
  if (spouse.home !== player.home) return { ready:false, reason:'Partner ko pehle apne ghar move-in karo.' };
  if ((player.age ?? 25) < 22 || (spouse.age ?? 25) < 22) return { ready:false, reason:'Dono parents adult (22+) hone chahiye.' };
  if (childrenOf(state, player).filter(c => (c.age ?? 99) < 22).length >= 3) return { ready:false, reason:'Ghar me pehle se 3 chhote bacche hain.' };
  if (!spareBed(state, player)) return { ready:false, reason:'Ghar me free bed/crib nahi hai — bada ghar lo ya ek bed lagao.' };
  return { ready:true, reason:'Ready' };
}
export function haveOrAdoptChild(state: WorldState, player: Actor, adopt = false): string {
  const e = childEligibility(state, player); if (!e.ready) return e.reason;
  const spouse = (state.players[player.marriedTo!] || state.npcs[player.marriedTo!])!;
  state.lifecycle ||= { lastDay: Math.floor(state.minutes/1440), sequence: 0 };
  const seq = ++state.lifecycle.sequence;
  const [first, gender] = NAMES[(seq + childrenOf(state, player).length) % NAMES.length];
  const surname = surnameOf(player), age = adopt ? 5 : 0;
  const spawn = building(player.home)?.interior.spawn || { x: player.x, y: player.y };
  const child: Actor = { id:`child_${player.id}_${seq}`, name:`${first} ${surname}`, gender, age, ageGroup:'kid', lifeStage:'kid',
    parents:[player.id, spouse.id], parentIds:[player.id, spouse.id], childrenIds:[], generationNumber:(player.generationNumber||1)+1, familySurname:surname,
    schoolEnrollment: age >= 5 ? 'school' : 'none', educationProgress:0, grades:70,
    zone:player.home, home:player.home, job: age>=5?'School student':'Newborn', workplace: age>=5?'school':'',
    ...(age>=5?{education:{kind:'school' as const,seatIndex:seq%12,busStopId:'stop_playerhome',classRoom:'a' as const},shift:[510,870] as [number,number],workdays:6}:{}),
    householdId:player.householdId, x:spawn.x, y:spawn.y, color:player.color, skin:player.skin, hair:spouse.hair,
    facing:'down', activity:'At home with family', cash:0, bank:0, needs:freshNeeds(), inventory:{}, relationships:{}, contacts:[player.id,spouse.id],
    wanted:0, jailUntil:0, hospitalUntil:0, salary:0, bornAt:state.minutes-age*12*1440 } as Actor;
  state.npcs[child.id] = child;
  for (const p of [player, spouse]) { p.childrenIds = [...new Set([...(p.childrenIds||[]), child.id])];
    for (const [x,y] of [[p,child],[child,p]] as const) x.relationships[y.id] = { trust:90, affection:90, attraction:0, status:'family', memories:[adopt?`${child.name} ko adopt kiya.`:`${child.name} ka janm hua.`] }; }
  const h = player.householdId ? state.households?.[player.householdId] : undefined;
  if (h && !h.memberIds.includes(child.id)) h.memberIds.push(child.id);
  state.news.unshift({ id:`news-child-${child.id}`, title:adopt?'Adoption ki khushi':'Indore me khushi ki khabar', body:`${player.name} aur ${spouse.name} ke ghar ${child.name} ${adopt?'aaya/aayi hai (adopted)':'ka janm hua hai'}.`, at:state.minutes } as any);
  return adopt ? `👶 ${child.name} ko adopt kar liya — ab wo tumhare ghar rehta/rehti hai.` : `👶 ${child.name} ka janm hua! Badhai ho!`;
}
/** Weekly education fees + progress. Called from sim tick; day-gated internally. */
export function tickFamily(state: WorldState): void {
  ensureFamily(state);
  const day = Math.floor(state.minutes / 1440), week = Math.floor(day / 7);
  for (const child of Object.values(state.npcs)) {
    if (!child.parentIds?.length) continue;
    const age = child.age ?? 0;
    if (age >= 5 && age < 15 && child.schoolEnrollment !== 'graduated') { child.schoolEnrollment='school'; if(child.job==='Newborn'){child.job='School student';child.workplace='school';child.education={kind:'school',seatIndex:Math.abs(child.id.length)%12,busStopId:'stop_playerhome',classRoom:'a'};} }
    else if (age >= 15 && age < 22 && !child.hasDegree) { child.schoolEnrollment='college'; child.job='College student'; child.workplace='college'; child.education={kind:'college',seatIndex:Math.abs(child.id.length)%10,busStopId:child.education?.busStopId||'stop_playerhome',classRoom:'a'}; }
    else if (age >= 22 && child.schoolEnrollment === 'college') { child.schoolEnrollment = child.hasDegree ? 'graduated' : 'none'; }
    const kind = child.schoolEnrollment;
    if (kind !== 'school' && kind !== 'college') continue;
    const fee = kind === 'school' ? SCHOOL_FEE_WEEKLY : COLLEGE_FEE_WEEKLY;
    const parent = child.parentIds.map(id => state.players[id]).find(Boolean);
    if (parent && child.lastEducationFeeWeek !== week) {
      child.lastEducationFeeWeek = week;
      recordPlayerBill(parent, { id:`education-${child.id}-${week}`, category:'education',
        title:`${kind==='school'?'Indore Public School':'Holkar / DAVV College'} fees — ${child.name}`,
        amount:fee, paidAmount:0, outstanding:fee, createdAt:state.minutes, dueAt:state.minutes+7*1440, status:'unpaid', debtBacked:false });
    }
    if (child.lastEducationProgressDay === day) continue;
    child.lastEducationProgressDay = day;
    const unpaid = parent?.bills?.some(b => b.category==='education' && b.id.startsWith(`education-${child.id}-`) && b.status==='unpaid');
    if (unpaid) { child.grades = Math.max(0,(child.grades??70)-1); continue; }
    child.grades = Math.min(100,(child.grades??70)+1);
    child.educationProgress = Math.min(100,(child.educationProgress??0)+(kind==='college'?4:2));
    if (kind==='college') { child.degreeProgress = child.educationProgress; if (child.educationProgress>=100) { child.hasDegree=true; child.schoolEnrollment='graduated'; child.activity='Degree mil gayi 🎓'; } }
  }
}
export const legacyChildren = (state: WorldState, player: Actor) => childrenOf(state, player).filter(c => state.npcs[c.id] && (c.age ?? 0) >= 22);
export const legacyReady = (state: WorldState, player: Actor) => ((player.age ?? 0) >= 60 || player.needs.health <= 0) && legacyChildren(state, player).length > 0;
export function continueLegacy(state: WorldState, player: Actor, childId: string): string {
  ensureFamily(state);
  const child = state.npcs[childId];
  if (!child || !legacyChildren(state, player).some(c => c.id === childId)) return 'Legacy ke liye adult (22+) baccha chahiye.';
  if ((player.age ?? 0) < 60 && player.needs.health > 0) return 'Legacy handover 60+ retirement ya passing par hota hai.';
  const parent = structuredClone(player), heir = structuredClone(child);
  const spouseId = parent.marriedTo;
  // Heir takes over the player slot (session id, home, owned homes, vehicles
  // by ownerId, joint/family bank, rent/bills all stay with the slot).
  Object.assign(player, heir, { id:player.id, online:true, home:parent.home, zone:parent.zone, x:parent.x, y:parent.y,
    cash:parent.cash+heir.cash, bank:parent.bank+heir.bank, ownedHomes:parent.ownedHomes, rental:parent.rental, rentDue:parent.rentDue,
    electricityDue:parent.electricityDue, bills:parent.bills, debt:parent.debt, loan:parent.loan, creditScore:parent.creditScore,
    jointAccountId:parent.jointAccountId, householdId:parent.householdId, inventory:{...heir.inventory,...parent.inventory},
    contacts:[...new Set([...(parent.contacts||[]),...(heir.contacts||[])])], phoneApps:(parent as any).phoneApps,
    familySurname:surnameOf(heir), generationNumber:heir.generationNumber||((parent.generationNumber||1)+1),
    parentIds:heir.parentIds, parents:heir.parents, childrenIds:heir.childrenIds||[], hasDegree:heir.hasDegree, degreeProgress:heir.degreeProgress,
    schoolEnrollment:heir.schoolEnrollment, retired:false, activity:'Family legacy sambhal raha/rahi hai' });
  delete player.marriedTo; delete player.marriedAt; delete player.employment; delete player.role;
  if (heir.job && !['Unemployed','School student','College student','Newborn'].includes(heir.job)) { player.job=heir.job; player.workplace=heir.workplace; }
  else { player.job='Unemployed'; player.workplace=''; }
  // Retired parent stays as senior NPC in the child's old slot.
  Object.assign(child, parent, { id:child.id, online:undefined, age:Math.max(60,parent.age||60), ageGroup:'elder', lifeStage:'elder',
    retired:true, job:'Retired', workplace:'', salary:0, home:parent.home, zone:parent.home, cash:500, bank:0,
    activity:'Retired · parivaar ke saath ghar par', childrenIds:parent.childrenIds, parentIds:parent.parentIds, parents:parent.parents,
    generationNumber:parent.generationNumber||1, familySurname:surnameOf(parent) });
  delete child.role; delete child.employment; delete child.vehicle; delete child.ridingVehicleId;
  if (spouseId) { const spouse = state.players[spouseId] || state.npcs[spouseId]; if (spouse) spouse.marriedTo = child.id; child.marriedTo = spouseId; }
  const h = player.householdId ? state.households?.[player.householdId] : undefined;
  if (h) h.memberIds = [...new Set([...h.memberIds.filter(id=>id!==childId), player.id, child.id])];
  player.relationships[child.id] = { trust:95, affection:95, attraction:0, status:'family', memories:[`${parent.name} ne legacy ${heir.name} ko di.`] };
  child.relationships[player.id] = { ...player.relationships[child.id] };
  state.news.unshift({ id:`news-legacy-${state.minutes}`, title:'Generational legacy', body:`${parent.name} ne apni legacy ${heir.name} (Generation ${player.generationNumber}) ko saunp di. Ghar, gaadi aur family bank ab unke paas hai.`, at:state.minutes } as any);
  return `🧬 Legacy continue ho gayi — ab tum ${player.name} (Generation ${player.generationNumber}) ho. ${parent.name} retired senior bankar ghar me rahenge.`;
}
