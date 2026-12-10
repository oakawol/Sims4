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
    return `
    <div class="card election-candidate election-candidate-${party}">
      <h3>${esc(c.name || LABEL[party])} · ${LABEL[party]}${mayorParty === party ? ' (Mayor)' : ''}${votedParty === party ? ' · Your vote' : ''}</h3>
      ${policy.slogan ? `<p>“${esc(policy.slogan)}”</p>` : ''}
      <p>Salary tax ${pct(policy.salaryTaxRate)} · Business tax ${pct(policy.businessTaxRate)}<br>
      Petrol ×${esc(policy.petrolMultiplier ?? '—')} · Khana ×${esc(policy.foodMultiplier ?? '—')}</p>
      <p class="muted">Support: ${esc(c.supportedBy || (party === 'bjp' ? 'Malwa Riders' : 'Sarafa Crew'))}${e.lastResult && !e.pendingAnnouncement && Number.isFinite(Number(votes)) ? ` · Votes: ${Number(votes)}` : ''}</p>
      ${polling && !youVoted ? `<button type="button" data-action="vote-party" data-party="${party}" class="election-vote-btn election-vote-${party}">Vote ${LABEL[party]}</button>` : ''}
    </div>`;
  };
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
  return `<div class="app-page election-app">
    <h2>Mayor Election</h2>
    <p>Mayor: ${esc(mayorName)} (${LABEL[mayorParty]})${e.term ? ` · Term ${esc(e.term)}` : ''}</p>
    ${mayorDetail(state, e)}
    <p>${esc(phaseText)}${polling || counting || turnout ? ` · Turnout ${turnout}${eligible ? `/${eligible}` : ''}` : ''}${e.policeDeployedIds?.length ? ` · Police deployed: ${e.policeDeployedIds.length}` : ''}</p>
    ${youVoted
      ? `<p class="election-voted">Vote recorded${votedParty ? ` for ${LABEL[votedParty]}` : ''} · Results tomorrow morning</p>`
      : polling ? '<p>Vote dene Election Bhavan ke voting booth par jao — wahan Press [1] for BJP, Press [2] for Congress, ya yahan button dabao.</p>' : ''}
    ${PARTIES.map(card).join('')}
    ${result}${news ? `<h3>Election news</h3>${news}` : ''}${incidents}
    <p class="muted">Manifesto: ${e.manifestoSource === 'ai' ? 'Kilo Auto desk' : 'Party desk'} · Election har 15 din me hota hai — Day 15, 30, 45, 60...</p>
  </div>`;
}
