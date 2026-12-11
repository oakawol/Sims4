import type { Actor, CrimeMemory, News, WorldState } from '../shared/types';
import { wantedFine, wantedSentence } from '../shared/wanted';
import { bailAmount, expungementReadyAt, EXPUNGEMENT_FEE, LAWYERS } from '../shared/court';
import './police-app.css';

/** Saved values must never create invalid repeat counts in HUD or world labels. */
export function wantedLevel(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(5, Math.floor(value))) : 0;
}

/**
 * Rajwada Police citizen portal — pure render, no DOM/state mutation.
 * Actions are exactly the ones ui.ts already handles, nothing new:
 *   data-action="waypoint" data-id="police"  (find station)
 *   data-action="surrender"                  (only while wanted & not jailed)
 * There is no separate challan entity in the sim: outstanding identified
 * cases are the challan/warrant ledger, and the fine shown is the same
 * wantedFine() the arrest code charges (surrender = 70%, see sim arrest()).
 */
export interface PolicePortalSummary {
  wanted: number;
  jailed: boolean;
  jailMinutesLeft: number;
  active: CrimeMemory[];
  settled: CrimeMemory[];
  records: CrimeMemory[];
  /** Arrest fine at current wanted level (0 when not wanted). */
  fine: number;
  /** Fine after peaceful surrender (70% of arrest fine). */
  surrenderFine: number;
  /** Custody minutes on arrest / on surrender at current wanted level. */
  sentence: number;
  surrenderSentence: number;
  dispatched: number;
}

export function policePortalSummary(state: WorldState, player: Actor): PolicePortalSummary {
  const wanted = wantedLevel(player.wanted);
  const jailed = player.jailUntil > state.minutes;
  const records = [...(player.crimeMemory || [])].sort((a, b) => b.at - a.at);
  const active = records.filter(e => e.identified && !Number.isFinite(e.resolvedAt) && e.wantedPoints !== 0);
  const settled = records.filter(e => Number.isFinite(e.resolvedAt));
  const fine = wanted ? wantedFine(wanted) : 0;
  const sentence = wanted ? wantedSentence(wanted) : 0;
  return {
    wanted, jailed,
    jailMinutesLeft: jailed ? Math.max(0, Math.ceil(player.jailUntil - state.minutes)) : 0,
    active, settled, records,
    fine, surrenderFine: Math.round(fine * 0.7),
    sentence, surrenderSentence: Math.round(sentence * 0.7),
    dispatched: state.policeTeams?.find(t => t.suspectId === player.id)?.officerIds.length || 0,
  };
}

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const clock = (minutes: number) => {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const stamp = (at: number) => `Day ${Math.floor(at / 1440) + 1} · ${clock(at)}`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const duration = (minutes: number) =>
  minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60 ? `${minutes % 60}m` : ''}`.trim() : `${minutes}m`;

export interface PolicePortalIcons { shield?: string; pin?: string }

export function policePortalHtml(state: WorldState, player: Actor, icons: PolicePortalIcons = {}): string {
  const s = policePortalSummary(state, player);
  const status = s.jailed ? 'In custody' : s.wanted ? 'Wanted' : s.records.length ? 'Record on file' : 'Record clear';
  const tone = s.jailed ? 'is-jailed' : s.wanted ? 'is-wanted' : 'is-clear';

  const heroText = s.jailed
    ? `You are in custody at Rajwada Police. Release at ${clock(player.jailUntil)} · Day ${Math.floor(player.jailUntil / 1440) + 1} (${duration(s.jailMinutesLeft)} left). Wanted stars clear on release.`
    : s.wanted
      ? `Officers are actively chasing you (${s.dispatched} dispatched${s.wanted >= 3 ? ', roadblocks ahead' : ''}). Surrender at the station or near an officer for a reduced fine and custody, or break line of sight and hide indoors — stars fade when police lose you.`
      : s.records.length
        ? 'No active warrant. Your case history remains on file below.'
        : 'No active warrant, no challan, nothing outstanding. Keep it that way.';

  const jailPanel = s.jailed ? `<section class="police-panel police-jail" aria-label="Custody">
      <div class="police-panel-head"><h3>🔒 Custody / jail</h3><span>${duration(s.jailMinutesLeft)} left</span></div>
      <div class="police-jail-grid">
        <span><small>RELEASE</small><strong>${clock(player.jailUntil)}</strong><em>Day ${Math.floor(player.jailUntil / 1440) + 1}</em></span>
        <span><small>TIME LEFT</small><strong>${duration(s.jailMinutesLeft)}</strong><em>game time</em></span>
        <span><small>ON RELEASE</small><strong>Stars clear</strong><em>at station door</em></span>
      </div>
    </section>` : '';

  const challanPanel = `<section class="police-panel police-challan" aria-label="Challan and fine">
      <div class="police-panel-head"><h3>🧾 Challan / fine</h3><span>${s.active.length} outstanding</span></div>
      ${s.wanted ? `<div class="police-fine-grid">
        <span><small>ARREST FINE</small><strong>${rupees(s.fine)}</strong><em>+ ${duration(s.sentence)} custody</em></span>
        <span class="is-surrender"><small>ON SURRENDER</small><strong>${rupees(s.surrenderFine)}</strong><em>+ ${duration(s.surrenderSentence)} custody · 30% less</em></span>
      </div>
      <p class="police-note">Fine is for your current ${s.wanted}-star wanted level. Vehicle-theft cases can add ₹1,000 each. Surrender only works at the police station or standing near an officer.</p>`
      : `<p class="police-note">${s.active.length
          ? `${s.active.length} outstanding case${s.active.length === 1 ? '' : 's'} on file, but no active wanted stars right now — no fine is due until police identify and pursue you.`
          : 'No challan outstanding and no fine due.'}</p>`}
    </section>`;

  const caseCard = (entry: CrimeMemory) => {
    const settledCase = Number.isFinite(entry.resolvedAt);
    const pending = entry.identified && !settledCase && entry.wantedPoints !== 0;
    const label = settledCase ? 'SETTLED' : pending ? 'ACTIVE WARRANT' : entry.identified ? 'IDENTIFIED RECORD' : 'UNIDENTIFIED REPORT';
    const witnesses = entry.witnessIds || [];
    return `<article class="news-story police-case" data-police-case="${esc(entry.id)}" data-case-status="${settledCase ? 'settled' : pending ? 'active' : 'record'}">
      <span class="news-category">${stamp(entry.at)} · ${label}</span>
      <h3>${esc(entry.kind.replaceAll('_', ' '))}</h3>
      <p>${witnesses.length ? `Witnessed by ${witnesses.map(id => esc(state.npcs[id]?.name || 'a town resident')).join(', ')}.` : 'No resident officer identified you at the scene.'}</p>
      <small>${settledCase ? `Settled ${stamp(entry.resolvedAt!)}. History remains on file.` : pending ? 'Still outstanding. Surrender or an arrest settles the warrant.' : 'Saved history alone does not create wanted stars.'}</small>
    </article>`;
  };

  const shown = s.records.slice(0, 12);
  const reports: News[] = (state.news || []).filter(r => r.suspect === player.id).sort((a, b) => b.at - a.at).slice(0, 5);

  const cc = player.activeCourtCase;
  const adalatPanel = cc ? `<section class="police-panel police-adalat" aria-label="Indore District Court hearing">
      <div class="police-panel-head"><h3>⚖️ Indore District Court · Adalat</h3><span>${cc.wantedStars}★</span></div>
      <p class="police-note"><strong>Charges:</strong> ${cc.charges.map(esc).join(' · ')}<br>
      Statutory fine <strong>${rupees(cc.fine)}</strong> · potential custody <strong>${duration(cc.sentenceMinutes)}</strong>. Ek option chuno — hearing tak lockup me ho.</p>
      <div class="police-actions">
        ${cc.wantedStars <= 2
          ? `<button type="button" class="btn btn-primary btn-full" data-action="court" data-choice="bail">💵 Bail bharo — ${rupees(bailAmount(cc))} · turant bahar</button>`
          : `<p class="police-note">🔒 ${cc.wantedStars}★ case non-bailable hai.</p>`}
        <button type="button" class="btn btn-full" data-action="court" data-choice="lawyer1">🧑‍⚖️ Tier 1 · ${LAWYERS.lawyer1.name} — ${rupees(LAWYERS.lawyer1.fee)}<br><small>Fine −30% · custody −25%</small></button>
        <button type="button" class="btn btn-full" data-action="court" data-choice="lawyer2">👨‍⚖️ Tier 2 · ${LAWYERS.lawyer2.name} — ${rupees(LAWYERS.lawyer2.fee)}<br><small>1–3★ par ~70% acquittal · 4–5★ custody aadhi</small></button>
        <button type="button" class="btn btn-full" data-action="court" data-choice="lawyer3">🏛️ Tier 3 · ${LAWYERS.lawyer3.name} — ${rupees(LAWYERS.lawyer3.fee)}<br><small>Heist/4–5★ par bhi ~80% charges dropped</small></button>
        <button type="button" class="btn btn-full" data-action="court" data-choice="guilty">⛓️ Guilty plead karo — poora fine + custody</button>
      </div>
    </section>` : '';
  const recordPanel = (player.criminalConvictions || player.felonyDisqualified || player.onBail) ? `<section class="police-panel police-record" aria-label="Criminal record">
      <div class="police-panel-head"><h3>🗂️ Citizen record</h3><span>${player.onBail ? 'ON BAIL' : player.felonyDisqualified ? 'DISQUALIFIED' : 'CLEAR'}</span></div>
      <p class="police-note">Convictions: <strong>${player.criminalConvictions || 0}</strong>${player.felonyDisqualified
        ? ' · Sarkari naukri (Police/Teacher/Paramedic/Firefighter/Mayor office) aur Mayor candidacy band hai.'
        : ''}${player.onBail ? ' · Tum bail par bahar ho.' : ''}</p>
      ${player.felonyDisqualified ? (state.minutes >= expungementReadyAt(player)
        ? `<button type="button" class="btn btn-primary btn-full" data-action="court-expunge">🏛️ High-Court record expungement — ${rupees(EXPUNGEMENT_FEE)}</button>`
        : `<p class="police-note">Expungement ${stamp(expungementReadyAt(player))} ke baad khulega (7 din crime-free + ${rupees(EXPUNGEMENT_FEE)}).</p>`) : ''}
    </section>` : '';

  return `<div class="police-portal">
    <div class="police-status ${tone}">
      <span class="police-mark">${icons.shield || ''}</span>
      <small>RAJWADA POLICE · CITIZEN PORTAL</small>
      <h2>${status}</h2>
      <div class="police-stars" role="img" aria-label="Wanted level ${s.wanted} of 5">${'★'.repeat(s.wanted)}${'☆'.repeat(5 - s.wanted)}</div>
      <div class="police-wanted-meter" role="meter" aria-label="Wanted level" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${s.wanted}"><i style="width:${s.wanted * 20}%"></i></div>
      <p>${esc(heroText)}</p>
      <div class="police-hero-stats">
        <span><strong>${s.wanted}/5</strong><small>wanted</small></span>
        <span><strong>${s.active.length}</strong><small>outstanding</small></span>
        <span><strong>${s.settled.length}</strong><small>settled</small></span>
        <span><strong>${s.jailed ? duration(s.jailMinutesLeft) : '—'}</strong><small>jail left</small></span>
      </div>
    </div>
    ${adalatPanel}
    ${recordPanel}
    ${jailPanel}
    ${challanPanel}
    <div class="police-actions">
      <button type="button" class="btn btn-full" data-action="waypoint" data-id="police">${icons.pin || ''} Find police station</button>
      ${s.wanted && !s.jailed ? '<button type="button" class="btn btn-primary btn-full police-surrender" data-action="surrender">Surrender (station or near an officer)</button>' : ''}
    </div>
    <div class="section-heading"><h3>Case history</h3><span>${s.records.length} saved · ${s.active.length} outstanding</span></div>
    ${shown.length ? shown.map(caseCard).join('') : '<p class="muted">No prior cases on file.</p>'}
    ${s.records.length > 12 ? '<p class="muted small-text">Showing your 12 most recent cases.</p>' : ''}
    <div class="section-heading"><h3>Public reports</h3><span>${reports.length} naming you</span></div>
    ${reports.map(r => `<article class="news-story police-report"><span class="news-category">${stamp(r.at)}${r.kind === 'afwah' ? ' · AFWAH · UNCONFIRMED' : ''}</span><h3>${esc(r.title)}</h3><p>${esc(r.body)}</p></article>`).join('') || '<p class="muted">No reports naming you.</p>'}
    <p class="police-footnote">Arrest takes time — handcuffing is not instant. Gang heat is separate from your personal wanted stars.</p>
  </div>`;
}
