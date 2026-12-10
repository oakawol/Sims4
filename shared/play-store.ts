/**
 * In-game Play Store catalogue + reviews state.
 *
 * App sizes come from shared/phone-storage.ts (PHONE_APP_SIZES_MB) — the
 * ONE shared source Settings > Storage also reads, so the size shown here
 * is exactly the storage a download consumes / an uninstall frees.
 */
import { PHONE_APP_SIZES_MB, getAppSizeMb, phoneAppSizeMB, phoneStorage, storageCheck } from './phone-storage';
import { fixSelfGender } from './gender-grammar';

export interface PlayStoreReview {
  id: string;
  author: string;
  stars: number; // 1..5
  text: string;
  /** Absolute game minutes; display as Day N · HH:MM. */
  at: number;
  helpful: number;
}
export interface PlayStoreAppState {
  rating: number; // 1..5, one decimal
  ratingCount: number;
  downloads: number;
  reviews: PlayStoreReview[];
}
export interface PlayStoreState {
  version: 1;
  seededDay: number;
  lastRefreshDay: number;
  /** Game day (0-based) on/after which reviews refresh again. */
  nextRefreshDay: number;
  refreshCount: number;
  source: 'seed' | 'zai' | 'local';
  apps: Record<string, PlayStoreAppState>;
}
export interface PlayStoreAppInfo {
  id: string;
  name: string;
  developer: string;
  category: string;
  tagline: string;
  about: string;
  whatsNew: string;
  /** App size in MB — shared with Settings storage. See header note. */
  sizeMb: number;
  age: string;
  icon: string;
  color: string;
  color2: string;
  features: string[];
  /** Search synonyms / Hinglish terms users may type instead of the app name. */
  keywords: string[];
  screenshots: string[];
  baseRating: number;
  baseRatingCount: number;
  baseDownloads: number;
}

export const PLAY_STORE_CATEGORIES = ['All', 'Finance', 'Work', 'Food & Travel', 'Lifestyle', 'Town', 'Installed'] as const;

const CATALOG: Omit<PlayStoreAppInfo, 'sizeMb'>[] = [
  { id:'mail', name:'Email', developer:'Indore Mobile', category:'Work', tagline:'Work email from your manager', about:'Read shift instructions, warnings, bonuses and promotion news from your manager, and reply without visiting the office. Leave, work-from-home and salary questions get a real answer with full context of your job.', whatsNew:'Manager replies now remember your earlier emails and answer leave questions directly.', age:'3+', icon:'mail', color:'#3b82f6', color2:'#1d4ed8', features:['manager replies','leave requests','shift notices','promotion news'], keywords:['email','e-mail','inbox','manager','leave','chutti','message','letter'], screenshots:['Inbox','Manager reply','Leave answer'], baseRating:4.3, baseRatingCount:1284, baseDownloads:52000 },
  { id:'work', name:'WorkPlace', developer:'Indore Mobile', category:'Work', tagline:'Jobs, shifts, tasks and pay', about:'Find a job, see your roster and daily salary, track tasks and attendance, apply for leave and watch your promotion progress. Your workplace, shift timings and pay always match what you actually earn.', whatsNew:'Salary shown in WorkPlace now always matches actual pay.', age:'3+', icon:'work', color:'#f59e0b', color2:'#b45309', features:['job search','shift roster','daily salary','leave balance','promotion progress'], keywords:['job','naukri','kaam','salary','tankhwah','shift','roster','career','promotion','workplace'], screenshots:['Your job','Roster','Pay slip'], baseRating:4.4, baseRatingCount:2310, baseDownloads:98000 },
  { id:'travel', name:'Taxi', developer:'Rajwada Labs', category:'Food & Travel', tagline:'Book a taxi anywhere in town', about:'Book a taxi home or to work, see fare and driver ETA, and check how many people took a taxi today.', whatsNew:'Taxi pickup point is clearer and cancelled rides refund automatically.', age:'3+', icon:'travel', color:'#eab308', color2:'#a16207', features:['taxi booking','fare estimate','daily taxi report'], keywords:['taxi','cab','ride','sawari','route','travel','transport','booking'], screenshots:['Book taxi','Fare estimate','Aaj ki taxi report'], baseRating:4.1, baseRatingCount:976, baseDownloads:41000 },
  { id:'nightlife', name:'Nightlife', developer:'Sarafa Nights', category:'Lifestyle', tagline:'Bars, pub and nightclub after dark', about:'See which bars and the nightclub are open tonight, their hours, cover charges and who is already inside. Plan a night out with friends before the town locks up at 22:00.', whatsNew:'Venue hours and crowd levels update through the evening.', age:'18+', icon:'nightlife', color:'#a855f7', color2:'#6b21a8', features:['bar hours','cover charge','crowd tonight','venue events'], keywords:['bar','pub','nightclub','club','party','drink','alcohol','beer','sharab','night out'], screenshots:['Tonight','Bar menu','Crowd'], baseRating:4.2, baseRatingCount:1543, baseDownloads:67000 },
  { id:'food', name:'Food', developer:'Aangan Eats', category:'Food & Travel', tagline:'Order food, riders batch 3 orders', about:'Order from the restaurant menu and watch your rider pick up, batch nearby orders and deliver to your door. Morning and night meal windows, honest prices, no sold-out surprises without a reason.', whatsNew:'Sold-out items now tell you why, and rider tracking is smoother.', age:'3+', icon:'food', color:'#f97316', color2:'#c2410c', features:['restaurant menu','rider tracking','meal windows','batch delivery'], keywords:['khana','restaurant','order','delivery','poha','jalebi','meal','dinner','lunch','breakfast','bhojan'], screenshots:['Menu','Your order','Rider on the way'], baseRating:4.5, baseRatingCount:3421, baseDownloads:150000 },
  { id:'inventory', name:'Inventory', developer:'Indore Mobile', category:'Lifestyle', tagline:'Your bag, food and supplies', about:'Everything you carry in one place: food, supplies, tools and pet food. Eat carried food, use supplies and feed a nearby companion without opening five screens.', whatsNew:'Bag opens faster and stacks identical items.', age:'3+', icon:'inventory', color:'#84cc16', color2:'#4d7c0f', features:['carried food','tools','pet food','quick use'], keywords:['bag','samaan','items','backpack','storage','carry'], screenshots:['Your bag','Food','Tools'], baseRating:4.0, baseRatingCount:689, baseDownloads:29000 },
  { id:'shops', name:'Supplies', developer:'Gupta Retail', category:'Lifestyle', tagline:'Local shops and daily supplies', about:'Browse Gupta Kirana, the pharmacy, clothing and other local shops, compare prices and see what is in stock before you walk there.', whatsNew:'Stock levels refresh with shop deliveries.', age:'3+', icon:'shops', color:'#14b8a6', color2:'#0f766e', features:['kirana prices','pharmacy stock','clothing','shop hours'], keywords:['kirana','grocery','pharmacy','medicine','dawai','clothing','store','dukaan','shopping','supplies'], screenshots:['Shops near you','Kirana','Prices'], baseRating:4.2, baseRatingCount:1105, baseDownloads:48000 },
  { id:'house', name:'Homes', developer:'Aangan Estates', category:'Lifestyle', tagline:'Your home, rent and furniture', about:'See your flat, rent due date and landlord details, buy furniture and place it in your home. Apartments have separate quarters with stairs and lifts.', whatsNew:'Rent due reminders arrive a day early.', age:'3+', icon:'house', color:'#fb7185', color2:'#be123c', features:['rent due','landlord','furniture','your flat'], keywords:['home','ghar','rent','kiraya','flat','apartment','furniture','landlord','makaan'], screenshots:['My home','Rent','Furniture'], baseRating:4.1, baseRatingCount:834, baseDownloads:35000 },
  { id:'bank', name:'Paisa Bank', developer:'Nagar Bank', category:'Finance', tagline:'Balance, credit score, loan and EMI', about:'Check cash and bank balance, your credit score, loan limit and interest, apply for a loan right in the app and track daily EMI. Paying EMI on time raises your score and your limit.', whatsNew:'Loan can now be applied from the app anywhere, no bank visit needed.', age:'3+', icon:'bank', color:'#22c55e', color2:'#15803d', features:['credit score','loan limit','EMI tracking','balance'], keywords:['paisa','money','loan','credit score','emi','balance','bank account','udhaar','karz'], screenshots:['Balance','Credit score','Loan'], baseRating:4.4, baseRatingCount:2876, baseDownloads:120000 },
  { id:'bills', name:'Bills', developer:'Indore Mobile', category:'Finance', tagline:'Rent, bijli and fines in one place', about:'Every bill in one place: rent, monthly electricity, workplace and traffic fines, with due dates and paid receipts. Unemployed residents can apply for Community Aid support here.', whatsNew:'Electricity bills are monthly now, with clear due dates.', age:'3+', icon:'bills', color:'#facc15', color2:'#ca8a04', features:['electricity bill','rent','fines','receipts'], keywords:['bill','bijli','electricity','fine','payment','receipt'], screenshots:['To pay','Bijli bill','History'], baseRating:4.0, baseRatingCount:912, baseDownloads:39000 },
  { id:'news', name:'Indore Post', developer:'Indore Post', category:'Town', tagline:'Town khabar and afwah, twice daily', about:'Morning and night editions written from real events in your town: khabar that actually happened, plus clearly-labelled afwah. Weather, festivals and election news included.', whatsNew:'Editions now separate confirmed khabar from afwah.', age:'3+', icon:'news', color:'#06b6d4', color2:'#0e7490', features:['morning edition','night edition','weather','election news'], keywords:['khabar','newspaper','akhbaar','afwah','rumour','weather','mausam','headlines'], screenshots:['Front page','Khabar','Afwah'], baseRating:4.3, baseRatingCount:1765, baseDownloads:73000 },
  { id:'underworld', name:'Underworld', developer:'Unknown', category:'Town', tagline:'Night work. Real money, real consequences', about:'Below the city. Rival crews, discreet supplies and Plan Heist. Join a gang, earn more than a corporate salary, and remember the police do not handcuff politely inside a gang base.', whatsNew:'Plan Heist invitations arrive in your gang app.', age:'18+', icon:'underworld', color:'#64748b', color2:'#1e293b', features:['gang recruitment','plan heist','discreet supplies','wanted level'], keywords:['gang','mafia','crime','heist','drugs','underworld','badmash','crew'], screenshots:['Below the city','Crews','Supplies'], baseRating:4.6, baseRatingCount:4210, baseDownloads:180000 },
  { id:'aid', name:'Community Aid', developer:'Nagar Nigam', category:'Finance', tagline:'Fund, tax and Mayor report', about:'Full transparency on the Community Aid fund: balance, debt, tax rates, unemployed support of ₹400/day, civic workers and the Mayor report. See exactly where the town money goes.', whatsNew:'Mayor tax review every two days is shown with reasons.', age:'3+', icon:'aid', color:'#10b981', color2:'#047857', features:['fund balance','tax rates','unemployed support','mayor report'], keywords:['community aid','fund','tax','unemployed','berozgar','support','madad','sahayata'], screenshots:['Fund','Spending','Mayor report'], baseRating:4.2, baseRatingCount:1054, baseDownloads:44000 },
  { id:'election', name:'Mayor Election', developer:'Nagar Nigam', category:'Town', tagline:'BJP vs Congress, har 15 din me', about:'Mayor elections har 15 din me — polling Day 15, 30, 45, 60 par. Compare both candidates, their tax, petrol and food rates, and see which gang supports whom. Police are deployed on election day, so vote early.', whatsNew:'Candidate rate cards now show petrol and food prices side by side.', age:'3+', icon:'election', color:'#f59e0b', color2:'#92400e', features:['candidates','tax rates','petrol prices','election day'], keywords:['election','vote','voting','polling','bjp','congress','mayor','chunav','candidate'], screenshots:['Candidates','Rate card','Results'], baseRating:4.1, baseRatingCount:743, baseDownloads:31000 },
  { id:'police', name:'Police', developer:'Rajwada Police', category:'Town', tagline:'Wanted level, challans and reports', about:'Check your wanted level, traffic challans and fines, and report trouble in the mohalla. Arrest takes time here, handcuffing is not instant, so do not test it.', whatsNew:'Challan reasons are written in simple words.', age:'3+', icon:'police', color:'#38bdf8', color2:'#0369a1', features:['wanted level','challans','fines','reports'], keywords:['police','wanted','challan','fine','report','crime','thana','arrest','jail'], screenshots:['Your record','Challans','Report'], baseRating:3.9, baseRatingCount:658, baseDownloads:27000 },
  { id:'wardrobe', name:'Wardrobe', developer:'Rang Tailors', category:'Lifestyle', tagline:'Outfits and tailor orders', about:'Your outfits, work uniform and tailor orders from Rang Tailors. Dress right for your shift, gang colours included, and keep a spare set for the venue night.', whatsNew:'Work uniform status is shown before your shift.', age:'3+', icon:'wardrobe', color:'#e879f9', color2:'#a21caf', features:['outfits','work uniform','tailor orders','gang colours'], keywords:['clothes','kapde','outfit','tailor','uniform','fashion','dress','pehnaava'], screenshots:['Outfits','Uniform','Tailor'], baseRating:4.3, baseRatingCount:1198, baseDownloads:51000 },
  { id:'pets', name:'Pets', developer:'Indore Mobile', category:'Lifestyle', tagline:'Your dog, food and care', about:'Feed and care for your pet, check hunger and happiness, and find them when they wander the mohalla. Night barking included, free of charge.', whatsNew:'Pet hunger reminders before they get too hungry.', age:'3+', icon:'pets', color:'#f472b6', color2:'#be185d', features:['pet hunger','feeding','find my pet','care tips'], keywords:['pet','dog','kutta','cat','billi','animal','jaanwar','puppy'], screenshots:['Your pet','Food','Care'], baseRating:4.5, baseRatingCount:1987, baseDownloads:84000 },
  { id:'car', name:'Car', developer:'Patel Motors', category:'Food & Travel', tagline:'Your vehicle, petrol and condition', about:'Your bike or car, petrol level, condition bar, parking spot memory and repair at Patel Motors. Keep fuel above 30 percent and the app reminds you before you are stranded.', whatsNew:'The app remembers where you parked, so does your vehicle.', age:'3+', icon:'car', color:'#60a5fa', color2:'#1e40af', features:['petrol level','condition bar','parked spot','repair'], keywords:['car','gaadi','gadi','vehicle','bike','scooter','motorcycle','petrol','parking','repair'], screenshots:['Your vehicle','Petrol','Parked here'], baseRating:4.4, baseRatingCount:2245, baseDownloads:96000 },
  { id:'indoregram', name:'IndoreGram', developer:'Rajwada Labs', category:'Lifestyle', tagline:'Indore photos, stories and mohalla buzz', about:'See Rajwada and Sarafa through your neighbours eyes: poha-jalebi shots, night-market stories, police and gang buzz, and your own posts from wherever you are standing. NPCs post on their own, react to town events and reply to your comments.', whatsNew:'Stories, filters and live camera viewfinder are here.', age:'12+', icon:'indoregram', color:'#e1306c', color2:'#833ab4', features:['NPC posts','stories','camera filters','mohalla buzz'], keywords:['instagram','insta','social','photo','photos','story','stories','reel','post','feed','camera'], screenshots:['Feed','Stories','Camera'], baseRating:4.6, baseRatingCount:5210, baseDownloads:240000 },
  { id:'dating', name:'DilSe', developer:'Rajwada Labs', category:'Lifestyle', tagline:'Indore mein dil ki baat, swipe se shuru', about:'Meet single Indore residents and real players near Rajwada, Sarafa and Narmada Tech. People reply when they are actually free — no fake instant matches while someone is at work or asleep. Chat, plan a chai meetup at Aangan or a Sarafa walk, and let Matched become Talking, Crush, Dating and Partner.', whatsNew:'Super Likes, search by area, and meetup plans with map waypoint.', age:'18+', icon:'dating', color:'#ff4d6d', color2:'#c9184a', features:['work-aware matching','Hinglish chat','meetup plans','block and report'], keywords:['dating','tinder','date','love','romance','romantic','relationship','match','matching','swipe','partner','girlfriend','boyfriend','singles','single','pyaar','pyar','dil','mohabbat','ishq','shaadi','crush','meetup'], screenshots:['Discover','Matches','Chat'], baseRating:4.5, baseRatingCount:3120, baseDownloads:128000 },
];

export const PLAY_STORE_APPS: PlayStoreAppInfo[] = CATALOG.map(a => ({ ...a, sizeMb: getAppSizeMb(a.id) }));
export const PLAY_STORE_APP_IDS = PLAY_STORE_APPS.map(a => a.id);
export const playStoreApp = (id: string) => PLAY_STORE_APPS.find(a => a.id === id);
/** Essential utility apps download free (home Wi-Fi) so a new player is
 * never soft-locked out of work/bank/bills; heavy social/entertainment
 * and underworld apps need an active mobile recharge (mobile data). */
export const FREE_DOWNLOAD_APPS = new Set(['mail','work','travel','food','inventory','shops','house','bank','bills','news','aid','election','police']);
export const appNeedsRecharge = (id: string) => !FREE_DOWNLOAD_APPS.has(id);

/** Lowercase, strip accents/punctuation so "E-mail", "e mail" and "email" agree. */
export const normaliseStoreSearch = (value: string) => value
  .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

const STORE_SEARCH_STOPWORDS = new Set(['app', 'apps', 'best', 'free', 'download', 'the', 'for', 'me', 'my', 'wala', 'wali']);
const wordsOf = (value: string) => normaliseStoreSearch(value).split(' ').filter(Boolean);

/**
 * Ranked Play Store search over name, id, keywords/synonyms, tagline,
 * features, category, developer and about text. An exact keyword hit
 * (e.g. "dating" / "tinder" / "love" for DilSe) outranks a passing mention
 * in another app's description, so the right app comes first.
 */
export function searchPlayStoreApps(
  query: string,
  category = 'All',
  installed: ReadonlySet<string> = new Set(),
): PlayStoreAppInfo[] {
  const inCategory = PLAY_STORE_APPS.filter(app =>
    category === 'All' ? true
    : category === 'Installed' ? installed.has(app.id)
    : app.category === category);
  const phrase = normaliseStoreSearch(query);
  const tokens = wordsOf(query).filter(t => !STORE_SEARCH_STOPWORDS.has(t));
  if (!tokens.length) return inCategory;

  const fieldScore = (field: string, exact: number, prefix: number, inside: number) => {
    const norm = normaliseStoreSearch(field);
    if (!norm) return 0;
    let score = 0;
    if (phrase && norm === phrase) score += exact * 2;
    else if (phrase.length > 2 && norm.includes(phrase)) score += exact;
    const fieldWords = norm.split(' ');
    for (const token of tokens) {
      if (fieldWords.includes(token)) score += exact;
      else if (token.length > 2 && fieldWords.some(w => w.startsWith(token))) score += prefix;
      else if (token.length > 2 && norm.includes(token)) score += inside;
    }
    return score;
  };

  return inCategory
    .map(app => {
      const fields: Array<[string, number, number, number]> = [
        [app.name, 120, 70, 40],
        [app.id, 110, 60, 35],
        ...app.keywords.map((k): [string, number, number, number] => [k, 115, 65, 35]),
        [app.tagline, 50, 30, 18],
        ...app.features.map((f): [string, number, number, number] => [f, 45, 28, 16]),
        [app.category, 30, 18, 10],
        [app.developer, 25, 15, 8],
        [app.about, 14, 8, 5],
        [app.whatsNew, 10, 6, 4],
        ...app.screenshots.map((s): [string, number, number, number] => [s, 10, 6, 4]),
      ];
      const score = fields.reduce((sum, [field, e, p, i]) => sum + fieldScore(field, e, p, i), 0);
      const haystack = normaliseStoreSearch(fields.map(([f]) => f).join(' '));
      const matched = tokens.filter(t => haystack.includes(t)).length;
      return { app, score, matched };
    })
    // At least half the meaningful words must hit, so "dating app" finds
    // DilSe while a long unrelated phrase does not return the whole store.
    .filter(r => r.score > 0 && r.matched * 2 >= tokens.length)
    .sort((a, b) => b.score - a.score || b.app.baseDownloads - a.app.baseDownloads || a.app.name.localeCompare(b.app.name))
    .map(r => r.app);
}

export { PHONE_APP_SIZES_MB, getAppSizeMb, phoneAppSizeMB, phoneStorage, storageCheck };
/** Free storage (MB) for the installed set, from the shared storage model. */
export const phoneStorageFreeMb = (installedIds: Iterable<string>) => phoneStorage(installedIds).freeMB;
export const canInstallApp = (id: string, installedIds: Iterable<string>) => storageCheck(installedIds, id).ok;

export const formatDownloads = (n: number) =>
  n >= 100000 ? `${Math.floor(n / 10000) / 10}L+`.replace('.0L', 'L')
  : n >= 1000 ? `${Math.floor(n / 1000)}K+` : `${n}+`;
export const formatReviewCount = (n: number) => n >= 1000 ? `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}K` : `${n}`;
export const formatSize = (mb: number) => mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
/** "Day 12 · 14:35" from absolute game minutes. */
export const reviewStamp = (at: number) => {
  const day = Math.max(1, Math.floor(at / 1440) + 1);
  const m = ((Math.floor(at) % 1440) + 1440) % 1440;
  return `Day ${day} · ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

const NAMES = ['Rahul S.','Priya M.','Amit Verma','Sneha K.','Vikram Singh','Anjali Gupta','Rohit Jain','Kavita R.','Arjun Patel','Meera Joshi','Sanjay Tiwari','Pooja Sharma','Nikhil Rao','Divya Nair','Karan Malhotra','Shreya Bose','Manish Yadav','Ritu Chauhan','Aditya Kulkarni','Neha Agrawal','Suraj Pawar','Ishita Sen','Varun Mishra','Tanvi Desai','Deepak Chouhan','Simran Kaur','Harsh Vardhan','Monika Pillai','Yash Thakur','Gauri Bhatt'];
const POSITIVE = [
  (f:string)=>`${f} wala feature ekdum sahi kaam karta hai. Roz use karta hoon, koi dikkat nahi.`,
  (f:string)=>`Clean app, fast khulta hai. ${f} dekhna bahut easy hai.`,
  (f:string)=>`Bahut badhiya. ${f} ki wajah se mera kaam half time me ho jata hai.`,
  (f:string)=>`Premium feel hai, bilkul real app jaisa. ${f} smooth chalta hai.`,
  (f:string)=>`Pehle socha tha timepass hoga, par ${f} sach me kaam ka hai. 5 star.`,
  (f:string)=>`Indore ke hisaab se perfect banaya hai. ${f} updated rehta hai.`,
];
const MIXED = [
  (f:string)=>`App achha hai, ${f} kaam karta hai, bas kabhi kabhi slow ho jata hai raat ko.`,
  (f:string)=>`${f} useful hai lekin design thoda aur saaf ho sakta tha. Overall theek hai.`,
  (f:string)=>`Kaam chal jata hai. ${f} me ek do cheezein aur add ho jayein to best ho jayega.`,
];
const NEGATIVE = [
  (f:string)=>`${f} kabhi kabhi purana data dikhata hai. Refresh karna padta hai. Fix karo please.`,
  (f:string)=>`Ek baar ${f} khulne me bahut time laga. Baki sab theek hai, isliye 3 star.`,
  (f:string)=>`Not bad, but ${f} should be on the first screen, not inside.`,
];

function hash(seed: string): number {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: string) {
  let s = hash(seed) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const pick = <T,>(rand: () => number, arr: T[]) => arr[Math.floor(rand() * arr.length) % arr.length];

/** Deterministic local reviews (seed + Z.ai fallback). Times spread in [from, to]. */
export function localReviews(app: PlayStoreAppInfo, count: number, from: number, to: number, seedKey: string): PlayStoreReview[] {
  const rand = rng(`${app.id}:${seedKey}`);
  const out: PlayStoreReview[] = [];
  const usedNames = new Set<string>();
  for (let i = 0; i < count; i++) {
    let author = pick(rand, NAMES);
    if (usedNames.has(author)) author = NAMES[(NAMES.indexOf(author) + 7) % NAMES.length];
    usedNames.add(author);
    const roll = rand();
    const stars = roll < 0.52 ? 5 : roll < 0.78 ? 4 : roll < 0.9 ? 3 : roll < 0.97 ? 2 : 1;
    const feature = pick(rand, app.features);
    const text = fixSelfGender(stars >= 4 ? pick(rand, POSITIVE)(feature) : stars === 3 ? pick(rand, MIXED)(feature) : pick(rand, NEGATIVE)(feature), NAMES.indexOf(author) % 2 ? 'female' : 'male');
    const at = Math.floor(from + rand() * Math.max(1, to - from));
    out.push({ id: `${app.id}-${seedKey}-${i}`, author, stars, text, at: Math.min(at, Math.floor(to)), helpful: Math.floor(rand() * 48) });
  }
  return out.sort((a, b) => b.at - a.at);
}

const clampRating = (n: number) => Math.max(1, Math.min(5, Math.round(n * 10) / 10));

function seedApp(app: PlayStoreAppInfo, minutes: number): PlayStoreAppState {
  const to = Math.max(0, Math.floor(minutes));
  const from = Math.max(0, to - 11 * 1440);
  return {
    rating: app.baseRating,
    ratingCount: app.baseRatingCount,
    downloads: app.baseDownloads,
    reviews: localReviews(app, 6, from, to, 'seed'),
  };
}

/** Create/fill store state in a save. Safe to call every tick/render. */
export function ensurePlayStore(holder: { minutes: number; playStore?: PlayStoreState }): PlayStoreState {
  const day = Math.floor(holder.minutes / 1440);
  if (!holder.playStore || holder.playStore.version !== 1 || typeof holder.playStore.apps !== 'object') {
    holder.playStore = {
      version: 1, seededDay: day, lastRefreshDay: day,
      nextRefreshDay: day + 3 + (hash(holder.minutes.toFixed(0)) % 2),
      refreshCount: 0, source: 'seed', apps: {},
    };
  }
  const store = holder.playStore;
  for (const app of PLAY_STORE_APPS) {
    const existing = store.apps[app.id];
    if (!existing || !Array.isArray(existing.reviews) || !existing.reviews.length) {
      store.apps[app.id] = seedApp(app, holder.minutes);
    } else {
      existing.rating = clampRating(Number(existing.rating) || app.baseRating);
      existing.ratingCount = Math.max(0, Math.floor(Number(existing.ratingCount) || app.baseRatingCount));
      existing.downloads = Math.max(0, Math.floor(Number(existing.downloads) || app.baseDownloads));
      existing.reviews = existing.reviews.slice(0, 8);
    }
  }
  if (!Number.isFinite(store.nextRefreshDay)) store.nextRefreshDay = day + 3;
  return store;
}

export const playStoreRefreshDue = (store: PlayStoreState, minutes: number) =>
  Math.floor(minutes / 1440) >= store.nextRefreshDay;

export interface GeneratedReview { author?: unknown; stars?: unknown; text?: unknown; helpful?: unknown }

/** Sanitise AI/local generated reviews for one app; timestamps assigned here. */
export function sanitiseReviews(app: PlayStoreAppInfo, raw: unknown, from: number, to: number, seedKey: string): PlayStoreReview[] {
  if (!Array.isArray(raw)) return [];
  const rand = rng(`${app.id}:stamp:${seedKey}`);
  const out: PlayStoreReview[] = [];
  for (const item of raw.slice(0, 4)) {
    const r = (item && typeof item === 'object' ? item : {}) as GeneratedReview;
    const text = String(r.text ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 220);
    const author = String(r.author ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 32);
    const stars = Math.max(1, Math.min(5, Math.round(Number(r.stars) || 0)));
    if (!text || !author || !Number(r.stars)) continue;
    const at = Math.floor(from + rand() * Math.max(1, to - from));
    out.push({
      id: `${app.id}-${seedKey}-${out.length}`, author, stars, text,
      at: Math.min(at, Math.floor(to)),
      helpful: Math.max(0, Math.min(999, Math.floor(Number(r.helpful) || 0))),
    });
  }
  return out;
}

/**
 * Apply a refresh (AI or local) to ALL apps: new reviews on top, ratings and
 * downloads nudge, next refresh in 3-4 days. Returns apps actually updated.
 */
export function applyPlayStoreRefresh(
  store: PlayStoreState,
  generated: Record<string, unknown> | undefined,
  minutes: number,
  source: 'zai' | 'local',
): number {
  const day = Math.floor(minutes / 1440);
  const to = Math.max(0, Math.floor(minutes));
  const from = Math.max(0, Math.min(to, store.lastRefreshDay * 1440));
  const seedKey = `r${store.refreshCount + 1}-d${day}`;
  let updated = 0;
  for (const app of PLAY_STORE_APPS) {
    const state = store.apps[app.id] ?? (store.apps[app.id] = seedApp(app, minutes));
    let fresh = sanitiseReviews(app, generated?.[app.id], from, to, seedKey);
    if (fresh.length < 2) fresh = localReviews(app, 3, from, to, seedKey);
    state.reviews = [...fresh, ...state.reviews].sort((a, b) => b.at - a.at).slice(0, 8);
    const freshAvg = fresh.reduce((s, r) => s + r.stars, 0) / fresh.length;
    const newCount = state.ratingCount + fresh.length * 17;
    state.rating = clampRating((state.rating * state.ratingCount + freshAvg * fresh.length * 17) / newCount);
    state.ratingCount = newCount;
    state.downloads += 300 + (hash(`${app.id}:${seedKey}`) % 2400);
    updated++;
  }
  store.lastRefreshDay = day;
  store.refreshCount++;
  store.nextRefreshDay = day + 3 + (store.refreshCount % 2); // alternates 4, 3, 4, 3...
  store.source = source;
  return updated;
}

/** Local fallback refresh for every app (Z.ai down/unconfigured). */
export function localPlayStoreRefresh(store: PlayStoreState, minutes: number): number {
  return applyPlayStoreRefresh(store, undefined, minutes, 'local');
}

/** Ratings breakdown percentages [5,4,3,2,1] derived from rating + reviews. */
export function ratingBreakdown(state: PlayStoreAppState): number[] {
  const base = [0.62, 0.2, 0.09, 0.04, 0.05];
  const shift = (state.rating - 4.2) * 0.18;
  const raw = [base[0] + shift, base[1] - shift * 0.4, base[2] - shift * 0.3, base[3] - shift * 0.15, base[4] - shift * 0.15]
    .map(v => Math.max(0.01, v));
  const total = raw.reduce((s, v) => s + v, 0);
  return raw.map(v => Math.round((v / total) * 100));
}
