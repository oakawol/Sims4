import { renderSocialActivity, renderHousehold, renderJointBank, renderRelationshipControls } from './social-ui';
import type { AcknowledgedCommand, Actor, ClientApi, CommandResult, Need, Role, WorldSnapshot, WorldState } from '../shared/types';
import { building, CAREERS, FURNITURE_PRICES, SHOP_ITEMS, TOWN, NPC_POPULATION_COUNT } from '../shared/world';
import './phone.css';
import { productArt } from './item-art';
import { renderNpcDeliveryStatus } from './delivery-status';
import { isWorkstation, workplaceStatus } from '../shared/workplace';
import { vehicleInfo } from './vehicle-art';
import { playerBills, type BillView } from '../shared/bills';
import { employmentDailyPay } from '../shared/employment';
import { FOOD_MENU, SHOP_LOCATIONS, foodDeliveryQuote } from '../shared/restaurant';
import { actorAppearance, actorPortrait } from './actor-art';
import { CONTACT_DISTANCE, contactReadiness } from '../shared/social';
import { buildingWaypoint, gangStationWaypoint, gangWaypoint, navigationView, resolveWaypoint, townPoint, type Waypoint } from './navigation';
import { WorkProgressHud } from './work-progress';
import { RestaurantMenu } from './restaurant-menu';
import { renderShowroomCatalogue, showroomVehicleArt } from './showroom';
import { canDriveVehicle, vehiclePurchaseStatus } from '../shared/vehicle-economy';
import { ownsHome } from '../shared/housing';
import { UNDERWORLD_ITEMS, LOOT_ITEMS, SECRET_ENTRANCE, canSellLoot, nightLockState } from '../shared/underworld';
import './underworld.css';
import { clothingKey, currentOutfit, OUTFITS, tailorPurchaseProblem } from '../shared/clothing';
import { renderTailorCatalogue, renderWardrobeCollection, renderInventoryClothing, renderWorkClothingStatus } from './clothing-ui';
import { renderWorkRewards, workPromotionTitle } from './work-rewards';
import { renderRemoteWork } from './remote-work';
import { gangDefinition, type GangId } from '../shared/gang-world';
import { gangClashTarget, renderGangCareer, renderGangRecruitment } from './gang-ui';
import {playStoreHtml,gangAppHtml} from './gang-phone';import {aidAppHtml} from './aid-app';import {moneyToast} from './money-toast';
import { alcoholLevel, intoxicationLabel, nightlifeVenue, venueHours } from '../shared/nightlife';
import { renderAlcoholStatus, renderDrinkInventory, renderNightlife, renderResidentRoster, residentScheduleSummary } from './nightlife-ui';
import { renderTaxi } from './taxi-ui';
import { medicalJourneyStatus } from './emergency-ui';
import { wantedLevel } from './police-ui';
import { lineOfSight } from '../shared/pathfinding';
import { petAction, petFoodCount, petHunger, petInteractionProblem } from './pet-ui';

type AiRoutes = NonNullable<WorldSnapshot['ai']>['routes'];
type App = 'mail' | 'home' | 'work' | 'contacts' | 'chats' | 'underworld'|'playstore'|'gangapp'|'aid' | 'news' | 'map' | 'house' | 'bank' | 'bills' | 'settings' | 'shops' | 'travel' | 'food' | 'inventory' | 'police' | 'wardrobe' | 'pets' | 'car' | 'tailor' | 'nightlife';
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
];
const apps: { id: App; label: string; title: string; emoji: string; color: string }[] = [
  { id: 'mail', label: 'Email', title: 'Work email', emoji: '✉', color: '#b6cce5' },
  { id: 'work', label: 'Work', title: 'WorkPlace', emoji: '💼', color: '#ffd66f' },
  { id: 'map', label: 'Map', title: 'Town map', emoji: '🗺', color: '#b8e0a3' },
  { id: 'travel', label: 'Travel', title: 'Travel', emoji: '🛺', color: '#f4e781' },
  { id: 'nightlife', label: 'Nightlife', title: 'After hours', emoji: '🍸', color: '#ceaccd' },
  { id: 'food', label: 'Food', title: 'Food', emoji: '🍱', color: '#f4af8b' },
  { id: 'inventory', label: 'Inventory', title: 'Inventory', emoji: '🎒', color: '#c4d8ac' },
  { id: 'shops', label: 'Supplies', title: 'Local shops', emoji: '⚡', color: '#ffcd56' },
  { id: 'house', label: 'Homes', title: 'My home', emoji: '🏡', color: '#e4c09b' },
  { id: 'bank', label: 'Bank', title: 'Paisa', emoji: '₹', color: '#d1eaa6' },
  { id: 'bills', label: 'Bills', title: 'Bills', emoji: '🧾', color: '#f0c77b' },
  { id: 'news', label: 'News', title: 'Indore Post', emoji: '📰', color: '#a9dccb' },
  { id: 'contacts', label: 'Social', title: 'Contacts', emoji: '👥', color: '#b6cce5' },
  { id: 'underworld', label: 'Underworld', title: 'Underworld', emoji: '💀', color: '#b9a5c1' },
  {id:'playstore',label:'Play Store',title:'Play Store',emoji:'▶',color:'#0f9d58'},
  {id:'gangapp',label:'Gang',title:'Gang',emoji:'♟',color:'#7c3aed'},
  {id:'aid',label:'Aid',title:'Community Aid',emoji:'✚',color:'#16a34a'},
  { id: 'chats', label: 'Messages', title: 'Messages', emoji: '💬', color: '#bee8bb' },
  { id: 'police', label: 'Police', title: 'Police', emoji: '⛓', color: '#cec7e7' },
  { id: 'wardrobe', label: 'Wardrobe', title: 'Wardrobe', emoji: '👕', color: '#d7c2e4' },
  { id: 'pets', label: 'Pets', title: 'Pets', emoji: '🐾', color: '#f4c9df' },
  { id: 'car', label: 'Car', title: 'Car', emoji: '🚗', color: '#debd91' },
  { id: 'settings', label: 'Settings', title: 'Town controls', emoji: '⚙', color: '#c9cbd0' },
];
const paths: Record<string, string> = {
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-8h6v8"/>',
  work: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V4h8v3M3 12a20 20 0 0 0 18 0M10 12v3h4v-3"/>',
  chat: '<path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-7a8 8 0 0 1-1-4 9 9 0 0 1 18 0Z"/><path d="M7 10h10M7 14h6"/>',
  contacts: '<circle cx="11" cy="8" r="4"/><path d="M3 21v-2a8 8 0 0 1 16 0v2M21 5v12M19 8h4M19 13h4"/>',
  map: '<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17"/>',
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
  private app: App = 'home';
  private chatId = '';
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
  private pendingBtn:HTMLButtonElement|null=null;private lastMoney:number|null=null;private lastJob='';private pendingChat = new Set<string>();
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
  private unread = 0;
  private unreadEmails = 0;
  private readEmailPlayerId = '';
  private readEmailIds = new Set<string>();
  private messageIds = new Set<string>();
  private helpOpen = false;
  private firstRunHintTimer?: ReturnType<typeof setTimeout>;
  private touchPointer = -1;
  private noticeTimers=new Set<ReturnType<typeof setTimeout>>();
  private readonly events=new AbortController();
  private destroyed=false;
  private readonly snapshotListener=(snapshot:WorldSnapshot)=>{if(!this.destroyed)this.onSnapshot(snapshot);};
  private readonly noticeListener=(text:string)=>this.toast(text);
  private mountedElement:HTMLElement;

  constructor(api: ClientApi) {
    this.api = api; this.root = $('#ui')!;
    this.root.innerHTML = `<div class="game-ui"><header class="game-header"><div class="district-brand">${icon('pin')}<div><span>indore<span class="wordmark-dot">.</span></span><small id="district-name">RAJWADA MOHALLA</small></div></div><div class="time-pill"><span id="time-icon">${icon('sun')}</span><div><strong id="world-time">08:30</strong><span id="world-date">MONDAY · DAY 1</span></div><div class="time-speed-group" id="world-speed" role="group" aria-label="Game speed"><button type="button" class="time-speed active" data-action="speed" data-speed="1" aria-label="1x speed" aria-pressed="true">1×</button><button type="button" class="time-speed" data-action="speed" data-speed="5" aria-label="5x speed" aria-pressed="false">5×</button><button type="button" class="time-speed" data-action="speed" data-speed="20" aria-label="20x speed" aria-pressed="false">20×</button></div></div><div class="balance-pill"><span>${icon('wallet')}</span><div><strong id="cash">₹0</strong><small id="bank-balance">₹0 in bank</small></div><span class="wanted-stars" id="wanted-stars" aria-label="Wanted level"></span></div></header><div class="town-ribbon"><span class="connection-dot"></span><span id="connection-label">Connecting</span><span class="ribbon-separator">/</span><span id="online-count">1 resident online</span><button type="button" data-action="invite" title="Copy town invite code">${icon('copy')}<span id="invite-code"></span></button></div><aside class="life-card"><div class="life-card-heading"><div id="player-avatar"></div><div><strong id="player-name">Resident</strong><small id="player-role">A fresh start</small></div><button type="button" class="icon-button" data-action="help" title="How to play">?</button></div><div class="need-bars" id="need-bars">${needs.map(n => `<div class="need" data-need="${n.key}" title="${n.label}">${icon(n.icon)}<span class="need-track"><i style="--need-color:${n.color};width:100%"></i></span><small>100</small></div>`).join('')}</div><p class="activity-line"><span class="live-dot"></span><span id="player-activity">Taking it all in</span></p></aside><section id="help-panel" class="help-panel" hidden><button type="button" class="icon-button" data-action="help" aria-label="Close help">${icon('close')}</button><span class="eyebrow">CONTROLS</span><h3>Know your way around.</h3><p>Move with <kbd>WASD</kbd> or <kbd>↑↓←→</kbd>. Hold <kbd>Shift</kbd> to run. On touch, use the joystick.</p><p><kbd>E</kbd> / action enters doors and uses nearby objects. Click a person to talk. <kbd>F</kbd> enters a nearby vehicle.</p><p>Open your phone with <kbd>P</kbd>. Find work, message friends, make plans and follow the news.</p><p>Press <kbd>I</kbd> for Inventory: eat carried food, use supplies and feed a nearby companion. Bars, the pub and nightclub keep their posted evening hours. Other places lock from 22:00–06:00; the Underworld app sells break-in tools.</p><p>On mobile, landscape gives your town more room.</p></section><section id="person-panel" class="person-panel" hidden aria-label="Person interactions"></section><div id="social-approach-banner" class="social-approach-banner" aria-live="polite"></div><div id="world-notices" class="toast-stack" aria-live="polite"></div><div id="touch-controls" class="touch-controls"><div id="touchpad" class="touchpad" aria-label="Movement joystick"><span class="touch-ring"></span><span class="touch-stick"></span></div><div class="touch-actions"><button type="button" class="touch-vehicle" data-action="vehicle" aria-label="Enter or exit vehicle">${icon('truck')}</button><button type="button" class="touch-action" data-action="interact" aria-label="Interact">E</button></div></div><footer class="game-footer"><div class="controls-hint"><span><kbd>WASD</kbd> Move</span><span><kbd>Shift</kbd> Run</span><span><kbd>E</kbd> Interact</span><span><kbd>F</kbd> Vehicle</span><span><kbd>P</kbd> Phone</span><span><kbd>V</kbd> Town view</span></div><button type="button" class="inventory-toggle" data-action="inventory" aria-label="Open inventory bag" title="Inventory · I"><span aria-hidden="true">🎒</span><span>Bag <kbd>I</kbd></span></button><button type="button" class="town-view-toggle" data-action="town-view" aria-label="Town overview" aria-pressed="false">${icon('map')}<span>Town view</span><kbd>V</kbd></button><button type="button" class="phone-toggle" data-action="phone" aria-label="Open phone">${icon('phone')}<span>Phone <kbd>P</kbd></span><i id="phone-unread" hidden></i></button></footer><section class="phone-wrap" id="phone-wrap" hidden aria-label="In-game phone"><div class="phone-shell"><div class="phone-screen"><header class="phone-app-header"><button type="button" class="icon-button" data-action="phone-home" aria-label="Back to phone home">${icon('back')}</button><strong id="phone-app-title">Apna phone</strong><button type="button" class="icon-button" data-action="phone" aria-label="Close phone">${icon('close')}</button></header><main id="phone-content" class="phone-content"></main></div><button type="button" class="phone-home-indicator" data-action="phone-home" aria-label="Phone home"></button></div></section><div class="placing-banner" id="placing-banner" hidden>${icon('home')}<span>Tap a free spot in your home to place furniture.</span><button type="button" data-action="cancel-furniture">Cancel</button></div></div>`;
    this.mountedElement=$('.game-ui',this.root)!;
    this.prepareHud();
    this.workProgress = new WorkProgressHud(api, this.mountedElement);
    this.restaurantMenu = new RestaurantMenu(api, this.mountedElement);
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
    this.root.addEventListener('change',event=>{
      const input=event.target as HTMLInputElement,gang=gangDefinition(input.dataset.gangConsent);
      if(!gang)return;
      if(input.checked)this.gangConsents.add(gang.id);else this.gangConsents.delete(gang.id);
      this.renderPhone(true);
    },options);
    this.root.addEventListener('input',event=>{
      const input=event.target as HTMLInputElement,key=input.dataset.audio;
      const form=input.closest<HTMLFormElement>('form[data-form="work-email"]');
      if(form&&input.name==='text')this.drafts.set(`work-email:${form.dataset.recipient}`,input.value);
      if(!key||!['music','effects','mute'].includes(key))return;
      const settings=soundPreferences();
      if(key==='mute')settings.mute=input.checked;else settings[key as 'music'|'effects']=Number(input.value);
      localStorage.setItem('indore-audio',JSON.stringify(settings));dispatch('audio-settings',settings);
    },options);
    $('.game-ui', this.root)!.insertAdjacentHTML('beforeend', '<div class="context-hint" id="context-hint" hidden><span id="context-text"></span><button type="button" data-action="app" data-app="shops" id="context-shop" hidden>Open shops</button></div>');
    window.addEventListener('game-context', ((e: CustomEvent) => {
      const hint = $('#context-hint')!, detail = e.detail || {};
      $('#context-text')!.textContent = detail.text || '';
      hint.hidden = !detail.text || String(detail.text).includes('WASD') || String(detail.text).includes('Connecting');
      const prop = this.player && (this.state?.furniture[this.player.zone] || building(this.player!.zone)?.interior.props)?.find(p => p.id === detail.propId);
      $('#context-shop')!.hidden = !prop || !['counter', 'shelf'].includes(prop.kind) || !this.state?.stock[this.player?.zone || ''];
    }) as EventListener,options);
    window.addEventListener('select-npc', ((e: CustomEvent) => { this.selectPerson(typeof e.detail === 'string' ? e.detail : e.detail?.id || ''); }) as EventListener,options);
    window.addEventListener('toggle-phone', () => this.phoneOpen?this.togglePhone(false):(this.app='home',this.togglePhone(true)),options);
    window.addEventListener('open-underworld', () => this.navigate('underworld'),options);
    window.addEventListener('open-gang', () => this.navigate('underworld'),options);
    window.addEventListener('open-tailor', () => this.navigate('tailor'),options);
    window.addEventListener('open-nightlife', () => this.navigate('nightlife'),options);
    window.addEventListener('open-travel', () => this.navigate('travel'),options);
    window.addEventListener('open-shop',()=>{this.app='shops';this.togglePhone(true);this.renderPhone(true);});window.addEventListener('open-bank', () => this.navigate('bank'),options);
    window.addEventListener('showroom-catalogue', () => this.navigate('car'),options);
    window.addEventListener('waypoint', ((event: CustomEvent<Waypoint | undefined>) => {
      this.activeWaypoint = this.state && this.player ? resolveWaypoint(event.detail, this.state, this.player) : undefined;
      if (this.phoneOpen && this.app === 'map') this.renderPhone(true);
    }) as EventListener,options);
    window.addEventListener('furniture-placed', () => { $('#placing-banner')!.hidden = true; },options);
    window.addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); this.phoneOpen?this.togglePhone(false):(this.app='home',this.togglePhone(true)); }
      if (e.key.toLowerCase() === 'i') { e.preventDefault(); this.toggleInventory(); }
      if (e.key === 'Escape') { if (this.phoneOpen) this.togglePhone(false); else this.selectPerson(''); this.cancelFurniture(); }
    },options);
    window.addEventListener('town-view-changed', ((event: CustomEvent) => {
      const active = !!event.detail?.overview, control = $('.town-view-toggle')!;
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
    playerHud.append(minimapSlot, lifeCard);
    ribbon.after(playerHud);

    $('.controls-hint', this.mountedElement)!.hidden = true;
    const help = $('#help-panel', this.mountedElement)!;
    help.innerHTML = `<button type="button" class="icon-button" data-action="help" aria-label="Close help">${icon('close')}</button><span class="eyebrow">CONTROLS</span><h3>Know your way around.</h3><p><kbd>WASD</kbd> or <kbd>↑↓←→</kbd> move. On touch, use the movement joystick.</p><p><kbd>Shift</kbd> runs. <kbd>E</kbd> interacts with nearby doors, people and objects; the touch action button does the same.</p><p><kbd>F</kbd> enters or exits a nearby vehicle. <kbd>P</kbd> opens your phone. <kbd>I</kbd> opens your bag. <kbd>V</kbd> opens the town map.</p><p><kbd>Space</kbd> starts a work task beside the right workstation. Click a resident to talk.</p>`;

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
    home.innerHTML = `${icon('home')}<span>Home</span>`; home.setAttribute('aria-label','Phone home');
  }

  destroy():void {
    if(this.firstRunHintTimer)clearTimeout(this.firstRunHintTimer);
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
    this.workProgress.destroy();this.restaurantMenu.destroy();
    if(this.mountedElement.isConnected)document.body.classList.remove('phone-open');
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
    this.clothingSignature = clothing || '';
    if (this.phoneOpen && this.app === 'chats' && this.chatId) this.renderMessages();
    if (this.selectedNpc) this.renderMessages(this.selectedNpc, '#nearby-message-list');
    if (performance.now() - this.lastRender > 900) {
      this.lastRender = performance.now();
      if (this.phoneOpen) this.renderPhone(true);
      if (this.selectedNpc) this.renderPerson();
    }
  }

  private renderHud() { const ph=document.querySelector(".player-hud"); ph?.classList.remove("player-hud-connecting"); ph?.querySelector(".hud-connecting-label")?.remove();
    const state = this.state, p = this.player; if (!state || !p) return;
    this.workProgress.update(state, p, this.api.getConnection() === 'connected');
    this.restaurantMenu.update(state, p);
    const hour = Math.floor(state.minutes % 1440 / 60), night = hour < 6 || hour >= 19;
    this.hudText('#world-time', time(state.minutes));
    if (this.app === 'home') this.hudText('#phone-app-title', `📱 PHONE · ${time(state.minutes)}`);
    if (night !== this.nightIcon) { this.hud('#time-icon').innerHTML = icon(night ? 'moon' : 'sun'); this.nightIcon = night; }
    this.hudText('#world-date', `${day(state.minutes).slice(0, 3).toUpperCase()} · DAY ${Math.floor(state.minutes / 1440) + 1}`);
    const speedGroup = this.hud('#world-speed');
    const disabled = state.hostId !== p.id;
    for (const btn of speedGroup.querySelectorAll<HTMLButtonElement>('.time-speed')) {
      const sVal = Number(btn.dataset.speed);
      const active = state.speed === sVal;
      btn.classList.toggle('active', active);
      btn.classList.toggle('paused', state.speed === 0);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.disabled !== disabled) btn.disabled = disabled;
      this.attribute(btn, 'title', disabled ? 'Only the host can change the shared game speed' : `Set game speed to ${sVal}×`);
    }
    this.hudText('#cash', money(p.cash)); this.hudText('#bank-balance', `${money(p.bank)} in bank`);
    const wanted=wantedLevel(p.wanted);
    this.hudText('#wanted-stars', wanted ? '★'.repeat(wanted) + '☆'.repeat(5 - wanted) : '');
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
    const level = Math.ceil(alcoholLevel(p, state.minutes)), alcoholText = level || (p.intoxication?.hangoverUntil || 0) > state.minutes || (p.intoxication?.blackoutUntil || 0) > state.minutes ? `${intoxicationLabel(p,state.minutes)}${level ? ` · ${level}/100` : ''} · Travel has taxis` : '';
    alcoholHud.hidden = !alcoholText; if (alcoholHud.textContent !== alcoholText) alcoholHud.textContent = alcoholText;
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
    this.phoneOpen = open; $('#phone-wrap')!.hidden = !open;
    this.updateConversation(!open);
    document.body.classList.toggle('phone-open', open);
    if (open) { this.unread = 0; $('#phone-unread')!.hidden = true; this.renderPhone(); dispatch('game-move', { dx: 0, dy: 0 }); }
  }
  private toggleInventory() {
    if (this.phoneOpen && this.app === 'inventory') this.togglePhone(false);
    else this.navigate('inventory');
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
  private navigate(app: App, chatId = '') {
    this.app = app; if (chatId) this.chatId = chatId;
    if (app === 'mail') this.markEmailsRead();
    const content = $('#phone-content'); if (content) content.scrollTop = 0;
    if (!this.phoneOpen) this.togglePhone(true); else this.renderPhone();
  }
  private renderPhone(preserveScroll = false) {
    if (!this.state || !this.player) return;
    if (this.app === 'mail') this.markEmailsRead();
    if (this.app === 'shops' && this.player.zone === 'tailor' && !this.player.underworldAccess) {
      this.app = 'tailor'; $('#phone-content')!.scrollTop = 0;
    }
    const content = $('#phone-content')!, priorScroll = content.scrollTop;
    const title = this.app === 'home' ? `📱 PHONE · ${time(this.state.minutes)}` : this.app === 'tailor' ? 'Rang Tailors' : apps.find(a => a.id === this.app)?.title || 'Phone';
    this.hudText('#phone-app-title', title);
    this.attribute($('#phone-wrap')!, 'data-app', this.app);
    const back = $<HTMLButtonElement>('.phone-app-header [data-action="phone-home"]')!;
    if (back.hidden !== (this.app === 'home')) back.hidden = this.app === 'home';
    const className = `phone-content app-${this.app}`; if (content.className !== className) content.className = className;
    const renders: Record<App, () => string> = {
      mail: () => this.renderMail(), home: () => this.renderPhoneHome(), work: () => this.renderWork(), contacts: () => this.renderContacts(), chats: () => this.renderChats(),
      underworld:()=>this.renderUnderworld(),playstore:()=>playStoreHtml(this.player,this.state,button),gangapp:()=>gangAppHtml(this.player,this.state,button),aid:()=>aidAppHtml(this.state,this.player), news: () => this.renderNews(), map: () => this.renderMap(), house: () => this.renderHouse(), bank: () => this.renderBank(), bills: () => this.renderBills(), settings: () => this.renderSettings(),
      shops: () => this.renderShops(), inventory: () => this.renderInventory(),
      travel: () => this.renderTravel(), food: () => this.renderFood(), police: () => this.renderPolice(),
      wardrobe: () => this.renderWardrobe(), pets: () => this.renderPets(), car: () => this.renderCar(),
      tailor: () => renderTailorCatalogue(this.state!, this.player!, this.api.getConnection() === 'connected'),
      nightlife: () => renderNightlife(this.state!, this.player!, this.api.getConnection() === 'connected'),
    };
    const replaced = this.replaceChatContent(content, renders[this.app]());
    if (this.app === 'chats' && this.chatId) this.renderMessages();
    if (replaced && preserveScroll) content.scrollTop = priorScroll;
    else if (replaced) content.scrollTop = 0;
    this.renderAvatars();
  }

  private renderAvatars() {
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
    container.innerHTML = markup;
    this.renderedMarkup.set(container, markup);
    const nextEmails = Array.from(container.querySelectorAll<HTMLDetailsElement>('details.work-email'));
    for (const email of nextEmails) {
      const wasOpen = openEmails.has(email.dataset.emailId);
      const isNew = !previousEmailIds.has(email.dataset.emailId);
      if (previousEmailIds.size) email.open = wasOpen || isNew && email === nextEmails[0];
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
    const provider=route?.provider==='google'?'Gemini':route?.provider==='zai'?'Z.AI':channel==='nearby'?'Z.AI / Gemini':'Gemini';
    if(route){
      if(!route.enabled||route.status==='disabled')return `Offline dialogue · ${provider} is not configured for ${channel==='nearby'?'in-person':'phone'} chat.`;
      if(route.status==='fallback')return `Offline dialogue · ${route.reason||`${provider} is temporarily unavailable.`}`;
      if(route.status==='connected')return `${provider} conversation · ${route.model}`;
      return channel==='nearby'?'In-person AI configured · glm-4.7-flash, with Gemini 3.5 Flash Lite fallback.':`${provider} configured · connection checked when you send a message.`;
    }
    return `${provider} ${channel==='nearby'?'in-person':'phone'} dialogue · AI replies are marked individually. Authored dialogue is used when this route is unavailable.`;
  }

  private renderPhoneHome(): string {
    const p = this.player!, s = this.state!;
    const meetings = s.appointments.filter(a => a.playerId === p.id && ['scheduled', 'arrived'].includes(a.status));
    const next = meetings.sort((a, b) => a.at - b.at)[0];
    return `<div class="app-grid">${apps.filter(a=>a.id==='gangapp'?Boolean((this.player as any)?.gangApp?.installed?.length):true).map(a => `<button type="button" class="app-tile" data-action="app" data-app="${a.id}" aria-label="${a.title}"><span style="--app-color:${a.color}" aria-hidden="true">${icon(a.id)}</span><small>${a.label}</small>${a.id === 'chats' && this.unread ? `<i class="app-badge">${this.unread}</i>` : ''}${a.id === 'mail' && this.unreadEmails ? `<i class="app-badge" data-email-unread>${this.unreadEmails}</i>` : ''}</button>`).join('')}</div>${next ? `<button type="button" class="next-meeting" data-action="app" data-app="chats" data-id="${esc(next.npcId)}">${icon('clock')}<span><small>MEETUP · ${time(next.at)}</small><strong>${esc(this.actor(next.npcId)?.name || 'A friend')}</strong><small>${esc(TOWN.buildings.find(b => b.id === next.buildingId)?.name || next.buildingId)}</small></span>${icon('arrow')}</button>` : ''}<div class="phone-lockline">${esc(day(s.minutes))} · Day ${Math.floor(s.minutes / 1440) + 1}<span>INDORE MOBILE</span></div>`;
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
    const emails=(this.state!.workEmails||[]).map((email,index)=>({email,index})).filter(({email})=>email.playerId===this.playerId)
      .sort((a,b)=>b.email.at-a.email.at||a.index-b.index).map(({email})=>email);
    const connected=this.api.getConnection()==='connected';
    return `<div class="app-hero work-hero"><span class="eyebrow">WORK EMAIL</span><h2>Your boss is watching.</h2><p>Shift instructions, performance feedback and company notices. Reply directly below each message.</p></div>${!connected?'<p class="muted" role="status" data-email-connection>Reconnect to send a reply. Your draft is saved.</p>':''}${emails.length?emails.map((email,index)=>`<details class="work-email" data-email-id="${esc(email.id)}" ${index===0?'open':''}><summary><strong>${esc(email.subject)}</strong><small>Day ${Math.floor(email.at/1440)+1} · ${time(email.at)} · ${email.source==='ai'?'AI manager':'Authored manager'}</small></summary><p class="email-body">${esc(email.body)}</p>${(email.replies||[]).map(reply=>`<div class="email-reply"><small>${reply.from==='player'?'You':'Manager'} · ${time(reply.at)}</small><p>${esc(reply.text)}</p></div>`).join('')}<form data-form="work-email" data-recipient="${esc(email.id)}"><input type="hidden" name="emailId" value="${esc(email.id)}"><label>Reply to manager<textarea name="text" maxlength="1200" rows="3" required ${this.pendingEmails.has(email.id)?'readonly':''} aria-label="Reply to ${esc(email.subject)}">${esc(this.drafts.get('work-email:'+email.id)||'')}</textarea></label><button type="submit" class="btn btn-primary btn-full" ${!connected||this.pendingEmails.has(email.id)?'disabled':''}>${this.pendingEmails.has(email.id)?'Sending reply…':'Send reply'}</button></form></details>`).join(''):`<div class="tip-card"><p>Apply for a job in WorkPlace to receive your contract, shift requirements and manager emails.</p></div>`}`;
  }

  private renderWork(): string {
    const p = this.player!, s = this.state!, current = careers.find(c => c.id === p.role), job = p.role ? CAREERS[p.role] : undefined;
    const workplace = job && TOWN.buildings.find(b => b.id === job.buildingId);
    const contract = p.salary ?? (p.role ? employmentDailyPay(p.role) : 0);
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
    return `<div class="app-hero work-hero"><span class="eyebrow">WORKPLACE</span><h2>Earn your living.</h2><p>Choose a job, report for your shift and complete paid tasks.</p></div>${p.gangCareer?renderGangCareer(s,p,this.api.getConnection()==='connected',true):current && job ? `<section class="current-job"><div>${icon(current.icon)}<span><small>YOUR CURRENT ROLE</small><strong>${esc(workPromotionTitle(p))}</strong></span></div>
      <p>${esc(workplace?.name)} · ${time(p.shift?.[0] ?? job.shift[0])}–${p.shift?.[1] === 1440 ? '24:00' : time(p.shift?.[1] ?? job.shift[1])} · ${p.workdays || 6} days/week</p>
      <p>${esc(guidance)}</p>${stationGuide ? `<p class="muted" data-work-stations>${esc(stationGuide)}</p>` : ''}
      ${renderWorkClothingStatus(p)}
      ${renderRemoteWork(p, s.minutes)}
      <div class="progress-track"><i style="width:${Math.min(100, p.taskProgress || 0)}%"></i></div>
      <p role="status" id="work-status" data-work-status>${esc(status.reason)}</p>
      <p class="muted">${count}/6 paid tasks · ${money(taskPay)}/task · ${money(contract)} daily rate</p>
      ${button(status.label || 'Do work task', 'work', 'btn btn-primary btn-full', `aria-describedby="work-status work-requirements" ${status.ready ? '' : 'disabled'}`)}
      <p class="muted" id="work-requirements">${status.ready ? 'Press E beside the station, Space, or the task button. Stay nearby until the task finishes.' : 'The task button becomes available when the requirement above is met.'}</p>
      ${destination ? button(icon('pin') + ' Find ' + (p.delivery ? 'delivery counter' : 'workstation'), 'waypoint', 'btn btn-quiet btn-full', 'data-id="' + esc(destination) + '" data-follow-job="true"') : ''}</section>${renderWorkRewards(p,s.minutes)}` : `<div class="tip-card">${icon('bolt')}<p>Apply below, find the marked workplace and use its workstation during your shift.</p></div>`}
      <div class="section-heading"><h3>All careers</h3><span>${careers.length} roles</span></div><div class="job-list">${careers.map(c => `<article class="job-card"><span class="job-icon" style="--job-color:${c.color}">${icon(c.icon)}</span><div><strong>${c.name}</strong><small>${esc(TOWN.buildings.find(b => b.id === CAREERS[c.id].buildingId)?.name)}</small><small class="job-meta">${money(employmentDailyPay(c.id))}/day · ${time(CAREERS[c.id].shift[0])}–${c.id === 'bartender' ? '24:00' : time(Math.min(1439, CAREERS[c.id].shift[0] + 600))} · ${c.id === 'bartender' ? 5 : 6} days/week</small></div>${button(current?.id === c.id ? icon('check') : icon('plus'), 'job', 'icon-button', 'data-role="' + c.id + '" aria-label="Apply as ' + c.name + '" ' + (p.gangCareer || current?.id === c.id ? 'disabled' : ''))}</article>`).join('')}</div>`;
  }

  private contactLabel(a: Actor): string {
    const p = this.player!;
    const labels: string[] = [];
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
  private emergencyTarget(): Actor | undefined {
    const p=this.player, target=this.actor(this.selectedNpc);
    return p && target && p.zone===target.zone && Math.hypot(p.x-target.x,p.y-target.y)<=12
      && lineOfSight(p.zone,p,target,this.state?.furniture[p.zone]) ? target : undefined;
  }
  private emergencyContacts(): string {
    const target=this.emergencyTarget(), s=this.state!;
    return `<section aria-label="Emergency contacts"><div class="section-heading"><h3>Emergency services</h3><span>Always available</span></div><p class="muted">Calling for ${target?esc(target.name):'your current location'}.</p>${(['police','ambulance'] as const).map(service=>{
      const call=s.emergencyCalls?.find(c=>c.callerId===this.playerId&&c.service===service&&c.status!=='resolved');
      const incident=service==='ambulance'&&call?s.incidents.find(incident=>incident.id===call.incidentId):undefined;
      const status=incident?medicalJourneyStatus(incident):call?call.status==='queued'?'Queued for an available crew':call.status==='dispatched'?'Dispatched':'Already responding':service==='police'?'Report violence or request help':'Request medical assistance';
      return `<div class="contact-row"><span><strong>${service==='police'?'Police':'Ambulance'}</strong><small>${esc(status)}</small></span>${button('Call','emergency-call','btn',`data-service="${service}"`)}</div>`;
    }).join('')}</section>`;
  }
  private renderContacts(): string {
    const p = this.player!, known = this.actors.filter(a => p.contacts.includes(a.id));
    const others = this.actors.filter(a => !known.includes(a));
    return `${this.emergencyContacts()}${renderSocialActivity(this.state!,this.player!)}<div class="app-intro"><span class="eyebrow">YOUR CONTACTS</span><h2>The mohalla.</h2><p>Get to know neighbours in person. They share their number once they trust you.</p></div><button type="button" class="btn btn-full" data-action="app" data-app="nightlife">Bars, pub &amp; nightclub</button><div class="section-heading"><h3>Contacts</h3><span>${known.length}</span></div>${known.length ? known.map(a => this.contactRow(a)).join('') : empty('contacts', 'Every friendship starts somewhere.', 'Say hello, have a few conversations and build trust before asking for a number.')}<div class="section-heading"><h3>Around the mohalla</h3><span>${others.length} neighbours</span></div>${others.map(a => this.contactRow(a, false) + button('Find '+esc(a.name),'locate-resident','btn btn-quiet','data-id="'+esc(a.id)+'"')).join('')}`;
  }
  private renderChats(): string {
    if (!this.chatId || !this.actor(this.chatId)) {
      const p = this.player!, contacts = this.actors.filter(a => p.contacts.includes(a.id)).sort((a, b) => (this.latestMessage(b.id)?.at ?? -1) - (this.latestMessage(a.id)?.at ?? -1));
      return `<div class="app-intro"><span class="eyebrow">MESSAGES</span><h2>Chats</h2><p>Friends, rent reminders and conversations with your workmates.</p></div>${contacts.length ? contacts.map(a => this.contactRow(a, true, true)).join('') : empty('chat', 'Your next conversation is out there.', 'Exchange numbers with people you meet to message them here.')}`;
    }
    const a = this.actor(this.chatId)!, playerContact = a.id in this.state!.players;
    const rel = a.relationships[this.playerId] || this.player!.relationships[a.id];
    return `<div class="conversation"><header class="conversation-head">${button(icon('back'), 'chat-list', 'icon-button', 'aria-label="Back to conversations"')}${avatar(a)}<div><strong>${esc(a.name)}</strong><small>${playerContact ? a.online ? 'Online in your town' : 'Away' : esc(a.activity)}</small></div>${!playerContact ? button(icon('clock'), 'meeting-form', 'icon-button', 'aria-label="Arrange a meeting"') : ''}</header>${renderResidentRoster(a,this.state!.minutes)}${rel ? `<div class="relationship-strip"><span>${icon('shield')} Trust ${Math.round(rel.trust)}</span><span>${icon('heart')} ${Math.round(rel.affection)}</span><b>${esc(rel.status)}</b></div>` : ''}<div class="message-list" id="message-list" role="log" aria-label="Conversation with ${esc(a.name)}" aria-live="polite"></div><div class="meeting-form" id="meeting-form" hidden><h4>Make an actual plan</h4><form data-form="meeting"><label>Meet at<select name="buildingId">${TOWN.buildings.filter(b => !['home', 'residential'].includes(b.kind)).map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>Time<input type="time" name="time" value="21:00" required></label><button type="submit" class="btn btn-primary btn-full">Ask to meet ${icon('arrow')}</button></form></div><form class="compose" data-form="chat" data-recipient="${esc(a.id)}"><input type="text" name="text" maxlength="700" autocomplete="off" placeholder="${this.pendingChat.has(a.id) ? 'Waiting for a reply…' : 'Message…'}" aria-label="Message to ${esc(a.name)}" required><button type="submit" aria-label="Send message" ${this.pendingChat.has(a.id) ? 'disabled' : ''}>${this.pendingChat.has(a.id) ? '<span class="spinner"></span>' : icon('send')}</button></form>${this.chatErrors.has(a.id) ? `<p class="chat-error" role="alert">${esc(this.chatErrors.get(a.id))}</p>` : ''}${!playerContact ? `<p class="offline-chat-note">${esc(this.conversationMode())}</p>` : ''}</div>`;
  }
  private renderMessages(id = this.chatId, selector = '#message-list') {
    const node = $(selector); if (!node || !this.state) return;
    const messages = this.state.messages.filter(m => m.from === this.playerId && m.to === id || m.from === id && m.to === this.playerId).slice(-40);
    const markup = (messages.length ? messages.map(m => `<article class="message ${m.from === this.playerId ? 'message-out' : 'message-in'}"><p>${esc(m.text)}</p><small>Day ${Math.floor(m.at / 1440) + 1} · ${time(m.at)}${m.channel === 'nearby' ? ' · in person' : ''}${m.from === this.playerId ? ' ✓' : m.source ? ` · ${m.source === 'ai' ? 'AI' : 'Offline'}` : ''}</small></article>`).join('') : '<div class="conversation-start">Your conversation starts here.<br><span>Words and promises can be remembered.</span></div>')
      + (this.pendingChat.has(id) ? `<div class="typing-bubble" role="status" aria-label="Waiting for a reply"><i></i><i></i><i></i><span>${this.api.getConnection()==='connected'?'Replying…':'Reconnecting…'}</span></div>` : '');
    if (this.renderedMarkup.get(node) === markup) return;
    const wasAtBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    node.innerHTML = markup;
    this.renderedMarkup.set(node, markup);
    if (node.dataset.scrollTop) { node.scrollTop = Number(node.dataset.scrollTop); delete node.dataset.scrollTop; }
    else if (wasAtBottom || !node.scrollTop) node.scrollTop = node.scrollHeight;
  }
  private renderNews(): string {
    const news = [...this.state!.news].sort((a, b) => b.at - a.at);
    return `<div class="newspaper-head"><span>EST. IN YOUR MOHALLA</span><h2>THE INDORE POST</h2><p>${esc(day(this.state!.minutes))} · Day ${Math.floor(this.state!.minutes / 1440) + 1}<i>LOCAL LIVES. REAL STORIES.</i></p></div>${news.length ? news.map((n, i) => `<article class="news-story ${i === 0 ? 'news-lead' : ''}"><span class="news-category">${n.suspect ? 'POLICE REPORT' : 'AROUND TOWN'} · ${time(n.at)}</span><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><small>Day ${Math.floor(n.at / 1440) + 1} · Mohalla desk</small></article>`).join('') : empty('news', 'A quiet day in the neighbourhood.', 'Town events, emergency responses and witnessed crimes will make the local headlines.')}`;
  }
  private renderShops(foodOnly = false): string {
    const p = this.player!, s = this.state!;
    const places = SHOP_LOCATIONS;
    const shop = building(p.zone);
    const catalogue = Object.keys(SHOP_ITEMS).filter(item => !foodOnly || FOOD_MENU.some(menuItem => menuItem.id === item));
    const here = catalogue.filter(item => places[item]?.includes(p.zone));
    const staff = Object.values(s.npcs).find(n => n.zone === p.zone && n.workplace === p.zone);
    const product = (item: string, local: boolean) => {
      const data = SHOP_ITEMS[item as keyof typeof SHOP_ITEMS], stock = s.stock[p.zone]?.[item] || 0;
      const nearest = places[item]?.[0], location = TOWN.buildings.find(b => b.id === nearest);
      return `<article class="product-card"><span class="product-icon">${productArt(item, icon(['medicine'].includes(item) ? 'medical' : ['pistol','revolver','shotgun','rifle','smg','ammo','riot_shield','kevlar_vest','smoke_grenade','night_goggles'].includes(item) ? 'shield' : item === 'coffee' || item === 'chai' ? 'coffee' : 'food'))}</span><div><strong>${esc(data.name)}</strong><small>${local ? `${stock} in stock${staff ? ` · ${staff.name.split(' ')[0]} serving` : ' · Check staff hours'}` : esc(location?.name || 'Local shop')}</small></div>${button(local ? money(data.price) : icon('pin'), local ? 'buy' : 'waypoint', local ? 'btn buy-button' : 'icon-button', local ? `data-item="${item}" ${stock <= 0 ? 'disabled' : ''} aria-label="Buy ${data.name}"` : `data-id="${esc(nearest)}" aria-label="Find ${data.name}"`)}</article>`;
    };
    return `<div class="app-hero shop-hero"><span class="eyebrow">${foodOnly ? 'INDORE EATS' : 'MOHALLA SUPPLIES'}</span><h2>${foodOnly ? 'Kya khaoge?' : 'The essentials.'}</h2><p>${foodOnly ? 'Poha, chai or a late-night thali. Pick a spot.' : 'Food, medicine and supplies. Pay at the counter.'}</p></div>${!foodOnly ? button('Rang Tailors · clothes & work uniforms', 'app', 'btn btn-full', 'data-app="tailor"') : ''}${here.length ? `<div class="section-heading"><h3>${esc(shop?.name || 'At your location')}</h3><span>Buy in person</span></div>${here.map(item => product(item, true)).join('')}${button(`${icon('food')} Open inventory`, 'app', 'btn btn-primary btn-full', 'data-app="inventory"')}` : '<div class="tip-card">' + icon('shop') + '<p>Set a route, visit the shop, then order at the counter. Staff hours and stock apply.</p></div>'}<div class="section-heading"><h3>${foodOnly ? 'On the menu' : 'Around the neighbourhood'}</h3><span>${foodOnly ? 'Pickup in person' : 'Local guide'}</span></div>${catalogue.filter(item => !here.includes(item)).map(item => product(item, false)).join('')}`;
  }
  private renderFood(): string {
    const p = this.player!, s = this.state!, orders = (s.foodOrders || []).filter(order => order.customerId === p.id).slice(-6).reverse();
    const quote = foodDeliveryQuote(p), reachable = Number.isFinite(quote.distance) && Number.isFinite(quote.fee);
    const pending = orders.some(order => !['delivered','cancelled'].includes(order.status));
    const minute=((s.minutes%1440)+1440)%1440;
    const problem=this.api.getConnection()!=='connected'?'Reconnect to order food.':this.foodSubmitting?'Waiting for order confirmation…':s.speed<=0?'Resume the town to order food.':minute<360?'The restaurant is closed. Order between 06:00 and midnight.':p.jailUntil>s.minutes||p.hospitalUntil>s.minutes||p.needs.health<6||(p.intoxication?.blackoutUntil||0)>s.minutes?'Recover before ordering food.':p.ridingVehicleId?'Leave the taxi before ordering food.':pending?'Finish your current delivery before placing another order.':!reachable?'Move to a reachable delivery location.':'';
    const available = !problem;
    const cart = [...this.foodCart].filter(([item,quantity]) => quantity > 0 && FOOD_MENU.some(dish=>dish.id===item));
    const portions = cart.reduce((sum,[,quantity])=>sum+quantity,0);
    const foodTotal = cart.reduce((sum,[item,quantity])=>sum+(FOOD_MENU.find(dish=>dish.id===item)?.price||0)*quantity,0);
    const orderTotal = foodTotal + (cart.length ? quote.fee : 0);
    const delivery = reachable ? `<div class="food-delivery-quote" role="status" aria-label="Delivery quote" data-delivery-fee="${quote.fee}" data-delivery-distance="${quote.distance}"><strong>${money(quote.fee)} delivery to your location</strong><span>${quote.distance.toFixed(1)} street steps from Aangan · longer routes cost more</span><small>₹10 base + ₹3 per 10 street steps. Your fee is fixed when you order.</small></div>` : '<div class="food-delivery-quote" role="status" aria-label="Delivery quote"><strong>Delivery unavailable here</strong><span>Move to a reachable street or building entrance to order.</span></div>';
    const history = orders.map(order => {
      const lines = order.items?.length ? order.items : [{item:order.item,quantity:order.quantity},...(order.waterQuantity?[{item:'water',quantity:order.waterQuantity}]:[])];
      return `<article class="product-card" data-food-order="${esc(order.id)}"><div><strong>${lines.map(line=>`${esc(FOOD_MENU.find(dish=>dish.id===line.item)?.name||line.item)} × ${line.quantity}`).join(' + ')}</strong><small>${esc(order.status)} · ${money(order.total)} paid</small>${!['delivered','cancelled'].includes(order.status)&&Number.isFinite(order.eta)?`<small>Estimated arrival ${time(order.eta!)} · ${Math.max(1,Math.ceil(order.eta!-s.minutes))} game minutes · route &amp; queue</small>`:''}${order.deliveryFee === undefined ? '' : `<small>Delivery ${money(order.deliveryFee)}${Number.isFinite(order.deliveryDistance) ? ` · ${order.deliveryDistance!.toFixed(1)} street steps at order time` : ''}</small>`}</div></article>`;
    }).join('');
    const catalogue = [...new Set(FOOD_MENU.map(item => item.category))].map(category => `<div class="section-heading"><h3>${esc(category)}</h3><span>${category === 'Drinks' ? 'Restore water' : ''}</span></div>${FOOD_MENU.filter(item => item.category === category).map(item => {
      const benefits = [item.hunger ? `Hunger +${item.hunger}` : '',item.water ? `Water +${item.water}` : ''].filter(Boolean).join(' · ');
      const inCart = this.foodCart.get(item.id) || 0, stock = s.stock.cafe?.[item.id] || 0;
      return `<article class="product-card" data-food-item="${esc(item.id)}"><span class="product-icon">${productArt(item.id,icon(category === 'Drinks' ? 'drop' : 'food'))}</span><div><strong>${esc(item.name)}</strong><small>${money(item.price)}${reachable ? ` + ${money(quote.fee)} delivery = ${money(item.price+quote.fee)}` : ''}</small><small>${benefits}${inCart ? ` · In order: ${inCart}` : ''}${stock ? '' : ' · Sold out'}</small></div>${inCart ? button('−','remove-food','btn buy-button',`data-item="${esc(item.id)}" aria-label="Remove one ${esc(item.name)}" ${this.foodSubmitting?'disabled':''}`) : ''}${button(inCart ? '+' : 'Add','order-food','btn buy-button',`data-item="${esc(item.id)}" aria-label="Add ${esc(item.name)}" ${!available || stock<=inCart || portions>=5 ? 'disabled' : ''}`)}</article>`;
    }).join('')}`).join('');
    const cartPanel = cart.length ? `<section class="food-cart" aria-label="Current food order"><div class="section-heading"><h3>Order (${portions}/5 portions)</h3><span>${money(orderTotal)} including delivery</span></div>${cart.map(([id,quantity])=>`<div class="ledger-row"><span><strong>${esc(FOOD_MENU.find(item=>item.id===id)?.name||id)}</strong><small>× ${quantity}</small></span><b>${money((FOOD_MENU.find(item=>item.id===id)?.price||0)*quantity)}</b></div>`).join('')}${button(this.foodSubmitting ? 'Confirming order…' : `Place order · ${money(orderTotal)}`,'checkout-food','btn btn-primary btn-full',`${!available || !cart.length || cart.some(([item,quantity])=>(s.stock.cafe?.[item]||0)<quantity) || p.cash<orderTotal ? 'disabled' : ''}`)}<p class="muted small-text">One rider delivers everything together. You can order up to five portions.</p></section>` : '';
    return `<div class="app-hero shop-hero"><span class="eyebrow">MOHALLA EATS</span><h2>Food &amp; a fresh drink.</h2><p>Meals restore hunger. Drinks restore water. Add several dishes to one order. Eat at Aangan or order a physical delivery to your location.</p></div>${button(icon('pin')+' Visit the restaurant','waypoint','btn btn-full','data-id="cafe"')}${p.zone === 'cafe' ? button('Sit and open dine-in menu','restaurant-menu','btn btn-full') : ''}${delivery}<div class="tip-card"><p>Breakfast 07:30–10:00 · Lunch 12:00–15:00 · Dinner 19:00–22:00. Your rider collects, drives and hands over the order; food and drinks stay in Inventory until used.</p></div>${cartPanel}${renderNpcDeliveryStatus(s)}${history ? `<div class="section-heading"><h3>Your deliveries</h3></div>${history}` : ''}${problem ? `<p class="muted" role="status" data-food-order-status>${esc(problem)}</p>` : ''}${catalogue}`;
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
      let actions = isFood ? button(consume, 'eat', 'btn buy-button', `data-item="${esc(key)}" aria-label="${consume} ${esc(name)}" ${unavailable ? 'disabled' : ''}`) : '';
      if(key==='gang_drugs'||key==='gang_intro')actions=button('Open assignment','app','btn buy-button','data-app="underworld"');
      if (key === 'medicine') actions = button('Use', 'use-item', 'btn buy-button', `data-item="medicine" aria-label="Use Medicine" ${unavailable || p.needs.health >= 100 ? 'disabled' : ''}`);
      if (key === 'petfood') actions = pets.length ? pets.map(pet => {
        const problem=petInteractionProblem(s,p,pet,this.api.getConnection()==='connected');
        return button(`Feed ${esc(pet.name)}`, 'pet', 'btn buy-button', `data-id="${esc(pet.id)}" aria-label="Feed ${esc(pet.name)} from inventory" ${problem ? `disabled title="${esc(problem)}"` : ''}`);
      }).join('') : button('Find companion', 'app', 'btn buy-button', 'data-app="pets"');
      if (tool) actions = button('Use', 'break-in', 'btn buy-button', `data-tool="${esc(key)}" data-building-id="${esc(door?.id || '')}" aria-label="Use ${esc(name)}" ${unavailable || !door || attempt || p.vehicle || p.taskUntil ? 'disabled' : ''}`);
      if (loot) actions = button('Sell 1', 'underworld-sell', 'btn buy-button', `data-item="${esc(key)}" aria-label="Sell ${esc(name)}" ${unavailable || !canSellLoot(s,p) ? 'disabled' : ''}`);
      return `<article class="product-card inventory-item" data-inventory-item="${esc(key)}"><span class="product-icon">${productArt(key, art)}</span><div><strong>${esc(name)}</strong><small class="inventory-quantity">${quantity} ${key === 'groceries' ? quantity === 1 ? 'meal' : 'meals' : 'carried'}</small><small>${esc(description)}</small></div>${actions ? `<div class="inventory-actions">${actions}</div>` : ''}</article>`;
    };
    return `<div class="app-hero shop-hero"><span class="eyebrow">YOUR INVENTORY · I</span><h2>In your bag.</h2><p>Eat a meal, drink to restore water, use supplies or feed a companion. Carried items stay with you.</p></div><div class="inventory-summary"><span>Hunger <strong>${Math.round(p.needs.hunger)}/100</strong></span><span>Water <strong>${Math.round(p.needs.water ?? 85)}/100</strong></span><span>Food &amp; drinks <strong>${food.reduce((total, [, quantity]) => total + quantity, 0)}</strong></span></div>${unavailable ? `<div class="tip-card" role="status"><p>${esc(unavailable)}</p></div>` : ''}<div class="section-heading"><h3>Food &amp; drinks</h3><span>Eat or drink</span></div>${food.map(row).join('') || empty('food', 'No carried food.', 'Buy a meal at the restaurant, order delivery or visit the grocery shop.')}<div class="section-heading"><h3>Other items</h3><span>${supplies.reduce((total, [, quantity]) => total + quantity, 0)} carried</span></div>${supplies.map(row).join('') || '<p class="muted">No other items in your inventory.</p>'}${renderAlcoholStatus(p,s.minutes)}${renderDrinkInventory(s,p,this.api.getConnection()==='connected')}${renderInventoryClothing(p)}${button(`${icon('food')} Order food`, 'app', 'btn btn-full', 'data-app="food"')}${button(`${icon('shop')} Find food & supplies`, 'app', 'btn btn-quiet btn-full', 'data-app="shops"')}${supplies.some(([key]) => !!LOOT_ITEMS[key as keyof typeof LOOT_ITEMS]) ? button('💀 Find the secret buyer', 'underworld-waypoint', 'btn btn-quiet btn-full') : ''}`;
  }
  private renderTravel(): string {
    const p = this.player!, destinations = [...new Set([p.home, p.workplace, 'rajwada', 'cafe', 'bar', 'pub', 'nightclub', 'hospital', 'police', 'garage'])].map(id => building(id)).filter(b => !!b);
    return `<div class="app-intro"><span class="eyebrow">AROUND INDORE</span><h2>Where to?</h2><p>Set a walking route, or book a driver to take you home.</p></div>${renderTaxi(this.state!,p,this.api.getConnection()==='connected')}<div class="travel-shortcuts">${button(`${icon('home')} Home`, 'home-waypoint', 'btn')}${p.role || p.gangCareer ? button(`${icon('work')} Work`, 'work-waypoint', 'btn') : ''}${button(`${icon('truck')} Find a ride`, 'app', 'btn', 'data-app="car"')}</div><div class="section-heading"><h3>Destinations</h3><span>Route guide</span></div>${destinations.map(b => `<button type="button" class="place-row" data-action="waypoint" data-id="${b!.id}"><span class="place-icon">${icon('pin')}</span><span><strong>${esc(b!.name)}</strong><small>${b!.id === p.home ? 'Home' : b!.id === p.workplace ? 'Workplace' : esc(b!.kind)}</small></span>${icon('arrow')}</button>`).join('')}${button('Show all places', 'app', 'btn btn-full', 'data-app="map"')}`;
  }
  private renderPolice(): string {
    const p = this.player!, s = this.state!, jailed = p.jailUntil > s.minutes,wanted=wantedLevel(p.wanted);
    const records=[...(p.crimeMemory||[])].sort((a,b)=>b.at-a.at),record=records.slice(0,12);
    const active=records.filter(entry=>entry.identified&&!Number.isFinite(entry.resolvedAt)&&entry.wantedPoints!==0);
    const caseTime=(at:number)=>`Day ${Math.floor(at/1440)+1} · ${time(at)}`;
    const history=record.map(entry=>{
      const settled=Number.isFinite(entry.resolvedAt),pending=entry.identified&&!settled&&entry.wantedPoints!==0;
      const status=settled?'SETTLED':pending?'ACTIVE WARRANT':entry.identified?'IDENTIFIED RECORD':'UNIDENTIFIED REPORT';
      const witnessIds=entry.witnessIds||[];
      return `<article class="news-story police-case" data-police-case="${esc(entry.id)}" data-case-status="${settled?'settled':pending?'active':'record'}"><span class="news-category">${caseTime(entry.at)} · ${status}</span><h3>${esc(entry.kind.replaceAll('_', ' '))}</h3><p>${witnessIds.length?`Witnessed by ${witnessIds.map(id=>esc(s.npcs[id]?.name||'a town resident')).join(', ')}.`:'No resident officer identified you at the scene.'}</p>${settled?`<small>Settled ${caseTime(entry.resolvedAt!)}. History remains on file.</small>`:pending?'<small>Still outstanding. Surrender or an arrest settles the warrant.</small>':'<small>Saved history alone does not create wanted stars.</small>'}</article>`;
    }).join('');
    const reports=s.news.filter(report=>report.suspect===p.id).sort((a,b)=>b.at-a.at).slice(0,5);
    return `<div class="police-status"><span class="police-mark">${icon('shield')}</span><small>RAJWADA POLICE</small><h2>${jailed?'In custody':wanted?'Wanted':records.length?'Record on file':'Record clear'}</h2><div class="police-stars" aria-label="Wanted level ${wanted} of 5">${'★'.repeat(wanted)}${'☆'.repeat(5-wanted)}</div><p>${jailed?`Release at ${time(p.jailUntil)} · Day ${Math.floor(p.jailUntil/1440)+1}`:wanted?'Officers are looking for you. Report to the station to surrender.':records.length?'No active warrant. Your case history remains on file.':'No active warrant for your arrest.'}</p></div>${button(`${icon('pin')} Find police station`,'waypoint','btn btn-full','data-id="police"')}${wanted&&!jailed?button('Surrender at station','surrender','btn btn-primary btn-full'):''}<div class="section-heading"><h3>Case history</h3><span>${records.length} saved · ${active.length} outstanding</span></div>${history||'<p class="muted">No prior cases on file.</p>'}${records.length>12?'<p class="muted small-text">Showing your 12 most recent cases.</p>':''}<div class="section-heading"><h3>Public reports</h3></div>${reports.map(report=>`<article class="news-story"><span class="news-category">${caseTime(report.at)}</span><h3>${esc(report.title)}</h3><p>${esc(report.body)}</p></article>`).join('')||'<p class="muted">No reports naming you.</p>'}`;
  }
  private renderWardrobe(): string {
    const p = this.player!, outfit = currentOutfit(p);
    return `<div class="app-intro"><span class="eyebrow">YOUR WARDROBE</span><h2>Fresh fit.</h2><p>Clothes you choose. A collection you build.</p></div><div class="wardrobe-preview">${avatar(p, true)}<strong>${esc(p.name)}</strong><small>${esc(outfit?.name || 'Arrival outfit')}${p.autoWorkOutfit ? ' · on duty' : ''}</small></div>${renderWardrobeCollection(p)}`;
  }
  private renderPets(): string {
    const p = this.player!,s=this.state!,connected=this.api.getConnection()==='connected';
    const animals=[...s.animals].sort((a,b)=>Number(b.owner===p.id)-Number(a.owner===p.id));
    return `<div class="app-intro"><span class="eyebrow">LITTLE COMPANIONS</span><h2>Who's a good friend?</h2><p>Walk beside a companion to adopt, feed or play. They follow you through doorways.</p></div><p class="muted small-text">Pet food in your bag: ${petFoodCount(p)}. Feeding uses one portion; playing needs no food.</p>${animals.map(pet=>{
      const mine=pet.owner===p.id,action=petAction(p,pet),problem=petInteractionProblem(s,p,pet,connected),hunger=petHunger(pet);
      const location=pet.zone==='town'?'Town streets':building(pet.zone)?.name||'Indoors';
      return `<article class="animal-card" data-pet-id="${esc(pet.id)}"><span class="animal-portrait" aria-hidden="true">${pet.kind==='dog'?'🐕':'🐈'}</span><div><strong>${esc(pet.name)}</strong><small>${mine?'Your companion':pet.owner?'Has a home':'Looking for a home'} · ${esc(location)}</small><p>${esc(pet.activity)}</p><div class="pet-hunger" role="meter" aria-label="${esc(pet.name)} hunger" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${hunger}"><i style="width:${hunger}%"></i></div><small>Hunger ${hunger}/100</small>${(!pet.owner||mine)&&problem?`<small class="pet-interaction-status" role="status">${esc(problem)}</small>`:''}</div><div class="animal-actions">${button(icon('pin'),'locate-pet','icon-button',`data-id="${esc(pet.id)}" aria-label="Locate ${esc(pet.name)}"`)}${!pet.owner||mine?button(action,'pet','btn',`data-id="${esc(pet.id)}" ${problem?'disabled':''} aria-label="${action} ${esc(pet.name)}"`):''}</div></article>`;
    }).join('')||'<p class="muted">No companions are currently in this town.</p>'}${button('Find pet food','waypoint','btn btn-full','data-id="grocer"')}`;
  }
  private renderCar(): string {
    const p = this.player!, s = this.state!, current = s.vehicles.find(v => v.id === p.vehicle);
    const vehicles = [...s.vehicles].sort((a,b) => Number(b.ownerId === p.id || b.assignedTo === p.id)-Number(a.ownerId === p.id || a.assignedTo === p.id));
    return `${renderShowroomCatalogue(s,p)}${current ? button('Park and get out', 'vehicle', 'btn btn-primary btn-full') : ''}<div class="section-heading"><h3>Your vehicles &amp; town rides</h3><span>${vehicles.length}</span></div><p class="muted small-text">Walk beside a parked vehicle to get in. Workplace vehicles stay assigned to their employee.</p>${vehicles.map(v => {
      const near = p.zone === v.zone && Math.hypot(v.x-p.x,v.y-p.y) <= 3;
      const assigned = canDriveVehicle(s,p,v);
      const ownership = v.ownerId === p.id ? 'Owned by you' : v.assignedTo === p.id ? 'Your assigned workplace vehicle' : v.companyId ? 'Workplace vehicle' : v.ownerId ? 'Privately owned' : 'Town vehicle';
      return `<article class="vehicle-card" data-vehicle-id="${esc(v.id)}"><div class="vehicle-card-title">${showroomVehicleArt(v.kind,v.color)}<div><strong>${esc(v.name)}</strong><small>${esc(vehicleInfo(v.kind).label)} · ${v.driver ? v.driver === p.id ? 'You are driving' : 'Occupied' : 'Parked'}</small><span class="vehicle-ownership">${ownership}</span></div>${button(icon('pin'), 'locate-vehicle', 'icon-button', `data-id="${esc(v.id)}" aria-label="Locate ${esc(v.name)}"`)}</div><div class="vehicle-meters"><span>FUEL <b>${Math.round(v.fuel)}%</b></span><span>CONDITION <b>${Math.round(v.health)}%</b></span></div>${!p.vehicle && !v.driver ? button('Get in', 'enter-vehicle', 'btn btn-full', `data-id="${esc(v.id)}" ${near && assigned && this.api.getConnection()==='connected' && !p.ridingVehicleId ? '' : 'disabled'} title="${v.companyId==='taxi'?'Book a passenger ride in Travel.':assigned?'Walk beside this vehicle to drive.':'This workplace vehicle is assigned to another employee.'}"`) : ''}</article>`;
    }).join('')}${button('Find repair garage', 'waypoint', 'btn btn-full', 'data-id="garage"')}`;
  }
  private renderUnderworld(): string {
    const p = this.player!, s = this.state!, contacts = this.actors.filter(a => a.gang && p.contacts.includes(a.id));
    const wanted=wantedLevel(p.wanted);
    const networks = contacts.map(a => this.contactRow(a)).join('');
    const armedAction = this.selectedNpc && p.inventory.pistol > 0 ? button(`${icon('shield')} Fire at selected person`, 'crime', 'btn btn-dark', 'data-kind="shoot"') : '';
    const deliveries = (s.underworld?.deliveries || []).filter(order => order.playerId === p.id).slice(-4).reverse();
    const pending = deliveries.some(order => order.status === 'outbound');
    const available = this.api.getConnection() === 'connected' && s.speed > 0 && p.jailUntil <= s.minutes && p.hospitalUntil <= s.minutes && p.needs.health >= 6 && !p.vehicle && !p.taskUntil;
    const door = this.lockedDoor(), attempt = s.underworld?.attempts[p.id], selling = canSellLoot(s,p);
    const nearGate = p.zone === 'town' && Math.hypot(p.x-SECRET_ENTRANCE.x,p.y-SECRET_ENTRANCE.y) <= 2;
    const loot = Object.entries(LOOT_ITEMS).filter(([key]) => p.inventory[key] > 0);
    const catalogue = Object.entries(UNDERWORLD_ITEMS).map(([key,item]) => `<article class="product-card underworld-product" data-underworld-item="${esc(key)}"><span class="product-icon" aria-hidden="true">${item.emoji}</span><div><strong>${esc(item.name)}</strong><small>${money(item.price)} · ${p.inventory[key] || 0} carried</small><p>${esc(item.description)}</p></div>${button('Order', 'underworld-order', 'btn buy-button', `data-item="${esc(key)}" aria-label="Order ${esc(item.name)}" ${!available || pending || p.cash < item.price ? 'disabled' : ''}`)}</article>`).join('');
    const shipment = deliveries.map(order => `<article class="underworld-delivery" data-underworld-delivery="${esc(order.id)}"><strong>${esc(UNDERWORLD_ITEMS[order.item as keyof typeof UNDERWORLD_ITEMS]?.name || order.item)} × ${order.quantity}</strong><span>${esc(({outbound:'Courier on the way',leaving:'Delivered · courier leaving',delivered:'Delivered',cancelled:'Cancelled · refunded'} as Record<string,string>)[order.status] || order.status)} · ${money(order.total)}</span>${order.status === 'outbound' ? '<small>Meet outside your building. Your items enter the bag only at the physical handoff.</small>' : ''}</article>`).join('');
    const lootRows = loot.map(([key,item]) => `<article class="product-card underworld-loot" data-fence-item="${esc(key)}"><span class="product-icon" aria-hidden="true">${item.emoji}</span><div><strong>${esc(item.name)}</strong><small>${p.inventory[key]} carried · ${money(item.sellPrice)} each</small></div>${button('Sell 1','underworld-sell','btn buy-button',`data-item="${esc(key)}" aria-label="Sell ${esc(item.name)} to fence" ${available && selling ? '' : 'disabled'}`)}</article>`).join('');
    return `<div class="underworld-hero"><span class="eyebrow">PRIVATE MARKET · 💀</span><h2>Below the city.</h2><p>Night work. Rival crews.<br>Real money, real consequences.</p></div>'<div class="card"><h3>Plan Heist</h3><p>Weekly gang raid on Community Aid surplus. Join a gang, download its app from Play Store with active recharge, unlock with the Underworld code, then answer the heist invitation in the gang app.</p></div>'+${renderGangCareer(s,p,this.api.getConnection()==='connected')}${renderGangRecruitment(s,p,this.api.getConnection()==='connected',this.gangConsents)}<div class="underworld-rule"><strong>Night locks · 22:00–06:00</strong><p>Your home and authorised workplaces accept your key. Breaking another lock takes time and tools; police can investigate.</p></div><div class="section-heading"><h3>Discreet supplies</h3><span>Physical delivery</span></div>${catalogue}${pending ? '<p class="dark-note" role="status">One delivery at a time. Meet the courier outside; they leave town after the handoff.</p>' : ''}${shipment ? `<div class="section-heading"><h3>Your deliveries</h3></div>${shipment}` : ''}<div class="section-heading"><h3>At the door</h3><span>Use carried tools</span></div>${attempt ? `<div class="underworld-rule" role="status"><strong>Opening ${esc(TOWN.buildings.find(b=>b.id===attempt.buildingId)?.name || attempt.buildingId)}</strong><progress max="100" value="${Math.max(0,Math.min(100,(s.minutes-attempt.startedAt)/(attempt.completeAt-attempt.startedAt)*100))}" aria-label="Break-in progress"></progress><p>Stay beside the door for ${Math.max(0,Math.ceil(attempt.completeAt-s.minutes))} more game minutes. Moving away cancels the attempt.</p>${button('Cancel attempt','cancel-break-in','btn btn-dark btn-full')}</div>` : door ? `<p class="dark-note">${esc(door.name)} is locked. Choose a carried tool and stay by its door.</p><div class="crime-actions">${Object.entries(UNDERWORLD_ITEMS).map(([key,item]) => button(`Use ${esc(item.name)}`,'break-in','btn btn-dark',`data-tool="${esc(key)}" data-building-id="${esc(door.id)}" ${available && p.inventory[key]>0 && !p.vehicle && !p.taskUntil ? '' : 'disabled'}`)).join('')}</div>` : '<p class="dark-note">Stand beside a locked entrance at night to use a tool. Open Inventory with I to see what you carry.</p>'}${p.zone !== 'town' && nightLockState(s,p.zone,p).broken ? button('Search nearby valuables cache','search-loot','btn btn-dark btn-full') : ''}<div class="section-heading"><h3>💀 The quiet buyer</h3><span>Rang Tailors</span></div><div class="underworld-rule"><p>A normal clothing shop out front. Use the secret side-alley gate for the hidden counter, then sell stolen goods in person. Each place holds only a small amount of loot per night.</p>${button('Mark secret side gate','underworld-waypoint','btn btn-dark btn-full')}${p.underworldAccess && p.zone==='tailor' ? button('Leave through secret gate','underworld-gate','btn btn-dark btn-full','data-gate-action="leave"') : button('Enter secret gate','underworld-gate','btn btn-dark btn-full',`data-gate-action="enter" ${available && nearGate ? '' : 'disabled'}`)}<small>${selling ? 'At the hidden counter · buyer ready' : p.underworldAccess && p.zone==='tailor' ? 'Move beside the hidden counter.' : 'Selling is available only inside the secret room.'}</small></div>${lootRows || '<p class="dark-note">No stolen goods in your bag. Search nearby containers after a successful break-in.</p>'}<div class="section-heading"><h3>Street contacts</h3><span>${contacts.length}</span></div>${contacts.length ? networks : '<div class="dark-empty">Connections start face to face. Get to know the people behind the ordinary jobs.</div>'}<div class="section-heading"><h3>Your reputation</h3></div><div class="underworld-stats"><span>WANTED<strong>${wanted ? '★'.repeat(wanted) : 'Clear'}</strong></span><span>AFFILIATION<strong>${esc(p.gang || 'Independent')}</strong></span></div>${p.gang&&!p.gangCareer?'<p class="dark-note">Your existing affiliation is an association. Complete recruitment above to choose a full-time gang career.</p>':''}<div class="section-heading"><h3>Street actions</h3><span>At your location</span></div><div class="crime-actions">${button(`${icon('bank')} Rob nearby ATM`, 'crime', 'btn btn-dark', 'data-kind="atm"')}${button(`${icon('truck')} Steal vehicle`, 'crime', 'btn btn-dark', 'data-kind="vehicle"')}${this.selectedNpc ? button(`${icon('bolt')} Confront selected person`, 'crime', 'btn btn-dark', 'data-kind="assault"') : ''}${armedAction}</div>${wanted ? button(`${icon('shield')} Surrender at police station`, 'surrender', 'btn btn-dark btn-full') : ''}<p class="dark-note">Police sight, darkness and obstacles matter. Reports alone cannot identify a suspect.</p>`;
  }
  private renderMap(): string {
    const s = this.state!, p = this.player!;
    const roads = TOWN.roads.map(r => `<polyline points="${r.points.map(pt => `${pt.x},${pt.y}`).join(' ')}" fill="none" stroke="#e8e0d2" stroke-width="${r.width}" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
    const buildings = TOWN.buildings.map(b => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx=".5" fill="${b.id === p.home ? '#d58b70' : '#97ada0'}" stroke="#fbf7ee" stroke-width=".5"/>`).join('');
    const marker = townPoint(p);
    const waypoint = resolveWaypoint(this.activeWaypoint, s, p), target = waypoint && townPoint(waypoint);
    const route = marker && waypoint ? navigationView(s, { ...p, ...marker, zone: 'town' }, waypoint).route : [];
    const routeArt = route.length ? `<polyline data-map-route points="${route.map(pt => pt.x + ',' + pt.y).join(' ')}" fill="none" stroke="#b47d27" stroke-width="1" stroke-dasharray="2 1"/>` : '';
    const waypointArt = target ? `<circle data-map-waypoint cx="${target.x}" cy="${target.y}" r="2.4" fill="#ffcc70" stroke="#513e23" stroke-width=".7"/>` : '';
    const routeCaption = waypoint ? `<p class="map-footnote" data-map-destination>Pin: ${esc(waypoint.label)}${waypoint.zone !== 'town' ? ' · inside ' + esc(building(waypoint.zone||'')?.name) : ''}</p>${button('Clear waypoint', 'clear-waypoint', 'btn btn-quiet btn-full')}` : '';
    return `<div class="app-intro"><span class="eyebrow">RAJWADA / SARAFA</span><h2>Town map</h2><p>Tap a destination to sync its pin with your HUD minimap.</p></div><div class="town-map"><svg viewBox="0 0 ${TOWN.width} ${TOWN.height}" aria-label="Map of your neighbourhood"><rect width="${TOWN.width}" height="${TOWN.height}" fill="#e5e6d8"/>${roads}${buildings}<text data-map-underworld x="${SECRET_ENTRANCE.x}" y="${SECRET_ENTRANCE.y-1}" font-size="5" text-anchor="middle" aria-label="Underworld secret gate">💀</text>${routeArt}${waypointArt}${marker ? `<circle cx="${marker.x}" cy="${marker.y}" r="2.7" fill="#f9f5ec"/><circle cx="${marker.x}" cy="${marker.y}" r="1.5" fill="#416e83"/>` : ''}</svg><span>${icon('pin')} You are here · gold = waypoint</span></div><div class="map-shortcuts">${button(`${icon('home')} Home`,'home-waypoint','btn')}${p.role || p.gangCareer ? button(`${icon('work')} Work`,'work-waypoint','btn') : ''}${button('💀 Secret gate','underworld-waypoint','btn')}</div>${routeCaption}<div class="map-legend"><span><i></i>Places</span><span><i></i>Your home</span><span><i></i>You</span><span>💀 Secret buyer</span></div><div class="section-heading"><h3>Places to go</h3><span>${TOWN.buildings.length}</span></div>${TOWN.buildings.map(b => `<button type="button" class="place-row" data-action="waypoint" data-id="${esc(b.id)}"><span class="place-icon">${icon(b.id === p.home ? 'home' : b.kind.includes('hospital') ? 'medical' : b.kind.includes('cafe') ? 'coffee' : 'pin')}</span><span><strong>${esc(b.name)}</strong><small>${esc(b.id === p.home ? 'Your home' : b.kind.replaceAll('_', ' '))}</small></span>${icon('arrow')}</button>`).join('')}${s.appointments.some(a => a.playerId === p.id && a.status === 'scheduled') ? '<p class="muted map-footnote">Check Messages for your upcoming plans.</p>' : ''}`;
  }
  private renderHouse(): string {
    const p = this.player!, home = TOWN.buildings.find(b => b.id === p.home), furniture = this.state!.furniture[p.home] || [];
    const pieces = Object.entries(FURNITURE_PRICES).map(([kind, price]) => ({ kind, price }));
    const placed = furniture.length ? `<div class="section-heading"><h3>Placed furniture</h3></div>${furniture.filter(prop => prop.kind !== 'door').map(prop => `<div class="furniture-row"><span>${esc(prop.name || prop.kind)}</span><div>${button('Move', 'move-furniture', 'text-button', `data-id="${esc(prop.id)}"`)}${button('↻', 'rotate-furniture', 'text-button', `data-id="${esc(prop.id)}" aria-label="Rotate ${esc(prop.name)}"`)}${button('Sell', 'remove-furniture', 'text-button', `data-id="${esc(prop.id)}"`)}</div></div>`).join('')}` : '';
    const forSale = TOWN.buildings.find(b => b.id === 'home_sale');
    return `${renderHousehold(this.state!,p)}${renderSocialActivity(this.state!,p)}<div class="app-hero house-hero"><span class="eyebrow">PROPERTY & FURNITURE</span><h2>Home base.</h2><p>${esc(home?.name || 'A place to call your own')}</p>${button(`${icon('pin')} Take me home`, 'home-waypoint', 'btn btn-light')}</div>
      <div class="section-heading"><h3>Your pockets</h3></div><div class="inventory-list">${Object.entries(p.inventory).filter(([, n]) => n > 0).map(([key, n]) => `<span>${esc(key.replaceAll('_', ' '))}<b>×${n}</b></span>`).join('') || '<p class="muted">Your pockets are empty. Visit the grocery or a food stall.</p>'}</div>
      ${button(`${icon('food')} Open inventory`, 'app', 'btn btn-primary btn-full', 'data-app="inventory"')}${button(`${icon('shop')} Find food & supplies`, 'app', 'btn btn-quiet btn-full', 'data-app="shops"')}
      <div class="section-heading"><h3>Make it yours</h3><span>Furniture shop</span></div><p class="muted small-text">Place furniture inside your own home. Doors and essential access must stay clear.</p>
      <div class="furniture-grid">${pieces.map(piece => `<button type="button" data-action="furniture" data-kind="${piece.kind}"><span class="furniture-symbol furniture-${piece.kind}">${icon(['bed', 'sofa'].includes(piece.kind) ? 'home' : ['stove', 'fridge', 'table'].includes(piece.kind) ? 'food' : piece.kind === 'desk' ? 'code' : piece.kind === 'plant' ? 'sun' : 'drop')}</span><strong>${piece.kind[0].toUpperCase() + piece.kind.slice(1)}</strong><small>${money(piece.price)}</small></button>`).join('')}</div>${placed}
      <div class="section-heading"><h3>Little companions</h3></div>${this.state!.animals.filter(a => a.owner === p.id).map(a => `<div class="pet-row"><span class="pet-emoji">${a.kind === 'dog' ? '🐕' : '🐈'}</span><span><strong>${esc(a.name)}</strong><small>${esc(a.activity)} · Hunger ${petHunger(a)}</small></span></div>`).join('') || '<p class="muted">Meet a dog or cat in town to adopt a companion.</p>'}
      <div class="section-heading"><h3>Put down roots</h3></div><div class="property-card"><strong>Own your Aangan apartment</strong><p>Buy your rental unit and make it your permanent home.</p>${ownsHome(p,'playerhome') ? '<p class="muted" data-owned-home="playerhome">You own this apartment.</p>' : button('Buy unit · ₹25,000', 'property', 'btn btn-full', 'data-id="playerhome"')}</div>${forSale ? `<div class="property-card"><strong>${esc(forSale.name)}</strong><p>A furnished courtyard home for your next chapter.</p>${button('Find this home', 'waypoint', 'btn btn-quiet', 'data-id="home_sale"')}${ownsHome(p,'home_sale') ? '<p class="muted" data-owned-home="home_sale">You own this home.</p>' : button('Buy home · ₹25,000', 'property', 'btn btn-full', 'data-id="home_sale"')}</div>` : ''}${button('Request community aid', 'aid', 'btn btn-quiet btn-full')}`;
  }
  private renderBank(): string {
    const p = this.player!;
    const bankBuilding=TOWN.buildings.find(b=>b.id==='bank');
    const accessible=p.zone==='bank'||p.zone==='town'&&((!!bankBuilding&&Math.hypot(p.x-bankBuilding.door.x,p.y-bankBuilding.door.y)<=4)||Math.hypot(p.x-120,p.y-22)<=4);
    return `${renderJointBank(this.state!,p)}<div class="bank-card"><span>PAISA · LOCAL BANKING</span>${icon('bank')}<small>AVAILABLE IN BANK</small><h2>${money(p.bank)}</h2><p>${esc(p.name)}</p><div><span>Cash in hand</span><strong>${money(p.cash)}</strong></div></div><div class="bank-summary"><span>Debt<strong class="${p.debt ? 'negative' : ''}">${money(p.debt || 0)}</strong></span><span>Daily rate<strong>${money(p.salary || 0)}</strong></span></div><div class="section-heading"><h3>Move your money</h3></div><p class="muted small-text">${accessible?'Bank or ATM nearby.':'Visit Nagar Bank or its street ATM to deposit and withdraw.'}</p><form data-form="bank" class="bank-form"><label>Amount<input type="number" name="amount" min="1" max="100000" value="100" required aria-label="Bank transfer amount"></label><div class="button-pair"><button type="submit" name="operation" value="deposit" class="btn" ${accessible?'':'disabled'}>Deposit</button><button type="submit" name="operation" value="withdraw" class="btn" ${accessible?'':'disabled'}>Withdraw</button></div></form>${p.debt ? `<form data-form="debt" class="debt-form"><label>Debt repayment<input type="number" name="amount" min="1" max="${Math.ceil(p.debt)}" value="${Math.min(100, Math.ceil(p.debt))}" required></label><button type="submit" class="btn btn-primary btn-full">Repay debt</button></form>` : ''}<button type="button" data-action="app" data-app="bills" class="btn btn-full">Open bills</button><div class="section-heading"><h3>Community Aid</h3></div><div class="bank-summary"><span>Fund balance<strong>${money((this.state as any).communityAid?.balance??50000)}</strong></span><span>Debt<strong>${money((this.state as any).communityAid?.debt??0)}</strong></span><span>Salary tax<strong>${Math.round(((this.state as any).communityAid?.salaryTaxRate??.05)*100)}%</strong></span><span>Business tax<strong>${Math.round(((this.state as any).communityAid?.businessTaxRate??.3)*100)}%</strong></span></div><p class="muted small-text">Unemployed support ₹400/day from Community Aid. Mayor reviews tax rates every 2 days.</p><p class="muted small-text">Town today: weather and news update daily. Dealership City Hatch 60000, Family Sedan 120000, Road SUV 250000, Sports Coupe 600000, Luxury GT 1200000.</p><div class="section-heading"><h3>Recent transactions</h3></div>${this.state!.ledger.filter(l => l.actor === p.id).slice(-12).reverse().map(l => `<div class="ledger-row"><span><strong>${esc(l.reason)}</strong><small>Day ${Math.floor(l.at / 1440) + 1} · ${time(l.at)}</small></span><b class="${l.amount < 0 ? 'negative' : 'positive'}">${l.amount > 0 ? '+' : ''}${money(l.amount)}</b></div>`).join('') || '<p class="muted">Your first transaction is still ahead.</p>'}`;
  }
  private renderBills(): string {
    const p=this.player!,s=this.state!,bills=playerBills(s,p);
    const unavailable=this.api.getConnection()!=='connected'||p.online===false||s.speed<=0||(p.intoxication?.blackoutUntil||0)>s.minutes;
    const row=(bill:BillView)=>{
      const timing=bill.upcoming?`Due day ${Math.floor((bill.dueAt||0)/1440)+1} · ${time(bill.dueAt||0)}`
        :bill.status==='recorded'?'Earlier save · payment status unavailable'
        :bill.status==='paid'?bill.paidAt===undefined?'Settled before bill history':`Paid day ${Math.floor(bill.paidAt/1440)+1} · ${time(bill.paidAt)}`
        :`Due now${bill.debtBacked?' · included in debt':''}`;
      const balance=bill.status==='paid'?`${money(bill.paidAmount)} paid`:bill.status==='recorded'?`${money(bill.amount)} recorded`:`${money(bill.outstanding)} outstanding`;
      return `<article class="product-card bill-card" data-bill-id="${esc(bill.id)}"><span class="product-icon" aria-hidden="true">${bill.category==='rent'?'🏠':'🧾'}</span><div><strong>${esc(bill.title)}</strong><small>${timing}</small><small>${balance}</small></div>${bill.status==='unpaid'?`<div class="bill-actions">${button(`Pay with cash · ${money(bill.outstanding)}`,'pay-bill','btn',`data-bill-id="${esc(bill.id)}" data-source="cash" ${!unavailable&&p.cash>=bill.outstanding?'':'disabled'}`)}${button(`Pay with bank · ${money(bill.outstanding)}`,'pay-bill','btn',`data-bill-id="${esc(bill.id)}" data-source="bank" ${!unavailable&&p.bank>=bill.outstanding?'':'disabled'}`)}</div>`:`<span class="bill-paid" role="status">${bill.status==='paid'?'Paid':'Recorded'}</span>`}</article>`;
    };
    const due=bills.filter(bill=>bill.status==='unpaid'),history=bills.filter(bill=>bill.status==='paid'),earlier=bills.filter(bill=>bill.status==='recorded');
    return `<div class="app-hero shop-hero"><span class="eyebrow">YOUR MONEY</span><h2>Every bill, in one place.</h2><p>Review rent, monthly electricity (bijli), workplace and traffic fines, and paid receipts. Choose cash or bank for each bill. Community Aid: unemployed support 400/day if no legitimate job (underworld counts as unemployed); ends on legitimate job.</p><button type=button data-action="aid">Apply for Community Aid support</button><div class="bill-balances"><span>Cash <strong>${money(p.cash)}</strong></span><span>Bank <strong>${money(p.bank)}</strong></span></div></div><div class="section-heading"><h3>To pay</h3><span>${due.length}</span></div>${due.map(row).join('')||'<div class="tip-card"><p>You have no bills due. Paid rent, workplace fines and traffic fines stay in your history.</p></div>'}<div class="section-heading"><h3>Payment history</h3><span>${history.length}</span></div>${history.map(row).join('')||'<p class="muted">Your paid bills will appear here.</p>'}${earlier.length?`<div class="section-heading"><h3>Earlier records</h3><span>${earlier.length}</span></div><p class="muted">These fines are already part of your saved record. Any outstanding balance stays in your existing debt.</p>${earlier.map(row).join('')}`:''}<button type="button" data-action="app" data-app="bank" class="btn btn-full">Open Paisa banking</button>`;
  }
  private renderSettings(): string {
    const s = this.state!, host = s.hostId === this.playerId;
    const sound=soundPreferences();
    return `<div class="app-intro"><span class="eyebrow">SAVE SETTINGS</span><h2>Town controls</h2><p>Invite friends, change time or check your connection.</p></div><div class="settings-card"><small>INVITE YOUR FRIENDS</small><div class="invite-large">${esc(s.roomId)}${button(icon('copy'), 'invite', 'icon-button', 'aria-label="Copy invite code"')}</div><p>Up to 4 residents. Share the server address and this code.</p></div><div class="section-heading"><h3>Music &amp; sounds</h3></div><div class="audio-controls"><label>Music volume<input type="range" min="0" max="100" value="${sound.music}" data-audio="music" aria-label="Music volume"></label><label>Vehicle sound volume<input type="range" min="0" max="100" value="${sound.effects}" data-audio="effects" aria-label="Vehicle sound volume"></label><label class="mute-audio"><input type="checkbox" data-audio="mute" ${sound.mute?'checked':''}> Mute all audio</label></div><div class="section-heading"><h3>Town clock</h3><span>${host ? 'You are the host' : 'Host controls'}</span></div><p class="muted small-text">Normal speed: 1 real minute = 1 game hour. Use the clock button to cycle 1×, 5× and 20×. NPCs, travel and work follow the same speed. Pausing stops the town; conversations stay available.</p><div class="speed-controls">${[0, 0.25, 1, 5, 20].map(speed => button(speed === 0 ? 'Pause' : `${speed}×`, 'speed', `btn ${s.speed === speed ? 'btn-primary' : ''}`, `data-speed="${speed}" ${host ? '' : 'disabled'}`)).join('')}</div><div class="section-heading"><h3>Residents</h3></div>${Object.values(s.players).map(a => `<div class="contact-row resident-row">${avatar(a)}<span><strong>${esc(a.name)}${a.id === s.hostId ? ' <em>HOST</em>' : ''}</strong><small>${a.online ? 'In town' : 'Safely suspended'}</small></span><i class="status-dot ${a.online ? 'online' : ''}"></i></div>`).join('')}<div class="settings-card ai-card"><span class="${this.aiStatus === 'connected' ? 'live-dot' : 'offline-dot'}"></span><strong>${esc(this.aiStatus === 'connected' ? 'AI service responded' : this.aiStatus === 'fallback' ? 'An AI route used offline dialogue' : this.aiEnabled ? 'AI routes configured · awaiting connection' : 'Offline conversation mode')}</strong><p>${esc(this.aiStatus === 'fallback' ? this.aiReason || 'The AI service could not reply. Authored dialogue keeps conversations available.' : this.aiEnabled ? 'Each route connects independently. In-person typed conversations use Z.AI glm-4.7-flash (one request at a time), with Gemini 3.5 Flash Lite fallback when busy, on errors, or after six seconds; phone and social messages randomly choose Gemini 3.5 or 3.1 Flash Lite; background events use Kilo kilo-auto/free. Each reply shows whether it used AI or authored dialogue.' : 'The town simulation and authored dialogue remain available. Server configuration: ZAI_API_KEY for primary in-person chat; GEMINI_API_KEY for its Gemini 3.5 Flash Lite fallback and phone/social messages; KILO_API_KEY for background events. Missing providers retain authored dialogue.')}</p></div><p class="muted small-text">Empty towns save and pause. Your needs and bills suspend when you disconnect. Injuries, wanted status and jail are preserved.</p>${button('How to play', 'help', 'btn btn-full')}`;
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
      <div class="person-buttons">${button(icon('pin') + ' Find resident', 'locate-resident', 'btn', `data-id="${esc(npc.id)}"`)}${button(`${icon('chat')} ${hasMessages ? 'Continue conversation' : 'Say hello'}`, 'person-chat', 'btn btn-primary', pending || !nearby && !hasContact ? 'disabled' : '')}${!hasContact ? button(`${icon('phone')} Ask for number`, 'contact', 'btn', !contactNearby || !isPlayer && !readiness.ready ? 'disabled aria-describedby="contact-hint"' : '') : button(`${icon('phone')} Message`, 'person-phone', 'btn')}</div>
      ${!hasContact && !isPlayer ? `<p class="contact-hint" id="contact-hint">${esc(readiness.reason)}</p>` : ''}
      ${nearby || hasMessages || pending ? `<div class="nearby-conversation"><div class="message-list nearby-message-list" id="nearby-message-list" role="log" aria-label="Conversation with ${esc(npc.name)}" aria-live="polite"></div></div>` : ''}
      ${nearby ? `<form class="person-compose" data-form="nearby" data-recipient="${esc(npc.id)}"><input name="text" maxlength="700" placeholder="${pending ? 'Write your next message…' : 'Say something…'}" autocomplete="off" aria-label="Talk to ${esc(npc.name)}" required><button type="submit" aria-label="Speak" ${pending ? 'disabled' : ''}>${pending ? '<span class="spinner"></span>' : icon('send')}</button></form>` : '<p class="nearby-hint">Walk closer to talk in person. Exchange numbers to chat remotely.</p>'}
      ${this.chatErrors.has(npc.id) ? `<p class="chat-error" role="alert">${esc(this.chatErrors.get(npc.id))}</p>` : ''}
      ${!isPlayer && (nearby || hasMessages) ? `<p class="conversation-mode">${esc(this.conversationMode('nearby'))}</p>` : ''}
      ${!isPlayer ? renderRelationshipControls(this.state!,p,npc) : ''}
      ${memories.length ? `<div class="section-heading"><h3>Shared history</h3></div><ul class="memory-list">${memories.slice(-4).reverse().map(memory => `<li>${esc(memory)}</li>`).join('')}</ul>` : ''}`);
    this.renderMessages(npc.id, '#nearby-message-list');
    this.renderAvatars();
  }

  private onClick = (event: Event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]'); if (!target) return;
      if ((target as HTMLButtonElement).disabled) return; const action = target.dataset.action!; if(action!=='app'&&action!=='phone-home'){this.pendingBtn=target as HTMLButtonElement; this.pendingBtn.disabled=true; setTimeout(()=>this.pendingBtn?.removeAttribute('disabled'),4000);} 
    const p = this.player, s = this.state;
    switch (action) {
      case 'emergency-call': {
        const service=target.dataset.service;
        if(service==='police'||service==='ambulance')void this.socialCommand({type:'emergencyCall',service,targetId:this.emergencyTarget()?.id});
        break;
      }
      case 'phone': this.togglePhone(); break;
      case 'inventory': this.toggleInventory(); break;
      case 'buy-drink': this.api.send({type:'buyDrink',item:target.dataset.item,quantity:1}); break;
      case 'drink': this.api.send({type:'drink',item:target.dataset.item}); break;
      case 'dance': this.api.send({type:'dance'}); this.togglePhone(false); break;
      case 'leave-venue': this.api.send({type:'leaveVenue'}); this.togglePhone(false); break;
      case 'book-taxi-home': if(p){this.api.send({type:'bookTaxi',destinationId:p.home});this.navigate('travel');} break;
      case 'book-taxi': this.api.send({type:'bookTaxi',destinationId:target.dataset.destinationId}); break;
      case 'taxi-board': this.api.send({type:'taxiBoard'}); break;
      case 'taxi-cancel': this.api.send({type:'taxiCancel'}); break;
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
      case 'town-view': dispatch('toggle-town-view'); break;
      case 'phone-home': this.chatId = ''; this.navigate('home'); break;
      case 'read-work-email': target.closest('details')?.setAttribute('open',''); break;
      case 'recharge-buy': this.api.send({type:'rechargeBuy'}); break;
case 'gang-download': this.api.send({type:'appDownload',gang:(this.player as any)?.gangCareer?.gang}); break;
case 'gang-unlock': {const el=document.querySelector('#gang-code') as HTMLInputElement|null; this.api.send({type:'gangAppUnlock',gang:(this.player as any)?.gangCareer?.gang,code:el?.value||sessionStorage.getItem('gang-code')||''}); break;}
case 'gang-role-produce': this.api.send({type:'gangRole',role:'produce'}); break;
case 'gang-role-sell': this.api.send({type:'gangRole',role:'sell'}); break;
case 'gang-heist-yes': this.api.send({type:'gangHeistRespond',accept:true}); break;
case 'gang-heist-no': this.api.send({type:'gangHeistRespond',accept:false}); break;
case 'app': this.navigate(target.dataset.app as App, target.dataset.id); break;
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
      case 'vehicle-purchase': {
        const modelId = target.dataset.modelId || '';
        if (s && p) { const status = vehiclePurchaseStatus(s,p,modelId); if (status.ready) this.api.send({ type:'vehiclePurchase',modelId }); else this.toast(status.reason); }
        break;
      }
      case 'pet': this.api.send({ type: 'pet', animalId: target.dataset.id }); break;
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
      case 'order-food': {
        if(this.foodSubmitting)break;
        const item=target.dataset.item||'',quantity=this.foodCart.get(item)||0,portions=[...this.foodCart.values()].reduce((sum,value)=>sum+value,0);
        if(item&&portions<5){this.foodCart.set(item,quantity+1);this.renderPhone(true);} break;
      }
      case 'remove-food': { if(this.foodSubmitting)break;const item=target.dataset.item||'',quantity=this.foodCart.get(item)||0;if(quantity>1)this.foodCart.set(item,quantity-1);else this.foodCart.delete(item);this.renderPhone(true);break; }
      case 'checkout-food': {
        if(!this.state||!this.player)break;
        const items=[...this.foodCart].filter(([,quantity])=>quantity>0).map(([item,quantity])=>({item,quantity}));
        if(items.length)void this.checkoutFood(items);break;
      }
      case 'locate-pet': { const animal = s?.animals.find(a => a.id === target.dataset.id); if (animal) this.locate(animal, animal.name, 'pet', animal.id); break; }
      case 'locate-vehicle': { const vehicle = s?.vehicles.find(v => v.id === target.dataset.id); if (vehicle) this.locate(vehicle, vehicle.name, 'vehicle', vehicle.id); break; }
      case 'close-person': this.selectPerson(''); break;
      case 'select-person': this.selectPerson(target.dataset.id!); this.togglePhone(false); break;
      case 'open-chat': this.navigate('chats', target.dataset.id); break;
      case 'chat-list': this.chatId = ''; this.renderPhone(); break;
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
      case 'social-date-cancel': void this.socialCommand({type:'dateCancel',dateId:target.dataset.id}); break;
      case 'social-move-out': void this.socialCommand({type:'moveOut'}); break;
      case 'social-share': void this.socialCommand({type:'financialSharing',action:'propose',npcId:target.dataset.id}); break;
      case 'social-sharing-end': void this.socialCommand({type:'financialSharing',action:'end'}); break;
      case 'job': this.api.send({ type: 'job', role: target.dataset.role }); break;
      case 'work': this.api.send({ type: 'work' }); break;
      case 'work-waypoint': if (p && s) this.waypoint(workplaceStatus(p,s).destination || p.delivery || p.workplace, true); break;
      case 'remote-work-waypoint': if (p) { const destination = buildingWaypoint(p.home,'work'); if(destination) { dispatch('waypoint',destination); this.togglePhone(false); this.toast('Home laptop marked. Start a task there during your shift.'); } } break;
      case 'home-waypoint': if (p) this.waypoint(p.home); break;
      case 'waypoint': this.waypoint(target.dataset.id!, target.dataset.followJob === 'true'); break;
      case 'clear-waypoint': dispatch('waypoint', undefined); break;
      case 'cycle-speed':
        if (s && p && s.hostId === p.id) this.api.send({ type: 'time', speed: s.speed < 1 ? 1 : s.speed < 5 ? 5 : s.speed < 20 ? 20 : 1 });
        break;
      case 'speed': this.api.send({ type: 'time', speed: Number(target.dataset.speed) }); break;
      case 'eat': this.api.send({ type: 'eat', item: target.dataset.item }); break;
      case 'buy': this.api.send({ type: 'buy', item: target.dataset.item, quantity: 1 }); break;
      case 'crime': this.api.send({ type: 'crime', kind: target.dataset.kind, targetId: ['assault', 'shoot'].includes(target.dataset.kind || '') ? this.selectedNpc || undefined : undefined }); break;
      case 'gang': this.api.send({ type: 'gang', action: target.dataset.gangAction, npcId: target.dataset.id }); break;
      case 'surrender': this.api.send({ type: 'surrender' }); break;
      case 'property': this.api.send({ type: 'property', buildingId: target.dataset.id }); break;
      case 'pay-bill': this.api.send({type:'payBill',billId:target.dataset.billId,source:target.dataset.source}); break;
      case 'aid': this.api.send({ type: 'aid' }); break;
      case 'furniture': this.startFurniture(target.dataset.kind!); break;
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
    switch (form.dataset.form) {
      case 'joint-transfer': void this.socialCommand({type:'jointTransfer',accountId:form.dataset.accountId,action:(event.submitter as HTMLButtonElement)?.value||'deposit',amount:Number(data.get('amount'))}); break;
      case 'work-email': if(text)void this.sendWorkEmail(String(data.get('emailId')),text);break;
      case 'chat': if (text && !this.pendingChat.has(this.chatId)) { form.reset(); void this.sendChat(this.chatId, text, 'phone'); } break;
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
    }
  };

  private async sendChat(id: string, text: string, channel: 'nearby' | 'phone') {
    if (this.destroyed||!this.state || !id || this.pendingChat.has(id)) return;
    this.chatErrors.delete(id);
    this.pendingChat.add(id); if (this.phoneOpen && this.app === 'chats') this.renderPhone(); this.renderPerson();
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
      const result=await this.confirmed({type:'foodOrder',items});
      if(this.destroyed)return;
      if(result.ok)this.foodCart.clear();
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
