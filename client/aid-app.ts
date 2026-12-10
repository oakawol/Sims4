const esc = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (value: unknown) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;

/**
 * Community Aid, same state in the phone app and the in-world service-desk
 * panel: apply once and ₹400 arrives automatically every day while the
 * resident has no official job; it stops by itself when a job starts.
 */
export function aidAppHtml(state: any, player: any): string {
  const aid = state?.communityAid ?? state?.aid ?? {};
  const bal = aid.balance ?? aid.fund ?? aid.amount ?? 0;
  const rw = state?.townLife?.roadworks;
  const roads = rw ? `<p>Town cleanliness ${Math.round(rw.cleanliness)}% · Open potholes ${rw.potholes?.length ?? 0} · Repairs done ${rw.repairedTotal ?? 0} · Safai rounds ${rw.safaiRounds ?? 0}</p>` : '';
  const ledger = (aid.ledger ?? []).slice(-8).reverse();
  const review = (aid.reviews ?? []).slice(-1)[0];
  const venue = state?.townLife?.decisions?.venueEvent;
  const reviewHtml = review ? `<p>Last tax review Day ${(review.day ?? 0) + 1} (${esc(review.source === 'kilo-auto' ? 'Kilo Auto' : 'Mayor office')}): salary tax ${Math.round((review.newSalaryTax ?? 0) * 100)}%, business tax ${Math.round((review.newBusinessTax ?? 0) * 100)}% — ${esc(review.reason ?? '')}</p>` : '<p>Tax review har 2 din me hota hai.</p>';
  const venueHtml = venue && venue.phase !== 'finished' ? `<p>🎉 ${esc(venue.title)} — Sarafa Community Hall, Day ${venue.day + 1} shaam 6–9 baje. Sajawat: ${esc(venue.decoration)}. Poore mohalle ko nyota hai!</p>` : '';
  const rows = ledger.length
    ? ledger.map((r: any) => `<p>Day ${r.day ?? '-'} · ${esc(r.reason ?? r.kind ?? 'entry')} · ${money(r.amount)}</p>`).join('')
    : '<p>No ledger entries yet.</p>';
  const eligible = !player?.job || player.job === 'Unemployed' || /gang|underworld/i.test(player.job);
  const applied = !!player?.aidEnrolled && eligible;
  const beds = (state?.furniture?.community_aid || []).filter((p: any) => p.kind === 'bed');
  const residents = [...Object.values(state?.npcs || {}), ...Object.values(state?.players || {})]
    .filter((a: any) => a.home === 'community_aid').length;
  const myBed = beds.find((p: any) => p.id === player?.sleepBedId);
  const applyButton = applied
    ? `<button data-action="aid" disabled style="min-height:44px;padding:10px 18px;border-radius:10px;opacity:.85">Applied · ₹400/day active</button>
       <p>Roz ₹400 apne aap milenge jab tak job na mil jaye. Job milte hi support band ho jayega; job chhooti to dobara apply karna hoga.</p>`
    : eligible
      ? `<button data-action="aid" style="min-height:44px;padding:10px 18px;border-radius:10px">Apply for support ₹400/day</button>
         <p>Ek baar apply karo — phir roz ₹400 apne aap milenge jab tak job na mil jaye.</p>`
      : `<button data-action="aid" disabled style="min-height:44px;padding:10px 18px;border-radius:10px;opacity:.6">Support band hai · job mil gayi</button>
         <p>Official job hai, isliye Community Aid support band hai. Job chhooti to dobara apply kar sakte ho.</p>`;
  return `<div class="app-page" style="color:#f8fafc;padding:16px"><h2>Community Aid Bhavan</h2>
  <div class="card" style="background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0">
    <p>Fund balance: ${money(bal)}${aid.debt ? ` · Bank debt: ${money(aid.debt)} (fund short hone par loan, ledger me dikhta hai)` : ''}</p>
    <p>Poojari Daily Stipend — Mandir: ₹1,000/day to Pandit Ramesh Shastri from this fund (ledger me dikhta hai).</p><p>Support ₹400/day for unemployed residents. Mayor, safai, road, bijli and clerk salaries are paid from this fund. Salary tax ${Math.round((aid.salaryTaxRate ?? 0.05) * 100)}% and business tax ${Math.round((aid.businessTaxRate ?? 0.30) * 100)}% (Mayor ${esc(state?.election?.mayorParty?.toUpperCase() ?? '')} rates) fund it. No municipal grant.</p>
    ${applyButton}
    <p>Your job: ${esc(player?.job ?? '-')} · Cash ${money(player?.cash)} · Bank ${money(player?.bank)}</p>
  </div>
  <div class="card" style="background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0">
    <h3>Dormitory · berozgaron ka ghar</h3>
    <p>${residents} residents · ${beds.length} beds — har berozgar ke liye ek bed. ${myBed ? `Tumhara bed: ${esc(myBed.name)}.` : 'Apply karne par yahin bed allot hoga.'}</p>
    <button data-action="aid-bed" style="min-height:44px;padding:10px 18px;border-radius:10px">Bed allotment</button>
    <button data-action="aid-job-help" style="min-height:44px;padding:10px 18px;border-radius:10px">Job help</button>
    <p>Job milte hi resident apne ghar/apartment me shift ho jata hai; job chhooti to wapas yahin bed milta hai.</p>
  </div>
  <div class="card" style="background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0">${roads}<h3>Mayor tax review · har 2 din</h3>${reviewHtml}${venueHtml}<h3>Recent ledger</h3>${rows}</div></div>`;
}
