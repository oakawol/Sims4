import {describe,expect,it} from 'vitest';
import {counterServiceApp,DEFAULT_PHONE_APPS,DOWNLOADABLE_PHONE_APPS,appDownloadMs,downloadProgress,installPhoneApp,installedPhoneApps,isPhoneAppInstalled} from '../client/phone-apps';
import {SHOP_LOCATIONS} from '../shared/restaurant';
describe('phone apps',()=>{
 it('starts with few apps, bank downloads from store',()=>{
  const data=new Map<string,string>();const storage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};
  expect([...installedPhoneApps('p1',storage)]).toEqual([...DEFAULT_PHONE_APPS]);
  expect(isPhoneAppInstalled('p1','bank',storage)).toBe(false);
  installPhoneApp('p1','bank',storage);
  expect(isPhoneAppInstalled('p1','bank',storage)).toBe(true);
  expect(isPhoneAppInstalled('p2','bank',storage)).toBe(false);
  expect(DOWNLOADABLE_PHONE_APPS).toContain('indoregram');
  expect(isPhoneAppInstalled('p1','indoregram',storage)).toBe(false);
  installPhoneApp('p1','indoregram',storage);
  expect(isPhoneAppInstalled('p1','indoregram',storage)).toBe(true);
  expect(DOWNLOADABLE_PHONE_APPS).toContain('dating');
  expect(isPhoneAppInstalled('p1','dating',storage)).toBe(false);
  installPhoneApp('p1','dating',storage);
  expect(isPhoneAppInstalled('p1','dating',storage)).toBe(true);
 });
 it('routes the bank teller to banking, not shops/play store',()=>{
  const shopZones=[...Object.values(SHOP_LOCATIONS).flat(),'tailor'];
  // Regression: the teller counter showed "Open shops", and clicking it
  // opened the Play Store because Shops was not downloaded yet.
  expect(counterServiceApp('bank','counter',shopZones)).toBe('bank');
  expect(counterServiceApp('bank','shelf',shopZones)).toBeUndefined();
  expect(counterServiceApp('grocer','counter',shopZones)).toBe('shops');
  expect(counterServiceApp('pharmacy','shelf',shopZones)).toBe('shops');
  expect(counterServiceApp('gunshop','counter',shopZones)).toBe('shops');
  // Non-shop counters get no misleading "Open shops" button.
  for(const zone of ['petrol','election','police','garage','town'])expect(counterServiceApp(zone,'counter',shopZones)).toBeUndefined();
  expect(counterServiceApp('grocer','chair',shopZones)).toBeUndefined();
  expect(counterServiceApp(undefined,'counter',shopZones)).toBeUndefined();
  expect(counterServiceApp('bank',undefined,shopZones)).toBeUndefined();
 });
 it('download time is proportional to app size, never instant',()=>{
  for(const app of DOWNLOADABLE_PHONE_APPS){
   expect(appDownloadMs(app)).toBeGreaterThan(1000);
   expect(appDownloadMs(app)).toBe(appDownloadMs(app));
  }
  expect(appDownloadMs('indoregram')).toBeGreaterThan(appDownloadMs('dating'));
  expect(appDownloadMs('dating')).toBeGreaterThan(appDownloadMs('bills'));
  expect(downloadProgress(1000,1000,2000)).toBe(0);
  expect(downloadProgress(1000,2000,2000)).toBe(0.5);
  expect(downloadProgress(1000,9999,2000)).toBe(1);
 });
});
