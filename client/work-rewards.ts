import type { Actor } from '../shared/types';
import { promotionStatus, workRewardStatus } from '../shared/work-rewards';
import './work-rewards.css';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money = (amount: number) => `₹${Math.round(amount).toLocaleString('en-IN')}`;
const points = (amount: number) => Number(amount.toFixed(2)).toLocaleString('en-IN');
const percent = (rate: number) => `${Math.round(rate * 100)}%`;

export function workPromotionTitle(player: Actor): string {
  return promotionStatus(player).title;
}

/** The phone renders the same saved progression and bonus rules used for payroll. */
export function renderWorkRewards(player: Actor, minutes: number): string {
  if (!player.role) return '';
  const promotion = promotionStatus(player), rewards = workRewardStatus(player, minutes);
  const progress = Math.max(0, Math.min(100, promotion.percent));
  const topGrade = !promotion.nextTitle;
  const valueText = topGrade ? 'Highest grade reached' : `${points(promotion.points)} of ${promotion.target} points; ${promotion.qualifyingShifts} of ${promotion.requiredShifts} qualifying shifts; ${promotion.perfectShifts} of ${promotion.requiredPerfectShifts} perfect shifts`;
  const review = rewards.lastReview;
  return `<section class="work-growth" aria-label="Career progression">
    <div class="work-growth-heading"><span>CAREER PROGRESS</span><span>Grade ${promotion.level + 1} / 4</span></div>
    <h3>${topGrade ? 'Highest grade earned' : `Next: ${esc(promotion.nextTitle)}`}</h3>
    <div class="work-growth-total"><strong>${topGrade ? 'Complete' : `${Math.floor(progress)}%`}</strong><span>${topGrade ? esc(promotion.title) : `${points(promotion.points)} / ${promotion.target} points`}</span></div>
    <div class="work-promotion-track" role="progressbar" aria-label="Promotion progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${topGrade ? 100 : Number(progress.toFixed(2))}" aria-valuetext="${esc(valueText)}"><i style="width:${topGrade ? 100 : progress}%"></i></div>
    ${topGrade ? '<p class="work-growth-note">Keep earning uniform, perfect shift and perfect week bonuses at your current grade.</p>' : `<div class="work-growth-gates"><span><strong>${promotion.qualifyingShifts} / ${promotion.requiredShifts}</strong>qualifying shifts</span><span><strong>${promotion.perfectShifts} / ${promotion.requiredPerfectShifts}</strong>perfect shifts</span></div><p class="work-growth-note">Attendance and completed work earn most progress. Every target must be met before promotion at a shift review. Today’s points are provisional until shift review.</p><p class="work-manager-influence">Manager replies: <strong>${points(promotion.managerPoints)} / ${points(promotion.managerCap)}</strong> points this grade. Helpful replies give only a small, capped boost.</p>`}
  </section>
  <section class="work-bonuses" aria-label="Work bonuses">
    <div class="work-growth-heading"><span>EXTRA EARNINGS</span><span>Week ${rewards.weekNumber}</span></div>
    <ul class="work-bonus-list">
      <li><span><strong>Work uniform</strong><small>On each completed task in uniform</small></span><b>+${percent(rewards.uniformRate)}</b></li>
      <li><span><strong>Perfect shift</strong><small>Bonus on the daily rate after review</small></span><b>+${percent(rewards.perfectDayRate)}</b></li>
      <li><span><strong>Perfect week</strong><small>Every scheduled shift must be perfect</small></span><b>+${percent(rewards.perfectWeekRate)}</b></li>
    </ul>
    <p class="work-bonus-today">Uniform bonus today <strong>${money(rewards.uniformBonusToday)}</strong></p>
    <p class="work-bonus-week"><strong>${rewards.perfectDaysThisWeek} / ${rewards.scheduledDaysPerWeek}</strong> perfect shifts this week</p>
    <p class="work-growth-note">Daily and weekly bonuses use your current daily rate. Scheduled rest days do not break a perfect week.</p>
    <details class="work-perfect-rules"><summary>What makes a perfect shift?</summary><p>Complete all six paid tasks, attend at least 95% of your full scheduled shift, and wear your uniform for at least 95% of your time on duty. Cancelled tasks and uniform fines disqualify the shift. A short login does not count as a full shift.</p></details>
    ${review ? `<div class="work-review" data-work-review><strong>Last review · Day ${review.day + 1}</strong><span>${review.perfect ? 'Perfect shift' : 'Shift reviewed'} · ${review.tasks}/6 tasks</span><small>Uniform ${money(review.uniformBonus)} · Shift ${money(review.dayBonus)} · Week ${money(review.weekBonus)}</small></div>` : '<p class="work-growth-note">Finish a full shift to receive your first performance review.</p>'}
  </section>`;
}
