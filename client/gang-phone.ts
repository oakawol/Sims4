type Btn = (label: string, action: string, cls?: string, attrs?: string) => string;

const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const inr = (v: any) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/** Play Store rows for the two gang apps + recharge gate. Actions unchanged. */
export function playStoreHtml(p: any, state: any, button: Btn, catalogue = ''): string {
  const ga = p?.gangApp ?? {};
  const day = Math.floor((state?.minutes ?? 0) / 1440);
  const active = (ga.rechargeUntil ?? 0) > day;
  const gang = p?.gangCareer?.gang;
  const has = (arr: any, id: string) => (arr ?? []).some((x: string) => x === id || x === id + '_app');
  const row = (id: string, name: string) => {
    const mine = gang === id, inst = has(ga.installed, id), unl = has(ga.unlocked, id);
    const st = unl && mine ? 'Unlocked' : inst && mine ? 'Installed — unlock with the Underworld code'
      : mine ? (active ? 'Ready to download' : 'Joined — recharge needed to download')
      : 'Not joined — join in Underworld first';
    const chip = unl && mine ? 'UNLOCKED' : inst && mine ? 'INSTALLED' : mine ? 'YOUR CREW' : 'LOCKED';
    return `<div class="cartel-store-row" data-gang-store="${id}"><span class="cartel-crest" aria-hidden="true">${name[0]}</span><div><h3>${name} app</h3><p>${st}</p></div><span class="cartel-chip">${chip}</span>${mine && !inst ? button('Download ' + name + ' app', 'gang-download', 'btn cartel-btn cartel-btn-primary') : ''}${mine && inst ? button('Open ' + name + ' app', 'app', 'btn cartel-btn cartel-btn-primary', 'data-app="gangapp"') : ''}</div>`;
  };
  return `<div class="app-page cartel cartel-store">${catalogue}<div class="cartel-card"><div class="cartel-card-head"><h3>Mobile recharge</h3><span class="cartel-chip ${active ? 'is-live' : 'is-alert'}">${active ? 'ACTIVE' : 'INACTIVE'}</span></div><p>${active ? 'Active until day ' + ga.rechargeUntil + '. Downloads are enabled.' : 'Inactive — recharge is needed to download apps.'}</p>${active ? '' : button('Buy recharge ₹149 / 28 days', 'recharge-buy', 'btn cartel-btn cartel-btn-primary')}</div><h3 class="cartel-section">Gang apps</h3>${row('malwa', 'Malwa')}${row('sarafa', 'Sarafa')}</div>`;
}

/** Rangdari / Hafta: controlled spots, daily collection status, heat, live shake-downs. */
export function rangdariHtml(p: any, state: any, button: Btn): string {
  const gang = p?.gangCareer?.gang;
  const r = state?.ownGang?.rangdari ?? state?.rangdari;
  if (!r) return `<section class="cartel-card" aria-label="Rangdari / Hafta"><div class="cartel-card-head"><h3>Rangdari / Hafta</h3><span class="cartel-chip">NO LEDGER</span></div><p>No hafta ledger yet. Demand rangdari beside a vendor, shop or wealthy lone resident (HUD prompt / R key).</p></section>`;
  const now = state?.minutes ?? 0;
  const heat = Math.max(0, Math.min(100, Math.round(r.heat ?? state?.ownGang?.heat ?? 0)));
  const rows = (r.targets ?? []).map((t: any) => {
    const status = t.protected ? `Protected by ${esc(t.controllingGang ?? '—')} · ${Math.max(1, Math.ceil((t.rangdariPaidUntil - now) / 60))}h left`
      : t.overdue ? `Overdue — collect ₹${t.amount}` : `On alert (cooldown) · last: ${esc(t.lastOutcome ?? '—')}`;
    const mine = t.mine && t.protected ? ' · your spot' : '';
    const tag = t.protected ? 'PROTECTED' : t.overdue ? 'OVERDUE' : 'ON ALERT';
    return `<article class="cartel-spot ${t.overdue ? 'is-overdue' : ''}"><div class="cartel-spot-main"><strong>${esc(t.name)}</strong><small>${esc(t.territory)} territory${mine}</small><p>${status} · collected ${t.collections ?? 0}x · ₹${t.totalCollected ?? 0} total</p></div><span class="cartel-chip ${t.overdue ? 'is-alert' : t.protected ? 'is-live' : ''}">${tag}</span>${button(t.overdue ? 'Collect overdue' : 'Waypoint', 'rangdari-collect', `btn cartel-btn${t.overdue ? ' cartel-btn-primary' : ''}`, `data-target-id="${esc(t.id)}" data-building-id="${esc(t.buildingId ?? '')}"`)}</article>`;
  }).join('');
  const live = (r.live ?? []).map((i: any) => `<article class="cartel-live" role="alert"><p><strong>Live shake-down:</strong> ${esc(i.gang)} demanding ₹${i.amount} at ${esc(i.name)} · ${Math.max(0, Math.ceil((i.expiresAt ?? now) - now))} min left</p><div class="cartel-actions">${button('Waypoint', 'rangdari-live-waypoint', 'btn cartel-btn', `data-incident-id="${esc(i.id)}"`)}${button('Defend victim', 'rangdari-respond', 'btn cartel-btn cartel-btn-primary', `data-incident-id="${esc(i.id)}" data-rangdari-action="defend"`)}${button('Join / tax', 'rangdari-respond', 'btn cartel-btn', `data-incident-id="${esc(i.id)}" data-rangdari-action="join"`)}${button('Tip police', 'rangdari-respond', 'btn cartel-btn', `data-incident-id="${esc(i.id)}" data-rangdari-action="tip"`)}</div>${gang && i.gang !== gang ? '<p class="cartel-note">Rival crew — defending earns civic reputation and a reward.</p>' : ''}</article>`).join('');
  return `<section class="cartel-card" aria-label="Rangdari / Hafta"><div class="cartel-card-head"><h3>Rangdari / Hafta</h3><span class="cartel-chip ${heat >= 60 ? 'is-alert' : ''}">HEAT ${heat}</span></div><div class="cartel-tiles"><span><small>Controlled spots: ${(r.controlled ?? []).length}</small><strong>${(r.controlled ?? []).length}</strong></span><span><small>Collected today</small><strong>${inr(r.collectedToday)}</strong></span><span><small>Total collected</small><strong>${inr(r.totalCollected)}</strong></span></div><p class="cartel-note">Paid spots are protected 24h — no second demand. You keep 40%, the gang fund gets 60%.</p>${live}${rows || '<p class="cartel-note">No hafta spots on the ledger yet.</p>'}</section>`;
}

/**
 * Gang app as a cartel dashboard: funds, daily quota, outsider export,
 * police heat, role switch, weekly heist invite and the rangdari ledger.
 * Every data-action from the previous screen is preserved.
 */
export function gangAppHtml(p: any, state: any, button: Btn): string {
  const ga = p?.gangApp ?? {};
  const gang = p?.gangCareer?.gang ?? 'gang';
  const name = gang === 'malwa' ? 'Malwa' : gang === 'sarafa' ? 'Sarafa' : gang;
  const unlocked = (ga.unlocked ?? []).length > 0;
  const own = state?.ownGang ?? {};
  if (!unlocked) {
    return `<div class="app-page cartel cartel-locked"><header class="cartel-hero"><span class="cartel-crest" aria-hidden="true">${esc(String(name)[0]?.toUpperCase() ?? 'G')}</span><div><small>PRIVATE CREW TERMINAL</small><h2>${esc(gang)} app</h2></div><span class="cartel-chip is-alert">LOCKED</span></header><section class="cartel-card"><h3>Invitation code</h3><p>Enter the invitation code shown in Underworld.</p><label class="cartel-code"><span>CODE</span><input id="gang-code" value="${esc(sessionStorage.getItem('gang-code') ?? '')}" oninput="sessionStorage.setItem('gang-code',this.value)" placeholder="Invitation code" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>${button('Unlock', 'gang-unlock', 'btn cartel-btn cartel-btn-primary cartel-btn-full')}<p class="cartel-note">Deliver your first parcel, then copy the code from the Underworld app. An active mobile recharge is needed to download this app.</p></section></div>`;
  }
  const heat = Math.max(0, Math.min(100, Math.round(own.heat ?? 0)));
  const heatBand = heat >= 60 ? 'Raid risk — a discovered hideout can be searched.' : heat >= 30 ? 'Police attention is rising — patrols are investigating.' : 'Low profile — witnessed crimes can still identify you.';
  const target = own.productionTarget == null ? null : Math.max(0, Math.round(own.productionTarget));
  const stock = Math.max(0, Math.floor(own.stock ?? 0));
  const quotaPct = target == null ? 0 : target === 0 ? 100 : clampPct(stock / Math.max(1, stock + target) * 100);
  const role = ga.role ?? 'sell';
  const exportTarget = own.aiExportTarget == null ? '10–15' : String(Math.round(own.aiExportTarget));
  const lastExport = own.lastExport == null ? '—' : String(Math.round(own.lastExport));
  const heist = ga.heistResponse ?? 'pending';
  return `<div class="app-page cartel" data-cartel-gang="${esc(gang)}">
<header class="cartel-hero"><span class="cartel-crest" aria-hidden="true">${esc(String(name)[0])}</span><div><small>CARTEL DASHBOARD · NO TAX</small><h2>${esc(gang)} app</h2></div><span class="cartel-chip is-live">UNLOCKED</span></header>
<section class="cartel-funds" aria-label="Gang funds"><small>GANG FUNDS</small><strong>${inr(own.budget)}</strong><p>Gang funds: ${inr(own.budget)} · Members: ${own.members ?? 8} · Pay from gang funds, no tax.</p><div class="cartel-tiles"><span><small>Stock</small><strong>${stock} packets</strong></span><span><small>Ingredients</small><strong>${own.ingredients ?? 0}</strong></span><span><small>Last revenue</small><strong>${own.lastRevenue == null ? '—' : inr(own.lastRevenue)}</strong></span></div></section>
<section class="cartel-card" aria-label="Daily quota and export"><div class="cartel-card-head"><h3>Quota &amp; export</h3><span class="cartel-chip">${target == null ? 'QUOTA PENDING' : target === 0 ? 'QUOTA MET' : `MAKE ${target} MORE`}</span></div>
<p>Daily production target: ${target ?? '-'} packets · Stock: ${stock} · Ingredients: ${own.ingredients ?? 0}</p>
<div class="cartel-meter" role="progressbar" aria-label="Stock against daily quota" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${quotaPct}"><i style="width:${quotaPct}%"></i></div>
<div class="cartel-export"><span><small>OUTSIDER EXPORT</small><strong>${exportTarget} packets/day</strong><em>An unknown outsider collects at the base and sells in another town. Quantity follows the market review.</em></span><span><small>LAST EXPORT</small><strong>${lastExport} packets</strong><em>Local sales last settled: ${own.lastSales == null ? '—' : Math.round(own.lastSales)} packets at ₹600.</em></span></div>
${own.marketLog ? `<p class="cartel-note">${esc(own.marketLog)}</p>` : ''}
<div class="cartel-role" role="group" aria-label="Your role"><span>Your role: ${esc(role)}</span><div class="cartel-actions">${button('Produce', 'gang-role-produce', `btn cartel-btn${role === 'produce' ? ' cartel-btn-primary is-active' : ''}`, `aria-pressed="${role === 'produce'}"`)}${button('Sell', 'gang-role-sell', `btn cartel-btn${role === 'sell' ? ' cartel-btn-primary is-active' : ''}`, `aria-pressed="${role === 'sell'}"`)}</div></div></section>
<section class="cartel-card cartel-heat" aria-label="Police heat"><div class="cartel-card-head"><h3>Police heat</h3><strong>${heat}/100</strong></div><div class="cartel-meter is-heat" role="progressbar" aria-label="Gang police heat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${heat}"><i style="width:${heat}%"></i><b class="cartel-heat-mark" style="left:30%"></b><b class="cartel-heat-mark" style="left:60%"></b></div><p>${heatBand}</p><small>30 = patrols investigate · 60 = raid risk. Heat: ${heat}</small></section>
<section class="cartel-card cartel-heist" aria-label="Plan Heist"><div class="cartel-card-head"><h3>Plan Heist</h3><span class="cartel-chip ${heist === 'pending' ? 'is-alert' : 'is-live'}">${esc(String(heist).toUpperCase())}</span></div><p>Weekly raid on Community Aid surplus. Response: ${esc(heist)}</p><p class="cartel-note">Coin-flip odds: a quiet night brings 2–3 police, a hot night brings all 20. Losing participants go to jail and pay a ₹1,000 fine into Community Aid. Heist gear is sold in the arms shop.</p><div class="cartel-actions">${button('Join heist', 'gang-heist-yes', 'btn cartel-btn cartel-btn-primary')}${button('Skip', 'gang-heist-no', 'btn cartel-btn')}</div></section>
${rangdariHtml(p, state, button)}
</div>`;
}
