import {phoneStorage,storageCheck,type PhoneStorageBreakdown} from '../shared/phone-storage';
import {estimatedDownloadMs} from '../shared/app-download';
export {PHONE_MODEL,PHONE_OS,PHONE_RAM,PHONE_BUILD,PHONE_STORAGE_TOTAL_MB} from '../shared/phone-storage';
export const DEFAULT_PHONE_APPS = ['chats','contacts','map','playstore','settings'] as const;
export const DOWNLOADABLE_PHONE_APPS = ['mail','work','travel','nightlife','food','inventory','shops','house','bank','bills','news','underworld','aid','election','police','wardrobe','pets','car','indoregram','dating'] as const;
const key=(playerId:string)=>`indore-phone-apps:${encodeURIComponent(playerId||'player')}`;
export function installedPhoneApps(playerId:string,storage:Pick<Storage,'getItem'>=localStorage):Set<string>{
  let saved:string[]=[];
  try{const parsed=JSON.parse(storage.getItem(key(playerId))||'[]');if(Array.isArray(parsed))saved=parsed.filter(x=>typeof x==='string');}catch{}
  return new Set([...DEFAULT_PHONE_APPS,...saved.filter(x=>(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(x))]);
}
export function installPhoneApp(playerId:string,app:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage,extraInstalled:Iterable<string>=[]):Set<string>{
  const installed=installedPhoneApps(playerId,storage);
  // Storage is real: a download that does not fit installs nothing.
  if((DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(app)&&storageCheck([...installed,...extraInstalled],app).ok)installed.add(app);
  try{storage.setItem(key(playerId),JSON.stringify([...installed].filter(x=>(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(x))));}catch{}
  return installed;
}
export const isPhoneAppInstalled=(playerId:string,app:string,storage?:Pick<Storage,'getItem'>)=>app==='home'||app==='gangapp'||app==='tailor'||installedPhoneApps(playerId,storage).has(app);
/** Uninstall a downloaded app: frees its shared sizeMb of storage and
 *  removes its home-screen icon. Core phone apps can never be uninstalled. */
export function uninstallPhoneApp(playerId:string,app:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage):Set<string>{
  const installed=installedPhoneApps(playerId,storage);
  if((DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(app))installed.delete(app);
  try{storage.setItem(key(playerId),JSON.stringify([...installed].filter(x=>(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(x))));}catch{}
  return installed;
}
// App sizes live in ONE shared place (shared/phone-storage.ts) so the size
// in the Play Store, the storage a download consumes and the storage an
// uninstall frees are always the same number. Settings imports these too.
export { PHONE_APP_SIZES_MB, getAppSizeMb, phoneAppSizeMB, phoneStorage, storageCheck, formatStorage } from '../shared/phone-storage';
export { DownloadManager, estimatedDownloadMs, downloadPercent, DOWNLOAD_BASE_SPEED_MBPS, DOWNLOAD_INSTALL_MS, type AppDownloadState } from '../shared/app-download';
/**
 * Size-proportional download time: app size (getAppSizeMb) divided by
 * simulated mobile throughput, plus the Installing phase. A 9 MB app
 * takes ~1.3 s, IndoreGram (110 MB) ~11 s. Concurrent downloads share
 * bandwidth, so pass the in-flight count when known.
 */
export function appDownloadMs(app:string,concurrent=1,premium=false):number{
  return estimatedDownloadMs(app,concurrent,premium);
}
/** 0..1 progress for a download started at `startedAt` (ms epoch). */
export function downloadProgress(startedAt:number,now:number,durationMs:number):number{
  if(durationMs<=0)return 1;
  return Math.max(0,Math.min(1,(now-startedAt)/durationMs));
}
/**
 * Which service the in-person context button opens at a counter/shelf.
 * The bank teller is banking, not a shop; only zones that actually sell
 * items get "Open shops". Every building carries stock/cash, so stock
 * alone must not mark a counter as a shop (that sent the bank teller,
 * petrol counter, ballot counter etc. to Shops, and from there to the
 * Play Store when the Shops app was not downloaded yet).
 */
export function counterServiceApp(zone:string|undefined,propKind:string|undefined,shopZones:Iterable<string>):'bank'|'shops'|undefined{
  if(!zone||!propKind||!['counter','shelf'].includes(propKind))return undefined;
  if(zone==='bank')return propKind==='counter'?'bank':undefined;
  return new Set(shopZones).has(zone)?'shops':undefined;
}

/**
 * This player's phone storage. Installed apps persist per player
 * (localStorage save); old saves simply list their apps and sizes are
 * backfilled from the shared size table. extraInstalled = gang apps.
 */
export function playerPhoneStorage(playerId:string,extraInstalled:Iterable<string>=[],storage:Pick<Storage,'getItem'>=localStorage):PhoneStorageBreakdown{
  return phoneStorage([...installedPhoneApps(playerId,storage),...extraInstalled]);
}
export function canDownloadApp(playerId:string,app:string,extraInstalled:Iterable<string>=[],storage:Pick<Storage,'getItem'>=localStorage){
  return storageCheck([...installedPhoneApps(playerId,storage),...extraInstalled],app);
}
