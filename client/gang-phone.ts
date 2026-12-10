type Btn=(label:string,action:string,cls?:string,attrs?:string)=>string;
const wrap="style=\"color:#f8fafc;padding:16px\"";
const card="style=\"background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0\"";
export function playStoreHtml(p:any,state:any,button:Btn,catalogue=''):string{
 const ga=p?.gangApp??{}; const day=Math.floor((state?.minutes??0)/1440);
 const active=(ga.rechargeUntil??0)>day; const gang=p?.gangCareer?.gang;
 const has=(arr:any,id:string)=>(arr??[]).some((x:string)=>x===id||x===id+"_app");
 const row=(id:string,name:string)=>{const mine=gang===id; const inst=has(ga.installed,id); const unl=has(ga.unlocked,id); const st=unl&&mine?"Unlocked":inst&&mine?"Installed — unlock with the Underworld code":mine?(active?"Ready to download":"Joined — recharge needed to download"):"Not joined — join in Underworld first"; return `<div ${card}><h3 style="color:#fff;margin:0 0 4px">${name} app</h3><p style="margin:0 0 8px;opacity:.8">${st}</p>${mine&&inst==false?button("Download "+name+" app","gang-download","primary"):""}${mine&&inst?button("Open "+name+" app","app","primary",`data-app="gangapp"`):""}</div>`;};
 return `<div class="app-page" ${wrap}>${catalogue}<div ${card}><h3 style="color:#fff;margin:0 0 4px">Mobile recharge</h3><p style="margin:0 0 8px;opacity:.8">${active?"Active until day "+ga.rechargeUntil+". Downloads are enabled.":"Inactive — recharge is needed to download apps."}</p>${active?"":button("Buy recharge ₹149 / 28 days","recharge-buy","primary")}</div><h3 style="color:#fff;margin:18px 0 4px">Gang apps</h3>${row("malwa","Malwa")}${row("sarafa","Sarafa")}</div>`;
}

const esc=(v:any)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
/** Rangdari / Hafta: controlled spots, daily collection status, heat, live shake-downs. */
export function rangdariHtml(p:any,state:any,button:Btn):string{
 const gang=p?.gangCareer?.gang;
 const r=state?.ownGang?.rangdari??state?.rangdari;
 if(!r) return `<div ${card}><h3 style="color:#fff;margin:0 0 4px">Rangdari / Hafta</h3><p style="margin:0;opacity:.8">No hafta ledger yet. Demand rangdari beside a vendor, shop or wealthy lone resident (HUD prompt / R key).</p></div>`;
 const now=state?.minutes??0;
 const rows=(r.targets??[]).map((t:any)=>{
  const status=t.protected?`Protected by ${esc(t.controllingGang??'—')} · ${Math.max(1,Math.ceil((t.rangdariPaidUntil-now)/60))}h left`
   :t.overdue?`Overdue — collect ₹${t.amount}`:`On alert (cooldown) · last: ${esc(t.lastOutcome??'—')}`;
  const mine=t.mine&&t.protected?' · your spot':'';
  return `<div style="border-top:1px solid rgba(255,255,255,.18);padding:10px 0"><p style="margin:0 0 2px"><strong style="color:#fff">${esc(t.name)}</strong> <span style="opacity:.75">(${esc(t.territory)} territory${mine})</span></p><p style="margin:0 0 8px;opacity:.85">${status} · collected ${t.collections??0}x · ₹${t.totalCollected??0} total</p>${button(t.overdue?'Collect overdue':'Waypoint',"rangdari-collect",t.overdue?"primary":"",`data-target-id="${esc(t.id)}" data-building-id="${esc(t.buildingId??'')}"`)}</div>`;
 }).join('');
 const live=(r.live??[]).map((i:any)=>`<div style="border-top:1px solid rgba(255,255,255,.18);padding:10px 0"><p style="margin:0 0 8px"><strong style="color:#fca5a5">Live shake-down:</strong> ${esc(i.gang)} demanding ₹${i.amount} at ${esc(i.name)} · ${Math.max(0,Math.ceil(((i.expiresAt??now)-now)))} min left</p>${button("Waypoint","rangdari-live-waypoint","",`data-incident-id="${esc(i.id)}"`)}${button("Defend victim","rangdari-respond","primary",`data-incident-id="${esc(i.id)}" data-rangdari-action="defend"`)}${button("Join / tax","rangdari-respond","",`data-incident-id="${esc(i.id)}" data-rangdari-action="join"`)}${button("Tip police","rangdari-respond","",`data-incident-id="${esc(i.id)}" data-rangdari-action="tip"`)}${gang&&i.gang!==gang?'<p style="margin:6px 0 0;opacity:.75">Rival crew — defending earns civic reputation and a reward.</p>':''}</div>`).join('');
 return `<div ${card}><h3 style="color:#fff;margin:0 0 4px">Rangdari / Hafta</h3><p style="margin:0 0 4px;opacity:.85">Controlled spots: ${(r.controlled??[]).length} · Collected today: ₹${r.collectedToday??0} · Total: ₹${r.totalCollected??0} · Heat: ${r.heat??state?.ownGang?.heat??0}</p><p style="margin:0;opacity:.75">Paid spots are protected 24h — no second demand. You keep 40%, the gang fund gets 60%.</p>${live}${rows}</div>`;
}

export function gangAppHtml(p:any,state:any,button:Btn):string{
 const ga=p?.gangApp??{}; const gang=p?.gangCareer?.gang??"gang";
 const unlocked=(ga.unlocked??[]).length>0; const own=state?.ownGang??{};
 if(unlocked==false) return `<div class="app-page" ${wrap}><h2 style="color:#fff">${gang} app</h2><p>Enter the invitation code shown in Underworld.</p><input id="gang-code" value="${sessionStorage.getItem('gang-code')??''}" oninput="sessionStorage.setItem('gang-code',this.value)" placeholder="Invitation code" autocomplete="off">${button("Unlock","gang-unlock","primary")}</div>`;
 return `<div class="app-page" ${wrap}><h2 style="color:#fff">${gang} app</h2><div ${card}><p>Gang funds: ₹${Math.round(own.budget??0)}</p><p>Stock: ${own.stock??0} · Ingredients: ${own.ingredients??0} · Heat: ${own.heat??0}</p><p>Daily production target: ${own.productionTarget??"-"} packets · Members: ${own.members??8}</p><p>Your role: ${ga.role??"sell"} · Pay from gang funds, no tax.</p>${button("Produce","gang-role-produce","primary")}${button("Sell","gang-role-sell","primary")}</div><div ${card}><h3 style="color:#fff">Plan Heist</h3><p>Weekly raid on Community Aid surplus. Response: ${ga.heistResponse??"pending"}</p>${button("Join heist","gang-heist-yes","primary")}${button("Skip","gang-heist-no","")}</div>${rangdariHtml(p,state,button)}</div>`;
}
