export function aidAppHtml(state:any,player:any):string{
 const aid=state?.communityAid??state?.aid??{}; const bal=aid.balance??aid.fund??aid.amount??0;
 const ledger=(aid.ledger??[]).slice(-8).reverse();
 const rows=ledger.length?ledger.map((r:any)=>`<p>Day ${r.day??"-"} · ${r.kind??r.reason??"entry"} · ₹${Math.round(r.amount??0)}</p>`).join(""):"<p>No ledger entries yet.</p>";
 return `<div class="app-page" style="color:#f8fafc;padding:16px"><h2>Community Aid</h2><div class="card" style="background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0"><p>Fund balance: ₹${Math.round(bal)}</p><p>Support ₹400/day for unemployed residents. Mayor, safai, road, bijli and clerk salaries are paid from this fund. Salary tax 5% and business tax 30% fund it. No municipal grant.</p><p>Your job: ${player?.job??"-"} · Cash ₹${Math.round(player?.cash??0)} · Bank ₹${Math.round(player?.bank??0)}</p></div><div class="card" style="background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0"><h3>Recent ledger</h3>${rows}</div></div>`;
}
