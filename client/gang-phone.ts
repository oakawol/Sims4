type Btn=(label:string,action:string,cls?:string,attrs?:string)=>string;
const wrap="style=\"color:#f8fafc;padding:16px\"";
const card="style=\"background:rgba(255,255,255,.10);color:#f8fafc;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:14px;margin:12px 0\"";
export function playStoreHtml(p:any,state:any,button:Btn):string{
 const ga=p?.gangApp??{}; const day=Math.floor((state?.minutes??0)/1440);
 const active=(ga.rechargeUntil??0)>day; const gang=p?.gangCareer?.gang;
 const has=(arr:any,id:string)=>(arr??[]).some((x:string)=>x===id||x===id+"_app"); const installed=has(ga.installed,gang); const unlocked=has(ga.unlocked,gang);
 const row=(id:string,name:string)=>{const mine=gang===id; const inst=has(ga.installed,id); const unl=has(ga.unlocked,id); const st=unl&&mine?"State: unlocked":inst&&mine?"State: installed, unlock with Underworld code":mine?(active?"State: ready to download":"State: joined, recharge needed to download"):"State: not joined, join in Underworld first"; return `<div ${card}><h3 style="color:#fff">${name} app</h3><p>${st}</p>${mine&&inst==false?button("Download "+name+" app","gang-download","primary"):""}${mine&&inst?button("Open "+name+" app","app","primary",`data-app="gangapp"`):""}</div>`;};
 return `<div class="app-page" ${wrap}><h2 style="color:#fff">Play Store</h2><p>Mobile recharge: ${active?"active until day "+ga.rechargeUntil:"inactive"}</p>${active?"<p>Recharge already active, no repeat charge.</p>":button("Buy recharge ₹149 / 28 days","recharge-buy","primary")}${row("malwa","Malwa")}${row("sarafa","Sarafa")}</div>`;
}
export function gangAppHtml(p:any,state:any,button:Btn):string{
 const ga=p?.gangApp??{}; const gang=p?.gangCareer?.gang??"gang";
 const unlocked=(ga.unlocked??[]).length>0; const own=state?.ownGang??{};
 if(unlocked==false) return `<div class="app-page" ${wrap}><h2 style="color:#fff">${gang} app</h2><p>Enter the invitation code shown in Underworld.</p><input id="gang-code" value="${sessionStorage.getItem('gang-code')??''}" oninput="sessionStorage.setItem('gang-code',this.value)" placeholder="Invitation code" autocomplete="off">${button("Unlock","gang-unlock","primary")}</div>`;
 return `<div class="app-page" ${wrap}><h2 style="color:#fff">${gang} app</h2><div ${card}><p>Gang funds: ₹${Math.round(own.budget??0)}</p><p>Stock: ${own.stock??0} · Ingredients: ${own.ingredients??0} · Heat: ${own.heat??0}</p><p>Daily production target: ${own.productionTarget??"-"} packets · Members: ${own.members??8}</p><p>Your role: ${ga.role??"sell"} · Pay from gang funds, no tax.</p>${button("Produce","gang-role-produce","primary")}${button("Sell","gang-role-sell","primary")}</div><div ${card}><h3 style="color:#fff">Plan Heist</h3><p>Weekly raid on Community Aid surplus. Response: ${ga.heistResponse??"pending"}</p>${button("Join heist","gang-heist-yes","primary")}${button("Skip","gang-heist-no","")}</div></div>`;
}
