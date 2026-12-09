export function moneyToast(prev:number|null,player:any):{money:number,message:string|null}{
 const money=(player?.cash??0)+(player?.bank??0);
 if(prev===null||money===prev) return {money,message:null};
 const d=money-prev; const tx=(player?.transactions??player?.ledger??[]).slice(-1)[0];
 const why=tx?.reason??tx?.kind??"balance updated";
 return {money,message:(d>0?"+₹":"-₹")+Math.abs(Math.round(d))+" · "+why};
}
