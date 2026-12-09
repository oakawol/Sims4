type Btn=(label:string,action:string,cls?:string,attrs?:string)=>string;
export function playStoreHtml(p:any,state:any,button:Btn):string{
 const ga=p?.gangApp??{}; const day=Math.floor((state?.minutes??0)/1440);
 const active=(ga.rechargeUntil??0)>day; const gang=p?.gangCareer?.gang;
 const installed=(ga.installed??[]).length>0;
 const name=gang?gang+" gang app":"Gang app";
 const status=installed?"Installed. Open it from the home screen.":gang?"Download needs active recharge. Then unlock with the invitation code shown in Underworld.":"Join a gang in Underworld first, then download its app here.";
 return `<div class="app-page"><h2>Play Store</h2><p>Mobile recharge: ${active?"active until day "+ga.rechargeUntil:"inactive"}</p>${button("Buy recharge Rs149 / 28 days","recharge-buy","primary")}<div class="card"><h3>${name}</h3><p>${status}</p>${gang&&installed==false?button("Download gang app","gang-download","primary"):""}${installed?button("Open gang app","app","primary",`data-app="gangapp"`):""}</div></div>`;
}
export function gangAppHtml(p:any,state:any,button:Btn):string{
 const ga=p?.gangApp??{}; const gang=p?.gangCareer?.gang??"gang";
 const unlocked=(ga.unlocked??[]).length>0; const own=state?.ownGang??{};
 if(unlocked==false) return `<div class="app-page"><h2>${gang} app</h2><p>Enter the invitation code shown in Underworld.</p><input id="gang-code" placeholder="Invitation code" autocomplete="off">${button("Unlock","gang-unlock","primary")}</div>`;
 const funds=own.budget??0; const target=own.productionTarget??own.target??"-";
 return `<div class="app-page"><h2>${gang} app</h2><div class="card"><p>Gang funds: Rs${Math.round(funds)}</p><p>Stock: ${own.stock??0} · Ingredients: ${own.ingredients??0} · Heat: ${own.heat??0}</p><p>Daily production target: ${target} packets · Members: ${own.members??8}</p><p>Your role: ${ga.role??"sell"} · Pay comes from gang funds, no tax.</p>${button("Produce","gang-role-produce","primary")}${button("Sell","gang-role-sell","primary")}</div><div class="card"><h3>Plan Heist</h3><p>Weekly raid on Community Aid surplus. Invitation response: ${ga.heistResponse??"pending"}</p>${button("Join heist","gang-heist-yes","primary")}${button("Skip","gang-heist-no","")}</div></div>`;
}
