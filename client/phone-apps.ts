import {phoneStorage,storageCheck,type PhoneStorageBreakdown} from '../shared/phone-storage';
import {estimatedDownloadMs} from '../shared/app-download';
export {PHONE_MODEL,PHONE_OS,PHONE_RAM,PHONE_BUILD,PHONE_STORAGE_TOTAL_MB} from '../shared/phone-storage';
export const DEFAULT_PHONE_APPS = ['chats','contacts','map','playstore','settings'] as const;
export const DOWNLOADABLE_PHONE_APPS = ['mail','work','travel','food','inventory','house','bank','bills','news','underworld','aid','election','police','wardrobe','pets','car','indoregram','dating'] as const;
const key=(playerId:string)=>`indore-phone-apps:${encodeURIComponent(playerId||'player')}`;
/** Phone apps removed from the game: legacy saves/localStorage listing
 *  them are sanitized on read so they never render or consume storage.
 *  Nightlife/Supplies ordering is in-person at the venue/shop counter. */
export const REMOVED_PHONE_APPS = ['nightlife','shops'] as const;
export function sanitizePhoneAppIds(ids:Iterable<unknown>):string[]{
  return [...ids].filter((x):x is string=>typeof x==='string'&&!(REMOVED_PHONE_APPS as readonly string[]).includes(x));
}
/** Installed apps = core + this browser's localStorage + the SERVER's
 *  player.phoneApps. The server set is authoritative for downloads, so a
 *  player opening another browser/device sees every downloaded app. */
export function installedPhoneApps(playerId:string,storage:Pick<Storage,'getItem'>=localStorage,serverApps:Iterable<unknown>=[]):Set<string>{
  let saved:string[]=[];
  try{const parsed=JSON.parse(storage.getItem(key(playerId))||'[]');if(Array.isArray(parsed))saved=sanitizePhoneAppIds(parsed);}catch{}
  const server=sanitizePhoneAppIds(serverApps);
  return new Set([...DEFAULT_PHONE_APPS,...[...saved,...server].filter(x=>(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(x))]);
}
export function installPhoneApp(playerId:string,app:string,storage:Pick<Storage,'getItem'|'setItem'>=localStorage,extraInstalled:Iterable<string>=[]):Set<string>{
  const installed=installedPhoneApps(playerId,storage);
  // Storage is real: a download that does not fit installs nothing.
  if((DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(app)&&storageCheck([...installed,...extraInstalled],app).ok)installed.add(app);
  try{storage.setItem(key(playerId),JSON.stringify([...installed].filter(x=>(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(x))));}catch{}
  return installed;
}
export const isPhoneAppInstalled=(playerId:string,app:string,storage?:Pick<Storage,'getItem'>,serverApps:Iterable<unknown>=[])=>app==='home'||app==='gangapp'||app==='tailor'||installedPhoneApps(playerId,storage,serverApps).has(app);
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
 * Which in-person counter panel the context button opens at a counter/shelf.
 * The bank teller is banking, not a shop; only zones that actually sell
 * items get the in-person shop counter panel (no Supplies phone app). Every building carries stock/cash, so stock
 * alone must not mark a counter as a shop (that sent the bank teller,
 * petrol counter, ballot counter etc. to Shops, and from there to the
 * Play Store when the Shops app was not downloaded yet).
 */
export function counterServiceApp(zone:string|undefined,propKind:string|undefined,shopZones:Iterable<string>):'bank'|'shop'|undefined{
  if(!zone||!propKind||!['counter','shelf'].includes(propKind))return undefined;
  if(zone==='bank')return propKind==='counter'?'bank':undefined;
  return new Set(shopZones).has(zone)?'shop':undefined;
}

/**
 * This player's phone storage. Installed apps persist per player
 * (localStorage save); old saves simply list their apps and sizes are
 * backfilled from the shared size table. extraInstalled = gang apps.
 */
export function playerPhoneStorage(playerId:string,extraInstalled:Iterable<string>=[],storage:Pick<Storage,'getItem'>=localStorage,serverApps:Iterable<unknown>=[]):PhoneStorageBreakdown{
  return phoneStorage([...installedPhoneApps(playerId,storage,serverApps),...extraInstalled]);
}
export function canDownloadApp(playerId:string,app:string,extraInstalled:Iterable<string>=[],storage:Pick<Storage,'getItem'>=localStorage,serverApps:Iterable<unknown>=[]){
  return storageCheck([...installedPhoneApps(playerId,storage,serverApps),...extraInstalled],app);
}
