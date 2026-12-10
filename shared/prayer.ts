import type { Actor } from './types';
export interface PrayerWindow{id:'morning'|'afternoon'|'evening';start:number;end:number;mandir:string;masjid:string}
export const PRAYER_WINDOWS:PrayerWindow[]=[
 {id:'morning',start:390,end:570,mandir:'Subah Aarti',masjid:'Fajr'},
 {id:'afternoon',start:750,end:930,mandir:'Dopahar Aarti',masjid:'Zuhr'},
 {id:'evening',start:1140,end:1320,mandir:'Sandhya Aarti',masjid:'Maghrib'},
];
export const minuteOfDay=(minutes:number)=>((Math.floor(minutes)%1440)+1440)%1440;
export function activePrayerWindow(minutes:number):PrayerWindow|null{
 const m=minuteOfDay(minutes);return PRAYER_WINDOWS.find(w=>m>=w.start&&m<w.end)??null;
}
/** Aarti audio: ONLY inside mandir AND inside a prayer window. */
export const shouldPlayAarti=(zone:string|undefined,minutes:number)=>zone==='mandir'&&activePrayerWindow(minutes)!==null;
export type AartiTrack='morning'|'evening';
/** Subah Hanuman aarti; dopahar aur shaam Ambe aarti. */
export const aartiTrackForWindow=(id:PrayerWindow['id']|null|undefined):AartiTrack|null=>id==='morning'?'morning':id==='afternoon'||id==='evening'?'evening':null;
export const aartiTrackUrl=(track:AartiTrack)=>`/audio/aarti-${track}.mp3`;
export interface AartiAudioPlan{play:boolean;pauseBackgroundMusic:boolean;windowId:PrayerWindow['id']|null;track:AartiTrack|null;trackUrl:string|null}
/** Aarti chale to background music pause; aarti band/leaving par resume. */
export function aartiAudioPlan(zone:string|undefined,minutes:number):AartiAudioPlan{
 const win=zone==='mandir'?activePrayerWindow(minutes):null;
 const track=aartiTrackForWindow(win?.id);
 return {play:!!win,pauseBackgroundMusic:!!win,windowId:win?.id??null,track,trackUrl:track?aartiTrackUrl(track):null};
}
const hash=(s:string)=>Array.from(s).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
const MUSLIM=/\b(ali|ansari|sheikh|shaikh|mohammed|muhammad|ahmed|ahmad|fatima|aisha|ayesha|imran|irfan|salman|arman|reshma|shabana|nazia|farhan|raza|qureshi|pathan|syed|hussain|hasan|bilal|usman|yusuf|ibrahim|ismail|noor|zoya|sana|amina|rukhsana|javed|rashid|aslam|akram|shahid|tariq|waseem|nadeem|salim|karim|rahim|aziz|habib|majid|sajid|wahid|farid|hamid|zafar|iqbal|anwar|akbar|asif|atif|danish|faisal|haroon|kamran|naseer|pervez|rizwan|sarfaraz|shoaib|sohail|tanveer|zubair|ayaan|faizan|rafiq|mansoori|wasim|siddiqui|akhtar|parveen|nasreen|bano|khatoon|begum|shahnaz|afsana|khanam|rubina|heena|kausar|maulana|imam)\b/i;
export const isMuslimName=(name:string)=>MUSLIM.test(name);
/** Religion separation: Muslim naam = masjid, Hindu naam = mandir. Stored
 * faithPlace from old saves is corrected by name so nobody worships at
 * the other religion's place. Player is free (never routed by this). */
export function faithPlaceFor(actor:Pick<Actor,'id'|'name'|'faithPlace'>&{job?:string}):'mandir'|'masjid'{
 if(actor.id==='civic_pujari'||actor.job==='Mandir Pujari')return 'mandir';
 if(actor.id==='civic_imam'||actor.job==='Masjid Imam')return 'masjid';
 return isMuslimName(actor.name)?'masjid':'mandir';
}
export const worshipIntervalDays=(actor:Pick<Actor,'id'>)=>2+hash(actor.id)%3; // 2-4 days
export function worshipDue(actor:Actor,minutes:number):boolean{
 const day=Math.floor(minutes/1440);
 return day-(actor.lastWorshipDay??-99)>=worshipIntervalDays(actor);
}
export function ensureFaithPlace(actor:Actor){actor.faithPlace=faithPlaceFor(actor);return actor.faithPlace}
