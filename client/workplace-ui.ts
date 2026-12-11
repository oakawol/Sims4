import type { Actor, Role, WorldState } from '../shared/types';
import { CAREERS, TOWN } from '../shared/world';
import { employmentDailyPay } from '../shared/employment';
import { careerTitle, payslipBreakup, promotionStatus } from '../shared/work-rewards';
import { onShift } from '../shared/work';
import { LEAVE_PROBATION_DAYS, leaveProbation } from '../shared/social-influence';
import { TECH_OFFICES, techShiftOpenSlots } from '../shared/town-phase2';
import './workplace-app.css';

/**
 * WorkPlace — LinkedIn / Naukri / Workday inspired career & EPFO portal.
 * Pure render helpers + persistent module UI state so the ~900ms phone
 * re-render never wipes the search query, filter, expanded card or PF drawer.
 */

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (n = 0) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const clock = (minutes: number) => `${String(Math.floor((((minutes % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;

export type JobFilterTab = 'all' | 'high_pay' | 'day' | 'night' | 'civic';

export const workplaceUiState: {
  jobSearchQuery: string;
  jobFilterTab: JobFilterTab;
  expandedRoleId: string;
  pfDetailsOpen: boolean;
} = { jobSearchQuery: '', jobFilterTab: 'all', expandedRoleId: '', pfDetailsOpen: false };

export interface CareerMeta { id: Role; name: string; subtitle: string; icon: string; color: string; task: string }

export interface CareerView extends CareerMeta {
  buildingId: string;
  buildingName: string;
  shift: [number, number];
  workdays: number;
  pay: number;
  weeklyPay: number;
  category: 'civic' | 'service' | 'tech' | 'trade';
}

const EMOJI: Record<Role, string> = {
  coder: '💻', barista: '☕', bartender: '🍸', shop: '🛍️', courier: '🛵',
  mechanic: '🔧', police: '🚔', paramedic: '🚑', firefighter: '🚒', teacher: '🎓',
};
const CIVIC: Role[] = ['police', 'paramedic', 'firefighter', 'teacher'];

export function buildCareerViews(meta: CareerMeta[], hasDegree = false): CareerView[] {
  return meta.map(c => {
    const job = CAREERS[c.id];
    const pay = employmentDailyPay(c.id, hasDegree ? 1 : 0);
    return {
      ...c,
      buildingId: job.buildingId,
      buildingName: TOWN.buildings.find(b => b.id === job.buildingId)?.name || job.buildingId,
      shift: job.shift,
      workdays: job.workdays,
      pay,
      weeklyPay: pay * job.workdays,
      category: CIVIC.includes(c.id) ? 'civic' : c.id === 'coder' ? 'tech' : c.id === 'mechanic' || c.id === 'courier' ? 'trade' : 'service',
    };
  });
}

export function shiftLabel(shift: [number, number]): string {
  return `${clock(shift[0])}–${shift[1] >= 1440 ? '24:00' : clock(shift[1])}`;
}

export function isDayShift(shift: [number, number]): boolean {
  return shift[0] < 780; // starts before 13:00
}

export function filterCareers(views: CareerView[], query: string, tab: JobFilterTab): CareerView[] {
  const q = query.trim().toLowerCase();
  return views.filter(v => {
    if (tab === 'high_pay' && v.pay < 1000) return false;
    if (tab === 'day' && !isDayShift(v.shift)) return false;
    if (tab === 'night' && isDayShift(v.shift)) return false;
    if (tab === 'civic' && v.category !== 'civic') return false;
    if (!q) return true;
    const hay = `${v.name} ${v.subtitle} ${v.buildingName} ${shiftLabel(v.shift)} ${v.category} ${v.pay}`.toLowerCase();
    return q.split(/\s+/).every(word => hay.includes(word));
  });
}

/** Promotion ladder titles + pay for the expanded drawer (degree skips entry). */
export function promotionLadder(role: Role, hasDegree = false): { title: string; pay: number }[] {
  return [0, 1, 2, 3].map(level => ({ title: careerTitle(role, level), pay: employmentDailyPay(role, level) }))
    .filter((_, level) => !hasDegree || level > 0);
}

/** Live shift pill text for the status card. */
export function shiftPill(player: Actor, minutes: number): { onShiftNow: boolean; label: string } {
  if (!player.role) return { onShiftNow: false, label: 'No active shift' };
  const job = CAREERS[player.role];
  const shift = player.shift || job.shift;
  if (onShift(player, minutes)) {
    const end = Math.floor(minutes / 1440) * 1440 + shift[1];
    const left = Math.max(0, Math.round(end - minutes));
    return { onShiftNow: true, label: `🟢 ON SHIFT NOW · ends ${clock(shift[1])} (${Math.floor(left / 60)}h ${left % 60}m left)` };
  }
  return { onShiftNow: false, label: `🕒 Next Shift: ${shiftLabel(shift)} · ${player.workdays || job.workdays} days/week` };
}

export function workplaceStatusHtml(player: Actor, state: WorldState, careerCount: number): string {
  const job = player.role ? CAREERS[player.role] : undefined;
  if (!job || !player.role) {
    return `<section class="wp-status wp-status-seeker" data-wp-status>
      <span class="wp-eyebrow">WORKPLACE · CAREERS</span>
      <strong>🔍 Unemployed</strong>
      <p>Eligible for ₹400/day Community Aid · ${careerCount} Career Tracks Available</p>
      ${player.hasDegree ? '<span class="wp-degree-badge">🎓 Degree Promotion Unlocked — har job me entry post skip</span>'
        : player.collegeEnrolled ? `<span class="wp-degree-badge">🎓 College progress ${Math.floor(player.degreeProgress || 0)}% — 100% par exam, phir promoted post</span>` : ''}
    </section>`;
  }
  const workplace = TOWN.buildings.find(b => b.id === job.buildingId);
  const promo = promotionStatus(player);
  const pill = shiftPill(player, state.minutes);
  // Design contract rate from the formula (old saves may carry a stale
  // stored salary); this is the gross the payslip below breaks up.
  const contract = employmentDailyPay(player.role, promo.level);
  const slip = payslipBreakup(contract, state.communityAid?.salaryTaxRate ?? 0.05);
  const progress = Math.max(0, Math.min(100, promo.percent));
  return `<section class="wp-status" data-wp-status>
    <span class="wp-eyebrow">ACTIVE EMPLOYMENT</span>
    <div class="wp-status-head">
      <span class="wp-status-emoji" aria-hidden="true">${EMOJI[player.role]}</span>
      <div><strong>${esc(promo.title)}</strong><small>${esc(workplace?.name || job.buildingId)} · ${money(contract)}/day</small></div>
      <button type="button" class="wp-pin-btn" data-action="waypoint" data-id="${esc(job.buildingId)}" data-follow-job="true" aria-label="Pin ${esc(workplace?.name || 'workplace')} on map">📍 Pin Workplace</button>
    </div>
    <span class="wp-shift-pill${pill.onShiftNow ? ' wp-shift-live' : ''}" role="status">${esc(pill.label)}</span>
    <p class="wp-payslip" data-payslip>Payslip/day: gross <b>${money(slip.gross)}</b> − salary tax ${Math.round(slip.taxRate * 100)}% ${money(slip.tax)} to Community Aid − PF 2% ${money(slip.pf)} = net <b>${money(slip.net)}</b> · paid by your employer</p>
    <div class="wp-promo">
      <div class="wp-promo-row"><span>Grade ${promo.level + 1} / 4${promo.nextTitle ? ` · Next: ${esc(promo.nextTitle)}` : ' · Highest grade'}</span><b>${promo.nextTitle ? `${Math.floor(progress)}%` : 'Complete'}</b></div>
      <div class="wp-promo-track" role="progressbar" aria-label="Promotion progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(progress)}"><i style="width:${progress}%"></i></div>
      ${player.hasDegree ? '<span class="wp-degree-badge">🎓 College Degree Bonus — entry post skipped</span>'
        : player.collegeEnrolled ? `<span class="wp-degree-badge">🎓 College progress ${Math.floor(player.degreeProgress || 0)}%</span>`
        : '<small class="wp-promo-hint">Study at Holkar/DAVV College to unlock fast-track promotion</small>'}
    </div>
  </section>`;
}

export function epfoHtml(player: Actor, state: WorldState): string {
  const age = typeof player.age === 'number' ? Math.floor(player.age) : undefined;
  const agePct = age === undefined ? 0 : Math.max(0, Math.min(100, Math.round(age / 60 * 100)));
  const open = workplaceUiState.pfDetailsOpen;
  return `<section class="wp-epfo" data-pf-card aria-label="EPFO and pension">
    <div class="wp-epfo-head">
      <strong>🏛️ Indore EPFO &amp; Pension</strong>
      <span class="wp-epfo-pill">2% Auto-Deduct</span>
      <button type="button" class="wp-info-btn" data-action="wp-pf-toggle" aria-expanded="${open}">ⓘ How it works</button>
    </div>
    <div class="wp-epfo-grid">
      <span>Your PF Balance<strong class="wp-gold">${money(player.pfBalance || 0)}</strong></span>
      <span>City Pension Treasury<strong>${money(state.pensionFund || 0)}</strong></span>
      <span>Elder Pension (60+)<strong>${money(500)}/day</strong></span>
      <span>Your Age / Retirement<strong>${age === undefined ? '—' : `${age} yrs · ${age >= 60 ? 'Pension active' : `${60 - age} yrs to 60`}`}</strong></span>
    </div>
    ${age !== undefined ? `<div class="wp-promo-track wp-age-track" role="progressbar" aria-label="Progress to age 60 pension" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${agePct}"><i style="width:${agePct}%"></i></div>` : ''}
    <span class="wp-backstop-badge">🛡️ Community Aid Backstop Active</span>
    ${open ? `<p class="wp-epfo-note">Har salary se 2% PF kat kar tumhare PF balance aur sheher ke Pension Fund me jama hota hai. 60 saal ke baad roz ₹500 pension milegi — fund kam pade to Community Aid bharpai karega.</p>` : ''}
  </section>`;
}

export function vacanciesHtml(state: WorldState, player: Actor): string {
  const openings = (state.jobOpenings || []).filter(o => !o.status || o.status === 'open')
    .sort((a, b) => a.closesAt - b.closesAt);
  if (!openings.length) {
    return `<section class="wp-vacancies" data-wp-vacancies><div class="wp-section-head"><h3>Open Vacancies / Hiring</h3><span>0 open</span></div>
      <p class="wp-vacancy-empty">📋 0 urgent openings · Standard applications open below</p></section>`;
  }
  const nameOf = (id: string) => state.players[id]?.name || state.npcs[id]?.name || 'Resident';
  const rows = openings.map(o => {
    const applied = o.applicants.includes(player.id);
    const preview = o.applicants.slice(0, 5).map(nameOf).join(', ');
    const salary = o.salary || 1000 + (o.rank || 0) * 150;
    const eligible = !o.degreeRequired || !!player.hasDegree;
    return `<article class="wp-vacancy-card" data-opening-id="${esc(o.id)}">
      <span class="wp-hiring-badge">🔥 HIRING NOW</span>
      <div class="wp-vacancy-main"><strong>${esc(o.title)}</strong>
      <small>${esc(TOWN.buildings.find(b => b.id === o.workplaceId)?.name || o.workplaceId)} · <b class="wp-pay">${money(salary)}/day</b>${o.rank ? ` · Rank ${o.rank}` : ''}${o.degreeRequired ? ' · 🎓 Degree required' : ''}</small>
      <small class="wp-vacancy-meta"><b>${o.applicants.length} log applied</b>${preview ? ` — ${esc(preview)}${o.applicants.length > 5 ? ` +${o.applicants.length - 5} aur` : ''}` : ''} · Hiring Day ${Math.floor(o.closesAt / 1440) + 1} · Linked with Indore Post</small></div>
      ${applied ? '<span class="wp-applied-badge">Applied ✓</span>'
        : `<button type="button" class="wp-apply-btn" data-action="apply-opening" data-id="${esc(o.id)}" aria-label="Apply for ${esc(o.title)}" ${eligible && !player.gangCareer ? '' : 'disabled'} title="${eligible ? '' : 'Is post ke liye degree chahiye'}">Apply Now</button>`}
    </article>`;
  }).join('');
  return `<section class="wp-vacancies" data-wp-vacancies><div class="wp-section-head"><h3>Open Vacancies / Hiring</h3><span>${openings.length} open</span></div><div class="wp-vacancy-list">${rows}</div></section>`;
}

const FILTERS: { id: JobFilterTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'high_pay', label: '💰 ₹1,000+/day' },
  { id: 'day', label: '☀️ Day Shift' },
  { id: 'night', label: '🌙 Evening / Night' },
  { id: 'civic', label: '🛡️ Civic & Medical' },
];

export function careersHtml(player: Actor, views: CareerView[]): string {
  const { jobSearchQuery: query, jobFilterTab: tab, expandedRoleId } = workplaceUiState;
  const shown = filterCareers(views, query, tab);
  const chips = FILTERS.map(f => `<button type="button" class="wp-chip${tab === f.id ? ' wp-chip-active' : ''}" data-action="wp-filter" data-filter="${f.id}" aria-pressed="${tab === f.id}">${f.id === 'all' ? `All (${views.length})` : f.label}</button>`).join('');
  const cards = shown.map(v => {
    const isCurrent = player.role === v.id;
    const expanded = expandedRoleId === v.id;
    const ladder = promotionLadder(v.id, !!player.hasDegree)
      .map((step, i) => `<span class="wp-ladder-step">${esc(step.title)} <b>${money(step.pay)}/day</b></span>${i < 3 - (player.hasDegree ? 1 : 0) ? '<span class="wp-ladder-arrow">→</span>' : ''}`).join('');
    return `<article class="wp-career-card${isCurrent ? ' wp-career-current' : ''}" data-role-card="${v.id}">
      <button type="button" class="wp-career-main" data-action="wp-expand" data-role="${v.id}" aria-expanded="${expanded}" aria-label="${esc(v.name)} details">
        <span class="wp-career-icon" style="--job-color:${v.color}" aria-hidden="true">${EMOJI[v.id]}</span>
        <span class="wp-career-text"><strong>${esc(v.name)}</strong>
        <small>${esc(v.buildingName)} · ${esc(v.subtitle)}</small>
        <small class="wp-career-tags"><span>${isDayShift(v.shift) ? '☀️' : '🌙'} ${shiftLabel(v.shift)}</span><span>${v.workdays} days/wk</span>${player.hasDegree ? '<span>🎓 Degree Promotion</span>' : ''}</small></span>
        <span class="wp-career-pay"><b>${money(v.pay)}/day</b><small>~${money(v.weeklyPay)}/wk</small></span>
      </button>
      <div class="wp-career-actions">
        <button type="button" class="wp-pin-btn" data-action="waypoint" data-id="${esc(v.buildingId)}" aria-label="Pin ${esc(v.buildingName)} on map">📍</button>
        ${isCurrent ? '<span class="wp-current-badge">Current Job ✓</span>'
          : `<button type="button" class="wp-apply-btn" data-action="job" data-role="${v.id}" aria-label="Apply as ${esc(v.name)}" ${player.gangCareer ? 'disabled' : ''}>${player.role ? 'Switch' : 'Apply'}</button>`}
      </div>
      ${expanded ? `<div class="wp-career-drawer">
        <p>${esc(v.task)}</p>
        <p class="wp-drawer-tip">Shift ${shiftLabel(v.shift)} · ${v.workdays} days/week · workstation at ${esc(v.buildingName)} — shift ke time wahan jaakar task karo.</p>
        <div class="wp-ladder" aria-label="Promotion ladder">${ladder}</div>
      </div>` : ''}
    </article>`;
  }).join('');
  return `<section class="wp-careers" data-wp-careers>
    <div class="wp-section-head"><h3>All careers</h3><span>${shown.length} of ${views.length} roles</span></div>
    <label class="wp-search"><span aria-hidden="true">🔍</span><input type="search" data-input="job-search" value="${esc(query)}" placeholder="Search roles, workplaces, shifts..." aria-label="Search careers" maxlength="60">${query ? '<button type="button" class="wp-search-clear" data-action="wp-clear-search" aria-label="Clear search">✕</button>' : ''}</label>
    <div class="wp-chips" role="group" aria-label="Career filters">${chips}</div>
    <div class="wp-career-list">${cards || '<p class="wp-no-results">Koi career match nahi hua — search ya filter badal kar dekho.</p>'}</div>
  </section>`;
}

/** Phase 2 tech offices: 4 offices x 30 slots (15 + 15 dual shifts).
 * Each card offers both shifts and both roles, with a map pin. All
 * interpolated values pass through esc(); actions are delegated in ui.ts. */
export function techOfficesHtml(state: WorldState, player: Actor): string {
  const cards = TECH_OFFICES.map(office => {
    const buildingName = TOWN.buildings.find(b => b.id === office.id)?.name || office.name;
    const shiftRows = office.shifts.map((shift, shiftIndex) => {
      const open = techShiftOpenSlots(state, office.id, shiftIndex as 0 | 1, player.id);
      const mine = player.workplace === office.id && player.shift?.[0] === shift.start;
      const roleButtons = office.roles.map(role =>
        `<button type="button" class="wp-apply-btn" data-action="tech-job" data-venue="${esc(office.id)}" data-shift="${shiftIndex}" data-title="${esc(role)}" aria-label="Apply as ${esc(role)} at ${esc(office.name)}, ${esc(shift.label)}" ${open > 0 && !player.gangCareer && !mine ? '' : 'disabled'}>${esc(role)}</button>`).join('');
      return `<div class="wp-tech-shift" data-tech-shift="${esc(office.id)}-${shiftIndex}">
        <small><b>${esc(shift.label)}</b> ${shiftLabel([shift.start, shift.end])} · ${open}/15 slots open${mine ? ' · your shift ✓' : ''}</small>
        <div class="wp-career-actions">${roleButtons}</div></div>`;
    }).join('');
    return `<article class="wp-career-card" data-tech-office="${esc(office.id)}">
      <div class="wp-career-main"><span class="wp-career-icon" aria-hidden="true">🏢</span>
      <span class="wp-career-text"><strong>${esc(office.name)}</strong>
      <small>${esc(buildingName)} · ${esc(office.roles.join(' · '))}</small>
      <small class="wp-career-tags"><span>30 slots</span><span>Dual shift</span><span>Software career pay</span></small></span>
      <button type="button" class="wp-pin-btn" data-action="waypoint" data-id="${esc(office.id)}" aria-label="Pin ${esc(office.name)} on map">📍 Pin</button></div>
      ${shiftRows}</article>`;
  }).join('');
  return `<section class="wp-careers" data-wp-tech-offices>
    <div class="wp-section-head"><h3>Tech offices · dual shift</h3><span>4 offices · 120 slots</span></div>
    <div class="wp-career-list">${cards}</div></section>`;
}

/** Leave card: sick/holiday only (Take a break removed). During the first
 * week in a job the buttons render greyed with aria-disabled, but stay
 * clickable so tapping one shows the probation reason instead of silence. */
export function leaveCardHtml(player: Actor, state: WorldState): string {
  const today = Math.floor(state.minutes / 1440);
  const probation = leaveProbation(player, state, today);
  const tomorrowLocked = leaveProbation(player, state, today + 1).locked;
  const btn = (label: string, kind: string, locked: boolean, extra = '') =>
    `<button type="button" class="btn${locked ? ' leave-locked' : ''}" data-action="work-leave" data-kind="${kind}"${extra}${locked ? ` aria-disabled="true" title="${esc(probation.reason)}"` : ''}>${locked ? '🔒 ' : ''}${label}</button>`;
  const current = player.workLeave && player.workLeave.day === today && player.workLeave.kind !== 'break'
    ? `Today: ${esc(player.workLeave.kind)} leave (${player.workLeave.paid ? 'paid' : 'unpaid, excused'})`
    : probation.locked
      ? `🔒 Probation: joining ke pehle ${LEAVE_PROBATION_DAYS} din paid leave locked hai (Day ${probation.unlockDay + 1} se unlock, ${probation.daysLeft} din baki) taaki log join karke turant chhutti abuse na karein. Asli bimaari par sick leave unpaid lekin excused milegi.`
      : 'Call in sick or take a paid holiday. Approved leave has no absence fine.';
  return `<div class="leave-card"><strong>Leave</strong><p class="muted">${current} Sick balance ${player.leaveBalance?.sick ?? 5} · Holiday balance ${player.leaveBalance?.holiday ?? 10}</p><div class="button-pair">${btn('Call in sick', 'sick', probation.locked)}${btn('Take holiday', 'holiday', probation.locked)}${btn('Holiday tomorrow', 'holiday', tomorrowLocked, ' data-days="1"')}</div></div>`;
}
