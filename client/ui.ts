import { typingBubbleVisible } from '../shared/typing-reveal';
import { genderedTemplate } from '../shared/gender-grammar';
import { renderSocialActivity, renderJointBank, renderRelationshipControls } from './social-ui';
import type { AcknowledgedCommand, Actor, ClientApi, CommandResult, Need, Role, WorldSnapshot, WorldState } from '../shared/types';
import { building, CAREERS, SHOP_ITEMS, TOWN, NPC_POPULATION_COUNT } from '../shared/world';
import { GAME_SPEEDS, nextGameSpeed, normalizeGameSpeed } from '../shared/game-speed';
import './phone.css';
import { productArt } from './item-art';
import { renderNpcDeliveryStatus } from './delivery-status';
import { isWorkstation, workplaceStatus } from '../shared/workplace';
import { vehicleInfo } from './vehicle-art';
import { playerBills, type BillView } from '../shared/bills';
import { creditBand, creditDailyRate, creditScore, loanBlockReason, loanLimit, LOAN_MIN } from '../shared/loans';
import { employmentDailyPay } from '../shared/employment';
import { ALL_FOOD_MENU, FOOD_MENU, SHOP_LOCATIONS, foodDeliveryQuote } from '../shared/restaurant';
import { SHOP_COUNTER_ZONES, nearVotingBooth, votingPrompt, type VotingParty, type VotingPrompt } from '../shared/counter-hint';
import { actorAppearance, actorPortrait } from './actor-art';
import { CONTACT_DISTANCE, contactReadiness } from '../shared/social';
import { buildingWaypoint, gangStationWaypoint, gangWaypoint, navigationView, resolveWaypoint, townPoint, type Waypoint } from './navigation';
import { WorkProgressHud } from './work-progress';
import { RestaurantMenu } from './restaurant-menu';
import { ShopPanel, shopPanelKindForZone, type ShopPanelKind } from './shop-panel';
import { renderShowroomCatalogue, showroomVehicleArt } from './showroom';
import { canDriveVehicle, vehiclePurchaseStatus } from '../shared/vehicle-economy';
import { UNDERWORLD_ITEMS, LOOT_ITEMS, SECRET_ENTRANCE, canSellLoot, nightLockState } from '../shared/underworld';
import './underworld.css';
import { clothingKey, currentOutfit, OUTFITS, tailorPurchaseProblem } from '../shared/clothing';
import { renderTailorCatalogue, renderInventoryClothing, renderWorkClothingStatus } from './clothing-ui';
import { renderWorkRewards, workPromotionTitle } from './work-rewards';
import { renderRemoteWork } from './remote-work';
import { gangDefinition, type GangId } from '../shared/gang-world';
import { nearestRangdariTarget, nearRangdariTarget, RANGDARI_TARGETS } from '../shared/rangdari';
import { gangClashTarget, renderGangCareer, renderGangRecruitment } from './gang-ui';
import {playStoreHtml,gangAppHtml} from './gang-phone';import {counterServiceApp,DEFAULT_PHONE_APPS,DOWNLOADABLE_PHONE_APPS,DownloadManager,downloadPercent,getAppSizeMb,installPhoneApp,uninstallPhoneApp,installedPhoneApps,isPhoneAppInstalled,playerPhoneStorage,canDownloadApp,PHONE_MODEL,PHONE_OS,PHONE_RAM,PHONE_BUILD,phoneAppSizeMB,formatStorage} from './phone-apps';import {aidAppHtml,handleAidAction} from './aid-app';
import './community-aid.css';import {electionAppHtml} from './election-app';import {electionFoodPrice} from '../shared/elections';import {moneyToast} from './money-toast';
import {playStoreCatalogueHtml,appIconHtml} from './play-store-ui';import {playStoreApp,formatSize,appNeedsRecharge,hasActiveRecharge} from '../shared/play-store';
import { alcoholLevel, intoxicationLabel, nightlifeVenue, venueHours } from '../shared/nightlife';
import { renderAlcoholStatus, renderDrinkInventory, renderNightlife, renderResidentRoster, residentScheduleSummary } from './nightlife-ui';
import { renderTaxi, taxiUiState, panTaxiMapByDrag, zoomTaxiMap, recenterTaxiMap } from './taxi-ui';
import './taxi-app.css';
import { activeTaxiRide } from '../shared/taxis';
import { wantedLevel, policePortalHtml } from './police-ui';
import { newsAppHtml } from './news-app';
import { lineOfSight } from '../shared/pathfinding';
import { petFoodCount, petHunger, petInteractionProblem } from './pet-ui';
import { vehicleHud } from './vehicle-hud';
import './vehicle-hud.css';
import { indoreGramHtml, gramUiState, handleGramAction, handleGramSubmit } from './indoregram-ui';
import { datingHtml, datingUiState, handleDatingAction, handleDatingSubmit } from './dating-ui';
import { datingUnread, phoneNumberFor } from '../shared/dating';
import { hydrateGramPhotos } from './indoregram-photo';
import './indoregram.css';
import './dating.css';
import './election.css';
import { attachHorizontalScroll, captureHorizontalScroll, restoreHorizontalScroll } from './horizontal-scroll';
import { indoreMapsHtml, indoreMapsState, isMapDrag, panMapByDrag, zoomMapAt, type MapCategory } from './indore-maps-ui';
import { foodAppHtml, foodMarkupWithoutTracking, foodTrackingMarkup, foodUiState } from './food-ui';
import { gigUiState } from './gig-ui';
import './food-app.css';
import './indore-maps.css';
import './bag-panel.css';
import { messagesUiState, filterInbox, smartReplies, type MessageFilter } from './messages-ui';
import { parseActivityLabelMode, readActivityLabelMode, writeActivityLabelMode } from './activity-labels';
import { settingsAppHtml } from './settings-app';
import './settings-app.css';
import { giftItemInfo } from '../shared/gift';
import { dialerHtml, dialerUiState, dialerKeyPress, emergencyForNumber, t9Matches, type DialerTab } from './dialer-app';
import { buildCareerViews, careersHtml, epfoHtml, leaveCardHtml, techOfficesHtml, vacanciesHtml, workplaceStatusHtml, workplaceUiState, type JobFilterTab } from './workplace-ui';
import { mailHtml, mailUiState, type MailFilter } from './work-email-ui';
import { appIconSvg, DOCK_APPS, homeWidgetsHtml, iosStatusBarHtml, statusBarShape, statusBarText } from './iphone-shell';
import { gmailHtml, gmailUiState, type GmailFilter } from './gmail-app';
import { homeAppHtml, homeUiState, type HomeFurnitureFilter } from './home-ui';
import './gift.css';
import { bankAppHtml, billsAppHtml } from './bank-bills-ui';
import './bank-bills.css';
import { wardrobeAppHtml, petsAppHtml, carAppHtml } from './wardrobe-pets-car-ui';

type AiRoutes = NonNullable<WorldSnapshot['ai']>['routes'];
type App = 'mail' | 'home' | 'work' | 'contacts' | 'chats' | 'underworld'|'playstore'|'gangapp'|'aid'|'election' | 'news' | 'map' | 'house' | 'bank' | 'bills' | 'settings' | 'travel' | 'food' | 'inventory' | 'police' | 'wardrobe' | 'pets' | 'car' | 'tailor' | 'indoregram' | 'dating';
type SubscribedApi=ClientApi&{
  offSnapshot?(listener:(snapshot:WorldSnapshot)=>void):void;
  offNotice?(listener:(text:string)=>void):void;
};
function soundPreferences() {
  try { const saved=JSON.parse(localStorage.getItem('indore-audio')||'{}');return {music:Number.isFinite(saved.music)?Math.max(0,Math.min(100,saved.music)):25,effects:Number.isFinite(saved.effects)?Math.max(0,Math.min(100,saved.effects)):60,mute:saved.mute===true}; }
  catch { return {music:25,effects:60,mute:false}; }
}
const $ = <T extends HTMLElement = HTMLElement>(query: string, root: ParentNode = document) => root.querySelector<T>(query);
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (n = 0) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const hydration = (item: { hunger?: number; water?: number } | undefined) => item?.water || 0;
const time = (minutes: number) => `${String(Math.floor(((minutes % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;
const day = (minutes: number) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Math.floor(minutes / 1440) % 7];
const hex = (number = 0x598c79) => `#${number.toString(16).padStart(6, '0')}`;
const initials = (name: string) => name.split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
const dispatch = (event: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(event, { detail }));
const needs: { key: Need; label: string; icon: string; color: string }[] = [
  { key: 'hunger', label: 'Hunger', icon: 'food', color: '#d79148' }, { key: 'water', label: 'Water', icon: 'drop', color: '#64bad0' },
  { key: 'health', label: 'Health', icon: 'heart', color: '#cd7775' }, { key: 'energy', label: 'Energy', icon: 'bolt', color: '#d4ad49' },
  { key: 'social', label: 'Social', icon: 'chat', color: '#8e93b5' }, { key: 'hygiene', label: 'Hygiene', icon: 'drop', color: '#6cabb2' },
];
let firstRunControlsShown = false;
const FIRST_RUN_CONTROLS_KEY = 'indore-controls-hint-v1';
const careers: { id: Role; name: string; subtitle: string; icon: string; color: string; task: string }[] = [
  { id: 'coder', name: 'Software developer', subtitle: 'Office + 2 home days / week', icon: 'code', color: '#6d80a7', task: 'Resolve tickets at Narmada Tech, or use your home laptop for up to two days per week.' },
  { id: 'barista', name: 'Barista', subtitle: 'Restaurant · 6 days / week', icon: 'coffee', color: '#b88c65', task: 'Use a service counter or coffee station at Aangan to prepare orders.' },
  { id: 'bartender', name: 'Bartender', subtitle: 'Evening bar service', icon: 'coffee', color: '#916b93', task: 'Serve drinks from the Sarafa bar counter during your evening shift.' },
  { id: 'shop', name: 'Shop assistant', subtitle: 'Retail · 6 days / week', icon: 'shop', color: '#ba9e5d', task: 'Use the checkout or packing station at Gupta Kirana to serve customers.' },
  { id: 'courier', name: 'Delivery rider', subtitle: 'Deliveries around town', icon: 'truck', color: '#c77f69', task: 'Collect a parcel at Orders and dispatch in Patel Motors. Deliver it to the marked shop counter to earn your pay.' },
  { id: 'mechanic', name: 'Mechanic', subtitle: 'Garage and vehicle repairs', icon: 'tool', color: '#84977c', task: 'Use the vehicle service tools or a repair bench at Patel Motors.' },
  { id: 'police', name: 'Police officer', subtitle: 'Patrol and respond', icon: 'shield', color: '#7b8e9a', task: 'Use a duty or reports desk at Rajwada Police, or patrol the town on foot.' },
  { id: 'paramedic', name: 'Paramedic', subtitle: 'Ambulance and hospital duty', icon: 'medical', color: '#b57777', task: 'Inspect a treatment bed or medical equipment at the hospital, or assist an injured resident nearby.' },
  { id: 'firefighter', name: 'Firefighter', subtitle: 'Emergency response', icon: 'fire', color: '#c57d50', task: 'Use an inspection bench at the fire station, or respond beside an active fire.' },
  { id: 'teacher', name: 'Teacher', subtitle: 'School/College · 08:30–14:30 Mon–Sat', icon: 'book', color: '#4a6b8a', task: 'Lecture at the classroom podium in Indore Public School or Holkar College, take attendance and check notebooks. Sunday holiday.' },
];
const apps: { id: App; label: string; title: string; emoji: string; color: string }[] = [
  { id: 'mail', label: 'Email', title: 'Work email', emoji: '✉', color: '#b6cce5' },
  { id: 'work', label: 'Work', title: 'WorkPlace', emoji: '💼', color: '#ffd66f' },
  { id: 'map', label: 'Indore Maps', title: 'Indore Maps', emoji: '📍', color: '#1a73e8' },
  { id: 'travel', label: 'Taxi', title: 'Taxi', emoji: '🚕', color: '#f4e781' },
  { id: 'food', label: 'Food', title: 'Food', emoji: '🍱', color: '#f4af8b' },
  { id: 'inventory', label: 'Inventory', title: 'Inventory', emoji: '🎒', color: '#c4d8ac' },
  { id: 'house', label: 'Homes', title: 'My home', emoji: '🏡', color: '#e4c09b' },
  { id: 'bank', label: 'Bank', title: 'Paisa', emoji: '₹', color: '#d1eaa6' },
  { id: 'bills', label: 'Bills', title: 'Bills', emoji: '🧾', color: '#f0c77b' },
  { id: 'news', label: 'News', title: 'Indore Post', emoji: '📰', color: '#a9dccb' },
  { id: 'contacts', label: 'Contacts', title: 'Contacts', emoji: '📞', color: '#b6cce5' },
  { id: 'underworld', label: 'Underworld', title: 'Underworld', emoji: '💀', color: '#b9a5c1' },
  {id:'playstore',label:'Play Store',title:'Play Store',emoji:'▶',color:'#0f9d58'},
  {id:'gangapp',label:'Gang',title:'Gang',emoji:'♟',color:'#7c3aed'},
  {id:'aid',label:'Aid',title:'Community Aid',emoji:'✚',color:'#16a34a'},
  {id:'election',label:'Election',title:'Mayor Election',emoji:'🗳',color:'#f59e0b'},
  { id: 'chats', label: 'Messages', title: 'Messages', emoji: '💬', color: '#bee8bb' },
  { id: 'police', label: 'Police', title: 'Police', emoji: '⛓', color: '#cec7e7' },
  { id: 'wardrobe', label: 'Wardrobe', title: 'Wardrobe', emoji: '👕', color: '#d7c2e4' },
  { id: 'pets', label: 'Pets', title: 'Pets', emoji: '🐾', color: '#f4c9df' },
  { id: 'car', label: 'Car', title: 'Car', emoji: '🚗', color: '#debd91' },
  { id: 'indoregram', label: 'IndoreGram', title: 'IndoreGram', emoji: '◎', color: '#e1306c' },
  { id: 'dating', label: 'DilSe', title: 'DilSe', emoji: '♥', color: '#ff4d6d' },
  { id: 'settings', label: 'Settings', title: 'Settings', emoji: '⚙', color: '#c9cbd0' },
];
const paths: Record<string, string> = {
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-8h6v8"/>',
  work: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V4h8v3M3 12a20 20 0 0 0 18 0M10 12v3h4v-3"/>',
  chat: '<path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-7a8 8 0 0 1-1-4 9 9 0 0 1 18 0Z"/><path d="M7 10h10M7 14h6"/>',
  contacts: '<circle cx="11" cy="8" r="4"/><path d="M3 21v-2a8 8 0 0 1 16 0v2M21 5v12M19 8h4M19 13h4"/>',
  map: '<path d="m3 6 6-2.5L15 6l6-2.5v14L15 20l-6-2.5L3 20Z"/><path d="M9 3.5v14M15 6v14"/><path d="M12 15.5c-2.2-2.6-3.2-4-3.2-5.6a3.2 3.2 0 1 1 6.4 0c0 1.6-1 3-3.2 5.6Z" fill="currentColor" stroke="none"/><circle cx="12" cy="9.8" r="1.3" fill="#fff" stroke="none"/>',
  news: '<path d="M5 3h16v16a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8h3ZM5 3v16a3 3 0 0 0 3 3M9 7h8M9 11h8M9 15h3M15 15h2M9 18h8"/>',
  gang: '<path d="M4 10 7 3h10l3 7M2 11h20M5 11v5a7 7 0 0 0 14 0v-5M8 15h2M14 15h2M10 19h4"/>',
  bank: '<path d="m2 8 10-6 10 6ZM4 10v9M9 10v9M15 10v9M20 10v9M2 22h20M2 19h20"/>',
  settings: '<path d="m9 3-1 3-3 1-2 4 2 2-1 3 3 3 3-1 2 3 4-1 1-3 3-1 1-4-3-2 1-3-3-2-3 1Z"/><circle cx="12" cy="12" r="3"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 5h4M10 19h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M20 4l-2 2M6 18l-2 2"/>',
  moon: '<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>',
  heart: '<path d="M20 5a5 5 0 0 0-8 1 5 5 0 0 0-8-1c-5 5 3 11 8 16 5-5 13-11 8-16Z"/>',
  food: '<path d="M4 2v8a3 3 0 0 0 6 0V2M7 2v20M19 22V2c-5 2-5 11 0 11"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-8Z"/>',
  drop: '<path d="M12 2S4 11 4 15a8 8 0 0 0 16 0c0-4-8-13-8-13ZM8 15a4 4 0 0 0 4 4"/>',
  code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18"/>',
  coffee: '<path d="M3 8h14v9a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 9h2a3 3 0 0 1 0 6h-2M6 2v3M10 1v4M14 2v3"/>',
  shop: '<path d="M3 10v11h18V10M2 10l3-7h14l3 7M2 10a4 4 0 0 0 7 0 4 4 0 0 0 6 0 4 4 0 0 0 7 0M9 21v-7h6v7"/>',
  truck: '<path d="M2 5h13v13H2ZM15 10h4l3 5v3h-7"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',
  tool: '<path d="m14 6 4 4 4-4a7 7 0 0 1-9 9L6 22l-4-4 7-7a7 7 0 0 1 9-9Z"/>',
  shield: '<path d="M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6ZM8 12l3 3 5-6"/>',
  medical: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 7v10M7 12h10"/>',
  fire: '<path d="M13 2c2 8-6 6-3 12 2-1 3-3 3-5 11 7 6 14-1 14S0 15 5 10c0 5 2 5 3 5-3-7 4-8 5-13Z"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  send: '<path d="m22 2-7 20-4-9-9-4ZM11 13 22 2"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  wallet: '<path d="M3 7V5a2 2 0 0 1 2-2h14v5H5a2 2 0 0 1 0-4M3 6v13a2 2 0 0 0 2 2h16V8H5M16 12h5v5h-5Z"/>',
  people: '<circle cx="9" cy="8" r="4"/><path d="M1 22v-2a8 8 0 0 1 16 0v2M17 4a4 4 0 0 1 0 8M20 16a7 7 0 0 1 3 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 3"/>',
  indoregram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor"/>',
  book: '<path d="M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 1-3-3Z"/><path d="M4 18a3 3 0 0 1 3-3h13"/>',
  dating: '<path d="M12 3c.8 2.8-.6 4.4-1.9 6C8.7 10.7 7.5 12.3 7.5 14.4A4.6 4.6 0 0 0 12 19a4.6 4.6 0 0 0 4.5-4.6c0-1.5-.7-2.8-1.5-4-.3 1-.9 1.7-1.7 2.2.4-3.1-.3-6.6-1.3-9.6Z"/>',
};
const ICON_ALIAS:Record<string,string>={chats:"chat",inventory:"tool",house:"home",bills:"wallet",police:"shield",pets:"heart",car:"truck",playstore:"plus",gangapp:"gang",aid:"medical"};
const icon = (name: string, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[ICON_ALIAS[name]||name] || paths.pin}</svg>`;
const avatar = (actor: Actor, large = false) => `<span class="avatar sprite-avatar${large ? ' avatar-lg' : ''}" role="img" aria-label="${esc(actor.name)}"><img data-actor-portrait="${esc(actor.id)}" alt="" hidden></span>`;
const empty = (name: string, title: string, description: string) => `<div class="empty-state">${icon(name)}<h3>${esc(title)}</h3><p>${esc(description)}</p></div>`;
const button = (label: string, action: string, cls = 'btn', attrs = '') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${label}</button>`;

export function mountLobby(connect: (mode: 'create' | 'join' | 'resume', data: Record<string, string>) => Promise<void>): void {
  const root = $('#ui')!;
  root.innerHTML = `<main class="lobby"><div class="lobby-art" aria-hidden="true"><div class="lobby-sun"></div><div class="city city-back"></div><div class="city city-front"></div><div class="lobby-grid"></div></div><div class="lobby-head"><a class="wordmark" href="#">${icon('pin')}<span>indore<span class="wordmark-dot">.</span><small>RAJWADA / SARAFA</small></span></a><span class="build-tag">PRIVATE CO-OP · 1–4 PLAYERS</span></div><section class="lobby-body"><div class="lobby-copy"><div class="eyebrow"><span class="live-dot"></span> INDORE, MADHYA PRADESH</div><h1>INDORE<br><em>AFTER HOURS</em></h1><p>${NPC_POPULATION_COUNT} lives. One mohalla. Your move.</p><div class="lobby-features"><span>${icon('people')} 2–4 friends</span><span>${icon('home')} ${TOWN.buildings.length} open buildings</span><span>${icon('sun')} One shared world</span></div><div class="lobby-note">Work a shift. Get to know the neighbours.<br><b>Or get into trouble after dark.</b></div></div><section class="lobby-card"><span class="mini-eyebrow">SELECT YOUR SAVE</span><h2>Create your resident.</h2><p class="muted">Start a town or join your friends.</p><div class="segmented lobby-tabs"><button type="button" class="active" data-mode="create">New game</button><button type="button" data-mode="join">Join town</button></div><form id="lobby-form"><label>Your name<input name="playerName" maxlength="24" value="Aviral" placeholder="What should we call you?" required autocomplete="nickname"></label><div class="form-columns"><label>Character<select name="gender"><option value="male">Male adult</option><option value="female">Female adult</option></select></label><label>Favourite colour<select name="color"><option value="5146241">Sage green</option><option value="12617325">Terracotta</option><option value="5602705">Indigo blue</option><option value="13281110">Marigold</option><option value="10060172">Soft lavender</option></select></label></div><label id="town-name-label">Town name<input name="townName" maxlength="36" value="Apna Indore" placeholder="Apna Indore"></label><label id="invite-label" hidden>Invite code<input name="code" maxlength="12" placeholder="e.g. IND123" autocapitalize="characters" autocomplete="off"></label><button class="btn btn-primary btn-full" type="submit"><span id="lobby-submit-text">Start a new life</span>${icon('arrow')}</button><p id="lobby-error" class="form-error" role="alert"></p></form><button type="button" class="resume-btn" id="resume-game">${icon('clock')} Continue saved life</button><div class="lobby-card-foot">${icon('shield')} Private save. Share the invite code to play together.</div></section></section><footer class="lobby-footer"><span>WASD TO MOVE · SHIFT TO RUN · E TO INTERACT · P FOR PHONE · I FOR INVENTORY</span><span>Keyboard & mouse / touch · Best in landscape</span></footer></main>`;
  let mode: 'create' | 'join' = 'create';
  root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(el => el.addEventListener('click', () => {
    mode = el.dataset.mode as typeof mode;
    root.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('active', x === el));
    $('#town-name-label', root)!.hidden = mode === 'join'; $('#invite-label', root)!.hidden = mode !== 'join';
    $('#lobby-submit-text', root)!.textContent = mode === 'join' ? 'Join town' : 'Start a new life';
    const code = $<HTMLInputElement>('[name=code]', root)!; code.required = mode === 'join';
    $('#lobby-error', root)!.textContent = '';
  }));
  const run = async (requestedMode: 'create' | 'join' | 'resume', data: Record<string, string>) => {
    const controls = root.querySelectorAll<HTMLButtonElement>('button');
    controls.forEach(b => b.disabled = true);
    $('#lobby-error', root)!.textContent = '';
    $('#lobby-submit-text', root)!.textContent = 'Opening your town…';
    try { await connect(requestedMode, data); }
    catch (error) {
      const errorEl = $('#lobby-error', root); if (errorEl) errorEl.textContent = error instanceof Error ? error.message : 'Could not connect. Please try again.';
      const textEl = $('#lobby-submit-text', root); if (textEl) textEl.textContent = mode === 'join' ? 'Join town' : 'Start a new life';
      controls.forEach(b => b.disabled = false);
    }
  };
  $('#lobby-form', root)!.addEventListener('submit', event => {
    event.preventDefault(); const form = event.currentTarget as HTMLFormElement;
    void run(mode, Object.fromEntries(new FormData(form).entries()) as Record<string, string>);
  });
  $('#resume-game', root)!.addEventListener('click', () => void run('resume', {}));
}

export class GameUI {
  private api: ClientApi;
  private state?: WorldState;
  private playerId = '';
  private activeWaypoint?: Waypoint;
  private phoneOpen = false;
  private bagOpen = false;
  private readChats = new Map<string, number>();
  private bagFilter: 'all'|'food'|'gear'|'clothing' = 'all';
  private app: App = 'home';
  private chatId = '';private giftOpenFor='';
  private selectedNpc = '';
  private conversationId = '';
  private aiRoutes?:AiRoutes;
  private aiEnabled = false;
  private aiStatus = 'disabled';
  private aiReason = '';
  private aiQueued = 0;
  private lastRender = 0;
  private clothingSignature = '';
  private gangSignature = '';
  private gangConsents = new Set<GangId>();
  private voteHudSignature = '';
  private rangdariHudSignature = '';
  private rangdariPromptTarget = '';
  private votePending: { party: VotingParty; electionDay: number } | null = null;
  private votePendingTimer?: ReturnType<typeof setTimeout>;
  private pendingBtn:HTMLButtonElement|null=null;private lastMoney:number|null=null;private lastJob='';private pendingChat = new Map<string, number>(); // id -> sent epoch ms (typing bubble delay)
  private foodCart = new Map<string, number>();
  private foodSubmitting = false;
  private pendingEmails = new Set<string>();
  private connectionStatus = '';
  private chatErrors = new Map<string, string>();
  private drafts = new Map<string, string>();
  private renderedMarkup = new WeakMap<HTMLElement, string>();
  private hudElements = new Map<string, HTMLElement>();
  private nightIcon = false;
  private root: HTMLElement;
  private workProgress: WorkProgressHud;
  private restaurantMenu: RestaurantMenu;
  private shopPanel: ShopPanel;
  private unread = 0;
  private unreadEmails = 0;
  private readEmailPlayerId = '';
  private readEmailIds = new Set<string>();
  private messageIds = new Set<string>();
  private helpOpen = false;
  private firstRunHintTimer?: ReturnType<typeof setTimeout>;
  private touchPointer = -1;
  private noticeTimers=new Set<ReturnType<typeof setTimeout>>();
  private downloads=new DownloadManager({premium:()=>{const day=Math.floor((this.state?.minutes??0)/1440);return ((this.player as any)?.gangApp?.rechargeUntil??0)>day;}});
  private downloadTimer?:ReturnType<typeof setInterval>;
  private storeQuery='';private storeCategory='All';private storeDetailId='';
  private pendingTaxiDestination='';
  private pendingDownloads=new Map<string,number>();
  private readonly events=new AbortController();
  private destroyed=false;
  private readonly snapshotListener=(snapshot:WorldSnapshot)=>{if(!this.destroyed)this.onSnapshot(snapshot);};
  private readonly noticeListener=(text:string)=>this.toast(text);
  private mountedElement:HTMLElement;

  constructor(api: ClientApi) {
    this.api = api; this.root = $('#ui')!;
    this.root.innerHTML = `<div class="game-ui"><header class="game-header"><div class="district-brand">${icon('pin')}<div><span>indore<span class="wordmark-dot">.</span></span><small id="district-name">RAJWADA MOHALLA</small></div></div><div class="time-pill"><span id="time-icon">${icon('sun')}</span><div><strong id="world-time">08:30</strong><span id="world-date">MONDAY · DAY 1</span></div><div class="time-speed-group" id="world-speed" role="group" aria-label="Game speed">${GAME_SPEEDS.map(speed => `<button type="button" class="time-speed${speed === 1 ? ' active' : ''}" data-action="speed" data-speed="${speed}" aria-label="${speed}x speed" aria-pressed="${speed === 1}">${speed}×</button>`).join('')}</div></div><div class="balance-pill"><span>${icon('wallet')}</span><div><strong id="cash">₹0</strong><small id="bank-balance">₹0 in bank</small></div><span class="wanted-stars" id="wanted-stars" aria-label="Wanted level"></span></div></header><div class="town-ribbon"><span class="connection-dot"></span><span id="connection-label">Connecting</span><span class="ribbon-separator">/</span><span id="online-count">1 resident online</span><button type="button" data-action="invite" title="Copy town invite code">${icon('copy')}<span id="invite-code"></span></button></div><aside class="life-card"><div class="life-card-heading"><div id="player-avatar"></div><div><strong id="player-name">Resident</strong><small id="player-role">A fresh start</small></div><button type="button" class="icon-button" data-action="help" title="How to play">?</button></div><div class="need-bars" id="need-bars">${needs.map(n => `<div class="need" data-need="${n.key}" title="${n.label}">${icon(n.icon)}<span class="need-track"><i style="--need-color:${n.color};width:100%"></i></span><small>100</small></div>`).join('')}</div><p class="activity-line"><span class="live-dot"></span><span id="player-activity">Taking it all in</span></p></aside><section id="help-panel" class="help-panel" hidden><button type="button" class="icon-button" data-action="help" aria-label="Close help">${icon('close')}</button><span class="eyebrow">CONTROLS</span><h3>Know your way around.</h3><p>Move with <kbd>WASD</kbd> or <kbd>↑↓←→</kbd>. Hold <kbd>Shift</kbd> to run. On touch, use the joystick.</p><p><kbd>E</kbd> / action enters doors and uses nearby objects. Click a person to talk. <kbd>F</kbd> enters a nearby vehicle.</p><p>Open your phone with <kbd>P</kbd>. Find work, message friends, make plans and follow the news.</p><p>Press <kbd>I</kbd> for Inventory: eat carried food, use supplies and feed a nearby companion. Bars, the pub and nightclub keep their posted evening hours. Other places lock from 22:00–06:00; the Underworld app sells break-in tools.</p><p>On mobile, landscape gives your town more room.</p></section><section id="person-panel" class="person-panel" hidden aria-label="Person interactions"></section><div id="social-approach-banner" class="social-approach-banner" aria-live="polite"></div><div id="world-notices" class="toast-stack" aria-live="polite"></div><div id="touch-controls" class="touch-controls"><div id="touchpad" class="touchpad" aria-label="Movement joystick"><span class="touch-ring"></span><span class="touch-stick"></span></div><div class="touch-actions"><button type="button" class="touch-vehicle" data-action="vehicle" aria-label="Enter or exit vehicle">${icon('truck')}</button><button type="button" class="touch-action" data-action="interact" aria-label="Interact">E</button></div></div><footer class="game-footer"><div class="controls-hint"><span><kbd>WASD</kbd> Move</span><span><kbd>Shift</kbd> Run</span><span><kbd>E</kbd> Interact</span><span><kbd>F</kbd> Vehicle</span><span><kbd>P</kbd> Phone</span><span><kbd>M</kbd> Map</span></div><button type="button" class="inventory-toggle" data-action="inventory" aria-label="Open inventory bag" aria-controls="bag-panel" aria-expanded="false" title="Bag · I"><span aria-hidden="true">🎒</span><span>Bag <kbd>I</kbd></span></button><button type="button" class="town-view-toggle" data-action="town-view" aria-label="Open Indore Maps" aria-pressed="false">${icon('map')}<span>Map</span><kbd>M</kbd></button><button type="button" class="phone-toggle" data-action="phone" aria-label="Open phone" aria-controls="phone-wrap" aria-expanded="false">${icon('phone')}<span>Phone <kbd>P</kbd></span><i id="phone-unread" hidden></i></button></footer><section class="bag-panel" id="bag-panel" hidden role="dialog" aria-modal="false" aria-label="Inventory bag"><header class="bag-panel-header"><strong>🎒 Bag</strong><button type="button" class="icon-button" data-action="inventory" aria-label="Close bag">✕</button></header><main class="bag-panel-content" id="bag-content"></main></section><section class="phone-wrap" id="phone-wrap" hidden aria-label="In-game phone"><div class="phone-shell"><span class="phone-side-btn action" aria-hidden="true"></span><span class="phone-side-btn vol-up" aria-hidden="true"></span><span class="phone-side-btn vol-down" aria-hidden="true"></span><span class="phone-side-btn power" aria-hidden="true"></span><div class="phone-screen"><div class="phone-display"><div id="ios-statusbar"></div><header class="phone-app-header"><button type="button" class="icon-button" data-action="phone-home" aria-label="Back to phone home">${icon('back')}</button><strong id="phone-app-title">Apna phone</strong><button type="button" class="icon-button" data-action="phone" aria-label="Close phone">${icon('close')}</button></header><main id="phone-content" class="phone-content"></main></div></div><button type="button" class="phone-home-indicator" data-action="phone-home" aria-label="Phone home"></button></div></section><div class="placing-banner" id="placing-banner" hidden>${icon('home')}<span>Tap a free spot in your home to place furniture.</span><button type="button" data-action="cancel-furniture">Cancel</button></div></div>`;
    this.mountedElement=$('.game-ui',this.root)!;
    this.prepareHud();
    this.workProgress = new WorkProgressHud(api, this.mountedElement);
    this.restaurantMenu = new RestaurantMenu(api, this.mountedElement);
    this.shopPanel = new ShopPanel(this.mountedElement, (kind) => this.renderShopPanel(kind), open => {
      if (open) { if (this.phoneOpen) this.togglePhone(false); dispatch('game-move', { dx: 0, dy: 0 }); }
    });
    const options={signal:this.events.signal};
    const updateVisualViewport = () => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      const keyboardInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      this.mountedElement.style.setProperty('--visual-viewport-height', `${Math.round(viewport.height)}px`);
      this.mountedElement.style.setProperty('--keyboard-inset', `${Math.round(keyboardInset)}px`);
      this.mountedElement.style.setProperty('--visual-viewport-top', `${Math.round(viewport.offsetTop)}px`);
      this.mountedElement.style.setProperty('--visual-viewport-bottom', `${Math.round(Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height))}px`);
      this.mountedElement.classList.toggle('keyboard-open', keyboardInset > 100);
    };
    updateVisualViewport();
    window.visualViewport?.addEventListener('resize', updateVisualViewport, options);
    window.visualViewport?.addEventListener('scroll', updateVisualViewport, options);
    this.root.addEventListener('click', this.onClick,options);
    this.root.addEventListener('submit', this.onSubmit,options);
    // Mouse wheel / drag scrolls horizontal chip & story rows sideways
    // instead of scrolling the phone page behind them.
    attachHorizontalScroll(this.root, this.events.signal);
    this.root.addEventListener('change',event=>{
      const input=event.target as HTMLInputElement;
      if(input.dataset.activityLabels!==undefined){const mode=parseActivityLabelMode(input.value);writeActivityLabelMode(mode);dispatch('activity-labels',mode);return;}
      const gang=gangDefinition(input.dataset.gangConsent);
      if(!gang)return;
      if(input.checked)this.gangConsents.add(gang.id);else this.gangConsents.delete(gang.id);
      this.renderPhone(true);
    },options);
    this.root.addEventListener('input',event=>{
      const input=event.target as HTMLInputElement,key=input.dataset.audio;
      const form=input.closest<HTMLFormElement>('form[data-form="work-email"]');
      const chatForm=input.closest<HTMLFormElement>('form[data-form="chat"]');
      if(chatForm&&input.name==='text'&&chatForm.dataset.recipient)this.drafts.set(`chat:${chatForm.dataset.recipient}`,input.value);
      if(form&&input.name==='text')this.drafts.set(`work-email:${form.dataset.recipient}`,input.value);
      if(input.closest('form[data-form="play-store-search"]')){this.storeQuery=input.value;this.renderPhone(true);return;}
      if(input.dataset.imapsSearch!==undefined){indoreMapsState.query=input.value;this.renderPhone(true);return;}
      if(input.dataset.input==='gmail-search'){gmailUiState.query=input.value.slice(0,80);this.renderPhone(true);return;}
      if(input.dataset.input==='dialer-search'){dialerUiState.query=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='messages-search'){messagesUiState.query=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='mail-search'){mailUiState.query=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='job-search'){workplaceUiState.jobSearchQuery=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='gig-otp'){gigUiState.otp=input.value.replace(/\D/g,'').slice(0,4);return;}
      if(input.dataset.input==='food-search'){foodUiState.searchQuery=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='taxi-search'){taxiUiState.searchQuery=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='gram-search'){gramUiState.searchQuery=input.value.slice(0,60);this.renderPhone(true);return;}
      if(input.dataset.input==='gram-dm-draft'){const partner=input.closest<HTMLFormElement>('form[data-form="gram-dm"]')?.dataset.recipient;if(partner)gramUiState.dmDrafts[partner]=input.value.slice(0,500);return;}
      if(input.dataset.input==='gram-story-reply-draft'){gramUiState.storyReplyDraft=input.value.slice(0,500);return;}
      if(input.dataset.input==='gram-comment-draft'){const postId=input.closest<HTMLFormElement>('form[data-form="gram-comment"]')?.dataset.postId;if(postId)gramUiState.commentDrafts[postId]=input.value.slice(0,140);return;}
      if(input.dataset.input==='gram-caption-draft'){gramUiState.captionDraft=input.value.slice(0,220);return;}
      if(input.dataset.input==='gram-dm-search'){gramUiState.dmSearchQuery=input.value.slice(0,60);this.renderPhone(true);return;}
      if(!key||!['music','effects','mute'].includes(key))return;
      const settings=soundPreferences();
      if(key==='mute')settings.mute=input.checked;else settings[key as 'music'|'effects']=Number(input.value);
      localStorage.setItem('indore-audio',JSON.stringify(settings));dispatch('audio-settings',settings);
      // Settings slider fill/% follow the drag live, not just on rerender.
      if(key!=='mute'){input.style.setProperty('--fill',`${input.value}%`);const value=input.closest('.ios-slider-line')?.querySelector('.ios-row-value');if(value)value.textContent=`${input.value}%`;}
    },options);
    { let drag: { id:number; x:number; y:number; panX:number; panY:number; moved:boolean; taxi?:boolean } | undefined;
      let suppressMapClickUntil = 0;
      this.root.addEventListener('pointerdown', event => {
        const taxiView = (event.target as HTMLElement).closest<HTMLElement>('[data-taxi-map-viewport]');
        const view = taxiView || (event.target as HTMLElement).closest<HTMLElement>('[data-imaps-viewport]');
        if (!view || (event.target as HTMLElement).closest('button,input,form,.imaps-chips,.imaps-results,.imaps-controls,.taxi-map-controls')) return;
        drag = taxiView
          ? { id: event.pointerId, x: event.clientX, y: event.clientY, panX: taxiUiState.mapPanX, panY: taxiUiState.mapPanY, moved: false, taxi: true }
          : { id: event.pointerId, x: event.clientX, y: event.clientY, panX: indoreMapsState.panX, panY: indoreMapsState.panY, moved: false };
        try { view.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
      }, options);
      this.root.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.id) return;
        const view = $(drag.taxi ? '[data-taxi-map-viewport]' : '[data-imaps-viewport]', this.root); if (!view) return;
        const rect = view.getBoundingClientRect(); if (!rect.width) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (!isMapDrag(dx, dy)) return;
        drag.moved = true;
        if (drag.taxi) panTaxiMapByDrag({ x: drag.panX, y: drag.panY }, dx, dy, rect);
        else panMapByDrag(indoreMapsState, { x: drag.panX, y: drag.panY }, dx, dy, rect);
        this.renderPhone(true);
      }, options);
      const endDrag = (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.id) return;
        if (drag.moved) { suppressMapClickUntil = Date.now() + 350; this.renderPhone(true); }
        drag = undefined;
      };
      this.root.addEventListener('pointerup', endDrag, options);
      this.root.addEventListener('pointercancel', endDrag, options);
      this.root.addEventListener('click', event => {
        if (Date.now() < suppressMapClickUntil && (event.target as HTMLElement).closest('[data-imaps-viewport],[data-taxi-map-viewport]')) {
          event.preventDefault(); event.stopImmediatePropagation();
        }
      }, { ...options, capture: true });
      this.root.addEventListener('wheel', event => {
        const taxiView = (event.target as HTMLElement).closest<HTMLElement>('[data-taxi-map-viewport]');
        const view = taxiView || (event.target as HTMLElement).closest<HTMLElement>('[data-imaps-viewport]');
        if (!view || (event.target as HTMLElement).closest('.imaps-chips,.imaps-results')) return;
        event.preventDefault();
        const rect = view.getBoundingClientRect(); if (!rect.width) return;
        if (taxiView) { zoomTaxiMap(Math.exp(-event.deltaY * 0.0015)); this.renderPhone(true); return; }
        zoomMapAt(indoreMapsState, Math.exp(-event.deltaY * 0.0015),
          { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height });
        this.renderPhone(true);
      }, { ...options, passive: false });
    }
    $('.game-ui', this.root)!.insertAdjacentHTML('beforeend', '<div class="context-hint" id="context-hint" hidden><button type="button" id="context-text" title="Interact"></button><button type="button" data-action="counter-service" id="context-shop" hidden>Open shop counter</button></div>');
    window.addEventListener('game-context', ((e: CustomEvent) => {
      const hint = $('#context-hint')!, detail = e.detail || {};
      const vote = this.currentVotingPrompt();
      if (vote?.nearBooth || (this.player?.zone === 'election_bhavan' && /WorkPlace|Open shops|Shops/i.test(String(detail.text || '')))) {
        hint.hidden = true;
        const svc = $('#context-shop') as HTMLButtonElement | null; if (svc) svc.hidden = true;
        return;
      }
      const contextText=$('#context-text')!; contextText.textContent = detail.text || ''; contextText.onclick=()=>window.dispatchEvent(new Event(String(detail.text||'').startsWith('F')?'game-vehicle':'game-action'));
      hint.hidden = !detail.text || String(detail.text).includes('WASD') || String(detail.text).includes('Connecting');
      const prop = this.player && (this.state?.furniture[this.player.zone] || building(this.player!.zone)?.interior.props)?.find(p => p.id === detail.propId);
      // Route by where the player is standing: bank teller -> banking,
      // real shop counter/shelf -> shops, any other counter -> no button.
      // In-person service must not bounce to the Play Store just because
      // the matching phone app has not been downloaded yet.
      const service = counterServiceApp(this.player?.zone, prop?.kind, SHOP_COUNTER_ZONES);
      const serviceButton = $('#context-shop') as HTMLButtonElement;
      serviceButton.hidden = !service;
      if (service) { serviceButton.dataset.service = service; serviceButton.textContent = service === 'bank' ? 'Open bank counter' : 'Open shop counter'; }
    }) as EventListener,options);
    window.addEventListener('select-npc', ((e: CustomEvent) => { this.selectPerson(typeof e.detail === 'string' ? e.detail : e.detail?.id || ''); }) as EventListener,options);
    window.addEventListener('toggle-phone', () => this.phoneOpen?this.togglePhone(false):(this.app='home',this.togglePhone(true)),options);
    window.addEventListener('open-underworld', () => this.navigate('underworld'),options);
    window.addEventListener('open-gang', () => this.navigate('underworld'),options);
    window.addEventListener('open-tailor', () => this.openShopPanel('tailor'),options);
    window.addEventListener('open-nightlife', () => this.openShopPanel('nightlife'),options);
    window.addEventListener('open-travel', () => this.navigate('travel'),options);
    window.addEventListener('taxi-booked', ((e: CustomEvent) => this.handleTaxiBooked(String(e.detail?.destinationName || 'your destination'))) as EventListener,options);
    window.addEventListener('open-shop',()=>this.openShopPanel('shop'));window.addEventListener('open-bank', () => this.openShopPanel('bank'),options);
    window.addEventListener('showroom-catalogue', () => this.openShopPanel('showroom'),options);
    window.addEventListener('waypoint', ((event: CustomEvent<Waypoint | undefined>) => {
      this.activeWaypoint = this.state && this.player ? resolveWaypoint(event.detail, this.state, this.player) : undefined;
      if (this.phoneOpen && this.app === 'map') this.renderPhone(true);
    }) as EventListener,options);
    window.addEventListener('furniture-placed', () => { $('#placing-banner')!.hidden = true; },options);
    window.addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.code === 'Digit1' || e.code === 'Digit2') {
        // Never steal number keys while typing (phone chat, person panel,
        // any editable field) or while the phone is open.
        const active = document.activeElement as HTMLElement | null;
        if (this.phoneOpen || active?.isContentEditable
          || active?.closest('input,textarea,select,[contenteditable],#phone-wrap,#person-panel')) return;
        const prompt = this.currentVotingPrompt();
        if (!prompt?.canVote) return;
        e.preventDefault();
        this.castVote(e.code === 'Digit1' ? 'bjp' : 'congress');
        return;
      }
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); if (this.phoneOpen) this.togglePhone(false); else { this.app='home'; this.togglePhone(true); } }
      if (e.key.toLowerCase() === 'i') { e.preventDefault(); this.toggleBag(); }
      if (e.key.toLowerCase() === 'r' && !this.phoneOpen && this.rangdariPromptTarget) { e.preventDefault(); this.api.send({ type: 'rangdari', targetId: this.rangdariPromptTarget }); }
      if (e.key === 'Escape') { if (this.shopPanel.isOpen) this.shopPanel.close(); else if (this.bagOpen) this.toggleBag(false); else if (this.phoneOpen) this.togglePhone(false); else this.selectPerson(''); this.cancelFurniture(); }
    },options);
    window.addEventListener('town-view-changed', ((event: CustomEvent) => {
      const active = !!event.detail?.overview, control = $('.town-view-toggle')!;
      if (active) { if (this.phoneOpen) this.togglePhone(false); if (this.bagOpen) this.toggleBag(false); }
      $('.game-ui')!.classList.toggle('town-overview', active);
      control.classList.toggle('active', active); control.setAttribute('aria-pressed', String(active));
      $('span', control)!.textContent = active ? 'Back to street' : 'Map';
      control.setAttribute('aria-label', active ? 'Return to street' : 'Open town map');
    }) as EventListener,options);
    this.setupTouch();
    api.onSnapshot(this.snapshotListener);
    api.onNotice(this.noticeListener);
    const state = api.getState(); if (state) this.onSnapshot({ state, playerId: api.getPlayerId() });

  }

  private prepareHud() {
    const ribbon = $('.town-ribbon', this.mountedElement)!;
    ribbon.innerHTML = `<button type="button" class="ribbon-summary" data-action="toggle-ribbon" aria-expanded="false" aria-controls="ribbon-details" aria-label="Town connection status"><span class="connection-dot" aria-hidden="true"></span><span id="connection-label">Connecting</span><span class="ribbon-separator" aria-hidden="true">·</span><span id="online-count">1/4 online</span><span class="ribbon-chevron" aria-hidden="true">⌄</span></button><div class="ribbon-details" id="ribbon-details" hidden><span>Invite code <strong id="invite-code"></strong></span><button type="button" data-action="invite" title="Copy town invite code" aria-label="Copy town invite code">${icon('copy')}<span>Invite friends</span></button></div>`;
    this.root.addEventListener('click', event => {
      const target = event.target as HTMLElement;
      if (target.closest('.town-ribbon')) return;
      $('#ribbon-details', this.mountedElement)!.hidden = true;
      const summary = $('.ribbon-summary', this.mountedElement)!; summary.setAttribute('aria-expanded', 'false');
    }, { signal: this.events.signal });

    const bar = $('#need-bars', this.mountedElement)!;
    const more = document.createElement('details'); more.id = 'more-needs'; more.className = 'more-needs';
    const summary = document.createElement('summary'); summary.setAttribute('aria-label', 'More needs'); summary.textContent = 'More needs'; more.append(summary);
    for (const key of ['social','hygiene']) { const row = bar.querySelector(`[data-need="${key}"]`); if (row) more.append(row); }
    bar.append(more);

    const playerHud = document.createElement('section');
    playerHud.className = 'player-hud player-hud-connecting'; playerHud.innerHTML='<span class="hud-connecting-label">Connecting...</span>';
    playerHud.setAttribute('aria-label', 'Player map and status');
    const minimapSlot = document.createElement('div');
    minimapSlot.className = 'player-hud-map';
    const lifeCard = $('.life-card', this.mountedElement)!;
    playerHud.append(lifeCard, minimapSlot);
    ribbon.after(playerHud);

    $('.controls-hint', this.mountedElement)!.hidden = true;
    const help = $('#help-panel', this.mountedElement)!;
    help.innerHTML = `<button type="button" class="icon-button" data-action="help" aria-label="Close help">${icon('close')}</button><span class="eyebrow">CONTROLS</span><h3>Know your way around.</h3><p><kbd>WASD</kbd> or <kbd>↑↓←→</kbd> move. On touch, use the movement joystick.</p><p><kbd>Shift</kbd> runs. <kbd>E</kbd> interacts with nearby doors, people and objects; the touch action button does the same.</p><p><kbd>F</kbd> enters or exits a nearby vehicle. <kbd>P</kbd> opens your phone. <kbd>I</kbd> opens your bag. <kbd>M</kbd> opens the full-screen Indore Maps (V also works).</p><p><kbd>Space</kbd> starts a work task beside the right workstation. Click a resident to talk.</p>`;

    const hint = document.createElement('aside'); hint.id = 'first-run-controls'; hint.className = 'first-run-controls'; hint.hidden = true;
    hint.setAttribute('role','status'); hint.innerHTML = `<span><kbd>WASD</kbd> move · <kbd>E</kbd> interact · <kbd>P</kbd> phone</span><button type="button" data-action="close-controls-hint" aria-label="Dismiss controls hint">${icon('close')}</button>`;
    this.mountedElement.append(hint);
    if (!firstRunControlsShown) {
      try {
        if (localStorage.getItem(FIRST_RUN_CONTROLS_KEY) !== 'shown') {
          hint.hidden = false; localStorage.setItem(FIRST_RUN_CONTROLS_KEY, 'shown'); firstRunControlsShown = true;
          this.firstRunHintTimer = setTimeout(() => { hint.hidden = true; }, 8500);
        } else firstRunControlsShown = true;
      } catch { hint.hidden = false; firstRunControlsShown = true; this.firstRunHintTimer = setTimeout(() => { hint.hidden = true; }, 8500); }
    }

    const mapButton = $('.town-view-toggle', this.mountedElement)!;
    mapButton.setAttribute('aria-label','Open town map'); mapButton.title = 'Town map · V'; mapButton.querySelector('span')!.textContent = 'Map'; mapButton.querySelector('kbd')?.remove();
    const phoneButton = $('.phone-toggle', this.mountedElement)!;
    phoneButton.title = 'Phone · P'; phoneButton.querySelector('span')!.textContent = 'Phone'; phoneButton.querySelector('kbd')?.remove();
    const bagButton = $('.inventory-toggle', this.mountedElement)!;
    bagButton.title = 'Inventory · I'; bagButton.querySelector('span:last-child')!.textContent = 'Bag'; bagButton.querySelector('kbd')?.remove();

    const handset = $('#phone-wrap', this.mountedElement)!;
    handset.setAttribute('role','dialog'); handset.setAttribute('aria-modal','false'); handset.setAttribute('aria-label','In-game phone');
    const home = $('.phone-home-indicator', handset)!;
    home.innerHTML = ''; home.setAttribute('aria-label','Phone home');
  }

  destroy():void {
    if(this.firstRunHintTimer)clearTimeout(this.firstRunHintTimer);
    if(this.votePendingTimer)clearTimeout(this.votePendingTimer);
    if(this.destroyed)return;
    this.destroyed=true;
    this.events.abort();
    const api=this.api as SubscribedApi;
    api.offSnapshot?.(this.snapshotListener);api.offNotice?.(this.noticeListener);
    if(this.conversationId)this.api.send({type:'conversation',npcId:this.conversationId,active:false});
    if(this.touchPointer!==-1)dispatch('game-move',{dx:0,dy:0});
    this.touchPointer=-1;this.conversationId='';
    for(const timer of this.noticeTimers)clearTimeout(timer);
    this.noticeTimers.clear();
    if(this.downloadTimer)clearInterval(this.downloadTimer);
    this.downloadTimer=undefined;this.downloads.clear();
    this.workProgress.destroy();this.restaurantMenu.destroy();this.shopPanel.destroy();
    if(this.mountedElement.isConnected)document.body.classList.remove('phone-open','bag-open');
    this.mountedElement.remove();this.hudElements.clear();
    this.state=undefined;this.pendingChat.clear();this.drafts.clear();this.chatErrors.clear();
  }

  private get player(): Actor | undefined { return this.state?.players[this.playerId]; }
  private get actors(): Actor[] { return this.state ? [...Object.values(this.state.npcs), ...Object.values(this.state.players).filter(a => a.id !== this.playerId)] : []; }
  private actor(id: string): Actor | undefined { return this.state?.npcs[id] || this.state?.players[id]; }
  private onSnapshot(snapshot: WorldSnapshot) {
    this.state = snapshot.state; this.playerId = snapshot.playerId;
    this.activeWaypoint = this.player ? resolveWaypoint(this.activeWaypoint, this.state, this.player) : undefined;
    this.updateConversation(!this.phoneOpen);
    if (snapshot.ai) {
      this.aiRoutes=snapshot.ai.routes;
      this.aiEnabled = snapshot.ai.enabled; this.aiQueued = snapshot.ai.queued;
      this.aiStatus = snapshot.ai.status || (snapshot.ai.enabled ? 'unverified' : 'disabled');
      this.aiReason = snapshot.ai.reason || '';
    }
    if (!this.phoneOpen) this.unread += this.state.messages.filter(m => m.to === this.playerId && !this.messageIds.has(m.id)).length;
    this.updateUnreadEmails();
    this.messageIds = new Set(this.state.messages.map(m => m.id));
    this.renderHud();const mt=moneyToast(this.lastMoney,this.player);this.lastMoney=mt.money;if(mt.message)this.toast(mt.message);const jb=(this.player as any)?.job??'';if(this.phoneOpen&&jb!==this.lastJob){this.lastJob=jb;if(document.activeElement?.tagName!=='INPUT')this.renderPhone(true);} 
    const socialBanner=this.root.querySelector('#social-approach-banner');
    if(socialBanner&&this.player){
      const pending=(this.state.invitations||[]).filter(i=>i.toId===this.playerId&&i.status==='pending'&&i.expiresAt>this.state!.minutes);
      const html=pending.length?renderSocialActivity({...this.state,invitations:pending,dates:[]},this.player):'';
      if(socialBanner.innerHTML!==html)socialBanner.innerHTML=html;
    }
    const connection=this.api.getConnection(),connectionChanged=connection!==this.connectionStatus;
    this.connectionStatus=connection;
    if(connectionChanged){if(this.phoneOpen)this.renderPhone(true);if(this.selectedNpc)this.renderPerson();}
    const player = this.player;
    const gangSignature=player&&JSON.stringify([player.gangCareer,player.gangRecruitment,player.gangQuota,player.gangMission,player.zone,Math.round(player.x),Math.round(player.y),this.state.gangs?.factions,this.state.gangs?.clashes?.find(clash=>clash.id===player.gangMission?.clashId)]);
    if(this.phoneOpen&&['underworld','work'].includes(this.app)&&this.gangSignature!==gangSignature)this.renderPhone(true);
    this.gangSignature=gangSignature||'';
    const clothing = player && `${player.cash}|${player.outfitId || ''}|${OUTFITS.map(outfit => player.inventory[clothingKey(outfit.id)] || 0).join(',')}`;
    if (this.phoneOpen && ['tailor', 'wardrobe', 'inventory', 'work'].includes(this.app) && this.clothingSignature !== clothing) this.renderPhone(true);
    if (this.bagOpen && this.clothingSignature !== clothing) this.renderBag(true);
    this.clothingSignature = clothing || '';
    if (this.phoneOpen && this.app === 'chats' && this.chatId) this.renderMessages();
    if (this.selectedNpc) this.renderMessages(this.selectedNpc, '#nearby-message-list');
    if (performance.now() - this.lastRender > 900) {
      this.lastRender = performance.now();
      if (this.phoneOpen) this.renderPhone(true);
      if (this.bagOpen) this.renderBag(true);
      if (this.selectedNpc) this.renderPerson();
    }
  }

  private renderHud() { const ph=document.querySelector(".player-hud"); ph?.classList.remove("player-hud-connecting"); ph?.querySelector(".hud-connecting-label")?.remove();
    const state = this.state, p = this.player; if (!state || !p) return;
    this.workProgress.update(state, p, this.api.getConnection() === 'connected');
    this.restaurantMenu.update(state, p); this.shopPanel.update(state, p);
    const hour = Math.floor(state.minutes % 1440 / 60), night = hour < 6 || hour >= 19;
    this.hudText('#world-time', time(state.minutes));
    if (this.phoneOpen) this.paintStatusBar();
    if (night !== this.nightIcon) { this.hud('#time-icon').innerHTML = icon(night ? 'moon' : 'sun'); this.nightIcon = night; }
    this.hudText('#world-date', `${day(state.minutes).slice(0, 3).toUpperCase()} · DAY ${Math.floor(state.minutes / 1440) + 1}`);
    const speedGroup = this.hud('#world-speed');
    const disabled = state.hostId !== p.id;
    for (const btn of speedGroup.querySelectorAll<HTMLButtonElement>('.time-speed')) {
      const sVal = Number(btn.dataset.speed);
      const active = normalizeGameSpeed(state.speed) === sVal;
      btn.classList.toggle('active', active);
      btn.classList.toggle('paused', state.speed === 0);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.disabled !== disabled) btn.disabled = disabled;
      this.attribute(btn, 'title', disabled ? 'Only the host can change the shared game speed' : `Set game speed to ${sVal}×`);
    }
    this.hudText('#cash', money(p.cash)); this.hudText('#bank-balance', `${money(p.bank)} in bank`);
    const wanted=wantedLevel(p.wanted);
    this.hudText('#wanted-stars', wanted ? `🚨 ${'★'.repeat(wanted)}${'☆'.repeat(5 - wanted)} WANTED${(p.handcuffProgress||0)>0?` · handcuffs ${Math.min(100,Math.round((p.handcuffProgress||0)/2*100))}%`:''}` : '');
    this.attribute(this.hud('#wanted-stars'),'aria-label',wanted?`Wanted level ${wanted} of 5`:'No active warrant');
    this.hudText('#player-name', p.name);
    const portrait = this.hud('#player-avatar');
    let image = portrait.querySelector<HTMLImageElement>('img[data-actor-portrait]');
    if (!image || image.dataset.actorPortrait !== p.id) { portrait.innerHTML = avatar(p); image = portrait.querySelector('img')!; }
    this.attribute(image.parentElement!, 'aria-label', p.name);
    this.renderAvatar(image, p);
    this.hudText('#player-role', p.job || 'Unemployed'); this.hudText('#player-activity', p.activity?.startsWith('emote:') ? ({ wave: 'Waving', dance: 'Dancing', cheer: 'Cheering', sit: 'Sitting' }[p.activity.slice(6)] || 'Hanging out') : p.activity || 'Exploring the mohalla');
    let alcoholHud = this.root.querySelector<HTMLElement>('#alcohol-status');
    if (!alcoholHud) { alcoholHud = document.createElement('p'); alcoholHud.id = 'alcohol-status'; alcoholHud.className = 'alcohol-hud'; this.hud('#player-activity').parentElement!.after(alcoholHud); }
    const level = Math.ceil(alcoholLevel(p, state.minutes)), alcoholText = level || (p.intoxication?.hangoverUntil || 0) > state.minutes || (p.intoxication?.blackoutUntil || 0) > state.minutes ? `${intoxicationLabel(p,state.minutes)}${level ? ` · ${level}/100` : ''} · Taxi app hai` : '';
    alcoholHud.hidden = !alcoholText; if (alcoholHud.textContent !== alcoholText) alcoholHud.textContent = alcoholText;
    let taxiHud = this.root.querySelector<HTMLElement>('#taxi-eta-hud');
    if (!taxiHud) { taxiHud = document.createElement('p'); taxiHud.id = 'taxi-eta-hud'; taxiHud.className = 'taxi-eta-hud'; alcoholHud.after(taxiHud); }
    const ride = state.taxiRides?.find(r => r.passengerId === p.id && activeTaxiRide(r));
    const taxiText = !ride ? '' : ride.stage === 'waiting_pickup'
      ? genderedTemplate(`🚕 Taxi aa gayi — driver OTP pooch raha/rahi hai, Taxi app me sahi wala chuno · ${building(ride.destinationId)?.name || ride.destinationId}`, ride.driverId ? state.npcs[ride.driverId]?.gender : undefined)
      : ride.boardedAt !== undefined
        ? `🚕 Taxi me ho · ${building(ride.destinationId)?.name || ride.destinationId} ja rahe ho`
        : `🚕 Taxi ETA ~${Math.max(1, Math.ceil(ride.etaMinutes ?? Math.max(0, ride.deadline - state.minutes)))} min · ${building(ride.destinationId)?.name || ride.destinationId}`;
    taxiHud.hidden = !taxiText; if (taxiHud.textContent !== taxiText) taxiHud.textContent = taxiText;
    this.renderVehicleHud(state, p);
    this.renderVotingHud(state, p);
    this.renderRangdariHud(state, p);
    const location = p.zone === 'town' ? 'RAJWADA · SARAFA' : building(p.zone)?.name || p.zone;
    this.hudText('#district-name', location);
    const online = Object.values(state.players).filter(x => x.online).length;
    this.hudText('#online-count', `${online}/4 online`);
    this.hudText('#connection-label', this.api.getConnection());
    this.hudText('#invite-code', state.roomId);
    this.attribute($('.ribbon-summary', this.mountedElement)!, 'aria-label', `Town connection status: ${this.api.getConnection()}, ${online} of 4 friends online`);
    const unread = this.hud('#phone-unread');
    if (unread.hidden !== (this.unread === 0)) unread.hidden = this.unread === 0;
    for (const need of needs) {
      const value = Math.max(0, Math.min(100, p.needs[need.key] ?? 85));
      const row = this.hud(`[data-need=${need.key}]`), fill = this.hud(`[data-need=${need.key}] i`);
      const width = `${value}%`; if (fill.style.width !== width) fill.style.width = width;
      this.hudText(`[data-need=${need.key}] small`, String(Math.round(value)));
      row.classList.toggle('need-critical', value < 25);
    }
  }

  /** Petrol + condition bars, only while driving; refuel/repair button at the pump/garage. */
  private renderVehicleHud(state: WorldState, p: Actor) {
    let panel = this.root.querySelector<HTMLElement>('#vehicle-hud');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'vehicle-hud'; panel.className = 'vehicle-hud'; panel.hidden = true;
      panel.setAttribute('aria-label', 'Vehicle petrol and condition');
      panel.innerHTML = `<div class="vehicle-hud-name"><span>Driving</span><strong></strong></div>`
        + `<div class="vehicle-meter vehicle-meter-fuel"><span>PETROL</span><span class="vehicle-meter-track"><i></i></span><small></small></div>`
        + `<div class="vehicle-meter vehicle-meter-condition"><span>CONDITION</span><span class="vehicle-meter-track"><i></i></span><small></small></div>`
        + `<div class="vehicle-repair-progress" hidden><span>🔧 Patel Motors repair</span><span class="vehicle-meter-track"><i></i></span><small></small></div>`
        + `<p class="vehicle-hud-warning" hidden></p>`
        + `<button type="button" class="vehicle-hud-refuel" data-action="vehicle-service" hidden></button>`;
      this.hud('#need-bars').after(panel);
    }
    const hud = vehicleHud(state, p);
    panel.hidden = !hud;
    if (!hud) return;
    const name = panel.querySelector<HTMLElement>('.vehicle-hud-name strong')!;
    if (name.textContent !== hud.vehicle.name) { name.textContent = hud.vehicle.name; name.title = hud.vehicle.name; }
    const meter = (selector: string, value: number, low: boolean) => {
      const row = panel!.querySelector<HTMLElement>(selector)!;
      row.classList.toggle('low', low);
      const fill = row.querySelector<HTMLElement>('i')!;
      const width = `${value}%`; if (fill.style.width !== width) fill.style.width = width;
      const label = row.querySelector<HTMLElement>('small')!;
      const text = `${Math.round(value)}%`; if (label.textContent !== text) label.textContent = text;
    };
    meter('.vehicle-meter-fuel', hud.fuel, hud.lowFuel);
    meter('.vehicle-meter-condition', hud.condition, hud.lowCondition);
    const repairBar = panel.querySelector<HTMLElement>('.vehicle-repair-progress')!;
    repairBar.hidden = !hud.repairJob;
    if (hud.repairJob) {
      const fill = repairBar.querySelector<HTMLElement>('i')!;
      fill.style.width = `${hud.repairProgress}%`;
      const label = repairBar.querySelector<HTMLElement>('small')!;
      const left = hud.repairJob.status === 'repairing'
        ? `${Math.max(0, Math.ceil((hud.repairJob.completesAt ?? state.minutes) - state.minutes))} min`
        : hud.repairJob.status === 'mechanic-coming' ? `mechanic ${state.npcs[hud.repairJob.mechanicId || '']?.gender === 'female' ? 'aa rahi hai' : 'aa raha hai'}` : 'queue me hai';
      label.textContent = `${Math.round(hud.repairProgress)}% · ${left}`;
    }
    const warning = panel.querySelector<HTMLElement>('.vehicle-hud-warning')!;
    const warningText = hud.repairJob ? (hud.prompt || '')
      : hud.lowFuel && hud.lowCondition ? 'Low petrol and condition — pump, then Patel Motors'
      : hud.lowFuel ? 'Low petrol — refuel at Indore Petrol Pump'
      : hud.lowCondition ? 'Low condition — repair at Patel Motors' : '';
    warning.hidden = !warningText;
    if (warning.textContent !== warningText) warning.textContent = warningText;
    const button = panel.querySelector<HTMLButtonElement>('.vehicle-hud-refuel')!;
    const service = hud.promptAction === 'repairCancel' ? 'repairCancel' : hud.canRefuel ? 'refuel' : hud.canRepair ? 'repair' : undefined;
    button.hidden = !service;
    if (service) {
      button.dataset.service = service;
      button.dataset.id = hud.vehicle.id;
      const label = service === 'refuel'
        ? `Refuel · full tank ${money(hud.fullTankCost)}`
        : service === 'repairCancel' ? 'Cancel repair · paisa wapas'
        : `Full Repair · ${money(hud.fullRepairCost)} · mechanic 20 min lega`;
      if (button.textContent !== label) button.textContent = label;
    }
  }

  /** Voting prompt for the player's current spot, or null outside Election Bhavan. */
  private currentVotingPrompt(): VotingPrompt | null {
    const state = this.state, p = this.player;
    if (!state || !p || p.zone !== 'election_bhavan') return null;
    const props = state.furniture[p.zone] || building(p.zone)?.interior.props || [];
    return votingPrompt({
      minutes: state.minutes, election: state.election as any,
      playerId: this.playerId, zone: p.zone, nearBooth: nearVotingBooth(p, props),
    });
  }

  /** Send one vote; pending state blocks repeats until the snapshot confirms. */
  private castVote(party: VotingParty) {
    const electionDay = (this.state?.election as any)?.electionDay;
    if (this.votePending && this.votePending.electionDay === electionDay) return;
    this.votePending = { party, electionDay };
    if (this.votePendingTimer) clearTimeout(this.votePendingTimer);
    this.votePendingTimer = setTimeout(() => {
      this.votePending = null; this.voteHudSignature = '';
      if (this.state && this.player && !this.destroyed) this.renderVotingHud(this.state, this.player);
    }, 5000);
    this.api.send({ type: 'vote', party });
    if (this.state && this.player) this.renderVotingHud(this.state, this.player);
  }

  /**
   * Election Bhavan voting HUD. The panel element persists across snapshots
   * and its contents only change when the prompt signature changes, so
   * buttons are never recreated under the player's finger/cursor.
   */
  private renderVotingHud(state: WorldState, p: Actor) {
    let panel = this.root.querySelector<HTMLElement>('#voting-hud');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'voting-hud'; panel.className = 'voting-hud'; panel.hidden = true;
      panel.setAttribute('role', 'status'); panel.setAttribute('aria-live', 'polite');
      panel.setAttribute('aria-label', 'Election Bhavan voting');
      this.mountedElement.append(panel);
    }
    const prompt = p.zone === 'election_bhavan' ? this.currentVotingPrompt() : null;
    if (!prompt) { panel.hidden = true; this.voteHudSignature = ''; return; }
    const electionDay = (state.election as any)?.electionDay;
    if (this.votePending && (this.votePending.electionDay !== electionDay || prompt.status === 'voted' || prompt.status === 'counting')) {
      this.votePending = null;
      if (this.votePendingTimer) { clearTimeout(this.votePendingTimer); this.votePendingTimer = undefined; }
    }
    const pending = !!this.votePending;
    const signature = [prompt.status, prompt.text, prompt.canVote, pending, this.votePending?.party || ''].join('|');
    panel.hidden = false;
    if (signature === this.voteHudSignature) return;
    this.voteHudSignature = signature;
    const text = pending && prompt.canVote ? 'Recording your vote…' : prompt.text;
    panel.innerHTML = `<span class="voting-hud-eyebrow">ELECTION BHAVAN · MAYOR ELECTION</span>`
      + `<p class="voting-hud-text">${esc(text)}</p>`
      + (prompt.canVote
        ? `<div class="voting-hud-actions">`
          + `<button type="button" class="voting-hud-btn voting-hud-bjp" data-action="vote-party" data-party="bjp" data-vote-source="hud" aria-label="Vote for BJP" ${pending ? 'disabled' : ''}><kbd>1</kbd>Vote BJP</button>`
          + `<button type="button" class="voting-hud-btn voting-hud-congress" data-action="vote-party" data-party="congress" data-vote-source="hud" aria-label="Vote for Congress" ${pending ? 'disabled' : ''}><kbd>2</kbd>Vote Congress</button>`
          + `</div>`
        : '');
  }


  /** Rangdari HUD: demand prompt near a spot/vendor, plus live shake-down choices. */
  private renderRangdariHud(state: WorldState, p: Actor) {
    let panel = this.root.querySelector<HTMLElement>('#rangdari-hud');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'rangdari-hud'; panel.hidden = true;
      panel.setAttribute('role', 'status'); panel.setAttribute('aria-live', 'polite');
      panel.setAttribute('aria-label', 'Rangdari');
      panel.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:40;background:rgba(20,16,28,.92);color:#f8fafc;border:1px solid rgba(248,113,113,.55);border-radius:14px;padding:10px 14px;max-width:min(92vw,520px);text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.45)';
      this.mountedElement.append(panel);
    }
    const live = state.incidents.find(i => i.crimeKind === 'rangdari' && i.status === 'rangdari-live'
      && p.zone === i.zone && Math.hypot(p.x - i.x, p.y - i.y) <= 7);
    const near = live ? undefined : nearestRangdariTarget(state, p);
    this.rangdariPromptTarget = near && near.protectedUntil <= state.minutes ? near.targetId : '';
    if (!live && !near) { panel.hidden = true; this.rangdariHudSignature = ''; return; }
    const btn = 'style="min-height:40px;margin:4px;border-radius:10px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fff;padding:8px 12px;cursor:pointer"';
    const signature = live ? `live|${live.id}|${live.rangdariAmount}` : `near|${near!.targetId}|${near!.amount}|${near!.protectedUntil > state.minutes}`;
    panel.hidden = false;
    if (signature === this.rangdariHudSignature) return;
    this.rangdariHudSignature = signature;
    if (live) {
      const name = ((state as any).ownGang?.rangdari?.targets ?? (state as any).rangdari?.targets)?.find((t: any) => t.id === live.rangdariTargetId)?.name || RANGDARI_TARGETS.find(t => t.id === live.rangdariTargetId)?.name || live.rangdariTargetId;
      panel.innerHTML = `<strong style="color:#fca5a5">Rangdari shake-down:</strong> ${esc(String(live.rangdariGang || 'gang'))} demanding ₹${live.rangdariAmount ?? ''} at ${esc(String(name))}`
        + `<div><button type="button" data-action="rangdari-respond" data-incident-id="${esc(live.id)}" data-rangdari-action="defend" ${btn}>Defend victim</button>`
        + `<button type="button" data-action="rangdari-respond" data-incident-id="${esc(live.id)}" data-rangdari-action="join" ${btn}>Join / tax</button>`
        + `<button type="button" data-action="rangdari-respond" data-incident-id="${esc(live.id)}" data-rangdari-action="tip" ${btn}>Tip police</button></div>`;
    } else if (near!.protectedUntil > state.minutes) {
      panel.innerHTML = `<strong>${esc(near!.name)}</strong> already paid hafta — protected for ${Math.max(1, Math.ceil((near!.protectedUntil - state.minutes) / 60))}h. No second demand.`;
    } else {
      panel.innerHTML = `<strong style="color:#fca5a5">Rangdari:</strong> ${esc(near!.name)} · hafta ₹${near!.amount}`
        + `<div><button type="button" data-action="rangdari-demand" data-target-id="${esc(near!.targetId)}" ${btn}><kbd>R</kbd> Demand Rangdari</button></div>`;
    }
  }

  private hud(selector: string): HTMLElement {
    let node = this.hudElements.get(selector);
    if (!node) { node = $(selector, this.root)!; this.hudElements.set(selector, node); }
    return node;
  }
  private hudText(selector: string, text: string) {
    const node = this.hud(selector); if (node.textContent !== text) node.textContent = text;
  }
  private attribute(node: Element, name: string, value: string) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  private togglePhone(open = !this.phoneOpen) {
    if (open && this.bagOpen) this.toggleBag(false);
    this.phoneOpen = open; $('#phone-wrap')!.hidden = !open;
    $('.phone-toggle', this.mountedElement)?.setAttribute('aria-expanded', String(open));
    this.updateConversation(!open);
    document.body.classList.toggle('phone-open', open);
    if (open) { this.unread = 0; $('#phone-unread')!.hidden = true; this.renderPhone(); dispatch('game-move', { dx: 0, dy: 0 }); }
  }
  private toggleBag(open = !this.bagOpen) {
    if (open && this.phoneOpen) this.togglePhone(false);
    this.bagOpen = open;
    const panel = $('#bag-panel', this.mountedElement); if (panel) panel.hidden = !open;
    $('.inventory-toggle', this.mountedElement)?.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('bag-open', open);
    if (open) { this.renderBag(); dispatch('game-move', { dx: 0, dy: 0 }); }
  }
  private renderBag(preserveScroll = false) {
    if (!this.bagOpen || !this.state || !this.player) return;
    const content = $('#bag-content', this.mountedElement); if (!content) return;
    const priorScroll = content.scrollTop;
    const markup = this.renderInventory();
    if (content.innerHTML !== markup) content.innerHTML = markup;
    if (preserveScroll) content.scrollTop = priorScroll;
    this.renderAvatars();
  }
  private openShopPanel(kind: ShopPanelKind) {
    if (this.bagOpen) this.toggleBag(false);
    if (this.phoneOpen) this.togglePhone(false);
    this.shopPanel.open(kind, this.player?.zone);
  }
  private renderShopPanel(kind: ShopPanelKind): string {
    if (!this.state || !this.player) return '';
    const connected = this.api.getConnection() === 'connected';
    switch (kind) {
      case 'showroom': return renderShowroomCatalogue(this.state, this.player, true);
      case 'tailor': return renderTailorCatalogue(this.state, this.player, connected);
      case 'nightlife': return renderNightlife(this.state, this.player, connected);
      case 'bank': return this.renderBank();
      case 'aid': return aidAppHtml(this.state, this.player);
      default: return this.renderShops(false, true);
    }
  }
  private lockedDoor() {
    const p = this.player, s = this.state;
    return p && s && p.zone === 'town' ? TOWN.buildings.filter(b => Math.hypot(b.door.x-p.x,b.door.y-p.y) <= 2.5 && nightLockState(s,b.id,p).locked)
      .sort((a,b) => Math.hypot(a.door.x-p.x,a.door.y-p.y)-Math.hypot(b.door.x-p.x,b.door.y-p.y))[0] : undefined;
  }
  private selectPerson(id: string) {
    this.selectedNpc = id; dispatch('selected-resident', id); this.updateConversation(!this.phoneOpen); this.renderPerson();
  }
  private updateConversation(active: boolean) {
    const npc = this.state?.npcs[this.selectedNpc], player = this.player;
    const id = active && npc && player && npc.zone === player.zone && Math.hypot(npc.x - player.x, npc.y - player.y) <= 5 ? npc.id : '';
    if (id === this.conversationId) return;
    if (this.conversationId) this.api.send({ type: 'conversation', npcId: this.conversationId, active: false });
    this.conversationId = id;
    if (id) this.api.send({ type: 'conversation', npcId: id, active: true });
  }
  /** Taxi booked from a map/phone place card: confirmation toast, then
   * the phone Taxi app opens automatically. Without the app, Play Store
   * opens on the Taxi listing and the booking stays pending until the
   * install finishes, then the Taxi app opens on the live ride. */
  private handleTaxiBooked(destinationName: string) {
    this.pendingTaxiDestination = destinationName;
    this.toast(`🚕 Taxi booked to ${destinationName} — pickup bay par jao, ETA Taxi app me dikhega.`);
    if (this.appInstalled('travel')) { this.pendingTaxiDestination = ''; this.navigate('travel'); }
    else {
      this.toast('Taxi app download karo Play Store se — booking pending hai, install hote hi Taxi app khul jayega.');
      this.storeQuery = 'Taxi'; this.storeDetailId = 'travel';
      this.navigate('playstore');
    }
  }
  private navigate(app: App, chatId = '', inPerson = false) {
    if ((app as string) === 'nightlife' || (app as string) === 'shops') app = 'home'; // removed apps: legacy shortcuts land home
    // Standing at the teller/ATM/shop counter is in-person service, not
    // opening a phone app, so it never redirects to the Play Store.
    if(!inPerson&&!this.appInstalled(app)){this.toast('Download this app from Play Store first.');app='playstore';}
    if (this.bagOpen) this.toggleBag(false);
    this.app = app; if (chatId) this.chatId = chatId;
    const content = $('#phone-content'); if (content) content.scrollTop = 0;
    if (!this.phoneOpen) this.togglePhone(true); else this.renderPhone();
  }
  private statusBarHtml = '';
  private paintStatusBar() {
    const bar = $('#ios-statusbar', this.root);
    if (!bar || !this.state || !this.player) return;
    const html = iosStatusBarHtml(this.state, this.player);
    if (html === this.statusBarHtml) return;
    // Compare against the last markup we painted, never bar.innerHTML:
    // browser serialisation (SVG path tags etc.) never equals our string,
    // so the old check rebuilt the bar on every snapshot and replayed the
    // Dynamic Island expand animation — the visible flicker/refresh.
    // When only the clock/ETA text changed, update text nodes in place so
    // the island node (and its animation) is never recreated. The ETA also
    // lives in the island button's aria-label — statusBarShape strips that
    // too, otherwise every ETA minute rebuilt the whole black bar.
    const clockEl = bar.querySelector('.ios-clock');
    const labelEl = bar.querySelector('.island-label');
    const islandEl = bar.querySelector('.dynamic-island');
    const { clock: nextClock, label: nextLabel } = statusBarText(html);
    const sameShape = !!clockEl && !!nextClock && !!this.statusBarHtml
      && statusBarShape(html) === statusBarShape(this.statusBarHtml);
    if (sameShape) {
      if (clockEl.textContent !== nextClock) clockEl.textContent = nextClock;
      if (labelEl && nextLabel && labelEl.textContent !== nextLabel) labelEl.textContent = nextLabel;
      if (islandEl && nextLabel && islandEl.getAttribute('aria-label') !== nextLabel) islandEl.setAttribute('aria-label', nextLabel);
    } else bar.innerHTML = html;
    this.statusBarHtml = html;
  }
  private markEmailRead(id: string) {
    if (this.readEmailPlayerId !== this.playerId) this.updateUnreadEmails();
    if (!this.readEmailIds.has(id)) {
      this.readEmailIds.add(id);
      this.readEmailIds = new Set([...this.readEmailIds].slice(-500));
      try { localStorage.setItem(`indore-read-email:${encodeURIComponent(this.playerId)}`, JSON.stringify([...this.readEmailIds])); } catch { /* storage optional */ }
    }
    this.updateUnreadEmails();
  }
  private renderPhone(preserveScroll = false) {
    if (!this.state || !this.player) return;
    if ((this.app as string) === 'nightlife' || (this.app as string) === 'shops') this.app = 'home';
    const content = $('#phone-content')!, priorScroll = content.scrollTop;
    const title = this.app === 'home' ? '' : this.app === 'tailor' ? 'Rang Tailors' : apps.find(a => a.id === this.app)?.title || 'Phone';
    this.paintStatusBar();
    this.hudText('#phone-app-title', title);
    this.attribute($('#phone-wrap')!, 'data-app', this.app);
    const back = $<HTMLButtonElement>('.phone-app-header [data-action="phone-home"]')!;
    if (back.hidden !== (this.app === 'home')) back.hidden = this.app === 'home';
    const className = `phone-content app-${this.app}`; if (content.className !== className) content.className = className;
    const renders: Record<App, () => string> = {
      mail: () => this.renderMail(), home: () => this.renderPhoneHome(), work: () => this.renderWork(), contacts: () => this.renderContacts(), chats: () => this.renderChats(),
      underworld:()=>this.renderUnderworld(),playstore:()=>playStoreHtml(this.player,this.state,button,this.renderPlayStoreCatalogue()),gangapp:()=>gangAppHtml(this.player,this.state,button),aid:()=>aidAppHtml(this.state,this.player),election:()=>electionAppHtml(this.state,this.player), news: () => this.renderNews(), map: () => this.renderMap(), house: () => this.renderHouse(), bank: () => this.renderBank(), bills: () => this.renderBills(), settings: () => this.renderSettings(),
      inventory: () => this.renderInventory(),
      travel: () => this.renderTravel(), food: () => this.renderFood(), police: () => this.renderPolice(),
      wardrobe: () => this.renderWardrobe(), pets: () => this.renderPets(), car: () => this.renderCar(),
      tailor: () => renderTailorCatalogue(this.state!, this.player!, this.api.getConnection() === 'connected'),
      indoregram: () => indoreGramHtml(this.state!, this.player!),
      dating: () => datingHtml(this.state!, this.player!),
    };
    const markup = renders[this.app]();
    // ETA/rider ticks change only the tracking card: patch that node alone
    // so expanded sections, scroll and focus in the rest of Food survive.
    const replaced = !(this.app === 'food' && this.patchFoodTracking(content, markup))
      && this.replaceChatContent(content, markup);
    if (this.app === 'chats' && this.chatId) this.renderMessages();
    if (replaced && preserveScroll) content.scrollTop = priorScroll;
    else if (replaced) content.scrollTop = 0;
    this.renderAvatars();
  }

  /** Patch only the live tracking card when nothing else in Food changed. */
  private patchFoodTracking(content: HTMLElement, markup: string): boolean {
    const previous = this.renderedMarkup.get(content);
    if (!previous || !content.querySelector('.food-app')) return false;
    if (previous === markup) return true;
    if (foodMarkupWithoutTracking(previous) !== foodMarkupWithoutTracking(markup)) return false;
    const nextTrack = foodTrackingMarkup(markup);
    const oldTrack = content.querySelector('.food-track');
    if (oldTrack && nextTrack) oldTrack.outerHTML = nextTrack;
    else if (oldTrack) oldTrack.remove();
    else if (nextTrack) content.querySelector('.food-sub')?.insertAdjacentHTML('afterend', nextTrack);
    this.renderedMarkup.set(content, markup);
    return true;
  }

  private renderAvatars() {
    if (this.state) hydrateGramPhotos(this.root, this.state);
    for (const image of this.root.querySelectorAll<HTMLImageElement>('img[data-actor-portrait]')) {
      const actor = this.actor(image.dataset.actorPortrait!); if (!actor) continue;
      this.renderAvatar(image, actor);
    }
  }

  private renderAvatar(image: HTMLImageElement, actor: Actor) {
    const appearance = actorAppearance(actor);
    if (image.dataset.appearance === appearance) return;
    image.dataset.appearance = appearance;
    void actorPortrait(actor).then(src => {
      if (image.isConnected && image.dataset.appearance === appearance) { if (image.src !== src) image.src = src; image.hidden = false; }
    }).catch(() => { if (image.dataset.appearance === appearance) delete image.dataset.appearance; });
  }

  private replaceChatContent(container: HTMLElement, markup: string): boolean {
    // Portraits, transcripts and user-controlled fields can change the live DOM
    // independently. Compare the desired shell instead of serialising that DOM.
    if (this.renderedMarkup.get(container) === markup) return false;
    type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const formKey = (form: HTMLFormElement) => `${form.dataset.form}:${form.dataset.recipient || form.querySelector<HTMLInputElement>('[name=emailId]')?.value || ''}`;
    const controls = (form: HTMLFormElement) => Array.from(form.querySelectorAll<Control>('input[name],textarea[name],select[name]'));
    const fieldKey = (field: Control, index: number) => `${field.name}:${field.tagName}:${index}`;
    const focused = document.activeElement as Control | null;
    const form = focused?.closest<HTMLFormElement>('form[data-form]');
    const focusKey = form && container.contains(focused) ? formKey(form) : '';
    const focusField = form && focused ? controls(form).indexOf(focused) : -1;
    const selectable = focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement && ['text','search','url','tel','password'].includes(focused.type);
    const selection = focusKey && selectable ? [focused.selectionStart, focused.selectionEnd] : [];
    const selectionDirection = selectable ? focused.selectionDirection : null;
    const formValues = new Map<string, { value: string; checked?: boolean }>();
    for (const oldForm of container.querySelectorAll<HTMLFormElement>('form[data-form]')) {
      controls(oldForm).forEach((field, index) => formValues.set(`${formKey(oldForm)}:${fieldKey(field, index)}`, {
        value: field.value, ...(field instanceof HTMLInputElement && ['checkbox','radio'].includes(field.type) ? { checked: field.checked } : {}),
      }));
    }
    const list = container.querySelector<HTMLElement>('.message-list');
    const scroll = list && { top: list.scrollTop, bottom: list.scrollHeight - list.scrollTop - list.clientHeight < 80 };
    for (const oldForm of container.querySelectorAll<HTMLFormElement>('form[data-recipient]')) {
      const input = oldForm.querySelector<HTMLInputElement|HTMLTextAreaElement>('input[name=text],textarea[name=text]');
      if (input) this.drafts.set(`${oldForm.dataset.form}:${oldForm.dataset.recipient}`, input.value);
    }
    const meetingOpen = container.querySelector<HTMLElement>('#meeting-form')?.hidden === false;
    const previousEmailIds = new Set(Array.from(container.querySelectorAll<HTMLDetailsElement>('details.work-email')).map(node => node.dataset.emailId));
    const openEmails = new Set(Array.from(container.querySelectorAll<HTMLDetailsElement>('details.work-email[open]')).map(node => node.dataset.emailId));
    const gangRulesOpen = !!container.querySelector('details.gang-rules[open]');
    const openRosters = new Set(Array.from(container.querySelectorAll<HTMLDetailsElement>('details.resident-roster[open]')).map(node => node.dataset.residentId));
    // Any expanded <details> section (e.g. Food's Live Kitchen Pulse) keeps
    // its open/closed state across re-renders; new sections keep their
    // markup default. Keyed by id/data id, else class + summary text.
    const detailsKey = (node: HTMLDetailsElement) => node.id
      || node.dataset.emailId || node.dataset.residentId
      || `${node.className}|${node.querySelector('summary')?.textContent?.trim() || ''}`;
    const previousDetails = new Map(Array.from(container.querySelectorAll<HTMLDetailsElement>('details')).map(node => [detailsKey(node), node.open]));
    // Keep horizontal chip/story rows where the player scrolled them;
    // innerHTML replacement would otherwise snap them back to the start.
    const horizontalScroll = captureHorizontalScroll(container);
    container.innerHTML = markup;
    restoreHorizontalScroll(container, horizontalScroll);
    this.renderedMarkup.set(container, markup);
    const nextEmails = Array.from(container.querySelectorAll<HTMLDetailsElement>('details.work-email'));
    for (const email of nextEmails) {
      const wasOpen = openEmails.has(email.dataset.emailId);
      const isNew = !previousEmailIds.has(email.dataset.emailId);
      if (previousEmailIds.size) email.open = wasOpen || isNew && email === nextEmails[0];
    }
    for (const node of container.querySelectorAll<HTMLDetailsElement>('details')) {
      const wasOpen = previousDetails.get(detailsKey(node));
      if (wasOpen !== undefined) node.open = wasOpen;
    }
    if (gangRulesOpen) container.querySelector('details.gang-rules')?.setAttribute('open', '');
    for (const roster of container.querySelectorAll<HTMLDetailsElement>('details.resident-roster')) if (openRosters.has(roster.dataset.residentId)) roster.open = true;
    const nextMeeting = container.querySelector<HTMLElement>('#meeting-form');
    if (meetingOpen && nextMeeting) nextMeeting.hidden = false;
    for (const nextForm of container.querySelectorAll<HTMLFormElement>('form[data-form]')) {
      const key = formKey(nextForm);
      controls(nextForm).forEach((field, index) => {
        const saved = formValues.get(`${key}:${fieldKey(field, index)}`);
        if (saved) {
          field.value = saved.value;
          if (field instanceof HTMLInputElement && saved.checked !== undefined) field.checked = saved.checked;
        } else if (nextForm.dataset.recipient && field.name === 'text') field.value = this.drafts.get(key) || '';
        if (key === focusKey && index === focusField && !field.disabled) {
          field.focus({ preventScroll: true });
          if (selection.length && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) field.setSelectionRange(selection[0] ?? null, selection[1] ?? null, selectionDirection || undefined);
        }
      });
    }
    const nextList = container.querySelector<HTMLElement>('.message-list');
    if (scroll && nextList && !scroll.bottom) nextList.dataset.scrollTop = String(scroll.top);
    return true;
  }

  private conversationMode(channel:'nearby'|'phone'='phone'): string {
    const route=this.aiRoutes?.[channel];
    const provider=route?.provider==='google'?'Gemini':route?.provider==='cloudflare'?'Cloudflare':route?.provider==='zai'?'Z.AI':route?.provider==='kilo'?'Kilo Auto':'AI';
    if(route){
      if(!route.enabled||route.status==='disabled')return `Local dialogue · AI keys are not configured on the server for ${channel==='nearby'?'in-person':'phone'} chat.`;
      if(route.status==='fallback')return `Local dialogue · ${route.reason||`${provider} is temporarily unavailable.`}`;
      if(route.status==='connected')return `${provider} conversation · ${route.model}`;
      return channel==='nearby'?'In-person AI configured · Gemini 3.5 Flash Lite first, then Gemini 3.1 Flash Lite, then Z AI.':'Phone AI configured · Cloudflare Llama 3.3 70B first, then Llama 3.1 8B, Gemini 3.5 / 3.1 Flash Lite, then Z AI.';
    }
    return `${provider} ${channel==='nearby'?'in-person':'phone'} dialogue · AI replies are marked individually. Authored dialogue is used when this route is unavailable.`;
  }

  private downloadProgressHtml(app:{id:string;name:string;color:string}): string {
    const d=this.downloads.state(app.id);
    const pct=d?Math.round(downloadPercent(d)):0;
    const mb=d?`${d.downloadedMb.toFixed(1)} / ${d.totalMb.toFixed(1)} MB (${pct}%)`:'';
    const speed=d?(d.phase==='installing'?'Installing...':`${d.currentSpeedMbPs.toFixed(1)} MB/s`):'';
    const label=d?.phase==='installing'?'Installing':'Downloading';
    return `<div class="app-download" data-download="${app.id}" role="progressbar" aria-label="Downloading ${esc(app.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="app-download-icon" style="--app-color:${app.color}" aria-hidden="true">${appIconHtml(app as any)}</span><span class="app-download-main"><span class="app-download-label" data-download-label>${label}<span class="app-download-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span><span class="app-download-track"><i data-download-fill style="width:${pct}%"></i></span><span class="app-download-meta"><span data-download-mb>${mb}</span><span data-download-speed>${speed}</span></span></span><strong data-download-pct>${pct}%</strong><button type="button" class="app-download-cancel" data-action="cancel-download" data-app="${app.id}" aria-label="Cancel ${esc(app.name)} download">Cancel</button></div>`;
  }
  private renderPlayStoreCatalogue(): string {
    const installed=installedPhoneApps(this.playerId,localStorage,this.serverPhoneApps());
    const day=Math.floor((this.state?.minutes??0)/1440),active=((this.player as any)?.gangApp?.rechargeUntil??0)>day;
    const storage=playerPhoneStorage(this.playerId,this.gangInstalledIds(),localStorage,this.serverPhoneApps());
    return playStoreCatalogueHtml({
      state:this.state!,installed,downloading:new Set(this.downloads.ids()),
      rechargeActive:active,query:this.storeQuery,category:this.storeCategory,detailId:this.storeDetailId,
      storageFreeMb:storage.freeMB-this.downloads.reservedMb(),storageTotalMb:storage.totalMB,
      downloadProgressHtml:app=>this.downloadProgressHtml(app),
    });
  }
  /** Targeted DOM update for every in-flight download (no phone re-render). */
  private paintDownloads() {
    for(const id of this.downloads.ids()){
      const d=this.downloads.state(id)!;const pct=Math.round(downloadPercent(d));
      for(const node of this.root.querySelectorAll<HTMLElement>(`[data-download="${id}"]`)){
        node.setAttribute('aria-valuenow',String(pct));
        const fill=node.querySelector<HTMLElement>('[data-download-fill]');if(fill)fill.style.width=`${pct}%`;
        const set=(sel:string,text:string)=>{const el=node.querySelector<HTMLElement>(sel);if(el&&el.textContent!==text)el.textContent=text;};
        set('[data-download-pct]',`${pct}%`);
        set('[data-download-mb]',`${d.downloadedMb.toFixed(1)} / ${d.totalMb.toFixed(1)} MB (${pct}%)`);
        set('[data-download-speed]',d.phase==='installing'?'Installing...':`${d.currentSpeedMbPs.toFixed(1)} MB/s`);
        const label=node.querySelector<HTMLElement>('[data-download-label]');
        const labelText=d.phase==='installing'?'Installing...':'Downloading...';
        if(label&&label.dataset.phase!==d.phase){label.dataset.phase=d.phase;label.textContent=labelText;}
      }
    }
  }
  private ensureDownloadTimer() {
    if(this.downloadTimer)return;
    this.downloadTimer=setInterval(()=>{
      // Server is authoritative: progress starts only after it confirms the
      // download (active recharge), and stops if recharge expires mid-way.
      const rechargeOk=hasActiveRecharge((this.player as any)?.gangApp?.rechargeUntil,this.state?.minutes??0);
      for(const [id,since] of [...this.pendingDownloads]){
        if(!rechargeOk||Date.now()-since>6000){this.pendingDownloads.delete(id);this.toast('Mobile recharge required — download start nahi hua. Pehle recharge karo.');if(this.phoneOpen&&this.app==='playstore')this.renderPhone(true);}
        else if(((this.player as any)?.phoneApps??[]).includes(id)){this.pendingDownloads.delete(id);this.downloads.start(id);if(this.phoneOpen&&this.app==='playstore')this.renderPhone(true);this.paintDownloads();}
      }
      if(!rechargeOk)for(const id of this.downloads.ids()){this.downloads.cancel(id);this.toast('Recharge khatm — download ruk gaya. Recharge karke phir try karo.');if(this.phoneOpen&&this.app==='playstore')this.renderPhone(true);}
      const completed=this.downloads.tick(100);
      this.paintDownloads();
      for(const id of completed){
        installPhoneApp(this.playerId,id,localStorage,this.gangInstalledIds());
        const label=apps.find(a=>a.id===id)?.label||playStoreApp(id)?.name||id;
        this.toast(`${label} installed`);
        if (id === 'travel' && this.pendingTaxiDestination) {
          const destination = this.pendingTaxiDestination; this.pendingTaxiDestination = '';
          this.toast(`🚕 Taxi app ready — ${destination} ki booking khul rahi hai.`);
          this.navigate('travel');
        }
      }
      if(completed.length&&this.phoneOpen&&this.app==='playstore')this.renderPhone(true);
      if(!this.downloads.size&&!this.pendingDownloads.size&&this.downloadTimer){clearInterval(this.downloadTimer);this.downloadTimer=undefined;}
    },100);
  }
  /** Realistic Play Store download: size-proportional, shared bandwidth. */
  private startAppDownload(id: string) {
    if (!(DOWNLOADABLE_PHONE_APPS as readonly string[]).includes(id) || this.downloads.has(id) || this.appInstalled(id)) return;
    const label = apps.find(a => a.id === id)?.label || playStoreApp(id)?.name || id;
    if (appNeedsRecharge(id) && !hasActiveRecharge((this.player as any)?.gangApp?.rechargeUntil, this.state?.minutes ?? 0)) { this.toast(`Mobile recharge chahiye ${label} download karne ke liye. Recharge ₹149 wala button dabao.`); return; }
    const needMb=getAppSizeMb(id);
    const freeMb=playerPhoneStorage(this.playerId,this.gangInstalledIds(),localStorage,this.serverPhoneApps()).freeMB-this.downloads.reservedMb();
    if (freeMb<needMb) { this.toast(`Not enough phone storage (need ${needMb} MB)`); return; }
    if(this.pendingDownloads.has(id))return;
    this.pendingDownloads.set(id,Date.now());
    this.api.send({type:'phoneAppDownload',app:id});
    this.ensureDownloadTimer();
    if (this.phoneOpen && this.app === 'playstore') this.renderPhone(true);
    this.paintDownloads();
  }
  private cancelAppDownload(id: string) {
    if(!this.downloads.cancel(id))return;
    if(!this.downloads.size&&this.downloadTimer){clearInterval(this.downloadTimer);this.downloadTimer=undefined;}
    const label=apps.find(a=>a.id===id)?.label||playStoreApp(id)?.name||id;
    this.toast(`${label} download cancelled`);
    if(this.phoneOpen&&this.app==='playstore')this.renderPhone(true);
  }
  private appBadge(id: string): number {
    const s = this.state!, p = this.player!;
    switch (id) {
      case 'chats': return this.unread;
      case 'mail': return this.unreadEmails;
      case 'dating': return datingUnread(s, this.playerId);
      case 'bills': return playerBills(s, p).filter(b => b.status === 'unpaid').length;
      case 'food': return (s.foodOrders || []).filter(o => o.playerId === p.id && ['queued', 'preparing', 'delivering'].includes(o.status)).length;
      case 'indoregram': return (s.indoreGram?.activityLog || []).filter((a: any) => a.targetId === p.id && !a.seen).length;
      default: return 0;
    }
  }
  private appTile(a: typeof apps[number]): string {
    const badge = this.appBadge(a.id);
    return `<button type="button" class="app-tile" data-action="app" data-app="${a.id}" aria-label="${a.title}${badge ? `, ${badge} unread` : ''}">${appIconSvg(a.id)}<small>${a.label}</small>${badge ? `<i class="app-badge"${a.id === 'mail' ? ' data-email-unread' : ''}>${badge > 99 ? '99+' : badge}</i>` : ''}</button>`;
  }
  private renderPhoneHome(): string {
    const p = this.player!, s = this.state!;
    const meetings = s.appointments.filter(a => a.playerId === p.id && ['scheduled', 'arrived'].includes(a.status));
    const next = meetings.sort((a, b) => a.at - b.at)[0];
    const autoNpc = Object.values(s.npcs).find(n => n.autonomy?.requestedBy === p.id);
    const installed = apps.filter(a => a.id === 'gangapp' ? Boolean((p as any)?.gangApp?.installed?.length) : this.appInstalled(a.id));
    const dock = DOCK_APPS.map(id => installed.find(a => a.id === id)).filter(Boolean) as typeof apps;
    const grid = installed.filter(a => !dock.some(d => d.id === a.id));
    return `${homeWidgetsHtml(s, p)}<div class="app-grid">${grid.map(a => this.appTile(a)).join('')}</div>${autoNpc?.autonomy ? `<div class="next-meeting">${icon('pin')}<span><small>${autoNpc.autonomy.phase === 'travel' ? 'AA RAHA/RAHI HAI' : 'INTEZAAR KAR RAHA/RAHI HAI'}</small><strong>${esc(autoNpc.name)}</strong><small>${esc(autoNpc.autonomy.placeName || '')} · ${esc(autoNpc.activity)}</small></span></div>` : ''}${next ? `<button type="button" class="next-meeting" data-action="app" data-app="chats" data-id="${esc(next.npcId)}">${icon('clock')}<span><small>MEETUP · ${time(next.at)}</small><strong>${esc(this.actor(next.npcId)?.name || 'A friend')}</strong><small>${esc(TOWN.buildings.find(b => b.id === next.buildingId)?.name || next.buildingId)}</small></span>${icon('arrow')}</button>` : ''}<div class="phone-lockline">${esc(day(s.minutes))} · Day ${Math.floor(s.minutes / 1440) + 1}<span>INDORE MOBILE · iOS STYLE</span></div><nav class="ios-dock" aria-label="Dock">${dock.map(a => this.appTile(a)).join('')}</nav>`;
  }

  private updateUnreadEmails() {
    const playerId = this.playerId;
    if (this.readEmailPlayerId !== playerId) {
      this.readEmailPlayerId = playerId;
      try {
        const saved = localStorage.getItem(`indore-read-email:${encodeURIComponent(playerId)}`);
        const parsed: unknown = saved ? JSON.parse(saved) : [];
        this.readEmailIds = new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
      } catch { this.readEmailIds = new Set(); }
    }
    this.unreadEmails = (this.state?.workEmails || []).filter(email => email.playerId === playerId && !this.readEmailIds.has(email.id)).length;
  }

  private markEmailsRead() {
    if (!this.playerId) return;
    if (this.readEmailPlayerId !== this.playerId) this.updateUnreadEmails();
    let changed = false;
    for (const email of this.state?.workEmails || []) if (email.playerId === this.playerId && !this.readEmailIds.has(email.id)) {
      this.readEmailIds.add(email.id); changed = true;
    }
    this.readEmailIds = new Set([...this.readEmailIds].slice(-500));
    this.unreadEmails = 0;
    if (changed) try { localStorage.setItem(`indore-read-email:${encodeURIComponent(this.playerId)}`, JSON.stringify([...this.readEmailIds])); } catch { /* Email remains readable when storage is unavailable. */ }
  }

  private renderMail(): string {
    const emails = (this.state!.workEmails || []).map((email, index) => ({ email, index })).filter(({ email }) => email.playerId === this.playerId)
      .sort((a, b) => b.email.at - a.email.at || a.index - b.index).map(({ email }) => email);
    if (this.readEmailPlayerId !== this.playerId) this.updateUnreadEmails();
    return gmailHtml(emails, {
      playerName: this.player?.name || 'Resident',
      connected: this.api.getConnection() === 'connected',
      readIds: this.readEmailIds, drafts: this.drafts, pending: this.pendingEmails,
    });
  }

  private renderWork(): string {
    const p = this.player!, s = this.state!, current = careers.find(c => c.id === p.role), job = p.role ? CAREERS[p.role] : undefined;
    const contract = p.role ? employmentDailyPay(p.role, p.employment?.rewards?.level) : 0;
    const status = workplaceStatus(p, s), count = p.workDay === Math.floor(s.minutes / 1440) ? p.workCount || 0 : 0;
    const destination = status.destination || p.delivery || job?.buildingId;
    const destinationBuilding = TOWN.buildings.find(b => b.id === destination);
    const stations = (s.furniture[destination || ''] || destinationBuilding?.interior.props || []).filter(prop => isWorkstation(p, prop, destination));
    const stationNames = [...new Set(stations.map(prop => prop.name || prop.kind))];
    const guidance = p.delivery
      ? `Carry your parcel inside ${destinationBuilding?.name || p.delivery} and hand it over at the counter. You are paid after the handoff task finishes.`
      : p.role === 'coder' && destination === p.home ? 'Resolve development tickets at your home laptop. Your manager verifies completed home work by email.' : current?.task;
    const stationGuide = stationNames.length ? `Work stations: ${stationNames.join(' · ')}.` : '';
    const taskPay = count >= 6 ? 0 : Math.floor((count + 1) * contract / 6) - Math.floor(count * contract / 6);
    const header = workplaceStatusHtml(p, s, careers.length) + epfoHtml(p, s);
    return `${header}${p.gangCareer?renderGangCareer(s,p,this.api.getConnection()==='connected',true):current && job ? `<section class="current-job">
      <p>${esc(guidance)}</p>${stationGuide ? `<p class="muted" data-work-stations>${esc(stationGuide)}</p>` : ''}
      ${renderWorkClothingStatus(p)}
      ${renderRemoteWork(p, s.minutes)}
      ${leaveCardHtml(p, s)}
      <div class="progress-track"><i style="width:${Math.min(100, p.taskProgress || 0)}%"></i></div>
      <p role="status" id="work-status" data-work-status>${esc(status.reason)}</p>
      <p class="muted">${count}/6 paid tasks · ${money(taskPay)}/task · ${money(contract)} daily rate</p>
      ${button(status.label || 'Do work task', 'work', 'btn btn-primary btn-full', `aria-describedby="work-status work-requirements" ${status.ready ? '' : 'disabled'}`)}
      <p class="muted" id="work-requirements">${status.ready ? 'Press E beside the station, Space, or the task button. Stay nearby until the task finishes.' : 'The task button becomes available when the requirement above is met.'}</p>
      ${destination ? button(icon('pin') + ' Find ' + (p.delivery ? 'delivery counter' : 'workstation'), 'waypoint', 'btn btn-quiet btn-full', 'data-id="' + esc(destination) + '" data-follow-job="true"') : ''}</section>${renderWorkRewards(p,s.minutes)}` : `<div class="tip-card">${icon('bolt')}<p>Apply below, find the marked workplace and use its workstation during your shift.</p></div>`}
      ${vacanciesHtml(s, p)}${techOfficesHtml(s, p)}${careersHtml(p, buildCareerViews(careers, !!p.hasDegree))}`;
  }

  private contactLabel(a: Actor): string {
    const p = this.player!;
    const labels: string[] = [];
    if (p.contactSources?.[a.id] === 'DilSe') labels.push('♥ DilSe');
    if (p.rental?.landlordId === a.id) labels.push('Landlord');
    if (p.workplaceMessages?.workplace === p.workplace && p.workplaceMessages?.coworkerIds.includes(a.id)) labels.push('Coworker');
    return labels.join(' · ') || a.relationships[p.id]?.status || p.relationships[a.id]?.status || a.job || 'Neighbour';
  }
  private latestMessage(id: string) {
    return this.state!.messages.filter(m => m.from === this.playerId && m.to === id || m.from === id && m.to === this.playerId).at(-1);
  }
  private contactRow(a: Actor, known = true, preview = false): string {
    const latest = preview ? this.latestMessage(a.id) : undefined;
    return `<button type="button" class="contact-row" data-action="${known ? 'open-chat' : 'select-person'}" data-id="${esc(a.id)}">${avatar(a)}<span><strong>${esc(a.name)}${a.online ? '<i class="person-online"></i>' : ''}</strong><small>${esc(known ? this.contactLabel(a) : a.job || 'Neighbour')}</small><small>${latest ? esc((latest.from === this.playerId ? 'You: ' : '') + latest.text) : esc(building(a.zone)?.name || 'Town streets') + ' · ' + esc(a.activity)}</small>${a.online===undefined ? `<small class="contact-routine">${esc(residentScheduleSummary(a,this.state!.minutes))}</small>` : ''}</span>${icon(known ? 'chat' : 'arrow')}</button>`;
  }
  private emergencyTarget(service?: string): Actor | undefined {
    const p=this.player, target=this.actor(this.selectedNpc);
    if(!p || !target || p.zone!==target.zone || Math.hypot(p.x-target.x,p.y-target.y)>12
      || !lineOfSight(p.zone,p,target,this.state?.furniture[p.zone])) return undefined;
    // 108 for a healthy selected neighbour blocked the injured player from
    // booking for themselves; ambulance targets must actually need care.
    if(service==='ambulance' && target.needs.health>=80) return undefined;
    return target;
  }
  private renderContacts(): string {
    return dialerHtml(this.state!, this.player!, this.actors, {
      socialHtml: renderSocialActivity(this.state!, this.player!),
      emergencyTargetName: this.emergencyTarget()?.name,
    });
  }
  private renderChats(): string {
    if (!this.chatId || !this.actor(this.chatId)) {
      const p = this.player!, all = this.actors.filter(a => p.contacts.includes(a.id)).sort((a, b) => (this.latestMessage(b.id)?.at ?? -1) - (this.latestMessage(a.id)?.at ?? -1));
      const entries = all.map(a=>{const latest=this.latestMessage(a.id);const rel=a.relationships[this.playerId]||p.relationships[a.id];return {a,id:a.id,name:a.name,preview:latest?.text||'',unread:!!latest&&latest.from===a.id&&latest.at>(this.readChats.get(a.id)??-1),friend:!!rel&&(rel.trust>=50||['Friend','Partner','Spouse','Best Friend'].includes(rel.status))};});
      const shown = filterInbox(entries, messagesUiState.query, messagesUiState.filter);
      const chip=(id:MessageFilter,label:string)=>button(label,'messages-filter',`rcs-chip${messagesUiState.filter===id?' active':''}`,`data-filter="${id}" aria-pressed="${messagesUiState.filter===id}"`);
      return `<div class="rcs-inbox-head"><h2 class="rcs-title">Messages</h2><label class="rcs-search">🔍<input type="search" data-input="messages-search" value="${esc(messagesUiState.query)}" placeholder="Search conversations" aria-label="Search conversations">${messagesUiState.query?button('✕','messages-filter','rcs-clear','data-filter="all" aria-label="Clear search"'):''}</label><div class="rcs-filters" role="group" aria-label="Filter conversations">${chip('all','All')}${chip('unread','Unread')}${chip('friends','Friends')}</div></div>${shown.length ? shown.map(e=>`<div class="rcs-row${e.unread?' unread':''}">${this.contactRow(e.a, true, true)}${e.unread?'<i class="rcs-unread-dot" aria-label="Unread"></i>':''}</div>`).join('') : empty('chat', all.length?'No conversations match.':'Your next conversation is out there.', all.length?'Try another search or filter.':'Exchange numbers with people you meet to message them here.')}`;
    }
    const a = this.actor(this.chatId)!, playerContact = a.id in this.state!.players;
    const rel = a.relationships[this.playerId] || this.player!.relationships[a.id];
    return `<div class="conversation"><header class="conversation-head">${button(icon('back'), 'chat-list', 'icon-button', 'aria-label="Back to conversations"')}${avatar(a)}<div><strong>${esc(a.name)}</strong><small>${playerContact ? a.online ? 'Online in your town' : 'Away' : esc(a.activity)}</small></div>${!playerContact ? button(icon('clock'), 'meeting-form', 'icon-button', 'aria-label="Arrange a meeting"') : ''}</header>${renderResidentRoster(a,this.state!.minutes)}${rel ? `<div class="relationship-strip"><span>${icon('shield')} Trust ${Math.round(rel.trust)}</span><span>${icon('heart')} ${Math.round(rel.affection)}</span><b>${esc(rel.status)}</b></div>` : ''}<div class="message-list" id="message-list" role="log" aria-label="Conversation with ${esc(a.name)}" aria-live="polite"></div><div class="meeting-form" id="meeting-form" hidden><h4>Make an actual plan</h4><form data-form="meeting"><label>Meet at<select name="buildingId">${TOWN.buildings.filter(b => !['home', 'residential'].includes(b.kind)).map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>Time<input type="time" name="time" value="21:00" required></label><button type="submit" class="btn btn-primary btn-full">Ask to meet ${icon('arrow')}</button></form></div>${(()=>{const latest=this.latestMessage(a.id);const chips=smartReplies(latest?.text, latest?.from===this.playerId);return chips.length&&!this.pendingChat.has(a.id)?`<div class="rcs-smart-replies" aria-label="Smart replies">${chips.map(c=>button(esc(c),'smart-reply','rcs-smart-chip',`data-text="${esc(c)}"`)).join('')}</div>`:'';})()}<form class="compose" data-form="chat" data-recipient="${esc(a.id)}"><input type="text" name="text" maxlength="700" autocomplete="off" value="${esc(this.drafts.get('chat:'+a.id)||'')}" placeholder="${this.pendingChat.has(a.id) ? 'Waiting for a reply…' : 'RCS messaging'}" aria-label="Message to ${esc(a.name)}" required><button type="submit" aria-label="Send message" ${this.pendingChat.has(a.id) ? 'disabled' : ''}>${this.pendingChat.has(a.id) ? '<span class="spinner"></span>' : icon('send')}</button></form>${!playerContact?this.giftPicker(a.id,'phone'):''}${this.chatErrors.has(a.id) ? `<p class="chat-error" role="alert">${esc(this.chatErrors.get(a.id))}</p>` : ''}${!playerContact ? `<p class="offline-chat-note">${esc(this.conversationMode())}</p>` : ''}</div>`;
  }
  private renderMessages(id = this.chatId, selector = '#message-list') {
    const node = $(selector); if (!node || !this.state) return;
    const messages = this.state.messages.filter(m => m.from === this.playerId && m.to === id || m.from === id && m.to === this.playerId).slice(-40);
    const markup = (messages.length ? messages.map(m => `<article class="message ${m.from === this.playerId ? 'message-out' : 'message-in'}"><p>${esc(m.text)}</p><small>Day ${Math.floor(m.at / 1440) + 1} · ${time(m.at)}${m.channel === 'nearby' ? ' · in person' : ''}${m.from === this.playerId ? ' ✓' : m.source ? ` · ${m.source === 'ai' ? 'AI' : 'Offline'}` : ''}</small></article>`).join('') : '<div class="conversation-start">Your conversation starts here.<br><span>Words and promises can be remembered.</span></div>')
      + (this.pendingChat.has(id) && typingBubbleVisible(this.pendingChat.get(id)!, Date.now()) ? `<div class="typing-bubble" role="status" aria-label="Waiting for a reply"><i></i><i></i><i></i><span>${this.api.getConnection()==='connected'?'Replying…':'Reconnecting…'}</span></div>` : '');
    if (this.renderedMarkup.get(node) === markup) return;
    const wasAtBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    node.innerHTML = markup;
    this.renderedMarkup.set(node, markup);
    if (node.dataset.scrollTop) { node.scrollTop = Number(node.dataset.scrollTop); delete node.dataset.scrollTop; }
    else if (wasAtBottom || !node.scrollTop) node.scrollTop = node.scrollHeight;
  }
  private renderNews(): string { return newsAppHtml(this.state!); }
  private renderShops(foodOnly = false, inPerson = false): string {
    const p = this.player!, s = this.state!;
    const places = SHOP_LOCATIONS;
    const shop = building(p.zone);
    const catalogue = Object.keys(SHOP_ITEMS).filter(item => !foodOnly || ALL_FOOD_MENU.some(menuItem => menuItem.id === item));
    const here = catalogue.filter(item => places[item]?.includes(p.zone));
    const staff = Object.values(s.npcs).find(n => n.zone === p.zone && n.workplace === p.zone);
    const product = (item: string, local: boolean) => {
      const data = SHOP_ITEMS[item as keyof typeof SHOP_ITEMS], stock = s.stock[p.zone]?.[item] || 0;
      const nearest = places[item]?.[0], location = TOWN.buildings.find(b => b.id === nearest);
      return `<article class="product-card"><span class="product-icon">${productArt(item, icon(['medicine'].includes(item) ? 'medical' : ['pistol','revolver','shotgun','rifle','smg','ammo','riot_shield','kevlar_vest','smoke_grenade','night_goggles'].includes(item) ? 'shield' : item === 'coffee' || item === 'chai' ? 'coffee' : 'food'))}</span><div><strong>${esc(data.name)}</strong><small>${local ? `${stock} in stock${staff ? ` · ${staff.name.split(' ')[0]} serving` : ' · Check staff hours'}` : esc(location?.name || 'Local shop')}</small></div>${button(local ? money(data.price) : icon('pin'), local ? 'buy' : 'waypoint', local ? 'btn buy-button' : 'icon-button', local ? `data-item="${item}" ${stock <= 0 ? 'disabled' : ''} aria-label="Buy ${data.name}"` : `data-id="${esc(nearest)}" aria-label="Find ${data.name}"`)}</article>`;
    };
    return `<div class="app-hero shop-hero"><span class="eyebrow">${foodOnly ? 'INDORE EATS' : 'MOHALLA SUPPLIES'}</span><h2>${foodOnly ? 'Kya khaoge?' : 'The essentials.'}</h2><p>${foodOnly ? 'Poha, chai or a late-night thali. Pick a spot.' : 'Food, medicine and supplies. Pay at the counter.'}</p></div>${!foodOnly && !inPerson ? button('Rang Tailors · clothes & work uniforms', 'app', 'btn btn-full', 'data-app="tailor"') : ''}${here.length ? `<div class="section-heading"><h3>${esc(shop?.name || 'At your location')}</h3><span>Buy in person</span></div>${here.map(item => product(item, true)).join('')}${inPerson ? '' : button(`${icon('food')} Open inventory`, 'app', 'btn btn-primary btn-full', 'data-app="inventory"')}` : '<div class="tip-card">' + icon('shop') + '<p>Set a route, visit the shop, then order at the counter. Staff hours and stock apply.</p></div>'}<div class="section-heading"><h3>${foodOnly ? 'On the menu' : 'Around the neighbourhood'}</h3><span>${foodOnly ? 'Pickup in person' : 'Local guide'}</span></div>${catalogue.filter(item => !here.includes(item)).map(item => product(item, false)).join('')}`;
  }
  private renderFood(): string {
    const p = this.player!, s = this.state!, orders = (s.foodOrders || []).filter(order => order.customerId === p.id);
    const quote = foodDeliveryQuote(p, foodUiState.kitchenId), reachable = Number.isFinite(quote.distance) && Number.isFinite(quote.fee);
    const pending = orders.some(order => !['delivered','cancelled'].includes(order.status));
    const minute=((s.minutes%1440)+1440)%1440;
    const problem=this.api.getConnection()!=='connected'?'Reconnect to order food.':this.foodSubmitting?'Waiting for order confirmation…':s.speed<=0?'Resume the town to order food.':minute<360?'The restaurant is closed. Order between 06:00 and midnight.':p.jailUntil>s.minutes||p.hospitalUntil>s.minutes||p.needs.health<6||(p.intoxication?.blackoutUntil||0)>s.minutes?'Recover before ordering food.':p.ridingVehicleId?'Leave the taxi before ordering food.':pending?'Finish your current delivery before placing another order.':!reachable?'Move to a reachable delivery location.':'';
    return foodAppHtml(s, p, { quote, problem, cart: this.foodCart, submitting: this.foodSubmitting, icon });
  }
  private renderInventory(): string {
    const p = this.player!, s = this.state!;
    const items = Object.entries(p.inventory).map(([key,quantity]):[string,number]=>[key,key==='petfood'?petFoodCount(p):quantity]).filter(([, quantity]) => Number.isFinite(quantity) && quantity > 0);
    const edible = (key: string) => key === 'groceries' || (SHOP_ITEMS[key as keyof typeof SHOP_ITEMS]?.hunger || 0) > 0 || hydration(SHOP_ITEMS[key as keyof typeof SHOP_ITEMS]) > 0;
    const food = items.filter(([key]) => edible(key)), supplies = items.filter(([key]) => !edible(key) && !key.startsWith('drink:') && !OUTFITS.some(outfit => clothingKey(outfit.id) === key));
    const unavailable = this.api.getConnection() !== 'connected' ? 'Reconnect to eat carried food.' : s.speed === 0 ? 'Resume time to eat carried food.' : p.jailUntil > s.minutes ? 'Food is unavailable while in custody.' : p.hospitalUntil > s.minutes || p.needs.health < 6 ? 'Finish hospital treatment before eating.' : '';
    const door = this.lockedDoor(), attempt = s.underworld?.attempts[p.id];
    const pets = s.animals.filter(a => a.owner === p.id && a.zone === p.zone && Math.hypot(a.x-p.x,a.y-p.y) <= 3);
    const row = ([key, quantity]: [string, number]) => {
      const data = SHOP_ITEMS[key as keyof typeof SHOP_ITEMS], tool = UNDERWORLD_ITEMS[key as keyof typeof UNDERWORLD_ITEMS], loot = LOOT_ITEMS[key as keyof typeof LOOT_ITEMS], isFood = edible(key);
      const name = key==='gang_drugs'?'Sealed drug package':key==='gang_intro'?'Introductory parcel':key === 'groceries' ? 'Home-cooked meal' : data?.name || tool?.name || loot?.name || key.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
      const hunger = key === 'groceries' ? 60 : data?.hunger || 0, water = hydration(data);
      const isDrink = FOOD_MENU.some(item => item.id === key && item.category === 'Drinks'), consume = isDrink ? 'Drink' : 'Eat';
      const energy = key === 'coffee' || key === 'chai' ? 10 : 3;
      const art = tool?.emoji || loot?.emoji || (key === 'petfood' ? '🐾' : icon(isDrink ? 'drop' : key === 'medicine' ? 'medical' : key === 'pistol' || key === 'ammo' ? 'shield' : key === 'coffee' || key === 'chai' ? 'coffee' : isFood ? 'food' : 'shop'));
      const description = isFood ? [hunger > 0 ? `Hunger +${hunger}` : '',water > 0 ? `Water +${water}` : '',`Energy +${energy}`].filter(Boolean).join(' · ') : tool ? door ? `Ready at ${door.name} · stay by the door` : 'Use beside a locked door · 22:00–06:00' : loot ? `Stolen goods · fence pays ${money(loot.sellPrice)} each` : key === 'petfood' ? pets.length ? 'Feed a nearby companion below' : 'Bring your companion close · Use Pets to feed or locate' : key === 'medicine' ? 'Not edible · Use to restore health' : 'Not edible';
      let actions = isFood ? button(consume, 'eat', 'btn buy-button bag-action-btn', `data-item="${esc(key)}" aria-label="${consume} ${esc(name)}" ${unavailable ? 'disabled' : ''}`) : '';
      if(key==='gang_drugs'||key==='gang_intro')actions=button('Open assignment','app','btn buy-button bag-action-btn','data-app="underworld"');
      if (key === 'medicine') actions = button('Use', 'use-item', 'btn buy-button bag-action-btn', `data-item="medicine" aria-label="Use Medicine" ${unavailable || p.needs.health >= 100 ? 'disabled' : ''}`);
      if (key === 'petfood') actions = pets.length ? pets.map(pet => {
        const problem=petInteractionProblem(s,p,pet,this.api.getConnection()==='connected');
        return button(`Feed ${esc(pet.name)}`, 'pet', 'btn buy-button bag-action-btn', `data-id="${esc(pet.id)}" aria-label="Feed ${esc(pet.name)} from inventory" ${problem ? `disabled title="${esc(problem)}"` : ''}`);
      }).join('') : button('Find companion', 'app', 'btn buy-button bag-action-btn', 'data-app="pets"');
      if (tool) actions = button('Use', 'break-in', 'btn buy-button bag-action-btn', `data-tool="${esc(key)}" data-building-id="${esc(door?.id || '')}" aria-label="Use ${esc(name)}" ${unavailable || !door || attempt || p.vehicle || p.taskUntil ? 'disabled' : ''}`);
      if (loot) actions = button('Sell 1', 'underworld-sell', 'btn buy-button bag-action-btn', `data-item="${esc(key)}" aria-label="Sell ${esc(name)}" ${unavailable || !canSellLoot(s,p) ? 'disabled' : ''}`);
      const tags = isFood ? [hunger>0?`+${hunger} Hunger`:'',water>0?`+${water} Water`:'',`+${energy} Energy`].filter(Boolean) : [];
      const nearbyNpc = this.actors.find(a=>a.id!==p.id && !(a.id in s.players) && a.zone===p.zone && Math.hypot(a.x-p.x,a.y-p.y)<=3);
      const gift = nearbyNpc && !loot ? button('🎁 Gift','give-gift','btn bag-gift-btn',`data-id="${esc(nearbyNpc.id)}" data-item="${esc(key)}" data-via="person" aria-label="Gift ${esc(name)} to ${esc(nearbyNpc.name)}"`) : '';
      return `<article class="product-card inventory-item bag-item-card" data-inventory-item="${esc(key)}"><span class="product-icon bag-item-icon">${productArt(key, art)}</span><div class="bag-item-copy"><strong>${esc(name)} <span class="bag-qty-pill">×${quantity}</span></strong>${tags.length?`<span class="bag-stat-tags">${tags.map(t=>`<i>${esc(t)}</i>`).join('')}</span>`:`<small>${esc(description)}</small>`}</div>${actions||gift ? `<div class="inventory-actions">${actions}${gift}</div>` : ''}</article>`;
    };
    const filter=this.bagFilter, showFood=filter==='all'||filter==='food', showGear=filter==='all'||filter==='gear', showClothing=filter==='all'||filter==='clothing';
    const totalItems=items.reduce((t,[,q])=>t+q,0);
    const need=(label:string,value:number,color:string)=>`<span class="bag-need"><small>${label} <strong>${Math.round(value)}/100</strong></small><i class="bag-need-track"><b style="width:${Math.max(0,Math.min(100,value))}%;background:${color}"></b></i></span>`;
    const chip=(id:string,label:string)=>button(label,'bag-filter',`bag-filter-chip${filter===id?' active':''}`,`data-filter="${id}" aria-pressed="${filter===id}"`);
    const clothingHtml=renderInventoryClothing(p), clothingEmpty=clothingHtml.includes('No purchased clothing');
    return `<div class="bag-needs-strip" aria-label="Needs and bag capacity">${need('Hunger',p.needs.hunger,'#f59e0b')}${need('Water',p.needs.water ?? 85,'#38bdf8')}${need('Energy',p.needs.energy,'#a3e635')}<span class="bag-need bag-slots"><small>Bag <strong>${totalItems} items</strong></small><i class="bag-need-track"><b style="width:${Math.min(100,totalItems*5)}%;background:#c084fc"></b></i></span></div><div class="bag-filter-row" role="group" aria-label="Filter bag items">${chip('all','All')}${chip('food','Food & Drinks')}${chip('gear','Supplies & Gear')}${chip('clothing','Clothing')}</div>${unavailable ? `<div class="tip-card bag-tip" role="status"><p>${esc(unavailable)}</p></div>` : ''}${showFood?`<div class="section-heading"><h3>Food &amp; drinks</h3><span>Eat or drink</span></div>${food.map(row).join('') || '<p class="bag-empty-pill">🍽️ No carried food · Order below or visit Aangan</p>'}`:''}${showGear?`<div class="section-heading"><h3>Other items</h3><span>${supplies.reduce((total, [, quantity]) => total + quantity, 0)} carried</span></div>${supplies.map(row).join('') || '<p class="bag-empty-pill">🎒 No supplies yet · Visit Gupta Kirana</p>'}${renderAlcoholStatus(p,s.minutes)}${renderDrinkInventory(s,p,this.api.getConnection()==='connected')}`:''}${showClothing?(clothingEmpty?'<p class="bag-empty-pill">👕 No outfits yet · Visit Rang Tailors</p>':clothingHtml):''}<div class="bag-cta-bar">${button(`${icon('food')} Order food`, 'app', 'btn btn-full bag-order-btn', 'data-app="food"')}${button(`${icon('shop')} Find supplies in person`, 'waypoint', 'btn btn-quiet btn-full bag-find-btn', 'data-id="grocer"')}${supplies.some(([key]) => !!LOOT_ITEMS[key as keyof typeof LOOT_ITEMS]) ? button('💀 Find the secret buyer', 'underworld-waypoint', 'btn btn-quiet btn-full bag-find-btn') : ''}</div>`;
  }
  private renderTravel(): string {
    const p = this.player!;
    return renderTaxi(this.state!,p,this.api.getConnection()==='connected');
  }
  private renderPolice(): string { return policePortalHtml(this.state!, this.player!, { shield: icon('shield'), pin: icon('pin') }); }
  private renderWardrobe(): string { return wardrobeAppHtml(this.player!, avatar(this.player!, true)); }
  private renderPets(): string { return petsAppHtml(this.state!, this.player!, this.api.getConnection() === 'connected'); }
  private renderCar(): string { return carAppHtml(this.state!, this.player!, this.api.getConnection() === 'connected'); }
  private renderUnderworld(): string {
    const p = this.player!, s = this.state!, contacts = this.actors.filter(a => a.gang && p.contacts.includes(a.id));
    const wanted = wantedLevel(p.wanted);
    const networks = contacts.map(a => this.contactRow(a)).join('');
    const armedAction = this.selectedNpc && p.inventory.pistol > 0 ? button(`${icon('shield')} Fire at selected person`, 'crime', 'btn btn-dark', 'data-kind="shoot"') : '';
    const deliveries = (s.underworld?.deliveries || []).filter(order => order.playerId === p.id).slice(-4).reverse();
    const pending = deliveries.some(order => order.status === 'outbound');
    const connected = this.api.getConnection() === 'connected';
    const available = connected && s.speed > 0 && p.jailUntil <= s.minutes && p.hospitalUntil <= s.minutes && p.needs.health >= 6 && !p.vehicle && !p.taskUntil;
    const door = this.lockedDoor(), attempt = s.underworld?.attempts[p.id], selling = canSellLoot(s, p);
    const nearGate = p.zone === 'town' && Math.hypot(p.x - SECRET_ENTRANCE.x, p.y - SECRET_ENTRANCE.y) <= 2;
    const loot = Object.entries(LOOT_ITEMS).filter(([key]) => p.inventory[key] > 0);
    const clock = `${String(Math.floor(s.minutes / 60) % 24).padStart(2, '0')}:${String(Math.floor(s.minutes % 60)).padStart(2, '0')}`;
    const inviteCode = p.gangCareer ? ((p as any).gangApp?.codes?.[p.gangCareer.gang] ?? Object.values((p as any).gangApp?.codes ?? {})[0]) : undefined;
    const catalogue = Object.entries(UNDERWORLD_ITEMS).map(([key, item]) => `<article class="product-card underworld-product uw-row" data-underworld-item="${esc(key)}"><span class="product-icon" aria-hidden="true">${item.emoji}</span><div><strong>${esc(item.name)}</strong><small>${money(item.price)} · ${p.inventory[key] || 0} carried</small><p>${esc(item.description)}</p></div>${button('Order', 'underworld-order', 'btn buy-button uw-btn', `data-item="${esc(key)}" aria-label="Order ${esc(item.name)}" ${!available || pending || p.cash < item.price ? 'disabled' : ''}`)}</article>`).join('');
    const shipment = deliveries.map(order => `<article class="underworld-delivery uw-parcel" data-underworld-delivery="${esc(order.id)}"><strong>${esc(UNDERWORLD_ITEMS[order.item as keyof typeof UNDERWORLD_ITEMS]?.name || order.item)} × ${order.quantity}</strong><span>${esc(({ outbound: 'Courier on the way', leaving: 'Delivered · courier leaving', delivered: 'Delivered', cancelled: 'Cancelled · refunded' } as Record<string, string>)[order.status] || order.status)} · ${money(order.total)}</span>${order.status === 'outbound' ? '<small>Meet outside your building. Your items enter the bag only at the physical handoff.</small>' : ''}</article>`).join('');
    const lootRows = loot.map(([key, item]) => `<article class="product-card underworld-loot uw-row" data-fence-item="${esc(key)}"><span class="product-icon" aria-hidden="true">${item.emoji}</span><div><strong>${esc(item.name)}</strong><small>${p.inventory[key]} carried · ${money(item.sellPrice)} each</small></div>${button('Sell 1', 'underworld-sell', 'btn buy-button uw-btn', `data-item="${esc(key)}" aria-label="Sell ${esc(item.name)} to fence" ${available && selling ? '' : 'disabled'}`)}</article>`).join('');
    const radarBlips = deliveries.filter(order => order.status === 'outbound' || order.status === 'leaving')
      .map((order, i) => `<circle class="uw-blip" cx="${62 + i * 18}" cy="${38 + i * 14}" r="4"><title>${esc(UNDERWORLD_ITEMS[order.item as keyof typeof UNDERWORLD_ITEMS]?.name || order.item)} courier</title></circle>`).join('');
    const radar = `<section class="uw-card uw-radar-card" aria-label="Parcel radar"><div class="uw-card-head"><h3>Parcel radar</h3><span class="uw-chip ${pending ? 'is-live' : ''}">${pending ? 'COURIER LIVE' : 'SWEEPING'}</span></div><div class="uw-radar-wrap"><svg class="uw-radar" viewBox="0 0 120 120" role="img" aria-label="${pending ? 'Radar showing a courier parcel on the way' : 'Radar sweeping, no parcel on the way'}"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="38"/><circle cx="60" cy="60" r="22"/><path d="M60 6v108M6 60h108"/><path class="uw-sweep" d="M60 60 L60 6 A54 54 0 0 1 98 22 Z"/><circle class="uw-you" cx="60" cy="60" r="4"/>${radarBlips}</svg><div class="uw-radar-side"><p>${pending ? 'A courier is carrying your parcel. Meet outside your building for the physical handoff — nothing enters your bag before that.' : 'No parcel on radar. Order discreet supplies below and the courier will appear here until the handoff.'}</p>${pending ? '<p class="dark-note" role="status">One delivery at a time. Meet the courier outside; they leave town after the handoff.</p>' : ''}</div></div>${shipment ? `<div class="section-heading"><h3>Your deliveries</h3><span>${deliveries.length}</span></div>${shipment}` : ''}</section>`;
    const invite = `<section class="uw-card uw-invite" aria-label="Crew invite"><div class="uw-card-head"><h3>Crew invite</h3><span class="uw-chip">${p.gangCareer ? 'JOINED' : 'PARCEL FIRST'}</span></div>${p.gangCareer
      ? `<p class="uw-code"><small>Gang app invitation code</small><strong>${esc(inviteCode ?? 'deliver a parcel first')}</strong></p><ol class="uw-steps"><li>Download the gang app from Play Store (active recharge needed).</li><li>Unlock it with this code.</li><li>Choose produce or sell, then answer the heist invitation there.</li></ol><div class="uw-actions">${button('Open Play Store', 'app', 'btn btn-dark uw-btn', 'data-app="playstore"')}${button('Open gang app', 'app', 'btn btn-dark uw-btn', 'data-app="gangapp"')}</div>`
      : `<ol class="uw-steps"><li>Meet a recruiter after dark (20:00–06:00).</li><li>Deliver one introductory parcel.</li><li>Return for your invitation, join, then unlock the gang app with the code shown here.</li></ol>`}</section>`;
    const heist = `<section class="uw-card uw-heist" aria-label="Plan Heist"><div class="uw-card-head"><h3>Plan Heist</h3><span class="uw-chip is-alert">WEEKLY · 50-50</span></div><p>Weekly gang raid on Community Aid surplus. Join a gang, download its app from Play Store with active recharge, unlock with the Underworld code, then answer the heist invitation in the gang app.</p><p class="uw-note">Quiet night: 2–3 police, gang wins easily. Hot night: all 20 police. Losing participants go to jail and pay a ₹1,000 fine into Community Aid.</p></section>`;
    return `<div class="uw-terminal">
<div class="uw-bar"><span class="uw-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="uw-bar-title">underworld://private-terminal</span><span class="uw-chip ${connected ? 'is-live' : 'is-alert'}">${connected ? 'ENCRYPTED' : 'OFFLINE'} · ${clock}</span></div>
<div class="underworld-hero uw-hero"><span class="eyebrow">PRIVATE MARKET · 💀</span><h2>Below the city.</h2><p>Night work. Rival crews.<br>Real money, real consequences.</p><p class="uw-prompt" aria-hidden="true">&gt; whoami — ${esc(p.gang || 'independent')} · wanted ${wanted ? '★'.repeat(wanted) : 'clear'}<span class="uw-caret"></span></p></div>
<div class="uw-tiles"><span><small>WANTED</small><strong>${wanted ? '★'.repeat(wanted) : 'Clear'}</strong></span><span><small>AFFILIATION</small><strong>${esc(p.gang || 'Independent')}</strong></span><span><small>SECRET GATE</small><strong>${selling ? 'At counter' : p.underworldAccess && p.zone === 'tailor' ? 'Inside' : nearGate ? 'Beside you' : 'Rang Tailors'}</strong></span></div>
${radar}
<div class="uw-duo">${invite}${heist}</div>
${renderGangCareer(s, p, connected)}${renderGangRecruitment(s, p, connected, this.gangConsents)}
<div class="underworld-rule uw-card"><strong>Night locks · 22:00–06:00</strong><p>Your home and authorised workplaces accept your key. Breaking another lock takes time and tools; police can investigate.</p></div>
<div class="section-heading"><h3>Discreet supplies</h3><span>Physical delivery</span></div>${catalogue}
<div class="section-heading"><h3>At the door</h3><span>Use carried tools</span></div>${attempt ? `<div class="underworld-rule uw-card" role="status"><strong>Opening ${esc(TOWN.buildings.find(b => b.id === attempt.buildingId)?.name || attempt.buildingId)}</strong><progress max="100" value="${Math.max(0, Math.min(100, (s.minutes - attempt.startedAt) / (attempt.completeAt - attempt.startedAt) * 100))}" aria-label="Break-in progress"></progress><p>Stay beside the door for ${Math.max(0, Math.ceil(attempt.completeAt - s.minutes))} more game minutes. Moving away cancels the attempt.</p>${button('Cancel attempt', 'cancel-break-in', 'btn btn-dark btn-full uw-btn')}</div>` : door ? `<p class="dark-note">${esc(door.name)} is locked. Choose a carried tool and stay by its door.</p><div class="crime-actions">${Object.entries(UNDERWORLD_ITEMS).map(([key, item]) => button(`Use ${esc(item.name)}`, 'break-in', 'btn btn-dark uw-btn', `data-tool="${esc(key)}" data-building-id="${esc(door.id)}" ${available && p.inventory[key] > 0 && !p.vehicle && !p.taskUntil ? '' : 'disabled'}`)).join('')}</div>` : '<p class="dark-note">Stand beside a locked entrance at night to use a tool. Open Inventory with I to see what you carry.</p>'}${p.zone !== 'town' && nightLockState(s, p.zone, p).broken ? button('Search nearby valuables cache', 'search-loot', 'btn btn-dark btn-full uw-btn') : ''}
<div class="section-heading"><h3>💀 The quiet buyer</h3><span>Rang Tailors</span></div><div class="underworld-rule uw-card"><p>A normal clothing shop out front. Use the secret side-alley gate for the hidden counter, then sell stolen goods in person. Each place holds only a small amount of loot per night.</p><div class="uw-actions">${button('Mark secret side gate', 'underworld-waypoint', 'btn btn-dark uw-btn')}${p.underworldAccess && p.zone === 'tailor' ? button('Leave through secret gate', 'underworld-gate', 'btn btn-dark uw-btn', 'data-gate-action="leave"') : button('Enter secret gate', 'underworld-gate', 'btn btn-dark uw-btn', `data-gate-action="enter" ${available && nearGate ? '' : 'disabled'}`)}</div><small>${selling ? 'At the hidden counter · buyer ready' : p.underworldAccess && p.zone === 'tailor' ? 'Move beside the hidden counter.' : 'Selling is available only inside the secret room.'}</small></div>${lootRows || '<p class="dark-note">No stolen goods in your bag. Search nearby containers after a successful break-in.</p>'}
<div class="section-heading"><h3>Street contacts</h3><span>${contacts.length}</span></div>${contacts.length ? networks : '<div class="dark-empty">Connections start face to face. Get to know the people behind the ordinary jobs.</div>'}
<div class="section-heading"><h3>Your reputation</h3></div><div class="underworld-stats"><span>WANTED<strong>${wanted ? '★'.repeat(wanted) : 'Clear'}</strong></span><span>AFFILIATION<strong>${esc(p.gang || 'Independent')}</strong></span></div>${p.gang && !p.gangCareer ? '<p class="dark-note">Your existing affiliation is an association. Complete recruitment above to choose a full-time gang career.</p>' : ''}
<div class="section-heading"><h3>Street actions</h3><span>At your location</span></div><div class="crime-actions">${button(`${icon('bank')} Rob nearby ATM`, 'crime', 'btn btn-dark uw-btn', 'data-kind="atm"')}${button(`${icon('truck')} Steal vehicle`, 'crime', 'btn btn-dark uw-btn', 'data-kind="vehicle"')}${this.selectedNpc ? button(`${icon('bolt')} Confront selected person`, 'crime', 'btn btn-dark uw-btn', 'data-kind="assault"') : ''}${armedAction}</div>${wanted ? button(`${icon('shield')} Surrender at police station`, 'surrender', 'btn btn-dark btn-full uw-btn') : ''}<p class="dark-note">Police sight, darkness and obstacles matter. Witnesses report crimes to police after a few minutes. Gang heat is separate from your personal wanted stars.</p>
</div>`;
  }
  private renderMap(): string {
    return indoreMapsHtml(this.state!, this.player!, this.activeWaypoint);
  }
  private renderHouse(): string {
    return homeAppHtml(this.state!, this.player!, renderSocialActivity(this.state!, this.player!));
  }
  private renderBank(): string {
    const p = this.player!;
    const bankBuilding=TOWN.buildings.find(b=>b.id==='bank');
    const accessible=p.zone==='bank'||p.zone==='town'&&((!!bankBuilding&&Math.hypot(p.x-bankBuilding.door.x,p.y-bankBuilding.door.y)<=4)||Math.hypot(p.x-120,p.y-22)<=4);
    return bankAppHtml(this.state!,p,{accessible,showBillsShortcut:!this.shopPanel?.isOpen,jointHtml:renderJointBank(this.state!,p)});
  }
  private renderBills(): string {
    const p=this.player!,s=this.state!;
    const unavailable=this.api.getConnection()!=='connected'||p.online===false||s.speed<=0||(p.intoxication?.blackoutUntil||0)>s.minutes;
    return billsAppHtml(s,p,{unavailable});
  }
  private gangInstalledIds(): string[] { return [...(((this.player as any)?.gangApp?.installed ?? []) as string[])]; }
  /** Server-authoritative downloaded apps (player.phoneApps): rendered on
   *  every browser, not just the one whose localStorage recorded them. */
  private serverPhoneApps(): string[] { return [...(((this.player as any)?.phoneApps ?? []) as string[])]; }
  private appInstalled(id: string): boolean { return isPhoneAppInstalled(this.playerId, id, localStorage, this.serverPhoneApps()); }
  private renderSettings(): string {
    const s = this.state!, host = s.hostId === this.playerId;
    const gang = this.gangInstalledIds();
    const st = playerPhoneStorage(this.playerId, gang, localStorage, this.serverPhoneApps());
    const day = Math.floor((this.state?.minutes ?? 0) / 1440);
    const rechargeUntil = (this.player as any)?.gangApp?.rechargeUntil ?? 0;
    const pct = (mb: number) => Math.max(0, Math.min(100, (mb / st.totalMB) * 100));
    const label = (id: string) => id.endsWith('_app') ? (id.startsWith('malwa') ? 'Malwa app' : 'Sarafa app') : (apps.find(a => a.id === id)?.label || id);
    // Pure renderer (settings-app.ts): same input -> same markup, so the
    // 900ms phone rerender leaves the DOM alone unless a value really
    // changed. Audio/activity values are re-read from localStorage here,
    // town speed/residents/storage from live state.
    return settingsAppHtml({
      playerName: this.player?.name || '',
      roomId: s.roomId,
      host,
      speed: normalizeGameSpeed(s.speed),
      speeds: GAME_SPEEDS,
      sound: soundPreferences(),
      activityMode: readActivityLabelMode(),
      residents: Object.values(s.players).map(a => ({
        id: a.id, name: a.name, online: !!a.online, isHost: a.id === s.hostId, avatarHtml: avatar(a),
      })),
      aiStatus: this.aiStatus,
      aiEnabled: this.aiEnabled,
      aiReason: this.aiReason,
      phone: {
        model: PHONE_MODEL, os: PHONE_OS, ram: PHONE_RAM, build: PHONE_BUILD,
        storageTotalLabel: formatStorage(st.totalMB),
        rechargeLabel: rechargeUntil > day ? `Active until Day ${rechargeUntil + 1}` : 'Not active',
      },
      storage: {
        usedLabel: formatStorage(st.usedMB),
        freeLabel: formatStorage(st.freeMB),
        totalLabel: formatStorage(st.totalMB),
        segments: [
          { cls: 'seg-apps', pct: pct(st.appsMB) },
          { cls: 'seg-media', pct: pct(st.mediaMB) },
          { cls: 'seg-system', pct: pct(st.systemMB) },
          { cls: 'seg-other', pct: pct(st.otherMB) },
        ],
        legend: [
          { cls: 'seg-apps', label: 'Apps', valueLabel: formatStorage(st.appsMB) },
          { cls: 'seg-media', label: 'Photos & media', valueLabel: formatStorage(st.mediaMB) },
          { cls: 'seg-system', label: 'System', valueLabel: formatStorage(st.systemMB) },
          { cls: 'seg-other', label: 'Other', valueLabel: formatStorage(st.otherMB) },
          { cls: 'seg-free', label: 'Free', valueLabel: formatStorage(st.freeMB) },
        ],
        apps: st.perApp.map(({ app, sizeMB }) => ({
          id: app,
          label: label(app),
          sizeLabel: formatStorage(sizeMB),
          color: apps.find(a => a.id === app)?.color || '#7c3aed',
          iconHtml: icon(gang.includes(app) ? 'gangapp' : app),
          core: (DEFAULT_PHONE_APPS as readonly string[]).includes(app),
          isGang: gang.includes(app),
        })),
      },
    });
  }

  private giftPicker(targetId:string,via:string){
    const p=this.player;if(!p)return '';
    const items=Object.entries(p.inventory).filter(([,q])=>q>0);
    return `<div class="gift-bar"><button type="button" class="gift-toggle" data-action="gift-toggle" data-id="${esc(targetId)}" aria-expanded="${this.giftOpenFor===targetId+via}">🎁 Gift do</button></div>${this.giftOpenFor===targetId+via?`<section class="gift-picker" aria-label="Gift inventory"><header><strong>🎁 Kya gift doge?</strong><small>Bag se kuch bhi chuno — saamne wala khud decide karega lena hai ya nahi</small></header>${items.length?items.map(([key,q])=>{const info=giftItemInfo(key);return `<div class="gift-row"><span class="gift-emoji">${info.emoji}</span><span class="gift-meta"><strong>${esc(info.name)}</strong><small>${q} hai bag me · ₹${info.price}</small></span><select data-gift-qty aria-label="Quantity">${Array.from({length:Math.min(q,10)},(_,i)=>`<option value="${i+1}">${i+1}</option>`).join('')}</select><button type="button" data-action="give-gift" data-id="${esc(targetId)}" data-item="${esc(key)}" data-via="${via}">Gift karo</button></div>`;}).join(''):'<p class="muted">Bag khaali hai — pehle kuch kharido.</p>'}</section>`:''}`;
  }
  private renderPerson() {
    const panel = $('#person-panel')!, npc = this.actor(this.selectedNpc), p = this.player;
    if (!npc || !p) { panel.hidden = true; return; }
    const rel = npc.relationships[p.id] || p.relationships[npc.id];
    const nearby = npc.zone === p.zone && Math.hypot(npc.x - p.x, npc.y - p.y) <= 5;
    const contactNearby = npc.zone === p.zone && Math.hypot(npc.x - p.x, npc.y - p.y) <= CONTACT_DISTANCE;
    const isPlayer = npc.id in this.state!.players;
    const memories = rel?.memories || [], hasContact = p.contacts.includes(npc.id);
    const readiness = contactReadiness(rel, hasContact), pending = this.pendingChat.has(npc.id);
    const hasMessages = this.state!.messages.some(m => m.from === p.id && m.to === npc.id || m.from === npc.id && m.to === p.id);
    panel.hidden = false;
    this.replaceChatContent(panel, `<button type="button" class="person-close icon-button" data-action="close-person" aria-label="Close person">${icon('close')}</button>
      <div class="person-profile">${avatar(npc, true)}<div><span class="eyebrow">${isPlayer ? 'YOUR FRIEND' : 'A LIFE IN THE MOHALLA'}</span><h2>${esc(npc.name)}</h2><p>${esc(npc.job)}</p></div></div>
      <p class="person-activity">${icon('pin')}${esc((building(npc.zone)?.name || 'Town streets') + ' · ' + npc.activity)}</p>
      ${renderResidentRoster(npc,this.state!.minutes)}
      ${npc.careerSummary||npc.npcCareer?`<div class="settings-card" aria-label="Resident career"><strong>${esc((npc.careerSummary||npc.npcCareer)!.title)}</strong><p>${money((npc.careerSummary||npc.npcCareer)!.dailyRate)}/day · Recent earned pay ${money((npc.careerSummary||npc.npcCareer)!.recentPay)}</p></div>`:npc.freelance?`<p class="muted">Home freelance · ${npc.freelance.tasks}/4 tasks · ${money(npc.freelance.tasks*50)} earned today</p>`:''}
      ${rel ? `<div class="relationship-meters"><span><small>TRUST</small><strong>${Math.round(rel.trust)}</strong></span><span><small>AFFECTION</small><strong>${Math.round(rel.affection)}</strong></span><span><small>STATUS</small><strong>${esc(rel.status)}</strong></span></div>` : '<p class="muted">Every neighbour has their own life. Say hello to become part of it.</p>'}
      <div class="person-buttons">${button(icon('pin') + ' Find resident', 'locate-resident', 'btn', `data-id="${esc(npc.id)}"`)}${button(`${icon('chat')} ${hasMessages ? 'Continue conversation' : 'Say hello'}`, 'person-chat', 'btn btn-primary', pending || !nearby && !hasContact ? 'disabled' : '')}${!hasContact ? button(`${icon('phone')} Ask for number`, 'contact', 'btn', !contactNearby ? 'disabled aria-describedby="contact-hint"' : '') : button(`${icon('phone')} Message`, 'person-phone', 'btn')}</div>
      ${!hasContact && !isPlayer ? `<p class="contact-hint" id="contact-hint">Number dena ${esc(npc.name.split(' ')[0])} ki apni marzi hai — personality aur bharosa dekh kar decide karega/karegi.</p>` : ''}
      ${nearby || hasMessages || pending ? `<div class="nearby-conversation"><div class="message-list nearby-message-list" id="nearby-message-list" role="log" aria-label="Conversation with ${esc(npc.name)}" aria-live="polite"></div></div>` : ''}
      ${nearby ? `<form class="person-compose" data-form="nearby" data-recipient="${esc(npc.id)}"><input name="text" maxlength="700" placeholder="${pending ? 'Write your next message…' : 'Say something…'}" autocomplete="off" aria-label="Talk to ${esc(npc.name)}" required><button type="submit" aria-label="Speak" ${pending ? 'disabled' : ''}>${pending ? '<span class="spinner"></span>' : icon('send')}</button></form>` : '<p class="nearby-hint">Walk closer to talk in person. Exchange numbers to chat remotely.</p>'}
      ${this.chatErrors.has(npc.id) ? `<p class="chat-error" role="alert">${esc(this.chatErrors.get(npc.id))}</p>` : ''}
      ${!isPlayer && nearby ? this.giftPicker(npc.id,'person') : ''}
      ${!isPlayer && (nearby || hasMessages) ? `<p class="conversation-mode">${esc(this.conversationMode('nearby'))}</p>` : ''}
      ${!isPlayer ? renderRelationshipControls(this.state!,p,npc) : ''}
      ${memories.length ? `<div class="section-heading"><h3>Shared history</h3></div><ul class="memory-list">${memories.slice(-4).reverse().map(memory => `<li>${esc(memory)}</li>`).join('')}</ul>` : ''}`);
    this.renderMessages(npc.id, '#nearby-message-list');
    this.renderAvatars();
  }

  private onClick = (event: Event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]'); if (!target) return;
      if ((target as HTMLButtonElement).disabled) return; const action = target.dataset.action!; if(!['app','phone-home','phone','inventory','town-view','help'].includes(action)&&!action.startsWith('gram-')&&!action.startsWith('dating-')&&!action.startsWith('store-')&&!action.startsWith('gmail-')&&!action.startsWith('aid-')){this.pendingBtn=target as HTMLButtonElement; this.pendingBtn.disabled=true; setTimeout(()=>this.pendingBtn?.removeAttribute('disabled'),4000);} 
    const p = this.player, s = this.state;
    if (action.startsWith('gram-') && s && p) {
      handleGramAction(action, target.dataset, {
        state: s, player: p,
        send: cmd => this.api.send(cmd),
        toast: text => this.toast(text),
        rerender: () => this.renderPhone(true),
        waypoint: (buildingId, x, y, label) => {
          if (buildingId && building(buildingId)) this.waypoint(buildingId);
          else { dispatch('waypoint', { x, y, zone: 'town', kind: 'pin', label }); this.togglePhone(false); }
        },
      });
      return;
    }
    if (action.startsWith('dating-') && s && p) {
      handleDatingAction(action, target.dataset, {
        state: s, player: p,
        send: cmd => this.api.send(cmd),
        toast: text => this.toast(text),
        rerender: () => this.renderPhone(true),
        openGram: (actorId, handle) => {
          gramUiState.profileActorId = actorId;
          gramUiState.searchQuery = handle;
          gramUiState.tab = 'profile';
          this.navigate('indoregram');
        },
        waypoint: (buildingId, x, y, label) => {
          if (buildingId && building(buildingId)) this.waypoint(buildingId);
          else { dispatch('waypoint', { x, y, zone: 'town', kind: 'pin', label }); this.togglePhone(false); }
        },
      });
      return;
    }
    switch (action) {
      case 'dialer-tab': dialerUiState.tab=(target.dataset.tab||'contacts') as DialerTab; this.renderPhone(true); break;
      case 'dialer-clear-search': dialerUiState.query=''; this.renderPhone(true); break;
      case 'dialer-expand': dialerUiState.expandedId=dialerUiState.expandedId===target.dataset.id?'':(target.dataset.id||''); this.renderPhone(true); break;
      case 'dialer-key': dialerUiState.number=dialerKeyPress(dialerUiState.number,target.dataset.key||''); this.renderPhone(true); break;
      case 'dialer-fire': this.waypoint('firestation'); this.toast('🚒 101 · Nagar Fire Station marked — crew wahi se niklegi. Aag dikhe to turant batao.'); break;
      case 'dialer-call': {
        const emergency=emergencyForNumber(dialerUiState.number);
        if(emergency==='police'||emergency==='ambulance'){void this.socialCommand({type:'emergencyCall',service:emergency,targetId:this.emergencyTarget(emergency)?.id});break;}
        if(emergency==='fire'){this.waypoint('firestation');this.toast('🚒 101 · Nagar Fire Station marked.');break;}
        const match=p?t9Matches(dialerUiState.number,this.actors.filter(a=>p.contacts.includes(a.id)))[0]:undefined;
        if(match){dialerUiState.number='';this.navigate('chats',match.id);}
        else this.toast('Ye number contacts me nahi mila — naam ke T9 digits try karo.');
        break;
      }
      case 'emergency-call': {
        const service=target.dataset.service;
        if(service==='police'||service==='ambulance')void this.socialCommand({type:'emergencyCall',service,targetId:this.emergencyTarget(service)?.id});
        break;
      }
      case 'phone': this.togglePhone(); break;
      case 'inventory': this.toggleBag(); break;
      case 'bag-filter': this.bagFilter=(target.dataset.filter as typeof this.bagFilter)||'all'; this.renderBag(true); break;
      case 'buy-drink': this.api.send({type:'buyDrink',item:target.dataset.item,quantity:1,consume:target.dataset.consume==='1'}); break;
      case 'nightlife-stand': this.api.send({type:'nightlifeStand'}); this.shopPanel.close(); break;
      case 'drink': this.api.send({type:'drink',item:target.dataset.item}); break;
      case 'dance': this.api.send({type:'dance'}); this.shopPanel.close(); this.togglePhone(false); break;
      case 'leave-venue': this.api.send({type:'leaveVenue'}); this.shopPanel.close(); this.togglePhone(false); break;
      case 'book-taxi-home': if(p){this.api.send({type:'bookTaxi',destinationId:p.home,tier:taxiUiState.tier});this.shopPanel.close();this.handleTaxiBooked(building(p.home)?.name || 'Home');} break;
      case 'taxi-dest': taxiUiState.destinationId=target.dataset.destinationId||''; this.renderPhone(true); break;
      case 'taxi-tier': taxiUiState.tier=(target.dataset.tier||'mini') as typeof taxiUiState.tier; this.renderPhone(true); break;
      case 'taxi-clear-search': taxiUiState.searchQuery=''; this.renderPhone(true); break;
      case 'taxi-map-zoom-in': zoomTaxiMap(1.4); this.renderPhone(true); break;
      case 'taxi-map-zoom-out': zoomTaxiMap(1/1.4); this.renderPhone(true); break;
      case 'taxi-map-recenter': recenterTaxiMap(); this.renderPhone(true); break;
      case 'taxi-nudge': { const ride=s?.taxiRides?.find(r=>r.passengerId===p?.id&&activeTaxiRide(r)); if(ride)taxiUiState.nudgedRideId=ride.id; this.api.send({type:'taxiNudge'}); this.toast('📣 Driver ko nudge bhej diya — jaldi aao bhaiya!'); this.renderPhone(true); break; }
      case 'book-taxi': this.api.send({type:'bookTaxi',destinationId:target.dataset.destinationId,tier:target.dataset.tier||taxiUiState.tier}); this.handleTaxiBooked(building(target.dataset.destinationId || '')?.name || 'your destination'); break;
      case 'taxi-board': this.api.send({type:'taxiBoard'}); break;
      case 'taxi-otp': { const ride=s?.taxiRides?.find(r=>r.passengerId===p?.id&&activeTaxiRide(r));
        if(ride&&target.dataset.otp!==ride.otp)taxiUiState.otpWrong=`${ride.id}:${target.dataset.otp}`;
        else taxiUiState.otpWrong='';
        this.api.send({type:'taxiBoard',otp:target.dataset.otp}); this.renderPhone(true); break; }
      case 'taxi-cancel': this.api.send({type:'taxiCancel'}); break;
      case 'gig-online': this.api.send({type:'gigOnline',mode:target.dataset.mode}); break;
      case 'gig-offline': this.api.send({type:'gigOffline'}); break;
      case 'gig-accept': this.api.send({type:'gigAccept',offerId:target.dataset.id}); break;
      case 'gig-skip': this.api.send({type:'gigSkip',offerId:target.dataset.id}); break;
      case 'gig-verify-otp': this.api.send({type:'gigVerifyOtp',otp:gigUiState.otp}); break;
      case 'gig-buy-vehicle': dispatch('waypoint',{...(building('garage')?.door||{x:0,y:0}),zone:'town',kind:'pin',label:'Patel Motors'}); this.togglePhone(false); break;
      case 'taxi-stop': this.api.send({type:'taxiStop'}); break;
      case 'taxi-pickup-waypoint': {
        const ride=s?.taxiRides?.find(ride=>ride.id===p?.taxiRideId);
        if(ride){dispatch('waypoint',{...ride.pickup,zone:'town',kind:'pin',label:'Taxi pickup'});this.togglePhone(false);}break;
      }
      case 'underworld-order': this.api.send({ type:'underworldOrder', item:target.dataset.item, quantity:1 }); break;
      case 'underworld-sell': this.api.send({ type:'underworldSell', item:target.dataset.item, quantity:1 }); break;
      case 'underworld-gate': this.api.send({ type:'underworldGate', action:target.dataset.gateAction }); break;
      case 'underworld-waypoint': dispatch('waypoint', { ...SECRET_ENTRANCE, zone:'town', kind:'underworld', label:'💀 Rang Tailors · secret side gate' }); this.togglePhone(false); break;
      case 'gang-recruit': {
        const gang=gangDefinition(target.dataset.gangId);if(!gang)break;
        if(target.dataset.gangAction==='join'&&!this.gangConsents.has(gang.id))break;
        this.api.send({type:'gangRecruit',gangId:gang.id,action:target.dataset.gangAction});break;
      }
      case 'gang-job': this.api.send({type:'gangJob',kind:target.dataset.kind,action:target.dataset.gangAction});break;
      case 'gang-gate': this.api.send({type:'gangGate',gangId:target.dataset.gangId,action:target.dataset.gateAction});break;
      case 'gang-leave': this.api.send({type:'gangLeave'});this.gangConsents.clear();break;
      case 'gang-route': {
        const gang=gangDefinition(target.dataset.gangId);if(!gang||!p||!s)break;
        if(target.dataset.route==='recruiter'){
          const recruiter=s.npcs[gang.recruiterId];if(recruiter)this.locate(recruiter,recruiter.name,'resident',recruiter.id);
        }else if(p.discoveredGangs?.includes(gang.id)||p.gangCareer?.gang===gang.id){
          const station=target.dataset.route;
          const waypoint=station==='lab'||station==='stash'||station==='stairs'?gangStationWaypoint(s,p,gang.id,station):gangWaypoint(gang.id);
          if(waypoint){dispatch('waypoint',waypoint);this.togglePhone(false);}
        }break;
      }
      case 'gang-target-route': {
        const actor=target.dataset.id&&this.actor(target.dataset.id);if(actor)this.locate(actor,actor.name,'resident',actor.id);break;
      }
      case 'gang-clash-route': {
        const mission=p?.gangMission,clash=mission?.kind==='clash'&&s?.gangs?.clashes?.find(item=>item.id===mission.clashId);
        if(!clash||!mission)break;
        if(clash.status==='resolved'){
          const waypoint=gangStationWaypoint(s!,p!,mission.gang,'stash');
          if(waypoint){dispatch('waypoint',waypoint);this.togglePhone(false);}
        }else {dispatch('waypoint',{...clash.point,zone:'town',kind:'pin',label:'Assigned gang confrontation'});this.togglePhone(false);}
        break;
      }
      case 'gang-strike': {
        if(p&&s){const rival=gangClashTarget(s,p);if(rival)this.api.send({type:'crime',kind:'assault',targetId:rival.id});}break;
      }
      case 'break-in': this.api.send({ type:'breakIn', buildingId:target.dataset.buildingId, tool:target.dataset.tool }); this.togglePhone(false); break;
      case 'cancel-break-in': this.api.send({ type:'cancelBreakIn' }); break;
      case 'search-loot': this.api.send({ type:'searchLoot' }); break;
      case 'use-item': this.api.send({ type:'useItem', item:target.dataset.item }); break;
      case 'town-view': if (this.bagOpen) this.toggleBag(false); if (this.phoneOpen) this.togglePhone(false); dispatch('toggle-town-view'); break;
      case 'phone-home': this.chatId = ''; gmailUiState.selectedId = ''; this.navigate('home'); break;
      case 'counter-service': if (target.dataset.service === 'bank') this.openShopPanel('bank'); else this.openShopPanel('shop'); break;
      case 'gmail-open': gmailUiState.selectedId = target.dataset.id || ''; if (gmailUiState.selectedId) this.markEmailRead(gmailUiState.selectedId); this.renderPhone(); break;
      case 'gmail-back': gmailUiState.selectedId = ''; this.renderPhone(); break;
      case 'gmail-filter': gmailUiState.filter = (target.dataset.filter || 'all') as GmailFilter; this.renderPhone(true); break;
      case 'gmail-clear-search': gmailUiState.query = ''; this.renderPhone(true); break;
      case 'gmail-star': { const id = target.dataset.id || ''; if (gmailUiState.starred.has(id)) gmailUiState.starred.delete(id); else gmailUiState.starred.add(id); this.renderPhone(true); break; }
      case 'gmail-archive': gmailUiState.archived.add(target.dataset.id || ''); gmailUiState.selectedId = ''; this.toast('Email archived.'); this.renderPhone(); break;
      case 'gmail-toggle-unread': { const id = target.dataset.id || ''; if (this.readEmailIds.has(id)) { this.readEmailIds.delete(id); try { localStorage.setItem(`indore-read-email:${encodeURIComponent(this.playerId)}`, JSON.stringify([...this.readEmailIds])); } catch {} this.updateUnreadEmails(); } else this.markEmailRead(id); this.renderPhone(true); break; }
      case 'gmail-quick': { const id = target.dataset.id || ''; const text = target.dataset.text || ''; this.drafts.set(`work-email:${id}`, text); const box = target.closest('.gmail-thread')?.querySelector<HTMLTextAreaElement>('textarea[name=text]'); if (box) { box.value = text; box.focus(); } this.renderPhone(true); break; }
      case 'read-work-email': target.closest('details')?.setAttribute('open',''); break;
      case 'overtime-respond': this.api.send({type:'overtimeRespond',emailId:target.dataset.emailId,accept:target.dataset.accept==='1'}); break;
      case 'recharge-buy': this.toast('Recharge ho raha hai…'); this.api.send({type:'rechargeBuy',...(target.dataset.pack!==undefined?{pack:Number(target.dataset.pack)}:{})}); break;
case 'gang-download': { const gang=(this.player as any)?.gangCareer?.gang; const check=canDownloadApp(this.playerId,(gang||'')+'_app',this.gangInstalledIds(),localStorage,this.serverPhoneApps()); if(!check.ok){this.toast(`Not enough storage — free ${formatStorage(check.shortMB)} first. Delete an app in Settings > Storage.`);break;} this.api.send({type:'appDownload',gang}); break; }
case 'delete-app': { const id=target.dataset.app||''; const label=apps.find(a=>a.id===id)?.label||id; uninstallPhoneApp(this.playerId,id); this.api.send({type:'phoneAppUninstall',app:id}); this.toast(`${label} deleted. ${formatStorage(phoneAppSizeMB(id))} freed.`); if(this.phoneOpen)this.renderPhone(true); break; }
case 'delete-gang-app': { const id=target.dataset.app||''; this.api.send({type:'gangAppUninstall',gang:id.replace(/_app$/,'')}); this.toast(`Gang app deleting. ${formatStorage(phoneAppSizeMB(id))} will be freed.`); break; }
case 'gang-unlock': {const el=document.querySelector('#gang-code') as HTMLInputElement|null; this.api.send({type:'gangAppUnlock',gang:(this.player as any)?.gangCareer?.gang,code:el?.value||sessionStorage.getItem('gang-code')||''}); break;}
case 'gang-role-produce': this.api.send({type:'gangRole',role:'produce'}); break;
case 'gang-role-sell': this.api.send({type:'gangRole',role:'sell'}); break;
case 'gang-heist-yes': this.api.send({type:'gangHeistRespond',accept:true}); break;
case 'gang-heist-no': this.api.send({type:'gangHeistRespond',accept:false}); break;
      case 'rangdari-demand': this.api.send({type:'rangdari',targetId:target.dataset.targetId}); break;
      case 'rangdari-respond': this.api.send({type:'rangdariRespond',incidentId:target.dataset.incidentId,action:target.dataset.rangdariAction}); if(this.phoneOpen)this.togglePhone(false); break;
      case 'rangdari-collect': {
        const targetId=target.dataset.targetId||'';
        if(p&&s&&nearRangdariTarget(s,p,targetId)){this.api.send({type:'rangdari',targetId});this.togglePhone(false);}
        else{const def=RANGDARI_TARGETS.find(t=>t.id===targetId);if(def){dispatch('waypoint',{...def.point,zone:'town',kind:'pin',label:'Rangdari · '+def.name});this.togglePhone(false);this.toast('Waypoint set — stand beside '+def.name+' and demand rangdari (R).');}}
        break;
      }
      case 'rangdari-live-waypoint': {
        const incident=s?.incidents.find(i=>i.id===target.dataset.incidentId);
        if(incident){dispatch('waypoint',{x:incident.x,y:incident.y,zone:incident.zone,kind:'pin',label:'Live rangdari shake-down'});this.togglePhone(false);}
        break;
      }
case 'download-app': this.startAppDownload(target.dataset.app||''); break;
case 'cancel-download': this.cancelAppDownload(target.dataset.app||''); break;
case 'store-open': this.storeDetailId=target.dataset.app||''; this.renderPhone(); break;
case 'store-back': this.storeDetailId=''; this.renderPhone(); break;
case 'store-category': this.storeCategory=target.dataset.category||'All'; this.renderPhone(true); break;
case 'store-uninstall': {const id=target.dataset.app||'';uninstallPhoneApp(this.playerId,id);this.api.send({type:'phoneAppUninstall',app:id});this.toast(`${playStoreApp(id)?.name||id} uninstalled. ${formatSize(playStoreApp(id)?.sizeMb||0)} freed.`);this.renderPhone(true);break;}
      case 'app': {
        const app = target.dataset.app as App;
        // In-person counter service opens the world panel, never the phone.
        if (target.dataset.inPerson === 'true' && app === 'bank') { this.openShopPanel('bank'); break; }
        if (this.shopPanel.isOpen && app === 'travel') { this.toast('Your taxi is on its way. Wait outside the venue.'); break; }
        this.navigate(app, target.dataset.id, target.dataset.inPerson === 'true'); break;
      }
      case 'help': this.helpOpen = !this.helpOpen; $('#help-panel')!.hidden = !this.helpOpen; break;
      case 'toggle-ribbon': {
        const details = $('#ribbon-details', this.mountedElement)!, open = details.hidden;
        details.hidden = !open; this.attribute(target, 'aria-expanded', String(open)); break;
      }
      case 'close-controls-hint': { $('#first-run-controls', this.mountedElement)!.hidden = true; if(this.firstRunHintTimer)clearTimeout(this.firstRunHintTimer); break; }
      case 'invite': void this.copyInvite(); break;
      case 'interact': dispatch('game-action'); break;
      case 'vehicle': dispatch('game-vehicle'); break;
      case 'enter-vehicle': this.api.send({ type: 'vehicle', vehicleId: target.dataset.id }); break;
      case 'vehicle-service': this.api.send({ type: target.dataset.service === 'repair' || target.dataset.service === 'repairCancel' ? target.dataset.service : 'refuel', vehicleId: target.dataset.id }); break;
      case 'vehicle-purchase': {
        const modelId = target.dataset.modelId || '';
        if (s && p) { const status = vehiclePurchaseStatus(s,p,modelId); if (status.ready) this.api.send({ type:'vehiclePurchase',modelId }); else this.toast(status.reason); }
        break;
      }
      case 'pet': this.api.send({ type: 'pet', animalId: target.dataset.id, mode: target.dataset.mode || undefined }); break;
      case 'clothing-buy': {
        if (s && p) {
          const problem = this.api.getConnection() === 'connected' ? tailorPurchaseProblem(s, p) : 'Reconnect to buy clothing.';
          if (problem) this.toast(problem);
          else this.api.send({ type: 'clothingBuy', outfitId: target.dataset.outfitId });
        }
        break;
      }
      case 'clothing-wear': this.api.send({ type: 'clothingWear', outfitId: target.dataset.outfitId || '' }); break;
      case 'locate-resident': { const resident = this.actor(target.dataset.id!); if(resident && this.locate(resident,resident.name,'resident',resident.id)) this.selectPerson(''); break; }
      case 'restaurant-menu': this.togglePhone(false); dispatch('restaurant-menu'); break;
      case 'order-food': case 'food-add': {
        if(this.foodSubmitting)break;
        const item=target.dataset.item||'',quantity=this.foodCart.get(item)||0,portions=[...this.foodCart.values()].reduce((sum,value)=>sum+value,0);
        if(item&&portions<5){this.foodCart.set(item,quantity+1);foodUiState.cartOpen=true;this.renderPhone(true);} break;
      }
      case 'remove-food': case 'food-dec': { if(this.foodSubmitting)break;const item=target.dataset.item||'',quantity=this.foodCart.get(item)||0;if(quantity>1)this.foodCart.set(item,quantity-1);else this.foodCart.delete(item);this.renderPhone(true);break; }
      case 'food-category': foodUiState.category=target.dataset.category||'All'; this.renderPhone(true); break;
      case 'food-venue': if(!this.foodSubmitting){foodUiState.kitchenId=target.dataset.id||'cafe';foodUiState.category='All';this.foodCart.clear();foodUiState.cartOpen=false;this.renderPhone(true);} break;
      case 'food-pureveg': foodUiState.pureVegOnly=!foodUiState.pureVegOnly; this.renderPhone(true); break;
      case 'food-clear-search': foodUiState.searchQuery=''; this.renderPhone(true); break;
      case 'food-cart-open': foodUiState.cartOpen=!foodUiState.cartOpen; this.renderPhone(true); break;
      case 'food-tip-toggle': foodUiState.tip=Number(target.dataset.tip||0); this.renderPhone(true); break;
      case 'food-track-toggle': foodUiState.trackExpanded=!foodUiState.trackExpanded; this.renderPhone(true); break;
      case 'food-ping-rider': this.api.send({type:'foodPing'}); break;
      case 'food-tip-rider': this.api.send({type:'foodTip',amount:15}); break;
      case 'food-rate': this.api.send({type:'foodRate',stars:Number(target.dataset.stars||5)}); break;
      case 'food-rate-dismiss': foodUiState.ratingDismissedFor=target.dataset.id||''; this.renderPhone(true); break;
      case 'checkout-food': {
        if(!this.state||!this.player)break;
        const items=[...this.foodCart].filter(([,quantity])=>quantity>0).map(([item,quantity])=>({item,quantity}));
        if(items.length)void this.checkoutFood(items);break;
      }
      case 'locate-pet': { const animal = s?.animals.find(a => a.id === target.dataset.id); if (animal) this.locate(animal, animal.name, 'pet', animal.id); break; }
      case 'locate-vehicle': { const vehicle = s?.vehicles.find(v => v.id === target.dataset.id); if (vehicle) this.locate(vehicle, vehicle.name, 'vehicle', vehicle.id); break; }
      case 'close-person': this.selectPerson(''); break;
      case 'select-person': this.selectPerson(target.dataset.id!); this.togglePhone(false); break;
      case 'open-chat': if(target.dataset.id)this.readChats.set(target.dataset.id,this.latestMessage(target.dataset.id)?.at??0); this.navigate('chats', target.dataset.id); break;
      case 'call-contact': {
        const match = this.state?.dating?.matches.find(m => !m.blockedBy && m.participantIds.includes(this.playerId) && m.participantIds.includes(target.dataset.id || ''));
        if (match) { datingUiState.matchId = match.id; datingUiState.callOpen = true; datingUiState.tab = 'matches'; this.navigate('dating'); }
        else if(target.dataset.id&&p?.contacts.includes(target.dataset.id)){this.navigate('chats',target.dataset.id);this.toast('Call plan chat se banao — meeting bhi yahi se set hogi.');}
        else this.toast('DilSe match nahi mila — pehle DilSe chat kholo.');
        break;
      }
      case 'chat-list': this.chatId = ''; this.renderPhone(); break;
      case 'messages-filter': messagesUiState.filter=(target.dataset.filter as MessageFilter)||'all'; this.renderPhone(true); break;
      case 'smart-reply': if(target.dataset.text && !this.pendingChat.has(this.chatId)) void this.sendChat(this.chatId, target.dataset.text, 'phone'); break;
      case 'person-phone': this.navigate('chats', this.selectedNpc); break;
      case 'person-chat': {
        const resident = this.actor(this.selectedNpc);
        const nearby = p && resident && p.zone === resident.zone && Math.hypot(p.x - resident.x, p.y - resident.y) <= 5;
        if (!nearby) { if (p?.contacts.includes(this.selectedNpc)) this.navigate('chats', this.selectedNpc); break; }
        const hasMessages = s?.messages.some(m => m.from === p.id && m.to === resident.id || m.from === resident.id && m.to === p.id);
        if (!hasMessages) void this.sendChat(resident.id, `Hi, I'm ${p.name}. How's your day going?`, 'nearby');
        $<HTMLInputElement>('[data-form=nearby] input')?.focus(); break;
      }
      case 'contact': this.api.send({ type: 'contact', npcId: this.selectedNpc }); break;
      case 'relationship': void this.socialCommand({type:'relationship',npcId:this.selectedNpc,action:target.dataset.social}); break;
      case 'social-respond': void this.socialCommand({type:'invitationRespond',invitationId:target.dataset.id,accept:target.dataset.accept==='true'}); break;
      case 'social-influence': this.api.send({type:'socialInfluence',npcId:target.dataset.id||this.selectedNpc,action:target.dataset.social}); break;
      case 'social-plan-cancel': this.api.send({type:'socialPlanCancel',planId:target.dataset.id}); break;
      case 'work-leave': this.api.send({type:'workLeave',kind:target.dataset.kind,daysAhead:Number(target.dataset.days||0)}); break;
      case 'social-date-cancel': void this.socialCommand({type:'dateCancel',dateId:target.dataset.id}); break;
      case 'social-move-out': void this.socialCommand({type:'moveOut'}); break;
      case 'social-share': void this.socialCommand({type:'financialSharing',action:'propose',npcId:target.dataset.id}); break;
      case 'social-sharing-end': void this.socialCommand({type:'financialSharing',action:'end'}); break;
      case 'gift-toggle': {const k=(target.dataset.id||'')+(this.phoneOpen?'phone':'person');this.giftOpenFor=this.giftOpenFor===k?'':k;this.renderPerson();if(this.phoneOpen)this.renderPhone();break;}
      case 'give-gift': {const qty=Number(target.closest('.gift-row')?.querySelector<HTMLSelectElement>('[data-gift-qty]')?.value||1);this.api.send({type:'giveGift',targetId:target.dataset.id||this.selectedNpc,item:target.dataset.item,quantity:qty,via:target.dataset.via||'person'});break;}
      case 'propose-marriage': void this.socialCommand({type:'proposeMarriage',targetId:target.dataset.id||this.selectedNpc,venueId:'rajwada'}); break;
      case 'household-upgrade': void this.socialCommand({type:'householdUpgrade',homeId:target.dataset.id||'home_sale'}); break;
      case 'have-child': this.api.send({type:'haveChild'}); break;
      case 'adopt-child': this.api.send({type:'haveChild',adopt:true}); break;
      case 'continue-legacy': this.api.send({type:'continueLegacy',childId:target.dataset.id}); break;
      case 'job': this.toast('Application bhej di — manager confirm karega…'); this.api.send({ type: 'job', role: target.dataset.role }); break;
      case 'tech-job': this.toast('Application bhej di — manager confirm karega…'); this.api.send({ type: 'job', role: 'coder', venueId: target.dataset.venue, shiftIndex: Number(target.dataset.shift || 0), jobTitle: target.dataset.title }); break;
      case 'apply-opening': this.api.send({ type: 'applyJobOpening', openingId: target.dataset.id }); break;
      case 'mail-filter': mailUiState.filter=(target.dataset.filter||'all') as MailFilter; this.renderPhone(true); break;
      case 'mail-clear-search': mailUiState.query=''; this.renderPhone(true); break;
      case 'mail-quick-reply': if(target.dataset.emailId){const text=target.dataset.text||'';this.drafts.set('work-email:'+target.dataset.emailId,text);const box=target.closest('article,details,section')?.querySelector<HTMLTextAreaElement>('textarea[name=text]');if(box){box.value=text;box.focus();}this.renderPhone(true);} break;
      case 'wp-filter': workplaceUiState.jobFilterTab=(target.dataset.filter||'all') as JobFilterTab; this.renderPhone(true); break;
      case 'wp-clear-search': workplaceUiState.jobSearchQuery=''; this.renderPhone(true); break;
      case 'wp-expand': workplaceUiState.expandedRoleId=workplaceUiState.expandedRoleId===target.dataset.role?'':(target.dataset.role||''); this.renderPhone(true); break;
      case 'wp-pf-toggle': workplaceUiState.pfDetailsOpen=!workplaceUiState.pfDetailsOpen; this.renderPhone(true); break;
      case 'work': this.api.send({ type: 'work' }); break;
      case 'work-waypoint': if (p && s) this.waypoint(workplaceStatus(p,s).destination || p.delivery || p.workplace, true); break;
      case 'remote-work-waypoint': if (p) { const destination = buildingWaypoint(p.home,'work'); if(destination) { dispatch('waypoint',destination); this.togglePhone(false); this.toast('Home laptop marked. Start a task there during your shift.'); } } break;
      case 'home-waypoint': if (p) this.waypoint(p.home); break;
      case 'waypoint': this.waypoint(target.dataset.id!, target.dataset.followJob === 'true'); break;
      case 'clear-waypoint': dispatch('waypoint', undefined); if(this.app==='map')this.renderPhone(true); break;
      case 'map-select': { indoreMapsState.selectedId=target.dataset.id||''; indoreMapsState.sheetExpanded=false; const b=TOWN.buildings.find(v=>v.id===indoreMapsState.selectedId); if(b){indoreMapsState.followPlayer=false;indoreMapsState.panX=b.x+b.w/2;indoreMapsState.panY=b.y+b.h/2;if(indoreMapsState.zoom<1.6)indoreMapsState.zoom=1.6;} this.renderPhone(true); break; }
      case 'map-close-place': indoreMapsState.selectedId=''; this.renderPhone(true); break;
      case 'map-category': indoreMapsState.category=(target.dataset.id||'all') as MapCategory; this.renderPhone(true); break;
      case 'map-clear-search': indoreMapsState.query=''; this.renderPhone(true); break;
      case 'map-zoom-in': zoomMapAt(indoreMapsState,1.4); this.renderPhone(true); break;
      case 'map-zoom-out': zoomMapAt(indoreMapsState,1/1.4); this.renderPhone(true); break;
      case 'map-recenter': { const pt=p&&townPoint(p); indoreMapsState.followPlayer=true; if(pt){indoreMapsState.panX=pt.x;indoreMapsState.panY=pt.y;} this.renderPhone(true); break; }
      case 'map-explore': indoreMapsState.sheetExpanded=!indoreMapsState.sheetExpanded; this.renderPhone(true); break;
      case 'cycle-speed':
        if (s && p && s.hostId === p.id) this.api.send({ type: 'time', speed: nextGameSpeed(s.speed) });
        break;
      case 'speed': this.api.send({ type: 'time', speed: Number(target.dataset.speed) }); break;
      case 'eat': this.api.send({ type: 'eat', item: target.dataset.item }); break;
      case 'buy': this.api.send({ type: 'buy', item: target.dataset.item, quantity: 1 }); break;
      case 'crime': this.api.send({ type: 'crime', kind: target.dataset.kind, targetId: ['assault', 'shoot'].includes(target.dataset.kind || '') ? this.selectedNpc || undefined : undefined }); break;
      case 'gang': this.api.send({ type: 'gang', action: target.dataset.gangAction, npcId: target.dataset.id }); break;
      case 'surrender': this.api.send({ type: 'surrender' }); break;
      case 'court': this.api.send({ type: 'courtChoice', choice: target.dataset.choice }); break;
      case 'court-expunge': this.api.send({ type: 'courtExpunge' }); break;
      case 'property': this.api.send({ type: 'property', buildingId: target.dataset.id }); break;
      case 'pay-bill': this.api.send({type:'payBill',billId:target.dataset.billId,source:target.dataset.source}); break;
      case 'aid': this.api.send({ type: 'aid' }); break;
      case 'aid-tab': case 'aid-ledger-filter': if(handleAidAction(action,target.dataset))this.renderPhone(true); break;
      case 'aid-bed': this.api.send({ type: 'aidBed' }); break;
      case 'aid-job-help': this.api.send({ type: 'aidJobHelp' }); break;
      case 'vote':
      case 'vote-party': {
        const party = target.dataset.party;
        if (party !== 'bjp' && party !== 'congress') break;
        if (target.dataset.voteSource === 'hud' && !this.currentVotingPrompt()?.canVote) break;
        this.castVote(party);
        break;
      }
      case 'home-furniture-filter': homeUiState.homeFurnitureFilter=(target.dataset.filter||'all') as HomeFurnitureFilter; this.renderPhone(true); break;
      case 'furniture': homeUiState.selectedFurnitureId=target.dataset.kind||''; this.startFurniture(target.dataset.kind!); break;
      case 'move-furniture': { const prop = this.state?.furniture[p?.home || '']?.find(x => x.id === target.dataset.id); if (prop) this.startFurniture(prop.kind, prop.id, prop.rotation); break; }
      case 'rotate-furniture': { const prop = this.state?.furniture[p?.home || '']?.find(x => x.id === target.dataset.id); if (prop) this.api.send({ type: 'furniture', action: 'move', propId: prop.id, x: prop.x, y: prop.y, rotation: ((prop.rotation || 0) + 90) % 360 }); break; }
      case 'remove-furniture': this.api.send({ type: 'furniture', action: 'remove', propId: target.dataset.id }); break;
      case 'cancel-furniture': this.cancelFurniture(); break;
      case 'meeting-form': { const el = $('#meeting-form')!; el.hidden = !el.hidden; break; }
    }
  };
  private onSubmit = (event: SubmitEvent) => {
    const form = (event.target as HTMLElement).closest<HTMLFormElement>('form[data-form]'); if (!form) return;
    event.preventDefault(); const data = new FormData(form), text = String(data.get('text') || '').trim();
    if (form.dataset.form?.startsWith('gram-') && this.state && this.player) {
      handleGramSubmit(form, {
        state: this.state, player: this.player,
        send: cmd => this.api.send(cmd),
        toast: text2 => this.toast(text2),
        rerender: () => this.renderPhone(true),
        waypoint: (buildingId, x, y, label) => {
          if (buildingId && building(buildingId)) this.waypoint(buildingId);
          else { dispatch('waypoint', { x, y, zone: 'town', kind: 'pin', label }); this.togglePhone(false); }
        },
      });
      return;
    }
    if (form.dataset.form?.startsWith('dating-') && this.state && this.player) {
      handleDatingSubmit(form, {
        state: this.state, player: this.player,
        send: cmd => this.api.send(cmd),
        toast: text2 => this.toast(text2),
        rerender: () => this.renderPhone(true),
        waypoint: (buildingId, x, y, label) => {
          if (buildingId && building(buildingId)) this.waypoint(buildingId);
          else { dispatch('waypoint', { x, y, zone: 'town', kind: 'pin', label }); this.togglePhone(false); }
        },
      });
      return;
    }
    switch (form.dataset.form) {
      case 'joint-transfer': void this.socialCommand({type:'jointTransfer',accountId:form.dataset.accountId,action:(event.submitter as HTMLButtonElement)?.value||'deposit',amount:Number(data.get('amount'))}); break;
      case 'work-email': if(text)void this.sendWorkEmail(String(data.get('emailId')),text);break;
      case 'chat': if (text && !this.pendingChat.has(this.chatId)) { this.drafts.delete('chat:'+this.chatId); form.reset(); void this.sendChat(this.chatId, text, 'phone'); } break;
      case 'nearby': if (text && !this.pendingChat.has(this.selectedNpc)) { form.reset(); void this.sendChat(this.selectedNpc, text, 'nearby'); } break;
      case 'meeting': {
        if (!this.state) return;
        const [h, m] = String(data.get('time')).split(':').map(Number);
        let at = Math.floor(this.state.minutes / 1440) * 1440 + h * 60 + m;
        if (at <= this.state.minutes + 10) at += 1440;
        this.api.send({ type: 'appointment', npcId: this.chatId, buildingId: String(data.get('buildingId')), at });
        $('#meeting-form')!.hidden = true; break;
      }
      case 'bank': this.api.send({ type: 'bank', action: (event.submitter as HTMLButtonElement)?.value || 'deposit', amount: Number(data.get('amount')) }); break;
      case 'debt': this.api.send({ type: 'payDebt', amount: Number(data.get('amount')) }); break;
      case 'loan': { const amount=Number(data.get('amount')),player=this.player,limit=player?loanLimit(player):0,blocked=player?loanBlockReason(player):null;
        if(blocked)this.toast(blocked);
        else if(!Number.isSafeInteger(amount)||amount<LOAN_MIN)this.toast(`Enter a whole loan amount between ₹${LOAN_MIN} and your ₹${limit} limit.`);
        else if(amount>limit)this.toast(`₹${amount} is over your ₹${limit} loan limit. Apply for ₹${limit} or less.`);
        else this.api.send({ type: 'loanTake', amount, termDays: Number(data.get('termDays')) }); break; }
      case 'loan-prepay': this.api.send({ type: 'loanPrepay', amount: Number(data.get('amount')) }); break;
    }
  };

  private async sendChat(id: string, text: string, channel: 'nearby' | 'phone') {
    if (this.destroyed||!this.state || !id || this.pendingChat.has(id)) return;
    this.chatErrors.delete(id);
    this.pendingChat.set(id, Date.now()); if (this.phoneOpen && this.app === 'chats') this.renderPhone(); this.renderPerson();
    try { await this.api.chat(id, text, channel); }
    catch (error) {
      if(this.destroyed)return;
      const reason = error instanceof Error ? error.message : 'That message could not be delivered.';
      this.chatErrors.set(id, reason); this.toast(reason);
      const form = this.root.querySelector<HTMLFormElement>(`form[data-form="${channel === 'phone' ? 'chat' : 'nearby'}"][data-recipient="${CSS.escape(id)}"]`);
      const input = form?.querySelector<HTMLInputElement>('input[name=text]');
      if (input && !input.value) input.value = text;
      else if (!form) this.drafts.set(`${channel === 'phone' ? 'chat' : 'nearby'}:${id}`, text);
    }
    finally { this.pendingChat.delete(id); if(!this.destroyed){if (this.phoneOpen && this.app === 'chats') this.renderPhone(); this.renderPerson();} }
  }

  private socialPending=false;
  private async socialCommand(command:AcknowledgedCommand){
    if(this.socialPending)return;
    this.socialPending=true;
    try{const result=await this.confirmed(command);this.toast(result.text||(result.ok?'Action confirmed.':'Action declined.'));}
    catch(error){this.toast(error instanceof Error?error.message:'Action not confirmed. Retry after reconnecting.');}
    finally{this.socialPending=false;if(!this.destroyed){this.renderPerson();if(this.phoneOpen)this.renderPhone(true);}}
  }
  private confirmed(command:AcknowledgedCommand):Promise<CommandResult> {
    if(!this.api.request)return Promise.reject(new Error('Reconnect to confirm this action. Your selection is saved.'));
    return this.api.request(command);
  }
  private async checkoutFood(items:{item:string;quantity:number}[]) {
    if(this.destroyed||this.foodSubmitting)return;
    this.foodSubmitting=true;this.renderPhone(true);
    try {
      const result=await this.confirmed({type:'foodOrder',items,tip:foodUiState.tip,kitchenId:foodUiState.kitchenId});
      if(this.destroyed)return;
      if(result.ok){this.foodCart.clear();foodUiState.cartOpen=false;foodUiState.tip=0;}
      else this.toast(result.text||'The order was not accepted. Your selections are saved.');
    }catch(error){if(!this.destroyed)this.toast(error instanceof Error?error.message:'The order was not confirmed. Your selections are saved.');}
    finally{this.foodSubmitting=false;if(!this.destroyed&&this.phoneOpen&&this.app==='food')this.renderPhone(true);}
  }
  private async sendWorkEmail(emailId:string,text:string) {
    if(this.destroyed||this.pendingEmails.has(emailId))return;
    const key=`work-email:${emailId}`;this.drafts.set(key,text);
    if(this.api.getConnection()!=='connected'){this.toast('Reconnect to send a reply. Your draft is saved.');this.renderPhone(true);return;}
    this.pendingEmails.add(emailId);this.renderPhone(true);
    try{
      const result=await this.confirmed({type:'workEmailReply',emailId,text});
      if(this.destroyed)return;
      if(result.ok){
        this.drafts.delete(key);
        const form=this.root.querySelector<HTMLFormElement>(`form[data-form="work-email"][data-recipient="${CSS.escape(emailId)}"]`);
        const input=form?.querySelector<HTMLTextAreaElement>('textarea[name=text]');
        if(input&&input.value.trim()===text)input.value='';
      }else this.toast(result.text||'Your reply was not accepted. Your draft is saved.');
    }catch(error){if(!this.destroyed)this.toast(error instanceof Error?error.message:'The reply was not confirmed. Your draft is saved.');}
    finally{this.pendingEmails.delete(emailId);if(!this.destroyed&&this.phoneOpen&&this.app==='mail')this.renderPhone(true);}
  }

  private waypoint(buildingId: string, followJob = false) {
    const p = this.player;
    const waypoint = buildingWaypoint(buildingId, followJob ? p?.delivery ? 'delivery' : 'work' : buildingId === p?.home ? 'home' : 'place');
    if (!waypoint) return;
    waypoint.followJob = followJob;
    const resolved = this.state && p ? resolveWaypoint(waypoint, this.state, p) : undefined;
    if (!resolved) { this.toast('That destination is not available right now.'); return; }
    dispatch('waypoint', resolved);
    this.togglePhone(false); this.toast('Waypoint set: ' + resolved.label + '. Follow the minimap.');
  }
  private locate(point: { x: number; y: number; zone: string }, name: string, kind?: Waypoint['kind'], targetId?: string) {
    const waypoint = this.state && this.player ? resolveWaypoint({ x: point.x, y: point.y, zone: point.zone, label: name, kind, targetId }, this.state, this.player) : undefined;
    if (!waypoint) { this.toast('The location of ' + name + ' is not available right now.'); return false; }
    dispatch('waypoint', waypoint);
    this.togglePhone(false);
    this.toast(waypoint.meetingPoint ? name + "'s street meeting point marked. Recruitment runs 20:00–06:00." : name + ' marked on your route.');
    return true;
  }
  private cancelFurniture() { $('#placing-banner')!.hidden = true; dispatch('furniture-mode', { kind: '' }); }
  private startFurniture(kind: string, propId?: string, rotation = 0) {
    if (this.player?.zone !== this.player?.home) { this.toast('Go inside your home to arrange furniture.'); return; }
    this.togglePhone(false); dispatch('furniture-mode', { kind, propId, rotation, action: propId ? 'move' : 'buy' }); $('#placing-banner')!.hidden = false;
  }
  private async copyInvite() {
    const code = this.state?.roomId; if (!code) return;
    try { await navigator.clipboard.writeText(code); this.toast(`Invite code copied: ${code}`); }
    catch { this.toast(`Town invite code: ${code}`); }
  }
  public toast(text: string) {
    if(this.destroyed)return;
    const stack = $('#world-notices'); if (!stack || !text) return;
    if ([...stack.children].some(n=>n.textContent===text)) return;
    const node = document.createElement('div'); node.className = 'toast'; node.setAttribute('role', 'status'); node.title = text;
    const mark = document.createElement('span'); mark.className = 'toast-mark'; mark.innerHTML = icon('pin');
    const label = document.createElement('p'); label.textContent = text; node.append(mark, label); stack.appendChild(node);
    while (stack.children.length > 3) stack.firstElementChild?.remove();
    this.noticeLater(()=>{node.classList.add('toast-leave');this.noticeLater(()=>node.remove(),220);},5000);
  }
  private noticeLater(callback:()=>void,delay:number){
    const timer=setTimeout(()=>{this.noticeTimers.delete(timer);if(!this.destroyed)callback();},delay);
    this.noticeTimers.add(timer);
  }
  private setupTouch() {
    const pad = $('#touchpad')!, stick = $('.touch-stick', pad)!;
    const options={signal:this.events.signal};
    const move = (e: PointerEvent) => {
      if (e.pointerId !== this.touchPointer) return;
      const rect = pad.getBoundingClientRect(), max = rect.width * .31;
      const dx = e.clientX - rect.left - rect.width / 2, dy = e.clientY - rect.top - rect.height / 2;
      const length = Math.hypot(dx, dy), scale = length > max ? max / length : 1;
      stick.style.transform = `translate(${dx * scale}px,${dy * scale}px)`;
      dispatch('game-move', { dx: length > 5 ? dx / Math.max(length, max) : 0, dy: length > 5 ? dy / Math.max(length, max) : 0 });
    };
    pad.addEventListener('pointerdown', e => { e.preventDefault(); this.touchPointer = e.pointerId; pad.setPointerCapture(e.pointerId); move(e); },options);
    pad.addEventListener('pointermove', move,options);
    const end = (e: PointerEvent) => { if (e.pointerId !== this.touchPointer) return; this.touchPointer = -1; stick.style.transform = ''; dispatch('game-move', { dx: 0, dy: 0 }); };
    pad.addEventListener('pointerup', end,options); pad.addEventListener('pointercancel', end,options); pad.addEventListener('lostpointercapture', end,options);
    window.addEventListener('blur', () => { this.touchPointer = -1; stick.style.transform = ''; dispatch('game-move', { dx: 0, dy: 0 }); },options);
  }
}
