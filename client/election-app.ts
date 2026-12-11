import { displayDay, electionAppData, electionScheduleText } from '../shared/elections';
import { building } from '../shared/world';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const pct = (rate: unknown) => `${Math.round((Number(rate) || 0) * 100)}%`;
const PARTIES = ['bjp', 'congress'] as const;
type Party = (typeof PARTIES)[number];
const LABEL: Record<Party, string> = { bjp: 'BJP', congress: 'Congress' };
const isParty = (v: unknown): v is Party => v === 'bjp' || v === 'congress';

/** Optional mayor house/security detail, only when the state carries it. */
function mayorDetail(state: any, e: any): string {
  const rows: string[] = [];
  const house = e.mayorHouse ?? e.mayorResidence ?? e.mayorHome;
  if (typeof house === 'string' && house) rows.push(`Mayor house: ${esc(building(house)?.name || house)}`);
  else if (house && typeof house === 'object' && (house.name || house.buildingId || house.zone)) {
    const id = house.buildingId || house.zone;
    rows.push(`Mayor house: ${esc(house.name || building(id)?.name || id)}`);
  } else {
    const mayor = state?.npcs?.[e.mayorId] || state?.players?.[e.mayorId];
    if (mayor?.home) rows.push(`Mayor house: ${esc(building(mayor.home)?.name || mayor.home)}`);
  }
  const security = e.mayorSecurity ?? e.security
    ?? (Array.isArray(e.securityGuardIds) && e.securityGuardIds.length
      ? `Z+ security · ${e.securityGuardIds.length} guards at Mayor House` : undefined);
  if (typeof security === 'string' && security) rows.push(`Security: ${esc(security)}`);
  else if (Array.isArray(security) && security.length) rows.push(`Security: ${security.length} assigned`);
  else if (security && typeof security === 'object') {
    const n = security.count ?? security.guards ?? security.officers
      ?? (Array.isArray(security.ids) ? security.ids.length : undefined);
    if (Number.isFinite(Number(n)) && n !== undefined) rows.push(`Security: ${Number(n)} assigned`);
    else if (security.label) rows.push(`Security: ${esc(security.label)}`);
  }
  if (!rows.length && Array.isArray(e.policeDeployedIds) && e.policeDeployedIds.length) {
    rows.push(`Election security: ${e.policeDeployedIds.length} police deployed`);
  }
  return rows.length ? `<p class="election-mayor-detail">${rows.join(' · ')}</p>` : '';
}


export interface ElectionCountdown { phase: string; label: string; detail: string; minutesLeft: number }
export function electionCountdown(minutes: number, electionDay: number): ElectionCountdown {
  const day = Math.floor(minutes / 1440), minute = ((minutes % 1440) + 1440) % 1440;
  const fmt = (m: number) => { const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mm = Math.floor(m % 60);
    return d > 0 ? `${d} din ${h} ghante` : h > 0 ? `${h} ghante ${mm} minute` : `${mm} minute`; };
  if (!Number.isFinite(electionDay)) return { phase:'term', label:'Election har 15 din me', detail:'Day 15, 30, 45, 60...', minutesLeft:0 };
  const pollStart = electionDay * 1440 + 480, pollEnd = electionDay * 1440 + 1080;
  if (minutes < pollStart) {
    const left = pollStart - minutes;
    const campaign = day >= electionDay - 3;
    return { phase: campaign ? 'campaign' : 'term',
      label: campaign ? `Campaign chal raha hai · Polling me ${fmt(left)} baki` : `Polling me ${fmt(left)} baki`,
      detail: `Day ${displayDay(electionDay)} · 8:00 AM–6:00 PM · Election Bhavan`, minutesLeft: left };
  }
  if (minutes < pollEnd) return { phase:'polling', label:`Polling chal rahi hai · Booth ${fmt(pollEnd - minutes)} me band`,
    detail:`Day ${displayDay(electionDay)} · 6:00 PM tak · Election Bhavan`, minutesLeft: pollEnd - minutes };
  return { phase:'counting', label:'Counting chal rahi hai · Result kal subah',
    detail:`Agla polling Day ${displayDay(electionDay) + 15} · har 15 din me`, minutesLeft:0 };
}

/**
 * Phone Election app: strictly BJP vs Congress — candidates, rates, mayor,
 * polling/voted status, turnout, result and election news. Reads the raw
 * election state (incl. votedActorIds) so it stays correct as the server
 * contract grows; falls back to electionAppData only if raw state is absent.
 */
export function electionAppHtml(state: any, player: any): string {
  if (!state) return '<div class="app-page"><p>Loading election…</p></div>';
  let e = state.election;
  if (!e?.candidates) {
    try {
      const d: any = electionAppData(state, player?.id);
      e = {
        ...d, mayorId: undefined,
        candidates: Object.fromEntries((d.candidates || []).filter((c: any) => isParty(c.party))
          .map((c: any) => [c.party, c])),
        votedBy: d.youVoted && player?.id ? [player.id] : [],
        policeDeployedIds: Array.from({ length: d.policeDeployed || 0 }),
      };
    } catch { return '<div class="app-page"><p>Election details are unavailable right now.</p></div>'; }
  }
  const minutes = Number(state.minutes) || 0;
  const day = Math.floor(minutes / 1440), minute = ((minutes % 1440) + 1440) % 1440;
  const electionDay = Number(e.electionDay);
  const polling = day === electionDay && minute >= 480 && minute < 1080;
  const counting = day === electionDay && minute >= 1080;
  const phase = polling ? 'polling' : counting ? 'counting'
    : day < electionDay && (e.phase === 'campaign' || day >= electionDay - 3) ? 'campaign' : 'term';
  const mayorParty: Party = isParty(e.mayorParty) ? e.mayorParty : 'bjp';
  const mayorName = e.mayorName || e.candidates?.[mayorParty]?.name || LABEL[mayorParty];
  const votedParty: Party | undefined = player?.id && isParty(e.votedActorIds?.[player.id])
    ? e.votedActorIds[player.id] : undefined;
  const youVoted = !!player?.id && (votedParty !== undefined || (e.votedBy || []).includes(player.id));
  const turnout = e.votedActorIds && typeof e.votedActorIds === 'object'
    ? Object.keys(e.votedActorIds).length : (e.votedBy || []).length;
  const eligible = Number(e.eligibleVoters) || (Array.isArray(e.eligibleNpcIds) ? e.eligibleNpcIds.length : 0);
  const schedule = Number.isFinite(electionDay) ? electionScheduleText(electionDay, day) : 'Election har 15 din me hota hai (Day 15, 30, 45, 60...)';
  const phaseText = polling ? `Polling today · Day ${displayDay(electionDay)}, 8:00 AM–6:00 PM at Election Bhavan · Agla election Day ${displayDay(electionDay) + 15}`
    : counting || e.pendingAnnouncement ? `Counting under way — results tomorrow morning · Agla polling day: Day ${displayDay(electionDay) + 15} (har 15 din me)`
    : phase === 'campaign' ? `Campaign chal raha hai — ${schedule}, 8:00 AM–6:00 PM`
    : `${schedule}, 8:00 AM–6:00 PM`;

  const card = (party: Party) => {
    const c = e.candidates?.[party] || {};
    const policy = c.policy || {};
    const votes = e.votes?.[party];
    const initials = String(c.name || LABEL[party]).split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase();
    return `
    <article class="election-candidate election-candidate-${party}">
      <div class="election-cand-head"><span class="election-avatar election-avatar-${party}">${esc(initials)}</span>
      <div><h3>${esc(c.name || LABEL[party])} · ${LABEL[party]}${mayorParty === party ? ' (Mayor)' : ''}${votedParty === party ? ' · Your vote' : ''}</h3>
      <small>${mayorParty === party ? '🏛️ Incumbent Mayor' : 'Challenger'} · Support: ${esc(c.supportedBy || (party === 'bjp' ? 'Malwa Riders' : 'Sarafa Crew'))}</small></div></div>
      ${policy.slogan ? `<p class="election-slogan">“${esc(policy.slogan)}”</p>` : ''}
      <div class="election-policy-chips">
        <span>Salary tax ${pct(policy.salaryTaxRate)}</span><span>Business tax ${pct(policy.businessTaxRate)}</span>
        <span>⛽ Petrol ×${esc(policy.petrolMultiplier ?? '—')}</span><span>🍛 Khana ×${esc(policy.foodMultiplier ?? '—')}</span>
      </div>
      ${e.lastResult && !e.pendingAnnouncement && Number.isFinite(Number(votes)) ? `<p class="election-votes">Votes: ${Number(votes)}</p>` : ''}
      ${polling && !youVoted ? `<button type="button" data-action="vote-party" data-party="${party}" class="election-vote-btn election-vote-${party}">Vote ${LABEL[party]}</button>` : ''}
    </article>`;
  };
  const pol = (party: Party, key: string) => Number(e.candidates?.[party]?.policy?.[key]);
  const compareRow = (label: string, key: string, format: (v: number) => string) => {
    const b = pol('bjp', key), c = pol('congress', key);
    const cell = (v: number, other: number) => `<td class="${Number.isFinite(v) && Number.isFinite(other) && v < other ? 'election-better' : ''}">${Number.isFinite(v) ? format(v) : '—'}${Number.isFinite(v) && Number.isFinite(other) && v < other ? ' ✓' : ''}</td>`;
    return `<tr><th>${label}</th>${cell(b, c)}${cell(c, b)}</tr>`;
  };
  const compare = `<section class="election-card"><h3>📊 Policy Compare <small>(kam = behtar ✓)</small></h3>
    <table class="election-compare"><thead><tr><th></th><th class="election-th-bjp">BJP</th><th class="election-th-congress">Congress</th></tr></thead><tbody>
    ${compareRow('Salary tax', 'salaryTaxRate', v => pct(v))}
    ${compareRow('Business tax', 'businessTaxRate', v => pct(v))}
    ${compareRow('⛽ Petrol rate', 'petrolMultiplier', v => `×${v}`)}
    ${compareRow('🍛 Khana rate', 'foodMultiplier', v => `×${v}`)}
    </tbody></table></section>`;
  const countdown = electionCountdown(minutes, electionDay);
  const turnoutPct = eligible ? Math.min(100, Math.round(turnout / eligible * 100)) : 0;
  const incidents = Array.isArray(e.incidents) && e.incidents.length
    ? `<h3>Election incidents</h3>${e.incidents.slice(-6).map((i: any) => `<p>${i.kind === 'firing' ? 'Firing' : 'Intimidation'} by ${i.gang === 'sarafa' ? 'Sarafa Crew' : 'Malwa Riders'}${i.injuredIds?.length ? ` · ${i.injuredIds.length} hurt` : ''}${i.arrestedIds?.length ? ` · ${i.arrestedIds.length} arrested` : ''}</p>`).join('')}`
    : '';
  const r = e.lastResult;
  const result = r && isParty(r.winner)
    ? `<p class="election-result">Last result (day ${Number(r.day) + 1}): ${LABEL[r.winner as Party]} won ${Number(r.votes?.[r.winner]) || 0}–${Number(r.votes?.[r.winner === 'bjp' ? 'congress' : 'bjp']) || 0}, turnout ${Number(r.turnout) || 0}.</p>`
    : '';
  const news = (Array.isArray(state.news) ? state.news : [])
    .filter((n: any) => /election|mayor|polling|vote/i.test(`${n.title || ''} ${n.body || ''}`))
    .slice(-3).reverse()
    .map((n: any) => `<p class="election-news"><strong>${esc(n.title)}</strong>${n.body ? `<br>${esc(n.body)}` : ''}</p>`).join('');
  return `<div class="election-app">
    <section class="election-hero election-hero-${mayorParty}">
      <span class="election-eyebrow">🗳️ MAYOR ELECTION · INDORE</span>
      <div class="election-incumbent"><span class="election-avatar election-avatar-lg election-avatar-${mayorParty}">${esc(String(mayorName).split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
      <div><small>Incumbent Mayor${e.term ? ` · Term ${esc(e.term)}` : ''}</small><h2>${esc(mayorName)}</h2><span class="election-party-pill election-party-${mayorParty}">${LABEL[mayorParty]}</span> <span class="election-salary">₹2,000/day · Community Aid se</span></div></div>
      ${mayorDetail(state, e)}
      <div class="election-countdown"><strong>⏳ ${esc(countdown.label)}</strong><small>${esc(countdown.detail)}</small></div>
      <p class="election-phase">${esc(phaseText)}</p>
      ${(polling || counting || turnout) ? `<div class="election-turnout"><div class="election-turnout-head"><span>Turnout ${turnout}${eligible ? `/${eligible}` : ''}</span><span>${turnoutPct}%</span></div><div class="election-meter"><span style="width:${turnoutPct}%"></span></div></div>` : ''}
      ${e.policeDeployedIds?.length ? `<p class="election-security">🚔 Police deployed: ${e.policeDeployedIds.length}</p>` : ''}
      <button type="button" class="election-pin-btn" data-action="waypoint" data-id="election_bhavan">📍 Election Bhavan map par dikhao</button>
    </section>
    ${youVoted
      ? `<p class="election-voted">✓ Vote recorded${votedParty ? ` for ${LABEL[votedParty]}` : ''} · Results tomorrow morning</p>`
      : polling ? '<p class="election-vote-hint">Vote dene Election Bhavan ke voting booth par jao — wahan Press [1] for BJP, Press [2] for Congress, ya neeche button dabao.</p>' : ''}
    <div class="election-candidates">${PARTIES.map(card).join('')}</div>
    ${compare}
    ${result ? `<section class="election-card">${result}</section>` : ''}
    ${news ? `<section class="election-card"><h3>📰 Election news</h3>${news}</section>` : ''}
    ${incidents ? `<section class="election-card election-incidents">${incidents}</section>` : ''}
    <p class="election-foot">Manifesto: ${e.manifestoSource === 'ai' ? 'Kilo Auto desk' : 'Party desk'} · Election har 15 din me hota hai — Day 15, 30, 45, 60...</p>
  </div>`;
}
