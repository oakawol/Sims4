export function ambulanceWatchdog(since:number|undefined,now:number){if(since===undefined)return "start";const e=now-since;return e>=20?"release":e>=10?"replan":"ok";}
export function floorNeeds(needs:any,floor=20){const out={...needs};for(const k of Object.keys(out))if(typeof out[k]==="number")out[k]=Math.max(floor,out[k]);return out;}
