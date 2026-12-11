const esc = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (value: unknown) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;

export type AidTab = 'all' | 'welfare' | 'civic';
export type LedgerFilter = 'all' | 'inflow' | 'outflow';
/** Persistent across the phone's ~900ms re-renders. */
export const aidUiState: { tab: AidTab; ledgerFilter: LedgerFilter } = { tab: 'all', ledgerFilter: 'all' };

export function handleAidAction(action: string, dataset: Record<string, string | undefined>): boolean {
  if (action === 'aid-tab') {
    const tab = dataset.tab;
    if (tab === 'all' || tab === 'welfare' || tab === 'civic') aidUiState.tab = tab;
    return true;
  }
  if (action === 'aid-ledger-filter') {
    const f = dataset.filter;
    if (f === 'all' || f === 'inflow' || f === 'outflow') aidUiState.ledgerFilter = f;
    return true;
  }
  return false;
}

/** Ledger amounts are stored positive; direction comes from source/destination. */
export function ledgerDirection(entry: any): 'inflow' | 'outflow' | 'note' {
  if (!entry || !(Number(entry.amount) > 0)) return 'note';
  if (entry.destination === 'community-aid') return 'inflow';
  if (entry.source === 'community-aid') return 'outflow';
  return Number(entry.amount) < 0 ? 'outflow' : 'note';
}

export function filterLedger(entries: any[], filter: LedgerFilter): any[] {
  if (filter === 'all') return entries;
  return entries.filter(e => ledgerDirection(e) === filter);
}

function ledgerIcon(entry: any): string {
  const r = String(entry?.reason ?? '').toLowerCase();
  if (/tax/.test(r)) return '🧾';
  if (/electricity|bijli/.test(r)) return '⚡';
  if (/poojari|mandir/.test(r)) return '🛕';
  if (/imam|masjid/.test(r)) return '🕌';
  if (/unemployed|support/.test(r)) return '🤝';
  if (/loan|debt|repayment/.test(r)) return '🏦';
  if (/salary|stipend|pension/.test(r)) return '👷';
  if (/fine/.test(r)) return '⚖️';
  return '🏛️';
}

/**
 * Community Aid civic portal: treasury hero, ₹400/day welfare, dormitory
 * occupancy, town-health KPIs, mayor tax review, festive venue card and a
 * colour-coded ledger. Same state in phone app and service-desk panel.
 */
export function aidAppHtml(state: any, player: any): string {
  const aid = state?.communityAid ?? state?.aid ?? {};
  const bal = aid.balance ?? aid.fund ?? aid.amount ?? 0;
  const salaryTax = Math.round((aid.salaryTaxRate ?? 0.05) * 100);
  const businessTax = Math.round((aid.businessTaxRate ?? 0.30) * 100);
  const election = state?.election ?? {};
  const mayorParty = String(election.mayorParty ?? '').toUpperCase();
  const mayorName = election.mayorName || election.candidates?.[election.mayorParty]?.name
    || state?.npcs?.[election.mayorId]?.name || state?.npcs?.civic_mayor?.name || 'Mayor';
  const tab = aidUiState.tab;
  const showWelfare = tab === 'all' || tab === 'welfare';
  const showCivic = tab === 'all' || tab === 'civic';

  const eligible = !player?.job || player.job === 'Unemployed' || /gang|underworld/i.test(player.job);
  const applied = !!player?.aidEnrolled && eligible;
  const supportCard = applied
    ? `<div class="aid-active-pill" role="status">✓ ₹400/day Support Active · Auto-credited daily while unemployed</div>
       <p class="aid-note">Applied · ₹400/day active — roz apne aap milenge. Job milte hi support band; job chhooti to dobara apply karna hoga.</p>`
    : eligible
      ? `<button type="button" class="aid-cta" data-action="aid">Apply for ₹400/day Aid</button>
         <p class="aid-note">Ek baar apply karo — phir roz ₹400 apne aap milenge jab tak official job na mil jaye. Underworld kaam bhi officially unemployed mana jata hai.</p>`
      : `<div class="aid-inactive-pill" role="status">Support band hai · official job mil gayi</div>
         <p class="aid-note">Official job hai, isliye Community Aid support band hai. Job chhooti to dobara apply kar sakte ho.</p>`;

  const beds = (state?.furniture?.community_aid || []).filter((p: any) => p.kind === 'bed');
  const residents = [...Object.values(state?.npcs || {}), ...Object.values(state?.players || {})]
    .filter((a: any) => a.home === 'community_aid').length;
  const occupied = Math.min(residents, beds.length || residents);
  const free = Math.max(0, beds.length - occupied);
  const occupancyPct = beds.length ? Math.min(100, Math.round(occupied / beds.length * 100)) : 0;
  const myBedIndex = beds.findIndex((p: any) => p.id === player?.sleepBedId);
  const myBed = myBedIndex >= 0 ? beds[myBedIndex] : undefined;

  const rw = state?.townLife?.roadworks;
  const kpi = (icon: string, label: string, value: string, cls: string) =>
    `<div class="aid-kpi ${cls}"><span class="aid-kpi-icon">${icon}</span><strong>${esc(value)}</strong><small>${esc(label)}</small></div>`;
  const kpiGrid = rw ? `<div class="aid-kpi-grid">
      ${kpi('✨', 'Cleanliness', `${Math.round(rw.cleanliness ?? 0)}%`, 'aid-kpi-good')}
      ${kpi('🕳️', 'Open Potholes', String(rw.potholes?.length ?? 0), 'aid-kpi-warn')}
      ${kpi('🛠️', 'Repairs Done', String(rw.repairedTotal ?? 0), '')}
      ${kpi('🧹', 'Safai Rounds', String(rw.safaiRounds ?? 0), '')}
    </div>` : '';

  const review = (aid.reviews ?? []).slice(-1)[0];
  const reviewHtml = review
    ? `<p class="aid-note">Day ${(review.day ?? 0) + 1} · ${esc(review.source === 'kilo-auto' ? 'Kilo Auto' : 'Mayor office')} review — salary tax ${Math.round((review.newSalaryTax ?? aid.salaryTaxRate ?? 0) * 100)}%, business tax ${Math.round((review.newBusinessTax ?? aid.businessTaxRate ?? 0) * 100)}%. ${esc(review.reason ?? '')}</p>`
    : '<p class="aid-note">Tax review har 2 din me hota hai — fund ki haalat dekh kar Mayor rates upar-neeche karta hai.</p>';

  const venue = state?.townLife?.decisions?.venueEvent;
  const venueHtml = venue && venue.phase !== 'finished' ? `<section class="aid-card aid-festive">
      <div class="aid-card-head"><h3>🎉 ${esc(venue.title)}</h3><span class="aid-chip aid-chip-gold">Day ${venue.day + 1} · 18:00–21:00</span></div>
      <p class="aid-note">Sarafa Community Hall · Sajawat: ${esc(venue.decoration)}. Poore mohalle ko nyota hai!</p>
      <button type="button" class="aid-btn aid-btn-gold" data-action="waypoint" data-id="${esc(venue.buildingId || 'sarafa')}">📍 Pin Hall on Map</button>
    </section>` : '';

  const allEntries = [...(aid.ledger ?? [])].reverse();
  const entries = filterLedger(allEntries, aidUiState.ledgerFilter).slice(0, 14);
  const ledgerRows = entries.length ? entries.map((r: any) => {
    const dir = ledgerDirection(r);
    const amount = dir === 'inflow' ? `+${money(r.amount)}` : dir === 'outflow' ? `-${money(r.amount)}` : money(r.amount);
    return `<div class="aid-ledger-row">
      <span class="aid-ledger-icon">${ledgerIcon(r)}</span>
      <span class="aid-ledger-main"><strong>${esc(r.reason ?? r.kind ?? 'entry')}</strong><small>Day ${(r.day ?? 0) + 1}</small></span>
      <span class="aid-amount aid-amount-${dir}">${dir === 'inflow' ? '↗' : dir === 'outflow' ? '↙' : ''} ${amount}</span>
    </div>`;
  }).join('') : '<p class="aid-note">Is filter me koi entry nahi hai.</p>';

  const tabBtn = (id: AidTab, label: string) =>
    `<button type="button" class="aid-seg-btn${tab === id ? ' aid-seg-active' : ''}" data-action="aid-tab" data-tab="${id}" aria-pressed="${tab === id}">${label}</button>`;
  const filterBtn = (id: LedgerFilter, label: string) =>
    `<button type="button" class="aid-chip-btn${aidUiState.ledgerFilter === id ? ' aid-chip-active' : ''}" data-action="aid-ledger-filter" data-filter="${id}" aria-pressed="${aidUiState.ledgerFilter === id}">${label}</button>`;

  return `<div class="aid-app">
  <section class="aid-hero">
    <div class="aid-hero-top"><span class="aid-eyebrow">🏛️ INDORE CIVIC TREASURY</span>
    <span class="aid-chip">Mayor ${esc(mayorName)}${mayorParty ? ` (${esc(mayorParty)})` : ''} · Salary Tax ${salaryTax}% · Business Tax ${businessTax}%</span></div>
    <div class="aid-balance">${money(bal)}</div>
    <div class="aid-hero-sub">Community Aid Fund balance${aid.debt ? ` · Bank debt ${money(aid.debt)} (fund short hone par loan)` : ''} · No municipal grant</div>
    <div class="aid-citizen-strip"><span>💼 ${esc(player?.job ?? 'Unemployed')}</span><span>💵 Cash ${money(player?.cash)}</span><span>🏦 Bank ${money(player?.bank)}</span></div>
  </section>
  <div class="aid-seg" role="group" aria-label="Community Aid sections">${tabBtn('all', 'All')}${tabBtn('welfare', 'Welfare & Dorm')}${tabBtn('civic', 'Civic & Ledger')}</div>
  ${showWelfare ? `<section class="aid-card">
    <div class="aid-card-head"><h3>🤝 Unemployment Support</h3><span class="aid-chip aid-chip-green">₹400/day</span></div>
    ${supportCard}
    <div class="aid-micro-rows">
      <div><span>🛕 Mandir Poojari Stipend (Pt. Ramesh Shastri)</span><strong>₹1,000/day</strong></div>
      <div><span>🕌 Masjid Imam Stipend (Maulana Abdul Rahman)</span><strong>₹1,000/day</strong></div>
      <div><span>👷 Civic Staff (Mayor, Safai, Road, Bijli, Clerk)</span><strong>Funded via ${salaryTax}% Salary & ${businessTax}% Business Tax</strong></div>
    </div>
  </section>
  <section class="aid-card">
    <div class="aid-card-head"><h3>🏠 Mohalla Dormitory</h3>${myBed ? `<span class="aid-chip aid-chip-green">🛏️ Your Bed: #${myBedIndex + 1}</span>` : '<span class="aid-chip">Berozgaron ka ghar</span>'}</div>
    <div class="aid-meter" role="progressbar" aria-valuenow="${occupied}" aria-valuemax="${beds.length}" aria-label="Dormitory beds occupied"><span style="width:${occupancyPct}%"></span></div>
    <p class="aid-note">${occupied} / ${beds.length} beds occupied · ${free} free${myBed ? ` · Tumhara bed: ${esc(myBed.name)}` : ' · Apply karne par yahin bed allot hoga'}</p>
    <div class="aid-btn-pair">
      <button type="button" class="aid-btn" data-action="aid-bed">🛏️ Bed Allotment</button>
      <button type="button" class="aid-btn" data-action="aid-job-help">💼 Job Help</button>
    </div>
    <p class="aid-note">Auto-shifts to private housing on getting a job; bed reserved if unemployed.</p>
  </section>` : ''}
  ${showCivic ? `<section class="aid-card">
    <div class="aid-card-head"><h3>🌆 Town Health & Safai</h3></div>
    ${kpiGrid || '<p class="aid-note">Safai aur road repair ki report jald aayegi.</p>'}
    <div class="aid-card-head aid-sub-head"><h3>Mayor Tax Review (Every 2 Days)</h3></div>
    ${reviewHtml}
  </section>
  ${venueHtml}
  <section class="aid-card">
    <div class="aid-card-head"><h3>🧾 Recent Ledger</h3></div>
    <div class="aid-filter-row">${filterBtn('all', 'All')}${filterBtn('inflow', 'Inflow (+)')}${filterBtn('outflow', 'Outflow (-)')}</div>
    <div class="aid-ledger">${ledgerRows}</div>
  </section>` : ''}
</div>`;
}
