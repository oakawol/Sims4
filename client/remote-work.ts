import type { Actor } from '../shared/types';
import { REMOTE_WORK_DAYS_PER_WEEK, remoteWorkStatus } from '../shared/remote-work';
import './remote-work.css';

/** Show the saved weekly allowance used by both laptop tasks and manager emails. */
export function renderRemoteWork(player: Actor, minutes: number): string {
  if (player.role !== 'coder') return '';
  const status = remoteWorkStatus(player, minutes);
  const today = status.today
    ? status.verified ? 'Today’s home work verified by email.' : 'Today’s home day reserved. Finish a laptop task for email verification.'
    : status.remaining ? `${status.remaining} home ${status.remaining === 1 ? 'day' : 'days'} available. Start at your home laptop during your shift.`
      : 'Weekly home allowance used. Your next shift is at the office.';
  return `<section class="work-remote" aria-label="Work from home" data-remote-work>
    <div class="work-remote-heading"><span>HYBRID WORKING</span><span>Week ${status.week + 1}</span></div>
    <h3>Work from home</h3>
    <p class="work-remote-count" data-remote-count>Worked from home <strong>${status.used}/${REMOTE_WORK_DAYS_PER_WEEK}</strong> days this week</p>
    <div class="work-remote-days" aria-hidden="true">${Array.from({ length: REMOTE_WORK_DAYS_PER_WEEK }, (_, index) => `<span class="${index < status.used ? 'used' : ''}">${index < status.used ? '✓' : '○'}<small>Home day ${index + 1}</small></span>`).join('')}</div>
    <p class="work-remote-today" role="status" data-remote-today>${today}</p>
    ${status.remaining || status.today ? '<button type="button" class="btn btn-quiet btn-full" data-action="remote-work-waypoint">Find home laptop</button>' : ''}
    <details class="work-remote-rules"><summary>How home working counts</summary><p>The first laptop task reserves one day; completing a task verifies it by email. Up to ${REMOTE_WORK_DAYS_PER_WEEK} home days each Monday–Sunday week. Your usual shift, attendance and uniform rules apply, with six paid tasks shared across home and office.</p></details>
  </section>`;
}
