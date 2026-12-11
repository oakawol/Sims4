import Phaser from 'phaser';
import { building as resolveBuilding, STREET_PROPS, TOWN } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import type { Actor, Building, ClientApi, Point, Prop, WorldSnapshot, WorldState } from '../shared/types';
import { makeActor, makeLimeActor, makeObjects } from './sprites';
import { loadExternalSpriteSheets } from './sprite-sheet';
import { NPC_SPRITE_SOURCES } from './npc-art';
import { formatNameplate, nameplateAlpha, NAMEPLATE_STYLE } from './nameplate';
import { ClickMove, LocalMovement, RemoteMovement } from './movement';
import { findPath } from '../shared/pathfinding';
import { StaticLayers, FESTIVAL_DIYA_POINTS, FESTIVAL_KITE_POINTS } from './static-layers';
import { GULAL_ZONES } from '../shared/town-life';
import { drawPropArt } from './prop-art';
import { drawInteriorArt } from './interior-art';
import { drawGardenProp } from './garden-art';
import { worldText } from './world-text';
import { drawBathroomArt, isBathroomArchitecture, type BathroomView } from './bathroom-art';
import { drawRoadArt } from './road-art';
import { RenderState, inRenderView } from './render-state';
import { propDistance } from '../shared/work';
import { genderedTemplate } from '../shared/gender-grammar';
import { isTailorDisplay } from '../shared/clothing';
import { drawSleepingActor } from './sleep-art';
import { isSeatedActor, seatRender } from './seat-render';
import { entrancePath } from '../shared/streets';
import { FullMapUi, type FullMapViewData } from './full-map-ui';
import { fullMapState, type MapPlace } from './full-map-logic';
import { gameAudio } from './audio';
import { activePrayerWindow } from '../shared/prayer';
import { RESTAURANT_ID } from '../shared/restaurant';
import { drawDiningService } from './restaurant-art';
import { FOOD_ART_PATHS, foodTextureKey } from './food-art';
import { buildingWaypoint, gangWaypoint, navigationView, resolveWaypoint, townNavigationView, townPoint, underworldWaypoint, type Waypoint } from './navigation';
import { HudMinimap } from './minimap';
import { isWorkstation } from '../shared/workplace';
import { vehicleAngle, vehicleTexture } from './vehicle-art';
import { FENCE_POINT, SECRET_ENTRANCE, canReachLoot, nightLockState } from '../shared/underworld';
import { daylightAt } from './daylight';
import { NightLighting, type TownLamp, type AccentLight } from './night-lighting';
import { alcoholLevel, nightlifeVenue, venueHours } from '../shared/nightlife';
import { activeTaxiRide } from '../shared/taxis';
import { wantedLevel } from './police-ui';
import { petAction, petInteractionProblem } from './pet-ui';
import { canDriveVehicle } from '../shared/vehicle-economy';
import { businessParkingLot, BUSINESS_LOT_IDS, BUSINESS_LOT_SIZE, parkingBayVisual, POLICE_PARKING_BAYS, vehicleInMarkedBay } from '../shared/parking';
import { petrolPricePerPercent, vehicleAtPetrolPump } from '../shared/vehicle-service';
import { medicalJourney, medicalJourneyStatus } from './emergency-ui';
import { hideDiningCustomerBubble, npcStatusBox } from './npc-status';
import { ActivityLabelTracker, parseActivityLabelMode, pickVisibleActivityLabels, readActivityLabelMode, staggerNameLabels, type ActivityLabelMode } from './activity-labels';
import { vehicleHud } from './vehicle-hud';
import { GunfireFx } from './gunfire-fx';
import { isShopCounterZone } from '../shared/counter-hint';
import { buildingVisualBounds, drawBuildingGround, drawBuildingOverhang, drawGangBaseSurround } from './building-sprites';
import { isOpenVehicleKind, occupantVisible, vehicleKindForActor } from './vehicle-occupants';

const TILE = 16;
/** Full dark name-tag only this close to the player (tiles); farther or
 * crowded-out NPCs shrink to a minimal dot. Hovered / selected / speaking
 * (in-conversation) NPCs and the player always keep the full tag. */
const NAMEPLATE_FULL_TILES = 10;
/** Hysteresis so a tag does not flicker full/dot on the boundary. */
const NAMEPLATE_KEEP_TILES = 11;
/** Hard cap on full name-tags at once; the nearest win, the rest are dots. */
const NAMEPLATE_MAX_FULL = 8;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** A small hand-drawn pixel lock reads cleanly at street scale, unlike emoji glyphs. */
function drawDoorLock(g: Phaser.GameObjects.Graphics, open: boolean) {
  g.clear();
  // Dark enamel sign with a fine sage edge keeps the badge legible on any facade.
  g.fillStyle(0x15232b, .94); g.fillRect(-12, -15, 24, 30);
  g.lineStyle(1, 0x8c8b72, .95); g.strokeRect(-12, -15, 24, 30);
  // Steel shackle, with a gap on the right when a lock has been forced.
  g.fillStyle(0x303b43); g.fillRect(open ? -3 : -5, open ? -13 : -11, open ? 8 : 10, 3);
  g.fillRect(open ? -5 : -7, open ? -11 : -9, 3, open ? 4 : 8);
  g.fillRect(open ? 3 : 4, open ? -11 : -9, 3, open ? 10 : 8);
  g.fillStyle(0xb8c3bb); g.fillRect(open ? -2 : -4, open ? -12 : -10, 6, 1);
  g.fillRect(open ? -4 : -6, open ? -10 : -8, 1, open ? 3 : 6);
  g.fillRect(open ? 4 : 5, open ? -10 : -8, 1, open ? 7 : 5);
  // Brass body, dark outline, bright top edge and a warm shaded side.
  g.fillStyle(0x302e32); g.fillRect(-9, -3, 18, 14);
  g.fillStyle(0xe39b48); g.fillRect(-7, -2, 14, 11);
  g.fillStyle(0xffd27a); g.fillRect(-6, -2, 10, 2); g.fillRect(-7, 0, 2, 6);
  g.fillStyle(0xb9643d); g.fillRect(3, 1, 4, 7); g.fillRect(-5, 8, 10, 1);
  // Keyway and a single warm glint give the tiny sprite a clear focal point.
  g.fillStyle(0x3a3132); g.fillRect(-1, 2, 2, 2); g.fillRect(-2, 4, 4, 3);
  g.fillStyle(0xffe39b); g.fillRect(-5, 1, 1, 2);
}

export class TownScene extends Phaser.Scene {
  api: ClientApi;
  state?: WorldState;
  renderState?: RenderState;
  zone = '';
  actors = new Map<string, Phaser.GameObjects.Sprite>();
  labels = new Map<string, Phaser.GameObjects.Text>();
  thoughts = new Map<string, Phaser.GameObjects.Text>();
  speeches = new Map<string, Phaser.GameObjects.Text>();
  diningPlates = new Map<string, Phaser.GameObjects.Container>();
  vehicles = new Map<string, Phaser.GameObjects.Sprite>();
  private vehicleImpactSeen = new Map<string, number>();
  private vehicleSparks: { x: number; y: number; until: number }[] = [];
  animals = new Map<string, Phaser.GameObjects.Sprite>();
  animalBubbles = new Map<string, Phaser.GameObjects.Text>();
  fires = new Map<string, Phaser.GameObjects.Sprite>();
  underworldCouriers = new Map<string, Phaser.GameObjects.Container>();
  doorLocks = new Map<string, Phaser.GameObjects.Container>();
  buildingOverhangs: { id: string; graphics: Phaser.GameObjects.Graphics; bounds: { x: number; y: number; w: number; h: number } }[] = [];
  underworldMapMarker?: Phaser.GameObjects.Text;
  staticObjects: Phaser.GameObjects.GameObject[] = [];
  televisionScreens = new Map<string, Phaser.GameObjects.Graphics>();
  night!: Phaser.GameObjects.RenderTexture;
  nightLighting!: NightLighting;
  weather!: Phaser.GameObjects.Graphics;
  ambience!: Phaser.GameObjects.Graphics;
  lighting!: Phaser.GameObjects.Graphics;
  lamps: TownLamp[] = [];
  windowLights: Point[] = [];
  accentLights: AccentLight[] = [];
  steam: Point[] = [];
  stations: { x: number; y: number; kind: string }[] = [];
  foliage: Phaser.GameObjects.Image[] = [];
  overviewLabels: Phaser.GameObjects.Text[] = [];
  overview = false;
  overviewZoom?: number;
  fullMap?: FullMapUi;
  private townNavRoute: { route: Point[]; distance?: number } = { route: [] };
  mapDrag?: { id: number; x: number; y: number; scrollX: number; scrollY: number; moved: boolean };
  ambientTime = 0;
  lastViewport = '';
  effects!: Phaser.GameObjects.Graphics;
  gunfireFx = new GunfireFx();
  activityTimes = new Map<string, { activity: string; since: number }>();
  activityLabels = new ActivityLabelTracker();
  activityLabelMode: ActivityLabelMode = readActivityLabelMode();
  activityLabelAlpha = new Map<string, number>();
  activityLabelVisible = new Set<string>();
  nameLabelOffsets = new Map<string, number>();
  fullNameLabels = new Set<string>();
  private nameplateFull = new Map<string, boolean>();
  private hoverPointer?: { x: number; y: number };
  ground!: Phaser.GameObjects.Graphics;
  detail!: Phaser.GameObjects.Graphics;
  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  touchVector = { dx: 0, dy: 0 };
  previousInput = '';
  inputAt = 0;
  lastMoveInput?: { dx: number; dy: number; run: boolean };
  moveResendTimer?: ReturnType<typeof setInterval>;
  furnitureKind?: string;
  furniturePlacement?: { kind: string; propId?: string; rotation?: number; action?: 'move' | 'buy' };
  ghost?: Phaser.GameObjects.Rectangle;
  marker?: Phaser.GameObjects.Container;
  waypoint?: Waypoint;
  minimap?: HudMinimap;
  minimapAt = -Infinity;
  lastContext = '';
  contextAt = -Infinity;
  furnitureVersion = '';
  selected?: string;
  disposers: (() => void)[] = [];
  localMovement = new LocalMovement();
  clickMove = new ClickMove();
  remoteMovement = new RemoteMovement();
  private seatedLatch = new Map<string, { x: number; y: number; zone: string }>();
  lastMoved = new Map<string, number>();
  staticLayers!: StaticLayers;
  bathroomView?: BathroomView;
  constructor(api: ClientApi) { super({ key: 'town' }); this.api = api; }
  preload() {
    // Optional PNG sprite sheets in public/sprites/; absent = procedural fallback.
    void loadExternalSpriteSheets();
    this.load.spritesheet('urban', '/assets/kenney/Tilemap/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet('modern', '/assets/additional/roguelike-modern-city/Tilemap/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet('tiny-town', '/assets/additional/tiny-town/Tilemap/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet('tiny-dungeon', '/assets/additional/tiny-dungeon/Tilemap/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet('rpg', '/assets/additional/roguelike-rpg-pack/Spritesheet/roguelikeSheet_transparent.png', { frameWidth: 16, frameHeight: 16, spacing: 1 });
    this.load.atlas('interiors', '/assets/additional/curated/interiors.png', '/assets/additional/curated/interiors.json');
    for (const [item, path] of Object.entries(FOOD_ART_PATHS)) this.load.svg(foodTextureKey(item), path);
    for (const person of ['adam', 'alex', 'amelia', 'bob']) for (const pose of ['run', 'sit', 'sit-front']) this.load.image(`lime-${person}-${pose}`, `/assets/additional/curated/${person}-${pose === 'sit-front' ? 'sit3' : pose}.png`);
    for (const [name, path] of Object.entries(NPC_SPRITE_SOURCES)) this.load.image(`metro-${name}`, path);
  }
  create() {
    makeObjects(this);
    this.ground = this.add.graphics().setDepth(-10000);
    this.detail = this.add.graphics().setDepth(-9000);
    this.staticLayers = new StaticLayers(this, this.ground, this.detail);
    this.nightLighting = new NightLighting(this);
    this.night = this.nightLighting.overlay;
    this.ambience = this.add.graphics().setDepth(7000);
    this.lighting = this.add.graphics().setDepth(8001);
    this.weather = this.add.graphics().setDepth(8003).setScrollFactor(0);
    this.effects = this.add.graphics().setDepth(8002);
    const keyboard = this.input.keyboard!;
    // Phaser's default key capture prevents characters from reaching DOM text
    // fields before the scene's isTyping guards can protect them.
    this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,F,V,M,SHIFT,ESC,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.moveResendTimer = setInterval(() => {
      const held = this.lastMoveInput;
      if (held && (held.dx || held.dy) && !this.movementLocked()) this.api.send({ type: 'move', ...held });
    }, 150);
    let disposed = false;
    // Keep the plugin enabled: removing a focused DOM control need not emit a
    // blur event. The action and movement guards below read current focus.
    const syncKeyboardFocus = () => { if (!disposed) keyboard.resetKeys(); };
    this.listen('focusin', syncKeyboardFocus);
    this.listen('focusout', () => { keyboard.resetKeys(); queueMicrotask(syncKeyboardFocus); });
    syncKeyboardFocus();
    keyboard.on('keydown', (event: KeyboardEvent) => {
      if (!this.keyboardCaptured() && !event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(event.key)) event.preventDefault();
    });
    this.input.keyboard!.on('keydown-E', () => { if (!this.keyboardCaptured()) this.act(); });
    this.input.keyboard!.on('keydown-F', () => { if (!this.keyboardCaptured()) this.vehicleAction(); });
    this.input.keyboard!.on('keydown-V', () => { if (!this.keyboardCaptured()) this.toggleTownView(); });
    // M is the full-screen map key; while typing (e.g. in map search) it types.
    this.input.keyboard!.on('keydown-M', () => { if (!this.keyboardCaptured()) this.toggleTownView(); });
    this.input.keyboard!.on('keydown-ESC', () => { if (this.overview && this.fullMap?.handleEscape()) return; if (this.isTyping() && !this.overview) return; if (this.overview) { fullMapState.searchFocused = false; this.toggleTownView(false); } this.furnitureKind = undefined; this.furniturePlacement = undefined; this.ghost?.destroy(); this.ghost = undefined; window.dispatchEvent(new Event('furniture-placed')); });
    this.input.keyboard!.on('keydown-SPACE', (e: KeyboardEvent) => { if (!this.keyboardCaptured()) { e.preventDefault(); this.api.send({ type: 'work' }); } });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.overview) {
        if (this.inMapViewport(pointer)) this.mapDrag = { id: pointer.id, x: pointer.x, y: pointer.y, scrollX: this.cameras.main.scrollX, scrollY: this.cameras.main.scrollY, moved: false };
      }
      else this.clickWorld(pointer);
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.overview && !pointer.wasTouch) this.hoverPointer = { x: pointer.x, y: pointer.y };
      if (this.overview && !pointer.isDown && !pointer.wasTouch) {
        const w = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const hovered = TOWN.buildings.find(b => w.x / TILE >= b.x && w.x / TILE <= b.x + b.w && w.y / TILE >= b.y && w.y / TILE <= b.y + b.h);
        this.fullMap?.hoverPlace(hovered?.id, pointer.x, pointer.y);
      }
      const drag = this.mapDrag; if (!this.overview || !drag || drag.id !== pointer.id || !pointer.isDown) return;
      this.fullMap?.hideTooltip();
      const dx = pointer.x - drag.x, dy = pointer.y - drag.y;
      if (Math.hypot(dx, dy) > 6) drag.moved = true;
      if (drag.moved) { this.cameras.main.scrollX = drag.scrollX - dx / this.cameras.main.zoom; this.cameras.main.scrollY = drag.scrollY - dy / this.cameras.main.zoom; this.layoutMap(); }
    });
    this.input.on('gameout', () => { this.hoverPointer = undefined; });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (pointer.wasTouch) this.hoverPointer = undefined;
      const drag = this.mapDrag; this.mapDrag = undefined;
      if (this.overview && drag?.id === pointer.id && !drag.moved) this.clickWorld(pointer);
    });
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => { if (this.overview) this.zoomOverview(dy > 0 ? 1 / 1.15 : 1.15, pointer); });
    this.fullMap = new FullMapUi({
      zoom: factor => this.zoomOverview(factor),
      reset: () => { this.overviewZoom = undefined; fullMapState.zoom = undefined; fullMapState.pan = undefined; this.frameCamera(); },
      fit: () => { this.overviewZoom = this.fittedMapZoom(); fullMapState.pan = { x: TOWN.width / 2, y: TOWN.height / 2 }; this.frameCamera(); },
      close: () => this.toggleTownView(false),
      center: point => { this.cameras.main.centerOn(point.x * TILE, point.y * TILE); this.layoutMap(); },
      select: place => this.selectMapPlace(place),
      clearPin: () => window.dispatchEvent(new CustomEvent('waypoint', { detail: undefined })),
      callTaxi: (place, buildingId) => {
        this.api.send({ type: 'bookTaxi', destinationId: buildingId });
        const target = buildingWaypoint(buildingId, 'place');
        if (target) window.dispatchEvent(new CustomEvent('waypoint', { detail: target }));
        // Booking from the map place card closes the overlay straight
        // back to the street; the UI shows the confirmation toast, the
        // taxi ETA HUD and opens the phone Taxi app.
        this.toggleTownView(false);
        window.dispatchEvent(new CustomEvent('taxi-booked', { detail: { destinationId: buildingId, destinationName: place.name } }));
      },
    });
    this.minimap = new HudMinimap(waypoint => window.dispatchEvent(new CustomEvent('waypoint', { detail: waypoint })));
    this.listen('game-move', (e: Event) => { this.touchVector = (e as CustomEvent).detail; });
    this.listen('game-action', () => this.act());
    this.listen('game-vehicle', () => this.vehicleAction());
    this.listen('selected-resident', (e: Event) => { this.selected = String((e as CustomEvent).detail || ''); });
    this.listen('activity-labels', (e: Event) => { this.activityLabelMode = parseActivityLabelMode((e as CustomEvent).detail); });
    this.listen('toggle-town-view', () => this.toggleTownView());
    this.listen('furniture-mode', (e: Event) => {
      const detail=(e as CustomEvent).detail;
      this.ghost?.destroy();this.ghost=undefined;
      this.furnitureKind = detail?.kind || undefined;
      this.furniturePlacement = this.furnitureKind ? detail : undefined;
      if(this.furnitureKind)this.ghost = this.add.rectangle(0, 0, 28, 24, 0x78cfb3, .5).setStrokeStyle(1, 0xf5edcf).setDepth(10000);
    });
    this.listen('waypoint', (e: Event) => {
      const player = this.state?.players[this.api.getPlayerId()];
      this.waypoint = player && this.state ? resolveWaypoint((e as CustomEvent).detail, this.state, player) : undefined;
      this.drawWaypoint(); this.minimapAt = -Infinity;
    });
    this.listen('blur', () => { this.clickMove.cancel(); this.touchVector = { dx: 0, dy: 0 }; if (!this.movementLocked()) this.api.send({ type: 'move', dx: 0, dy: 0 }); this.previousInput = ''; });
    const receiveSnapshot = (snapshot: WorldSnapshot) => {
      if (disposed) return;
      this.state = snapshot.state;
      this.renderState = new RenderState(this.state);
      const player = this.state.players[this.api.getPlayerId()];
      if (player) {
        this.localMovement.receive(player, this.state, performance.now());
        const waypoint = resolveWaypoint(this.waypoint, this.state, player);
        if (JSON.stringify(waypoint) !== JSON.stringify(this.waypoint)) { this.waypoint = waypoint; this.drawWaypoint(); }
      }
      this.remoteMovement.receive(this.renderState.actors, performance.now());
      this.remoteMovement.receive(this.state.vehicles, performance.now(), 'v:');
      this.remoteMovement.receive(this.state.animals || [], performance.now(), 'n:');
      const zone = this.overview ? 'town' : player?.zone;
      if (zone && zone !== this.zone) this.setZone(zone);
      if (player && !this.overview && this.zone !== 'town') { const version = JSON.stringify(this.state.furniture[this.zone]); if (version !== this.furnitureVersion) { this.furnitureVersion = version; this.setZone(this.zone); } }
    };
    this.api.onSnapshot(receiveSnapshot);
    this.disposers.push(() => (this.api as ClientApi & {offSnapshot?(listener:(snapshot:WorldSnapshot)=>void):void}).offSnapshot?.(receiveSnapshot));
    // 20 Hz position channel: feed interpolation buffers and local-player
    // reconciliation without rebuilding render indexes or waking the DOM UI,
    // unless an entity changed zone/vehicle (structural).
    const receiveMovement = (packet: { actors?: [string, ...unknown[]][]; vehicles?: [string, ...unknown[]][]; animals?: [string, ...unknown[]][] }, structural: boolean) => {
      if (disposed || !this.state) return;
      const now = performance.now();
      if (structural || !this.renderState) this.renderState = new RenderState(this.state);
      const player = this.state.players[this.api.getPlayerId()];
      if (player) {
        this.localMovement.receive(player, this.state, now);
        const zone = this.overview ? 'town' : player.zone;
        if (zone && zone !== this.zone) this.setZone(zone);
      }
      // Feed ONLY the entities this packet actually carried. Feeding the
      // whole town every packet re-stamped stale positions for entities
      // whose tuple was dropped by the 12 KB budget, so their
      // interpolation froze, then jumped when a tuple finally landed —
      // a visible stop-start lurch, worst on a moving taxi.
      const actorIds = new Set((packet.actors || []).map(tuple => tuple[0]));
      const vehicleIds = new Set((packet.vehicles || []).map(tuple => tuple[0]));
      const animalIds = new Set((packet.animals || []).map(tuple => tuple[0]));
      this.remoteMovement.receive(this.renderState.actors.filter(actor => actorIds.has(actor.id)), now);
      this.remoteMovement.receive(this.state.vehicles.filter(vehicle => vehicleIds.has(vehicle.id)), now, 'v:');
      this.remoteMovement.receive((this.state.animals || []).filter(animal => animalIds.has(animal.id)), now, 'n:');
    };
    this.api.onMovement?.(receiveMovement);
    this.disposers.push(() => this.api.offMovement?.(receiveMovement));
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      this.disposers.splice(0).forEach(dispose => dispose());
      this.staticLayers.destroy(); this.fullMap?.destroy(); this.minimap?.destroy();
      this.state = undefined;
    };
    this.events.once('shutdown', cleanup);
    this.events.once('destroy', cleanup);
  }
  listen(name: string, callback: EventListener) { window.addEventListener(name, callback); this.disposers.push(() => window.removeEventListener(name, callback)); }
  isTyping() { const target = document.activeElement; return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLElement && target.isContentEditable; }
  keyboardCaptured() {
    // Only text entry captures game keys. A focused HUD button must not
    // swallow E/F/V, otherwise leaving a building silently stops working.
    return this.isTyping();
  }
  movementLocked() {
    const player = this.state?.players[this.api.getPlayerId()];
    return !!player && (!!player.medicalIncidentId || !!player.ridingVehicleId || (player.intoxication?.blackoutUntil || 0) > this.state!.minutes);
  }
  vehicleAction() {
    const player = this.state?.players[this.api.getPlayerId()];
    if (player?.medicalIncidentId || player?.ridingVehicleId) { window.dispatchEvent(new Event('open-travel')); return; }
    const ride = this.state?.taxiRides?.find(ride => ride.passengerId === player?.id && activeTaxiRide(ride));
    const taxi = this.state?.vehicles.find(vehicle => vehicle.id === ride?.vehicleId);
    if (player && (ride?.stage === 'waiting_pickup' || ride?.stage === 'to_pickup') && taxi && player.zone === 'town' && dist(player,taxi) <= 8) window.dispatchEvent(new Event('open-travel'));
    else if(player&&this.state){
      if(player.vehicle){this.api.send({type:'vehicle'});return;}
      const nearby=this.state.vehicles.filter(vehicle=>dist(player,vehicle)<2.5&&!vehicle.driver).sort((a,b)=>dist(player,a)-dist(player,b));
      const usable=nearby.find(vehicle=>canDriveVehicle(this.state!,player,vehicle));
      if(usable)this.api.send({type:'vehicle',vehicleId:usable.id});
      else if(nearby.some(vehicle=>vehicle.companyId==='taxi'))window.dispatchEvent(new Event('open-travel'));
      else this.api.send({type:'vehicle'});
    }
  }
  addStatic<T extends Phaser.GameObjects.GameObject>(obj: T): T { this.staticObjects.push(obj); return obj; }
  text(x: number, y: number, text: string, color = '#f8eacb', size = 7) { return this.addStatic(worldText(this, x, y, text, { fontSize: `${size}px`, color, stroke: '#293a34', strokeThickness: .6, align: 'center' }).setOrigin(.5).setDepth(8400 + y / 10000)); }
  toggleTownView(value = !this.overview) {
    if (!this.state || this.furnitureKind) return;
    if (!value && this.overview) this.saveMapCamera();
    this.overview = value;
    this.mapDrag = undefined;
    if (value) this.fullMap?.show(); else this.fullMap?.hide();
    this.touchVector = { dx: 0, dy: 0 };
    if (!this.movementLocked()) this.api.send({ type: 'move', dx: 0, dy: 0 });
    this.setZone(value ? 'town' : this.state.players[this.api.getPlayerId()].zone);
    if (value) this.refreshTownNav();
    window.dispatchEvent(new CustomEvent('town-view-changed', { detail: { active: value, overview: value } }));
  }
  fittedMapZoom() {
    return Math.max(.08, Math.min((this.scale.width - 32) / (TOWN.width * TILE), (this.scale.height - 32) / (TOWN.height * TILE)));
  }
  saveMapCamera() {
    const camera = this.cameras.main;
    camera.preRender();
    fullMapState.zoom = camera.zoom;
    fullMapState.pan = { x: camera.midPoint.x / TILE, y: camera.midPoint.y / TILE };
    this.overviewZoom = camera.zoom;
  }
  selectMapPlace(place: MapPlace) {
    let waypoint: Waypoint | undefined;
    if (place.id.startsWith('gang:')) waypoint = gangWaypoint(place.id.slice(5));
    else if (place.id === 'underworld-gate') waypoint = underworldWaypoint();
    else if (place.buildingId && !['bus-stop', 'road'].includes(place.kind)) waypoint = buildingWaypoint(place.buildingId, 'place');
    else waypoint = { ...place.point, zone: 'town', kind: 'pin', label: place.name };
    if (waypoint) window.dispatchEvent(new CustomEvent('waypoint', { detail: waypoint }));
  }
  refreshTownNav() {
    if (!this.state) return;
    const player = this.state.players[this.api.getPlayerId()];
    if (!player) return;
    const townNav = townNavigationView(this.state, player, this.waypoint);
    this.townNavRoute = { route: townNav.route, distance: townNav.distance };
    this.updateFullMap();
  }
  updateFullMap() {
    if (!this.overview || !this.state || !this.fullMap) return;
    const player = this.state.players[this.api.getPlayerId()];
    if (!player) return;
    const camera = this.cameras.main;
    camera.preRender();
    const view = camera.worldView, zoom = camera.zoom;
    const data: FullMapViewData = {
      state: this.state, player,
      playerTown: townPoint(player) || { x: TOWN.width / 2, y: TOWN.height / 2 },
      waypoint: this.waypoint,
      route: this.townNavRoute.route, routeDistance: this.townNavRoute.distance,
      project: point => ({ x: camera.x + (point.x * TILE - view.x) * zoom, y: camera.y + (point.y * TILE - view.y) * zoom }),
      zoom, viewport: { width: this.scale.width, height: this.scale.height },
    };
    this.fullMap.update(data);
  }
  frameCamera() {
    const camera = this.cameras.main;
    if (this.overview) {
      camera.removeBounds();
      camera.setViewport(0, 0, this.scale.width, this.scale.height);
      const fit = this.fittedMapZoom();
      const widerView = Math.min(1, (this.scale.width - 80) / (TOWN.width * TILE));
      // Restore the saved zoom/pan across re-renders and reopen; only a
      // first open (or Reset) frames the whole town.
      camera.setZoom(this.overviewZoom || fullMapState.zoom || Math.max(fit, widerView, window.innerWidth < 700 ? .65 : .1));
      const pan = fullMapState.pan || { x: TOWN.width / 2, y: TOWN.height / 2 };
      camera.centerOn(pan.x * TILE, pan.y * TILE);
      this.layoutMap();
    } else {
      camera.setViewport(0, 0, this.scale.width, this.scale.height);
      camera.setZoom(window.innerWidth < 700 ? 1.85 : 2.25);
      if (this.zone === 'town') camera.setBounds(0, 0, TOWN.width * TILE, TOWN.height * TILE);
      else {
        const building = resolveBuilding(this.zone);
        if (building) {
          const roomWidth = building.interior.width * TILE, roomHeight = building.interior.height * TILE;
          const width = Math.max(roomWidth + 60, this.scale.width / camera.zoom);
          const height = Math.max(roomHeight + 50, this.scale.height / camera.zoom);
          camera.setBounds((roomWidth - width) / 2, (roomHeight - height) / 2, width, height);
          camera.centerOn(roomWidth / 2, roomHeight / 2);
        }
      }
    }
    this.lastViewport = `${this.scale.width},${this.scale.height},${this.overview}`;
  }
  layoutMap() {
    this.marker?.setScale(1 / this.cameras.main.zoom);
    this.underworldMapMarker?.setScale(1 / this.cameras.main.zoom);
    if (this.overview) { this.saveMapCamera(); this.updateFullMap(); }
  }
  zoomOverview(factor: number, pointer?: Phaser.Input.Pointer) {
    if (!this.overview) return;
    const camera = this.cameras.main, anchor = pointer ? camera.getWorldPoint(pointer.x, pointer.y) : camera.midPoint.clone();
    const fit = this.fittedMapZoom();
    this.overviewZoom = Phaser.Math.Clamp(camera.zoom * factor, Math.min(fit, window.innerWidth < 700 ? .55 : fit), 2.5);
    camera.setZoom(this.overviewZoom);
    // Preserve the point under the cursor, or the centre when using the buttons.
    camera.preRender();
    const after = pointer ? camera.getWorldPoint(pointer.x, pointer.y) : camera.midPoint;
    camera.scrollX += anchor.x - after.x; camera.scrollY += anchor.y - after.y;
    this.layoutMap();
  }
  setZone(zone: string) {
    this.zone = zone;
    if (this.state) this.renderState = new RenderState(this.state);
    this.staticLayers.clear();
    this.staticObjects.forEach(obj => obj.destroy()); this.staticObjects = [];
    this.televisionScreens.clear();
    this.ground.clear(); this.detail.clear(); this.ambience.clear(); this.lighting.clear();
    this.lamps = []; this.windowLights = []; this.accentLights = []; this.steam = []; this.stations = []; this.foliage = []; this.overviewLabels = []; this.bathroomView = undefined;
    this.doorLocks.clear(); this.buildingOverhangs = []; this.underworldMapMarker = undefined;
    if (zone === 'town') { this.drawTown(); this.cameras.main.setBounds(0, 0, TOWN.width * TILE, TOWN.height * TILE); }
    else { const b = resolveBuilding(zone); if (b) { this.drawInterior(b); this.cameras.main.setBounds(-30, -25, b.interior.width * TILE + 60, b.interior.height * TILE + 50); } }
    this.frameCamera();
    const bakeRoom = zone === 'rajwada' ? resolveBuilding(zone) : undefined;
    this.staticLayers.bake(zone, bakeRoom ? bakeRoom.interior.width * TILE : TOWN.width * TILE,
      bakeRoom ? bakeRoom.interior.height * TILE : TOWN.height * TILE);
    window.dispatchEvent(new CustomEvent('zone-changed', { detail: { zone, name: resolveBuilding(zone)?.name || 'Rajwada · Indore' } }));
    this.drawWaypoint();
  }
  drawTown() {
    const g = this.ground, d = this.detail;
    g.fillStyle(0x78a55e); g.fillRect(0, 0, TOWN.width * TILE, TOWN.height * TILE);
    for (let n = 0; n < 4200; n++) { g.fillStyle([0x699653, 0x8db966, 0xa7c575, 0x639652][n % 4], .75); g.fillRect(Math.floor(hash(n + 2) * TOWN.width) * TILE + hash(n + 5) * 12, hash(n + 8) * TOWN.height * TILE, 2 + n % 3, 1); }
    drawRoadArt(g);
    // Every entrance has a paved connection to its nearest straight street;
    // the bank's pavement turns the corner around the petrol pump plot.
    for (const b of TOWN.buildings) {
      if (b.kind === 'petrol') continue; // open-air forecourt, no entrance gate
      const path = entrancePath(b);
      if (path) { g.lineStyle(15, 0xd3b787); for (let i = 1; i < path.length; i++) g.lineBetween(path[i - 1].x * TILE, path[i - 1].y * TILE, path[i].x * TILE, path[i].y * TILE); }
    }
    // House gap standard: every home keeps a clear side path in the
    // 3+ tile gap beside it, edged with a hedge and grass tufts.
    for (const b of TOWN.buildings) {
      if (!['home', 'playerhome'].includes(b.kind)) continue;
      const px = (b.x - 1.6) * TILE, py = b.y * TILE, ph = b.h * TILE;
      g.fillStyle(0xd3b787, .8); g.fillRect(px, py, 11, ph);
      g.fillStyle(0x8fbf6f, .8); g.fillRect(px + 11, py, 4, ph);
      d.fillStyle(0x2f5d3a);
      for (let hy = py + 4; hy < py + ph - 4; hy += 13) d.fillRect(px - 5, hy, 5, 9);
      d.fillStyle(0x47824f);
      for (let hy = py + 7; hy < py + ph - 4; hy += 13) d.fillRect(px - 4, hy, 3, 4);
    }
    for (const b of TOWN.buildings) this.drawBuilding(b);
    // School-bus stop signs stand right of each house gate, clear of the
    // doorway path (coords in shared/education-district BUS_STOPS).
    for (const stop of TOWN.busStops) {
      const sx = stop.x * TILE, sy = stop.y * TILE;
      const sign = this.addStatic(this.add.graphics().setDepth(sy + 2).setName(`bus-stop-${stop.id}`));
      sign.fillStyle(0x293f3c, .25); sign.fillEllipse(sx + 3, sy + 2, 20, 6);
      sign.fillStyle(0x374151); sign.fillRect(sx - 1, sy - 26, 3, 28);
      sign.fillStyle(0xfacc15); sign.fillRoundedRect(sx - 10, sy - 40, 21, 15, 3);
      sign.lineStyle(1.5, 0x854d0e); sign.strokeRoundedRect(sx - 10, sy - 40, 21, 15, 3);
      sign.fillStyle(0x1c2b3a); sign.fillRect(sx - 7, sy - 37, 15, 6);
      sign.fillStyle(0xf8f4e8); sign.fillRect(sx - 5, sy - 35, 3, 3); sign.fillRect(sx + 1, sy - 35, 3, 3);
      sign.fillStyle(0x1c2b3a); sign.fillCircle(sx - 4, sy - 29, 2.4); sign.fillCircle(sx + 5, sy - 29, 2.4);
      if (!this.overview) this.text(sx, sy + 10, 'SCHOOL BUS STOP', '#fef3c7', 5);
    }
    // A plain service hatch keeps the cloth shop facade ordinary. The skull is
    // a map marker, not a sign advertising the concealed dealer on the street.
    const hatch = this.addStatic(this.add.graphics().setDepth(SECRET_ENTRANCE.y*TILE+4));
    hatch.fillStyle(0x37433d); hatch.fillRect(SECRET_ENTRANCE.x*TILE-4,SECRET_ENTRANCE.y*TILE-15,7,17);
    hatch.lineStyle(1,0x807d65); hatch.strokeRect(SECRET_ENTRANCE.x*TILE-4,SECRET_ENTRANCE.y*TILE-15,7,17);
    hatch.fillStyle(0xb29b6a); hatch.fillRect(SECRET_ENTRANCE.x*TILE-2,SECRET_ENTRANCE.y*TILE-7,1,2);
    for(const gang of Object.values(GANGS)){
      const x=gang.entrance.x*TILE,y=gang.entrance.y*TILE;
      const hatch=this.addStatic(this.add.graphics().setDepth(y+2).setName(`gang-hatch-${gang.id}`)); drawGangBaseSurround(hatch,x,y,gang.color);
      hatch.fillStyle(0x1d2b2e);hatch.fillEllipse(x,y+3,25,10);
      hatch.fillStyle(0x4a5651);hatch.fillRoundedRect(x-11,y-6,22,12,2);
      hatch.lineStyle(1,0x899387,.8);hatch.strokeRoundedRect(x-11,y-6,22,12,2);
      for(let offset=-7;offset<9;offset+=4){hatch.lineStyle(1,0x26373a);hatch.lineBetween(x+offset,y-4,x+offset,y+4);}
      hatch.fillStyle(0xaaa18a);hatch.fillRect(x+5,y-2,3,2);
      hatch.fillStyle(gang.color,.7);hatch.fillRect(x-8,y+5,4,1);
      const player=this.state?.players[this.api.getPlayerId()];
      if(this.overview&&player?.discoveredGangs?.includes(gang.id))this.text(x,y-17,`${gang.name}\n↓ HATCH`,`#${gang.color.toString(16).padStart(6,'0')}`,6);
    }
    for (const b of TOWN.buildings) {
      if (b.kind === 'petrol') continue;
      const badge = this.addStatic(this.add.container(b.door.x*TILE,(b.door.y-1.1)*TILE).setDepth(8510).setName(`door-lock-${b.id}`));
      const art = this.add.graphics(); badge.add(art);
      drawDoorLock(art,false);
      this.doorLocks.set(b.id,badge);
    }
    for (const prop of STREET_PROPS) this.drawProp(prop);
    for (const p of TOWN.trees) {
      g.fillStyle(0x345c39, .2); g.fillEllipse(p.x * TILE + 10, p.y * TILE + 1, 34, 12);
      const tree = this.addStatic(this.add.image(p.x * TILE, p.y * TILE, 'tree').setOrigin(.5, .93).setScale(.75).setDepth(p.y * TILE + 1));
      this.foliage.push(tree);
    }
    for (let n = 0; n < 50; n++) {
      const point = TOWN.trees[n % TOWN.trees.length]; if (!point) break;
      const x = (point.x + 1.5 + hash(n) * 1.4) * TILE, y = (point.y + hash(n + 44) * 1.4) * TILE;
      // Individual flowers instead of the tileset's square patch of unrelated grass.
      if (n % 3) { d.fillStyle(0x4a803e); d.fillRect(x, y - 4, 1, 6); d.fillStyle(n % 2 ? 0xffcb55 : 0xf3a49b); d.fillRect(x - 2, y - 5, 5, 3); d.fillStyle(0xfff0b5); d.fillRect(x, y - 5, 1, 2); }
      else this.addStatic(this.add.image(x, y, 'rpg', 8 * 57 + 29).setOrigin(.5, 1).setDepth(y));
    }
    // Street furniture and overhead utility lines give the lanes a lived-in scale.
    for (const road of TOWN.roads) {
      const [start, end] = road.points, horizontal = start.y === end.y;
      const length = dist(start, end);
      for (let offset = 5; offset < length - 2; offset += 14) {
        const x = (start.x + (horizontal ? offset : road.width / 2 + .7)) * TILE;
        const y = (start.y + (horizontal ? -road.width / 2 - .6 : offset)) * TILE;
        d.fillStyle(0x172e42, .22); d.fillEllipse(x + 8, y + 2, 19, 5);
        d.fillStyle(0x364b60); d.fillRect(x, y - 26, 2, 27);
        d.fillStyle(0x71839a); d.fillRect(x, y - 26, 1, 24);
        d.fillStyle(0x34475c); d.fillRect(x - 5, y - 28, 12, 3);
        d.fillStyle(0xf7d6a3); d.fillRect(x - 3, y - 25, 8, 2);
        this.lamps.push({ x: x + 1, y: y - 24, street: true });
      }
    }
    // Cloth bunting across the market lanes, well above the walking surface.
    for (const b of TOWN.buildings.filter(b => /cafe|food|shop/.test(b.kind))) {
      const x = b.x * TILE - 8, y = (b.y + b.h) * TILE - 8, w = b.w * TILE + 16;
      d.lineStyle(.7, 0x634f40); d.lineBetween(x, y, x + w / 2, y + 7); d.lineBetween(x + w / 2, y + 7, x + w, y);
      for (let n = 0; n < w; n += 14) { const sy = y + Math.sin(n / w * Math.PI) * 7; d.fillStyle([0xf0b547, 0xc76d55, 0x72a5a2][Math.floor(n / 14) % 3]); d.fillTriangle(x + n, sy, x + n + 7, sy + 1, x + n + 3, sy + 8); }
    }
    if (!this.overview) { this.text(87 * TILE, 56 * TILE, 'RAJWADA  /  INDORE', '#ffe5a3', 11); this.text(119 * TILE, 62 * TILE, 'SARAFA BAZAAR', '#ffe5a3', 9); }
    // Building names are glass pill DOM labels (full-map-ui), decluttered in
    // screen space; no black-box Phaser text labels on the overview.
    if (this.overview) this.underworldMapMarker = this.addStatic(worldText(this,SECRET_ENTRANCE.x*TILE,SECRET_ENTRANCE.y*TILE,'💀',{fontFamily:'"Segoe UI Emoji",sans-serif',fontSize:'20px',backgroundColor:'#182531ee',padding:{x:3,y:2}}).setOrigin(.5).setDepth(8600).setName('underworld-map-marker'));
  }
  drawBuilding(b: Building) {
    if (b.kind === 'petrol') { this.drawPetrolPump(b); return; }
    const preset = drawBuildingGround(this.ground, this.detail, b,
      { windowLights: this.windowLights, accentLights: this.accentLights, overview: this.overview });
    const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE;
    // Tall upper stories + roofline on a depth-sorted overhang layer above
    // actors behind the building; update() fades it when the player is
    // behind it so nobody disappears behind a tall apartment/tower.
    if (preset.tall) {
      const over = this.addStatic(this.add.graphics()
        .setDepth(fy + 2).setName(`building-overhang-${b.id}`));
      drawBuildingOverhang(over, b);
      this.buildingOverhangs.push({ id: b.id, graphics: over, bounds: buildingVisualBounds(b) });
    }
    // Sign text on the facade band (glass pills handle the overview).
    if (!this.overview && preset.sign)
      this.text(x + w / 2, fy - 23.5, preset.sign, '#fff6e0', preset.sign.length > 18 ? 6 : 7)
        .setWordWrapWidth(w - 12, true);
    if (nightlifeVenue(b.id) && !this.overview)
      this.text(x + w / 2, fy - 40, venueHours(b.id), '#f4d2ec', 6);
    if (/cafe|food/.test(b.kind)) this.steam.push({ x: x + w - 24, y: fy - 46 });
    if (b.kind === 'police') this.drawPoliceParking(b);
    else if (BUSINESS_LOT_IDS.includes(b.id)) this.drawBusinessLot(b);
    if (b.id === 'mayor_house') this.drawMayorHouse(b);
    this.lamps.push({ x: b.door.x * TILE, y: fy - 14 });
  }
  /** Mayor House: luxury facade, flag, hedges, gated driveway and marked
   *  parking bays south of the house (tiles x~43.5-48.5, y46-55.5).
   *  Drawn into ground/detail so it bakes into the static town layers. */
  drawMayorHouse(b: Building) {
    const g = this.ground, d = this.detail;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE, fy = y + h, dx = b.door.x * TILE;
    // Driveway apron south to the gate, parking bays on its east side.
    g.fillStyle(0x293f3c, .22); g.fillRect(dx - 54, fy + 4, 116, 56);
    d.fillStyle(0xb9b2a2); d.fillRect(dx - 58, fy, 116, 58);
    d.lineStyle(1, 0x8f897b, .55);
    for (let jy = fy + 20; jy < fy + 58; jy += 20) d.lineBetween(dx - 58, jy, dx + 58, jy);
    d.lineBetween(dx, fy, dx, fy + 58);
    // Outlines sit exactly under the two parked black SUVs (door.x ± 2.2
    // tiles, door.y + 2.6), sized to an SUV rather than a generic slab.
    const suvBay = parkingBayVisual('suv', 'down');
    for (const [bayX, label] of [[dx - 2.2 * TILE, 'MAYOR'], [dx + 2.2 * TILE, 'GUARD']] as const) {
      const bayW = suvBay.width * TILE, bayH = suvBay.length * TILE, bayY = fy + 32;
      d.lineStyle(1.4, 0xf8f4e8, .85); d.strokeRect(bayX - bayW / 2, bayY - bayH / 2, bayW, bayH);
      d.fillStyle(0x7c2d3e, .9); d.fillRect(bayX - bayW / 2, bayY - bayH / 2, bayW, 3);
      if (!this.overview) this.text(bayX, bayY + bayH / 2 - 5, label, '#f8f4e8', 5);
    }
    // Hedges flanking the driveway and front garden.
    for (const hx of [dx - 68, dx + 60]) {
      d.fillStyle(0x2f5d3a); d.fillRect(hx, fy + 2, 8, 54);
      d.fillStyle(0x47824f); for (let hy = fy + 6; hy < fy + 54; hy += 12) d.fillRect(hx + 1, hy, 6, 7);
      d.fillStyle(0x74a95d); for (let hy = fy + 10; hy < fy + 54; hy += 18) d.fillRect(hx + 2, hy, 3, 3);
    }
    // Gate pillars + open iron gates at the street end of the driveway.
    for (const gx of [dx - 64, dx + 56]) {
      d.fillStyle(0xf1e3c2); d.fillRect(gx, fy + 50, 8, 12); d.fillStyle(0x7c2d3e); d.fillRect(gx - 1, fy + 47, 10, 4);
      d.fillStyle(0xd4af37); d.fillCircle(gx + 4, fy + 45, 3);
    }
    d.lineStyle(1.6, 0x2b3438, .9);
    d.lineBetween(dx - 56, fy + 56, dx - 72, fy + 42); d.lineBetween(dx + 56, fy + 56, dx + 72, fy + 42);
    for (let i = 1; i < 5; i++) {
      d.lineBetween(dx - 56 - i * 4, fy + 56 - i * 3.5, dx - 56 - i * 4, fy + 46 - i * 3.5);
      d.lineBetween(dx + 56 + i * 4, fy + 56 - i * 3.5, dx + 56 + i * 4, fy + 46 - i * 3.5);
    }
    if (!this.overview) this.text(dx, fy + 52, 'MAYOR HOUSE', '#f7ead0', 6);
    // Portico: white columns, maroon-and-gold canopy, wide steps.
    for (const cx of [dx - 30, dx + 24]) { d.fillStyle(0xf8f1dc); d.fillRect(cx, fy - 30, 6, 30); d.fillStyle(0xd8c9a3); d.fillRect(cx, fy - 30, 2, 30); d.fillRect(cx - 2, fy - 4, 10, 4); }
    d.fillStyle(0x7c2d3e); d.fillRect(dx - 36, fy - 36, 72, 7); d.fillStyle(0xd4af37); d.fillRect(dx - 36, fy - 30, 72, 2);
    d.fillStyle(0xe8dcc0); d.fillRect(dx - 20, fy, 40, 4); d.fillRect(dx - 24, fy + 4, 48, 4);
    // Gold trim + crest on the facade.
    d.lineStyle(2, 0xd4af37, .9); d.lineBetween(x + 4, y + h - 34, x + w - 4, y + h - 34);
    d.fillStyle(0xd4af37); d.fillCircle(x + w / 2, y + 24, 7); d.fillStyle(0x7c2d3e); d.fillCircle(x + w / 2, y + 24, 4);
    // Flag pole with tricolour by the front garden.
    const fx = x + 16;
    d.fillStyle(0x374151); d.fillRect(fx, fy - 52, 2, 54); d.fillStyle(0xd4af37); d.fillCircle(fx + 1, fy - 54, 3);
    d.fillStyle(0xf59e0b); d.fillRect(fx + 2, fy - 52, 20, 4); d.fillStyle(0xf8fafc); d.fillRect(fx + 2, fy - 48, 20, 4); d.fillStyle(0x138808); d.fillRect(fx + 2, fy - 44, 20, 4);
    d.fillStyle(0x1d4ed8); d.fillCircle(fx + 12, fy - 46, 2);
    this.lamps.push({ x: dx - 60, y: fy + 52 }, { x: dx + 60, y: fy + 52 });
  }
  /** The whole plot is one petrol pump: paved forecourt, big canopy,
   *  pump islands, price totem and a payment booth. No house roof, no
   *  windows and no entrance door — vehicles drive into the lanes. */
  drawPetrolPump(b: Building) {
    const g = this.ground, d = this.detail;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE, fy = y + h;
    // Paved plot + south apron where the refuelling lanes are.
    g.fillStyle(0x293f3c, .25); g.fillRect(x + 5, y + 7, w + 4, h + 24);
    d.fillStyle(0xb7b0a0); d.fillRect(x - 4, y - 4, w + 8, h + 34);
    d.lineStyle(1, 0x8f897b, .55);
    for (let jx = x + 24; jx < x + w; jx += 32) d.lineBetween(jx, y - 2, jx, fy + 28);
    for (let jy = y + 28; jy < fy + 28; jy += 32) d.lineBetween(x - 2, jy, x + w + 2, jy);
    d.fillStyle(0xb91c1c); d.fillRect(x - 4, fy + 26, w + 8, 4);
    d.fillStyle(0x0f766e); d.fillRect(x - 4, y - 4, w + 8, 4);
    // Drive-lane arrows through the apron.
    for (const lane of [.18, .5, .82]) {
      const lx = x + w * lane;
      d.fillStyle(0xf8f4e8, .85); d.fillTriangle(lx - 5, fy + 18, lx + 5, fy + 18, lx, fy + 27);
      d.fillRect(lx - 1.5, fy + 12, 3, 7);
      d.lineStyle(1.4, 0xfacc15, .8); d.lineBetween(lx - 22, fy + 4, lx - 22, fy + 28); d.lineBetween(lx + 22, fy + 4, lx + 22, fy + 28);
    }
    // Big canopy over most of the plot, on four pillars.
    const cx = x + 6, cy = y + 16, cw = w - 12, ch = h - 6;
    d.fillStyle(0x293f3c, .28); d.fillRect(cx + 5, cy + 7, cw, ch);
    for (const px of [cx + 7, cx + cw - 12]) for (const py of [cy + 8, cy + ch - 4]) {
      d.fillStyle(0x134e4a); d.fillRect(px, py, 5, 14); d.fillStyle(0x2dd4bf, .55); d.fillRect(px, py, 2, 14);
    }
    d.fillStyle(0xf8f4e8); d.fillRect(cx, cy, cw, ch);
    d.fillStyle(0xe7dfc9); d.fillRect(cx + 5, cy + 5, cw - 10, ch - 20);
    d.lineStyle(1, 0xc9bfa5, .8);
    for (let rx = cx + 22; rx < cx + cw - 8; rx += 24) d.lineBetween(rx, cy + 5, rx, cy + ch - 16);
    for (let ry = cy + 24; ry < cy + ch - 16; ry += 24) d.lineBetween(cx + 5, ry, cx + cw - 5, ry);
    d.fillStyle(0x0f766e); d.fillRect(cx, cy, cw, 5);
    d.fillStyle(0xb91c1c); d.fillRect(cx, cy + ch - 13, cw, 13);
    d.fillStyle(0xfacc15); d.fillRect(cx, cy + ch - 15, cw, 2);
    if (!this.overview) this.text(cx + cw / 2, cy + ch - 6.5, 'PETROL · DIESEL · CNG', '#ffffff', 7);
    // Name board across the top of the plot.
    d.fillStyle(0xb91c1c); d.fillRect(x + 4, y - 2, w - 8, 15);
    d.fillStyle(0xfacc15); d.fillRect(x + 4, y + 11, w - 8, 2);
    if (!this.overview) this.text(x + w / 2, y + 5.5, 'INDORE PETROL PUMP', '#ffffff', 8);
    // Two pump islands with dispensers, screens and hoses, under the canopy edge.
    for (const island of [.32, .68]) {
      const ix = x + w * island, iy = fy + 16;
      d.fillStyle(0x9c9688); d.fillRoundedRect(ix - 19, iy - 3, 38, 15, 4);
      d.fillStyle(0xfacc15); d.fillRect(ix - 19, iy + 9, 38, 3);
      for (const off of [-10, 10]) {
        const px = ix + off - 6;
        d.fillStyle(0x374151); d.fillRect(px + 1, iy - 13, 12, 17);
        d.fillStyle(0xf8f4e8); d.fillRect(px, iy - 14, 12, 16);
        d.fillStyle(0xb91c1c); d.fillRect(px, iy - 14, 12, 4);
        d.fillStyle(0x164e63); d.fillRect(px + 2, iy - 8, 8, 5);
        d.fillStyle(0x67e8f9); d.fillRect(px + 3, iy - 7, 6, 2);
        d.fillStyle(0x111827); d.fillRect(px + 3, iy - 1, 6, 2);
        d.lineStyle(1.6, 0x1f2937); d.lineBetween(px + (off < 0 ? 0 : 12), iy - 6, px + (off < 0 ? -4 : 16), iy + 4);
      }
    }
    // Small payment booth + air/water point in the corners (not a house).
    d.fillStyle(0x134e4a); d.fillRect(x + 8, fy + 6, 30, 20);
    d.fillStyle(0x9fd8d2); d.fillRect(x + 11, fy + 9, 24, 9);
    d.fillStyle(0xfacc15); d.fillRect(x + 8, fy + 3, 30, 4);
    if (!this.overview) this.text(x + 23, fy + 21, 'PAY', '#ffffff', 6);
    d.fillStyle(0x164e63); d.fillRect(x + w - 24, fy + 8, 14, 18);
    d.fillStyle(0x67e8f9); d.fillRect(x + w - 21, fy + 11, 8, 6);
    if (!this.overview) this.text(x + w - 17, fy + 21, 'AIR', '#ffffff', 5);
    // Traffic cones at the lane mouths.
    for (const coneX of [x + 16, x + w / 2, x + w - 16]) {
      d.fillStyle(0xea580c); d.fillTriangle(coneX - 4, fy + 29, coneX + 4, fy + 29, coneX, fy + 20);
      d.fillStyle(0xffffff); d.fillRect(coneX - 2, fy + 25, 4, 2);
    }
    // Price totem by the street corner.
    const tx = x + w + 13, ty = fy - 6;
    d.fillStyle(0x374151); d.fillRect(tx - 2, ty + 12, 4, 24);
    d.fillStyle(0x293f3c, .25); d.fillEllipse(tx + 3, ty + 37, 22, 6);
    d.fillStyle(0xf8f4e8); d.fillRoundedRect(tx - 13, ty - 18, 26, 34, 3);
    d.fillStyle(0xb91c1c); d.fillRoundedRect(tx - 13, ty - 18, 26, 11, 3);
    d.fillStyle(0xfacc15); d.fillRect(tx - 9, ty - 3, 18, 7);
    d.fillStyle(0x164e63); d.fillRect(tx - 9, ty + 7, 18, 6);
    if (!this.overview) this.text(tx, ty - 12.5, 'PETROL', '#ffffff', 6);
    this.accentLights.push({ x: cx + cw / 2, y: cy + ch - 4, width: cw, color: 0xfca5a5 });
    this.lamps.push({ x: cx + 12, y: cy + ch }, { x: cx + cw - 12, y: cy + ch });
  }
  /** Marked nose-in bays south of the station, one per patrol car. */
  drawPoliceParking(b: Building) {
    const d = this.detail, x = b.x * TILE, fy = (b.y + b.h) * TILE;
    d.fillStyle(0xa9a695); d.fillRect(x - 30, fy, b.w * TILE + 62, 60);
    d.lineStyle(1, 0x8f897b, .5);
    for (let jx = x - 6; jx < x + b.w * TILE + 24; jx += 32) d.lineBetween(jx, fy + 2, jx, fy + 58);
    for (const bay of POLICE_PARKING_BAYS) {
      const cx = bay.x * TILE, cy = bay.y * TILE;
      const size = parkingBayVisual('police', bay.facing);
      const w = size.width * TILE, h = size.length * TILE;
      d.lineStyle(1.4, 0xf8f4e8, .8); d.strokeRect(cx - w / 2, cy - h / 2, w, h);
      d.fillStyle(0x1d4ed8, .85); d.fillRect(cx - w / 2, cy - h / 2, w, 3);
    }
    // Keep the station door walkway clear between the middle bays.
    const dx = b.door.x * TILE;
    for (let sy = fy + 4; sy < fy + 28; sy += 8) { d.fillStyle(0xf8f4e8, .65); d.fillRect(dx - 9, sy, 18, 4); }
    if (!this.overview) this.text(x + b.w * TILE / 2, fy + 54, 'POLICE PARKING', '#e8eef7', 6);
  }
  /** Dedicated neat parking lot bays on the business's own block. */
  drawBusinessLot(b: Building) {
    const d = this.detail;
    // Fleet-sized lots (cafe/garage) hold more bays than are painted:
    // only the small permanent core is drawn empty; overflow bays get
    // markings from the parked-vehicle layer while occupied and the
    // box disappears when the vehicle leaves.
    for (const bay of businessParkingLot(b.id).slice(0, BUSINESS_LOT_SIZE)) {
      const cx = bay.x * TILE, cy = bay.y * TILE;
      const size = parkingBayVisual('car', bay.facing);
      const w = (size.horizontal ? size.length : size.width) * TILE;
      const h = (size.horizontal ? size.width : size.length) * TILE;
      // Small permanent lot: faint pad + thin lines only, so an empty
      // bay does not read as a big translucent box on the grass.
      d.fillStyle(0xa9a695, .16); d.fillRect(cx - w / 2 - 2, cy - h / 2 - 2, w + 4, h + 4);
      d.lineStyle(1, 0xf8f4e8, .45); d.strokeRect(cx - w / 2, cy - h / 2, w, h);
    }
  }
  drawInterior(b: Building) {
    const g = this.ground, w = b.interior.width * TILE, h = b.interior.height * TILE;
    g.fillStyle(0x182832); g.fillRect(-1000, -1000, 4000, 4000);
    drawInteriorArt(this, b, obj => this.addStatic(obj));
    if (nightlifeVenue(b.id)) {
      const finish=this.addStatic(this.add.graphics().setDepth(-9997));
      finish.fillStyle(b.id==='nightclub'?0x3e354b:b.id==='pub'?0x635d4c:0x786050);finish.fillRect(TILE,TILE,w-2*TILE,h-2*TILE);
      finish.lineStyle(1,b.id==='nightclub'?0x8b658b:0xb39876,.2);
      for(let fy=2*TILE;fy<h-TILE;fy+=12)finish.lineBetween(TILE,fy,w-TILE,fy);
    }
    const props = this.state?.furniture[b.id] || b.interior.props;
    this.bathroomView = drawBathroomArt(this, b, props, obj => this.addStatic(obj));
    props.forEach(p => this.drawProp(p));
    if (b.id === 'election_bhavan') {
      // Sagging queue ropes between each pair of stanchions.
      const ropes = this.addStatic(this.add.graphics().setDepth(15 * TILE));
      const post = (id: string) => props.find(p => p.id === `election_bhavan:${id}`);
      for (const [a, c] of [['stanchion1', 'stanchion3'], ['stanchion2', 'stanchion4']] as const) {
        const from = post(a), to = post(c); if (!from || !to) continue;
        const x1 = (from.x + .25) * TILE, y1 = (from.y + .1) * TILE, x2 = (to.x + .25) * TILE, y2 = (to.y + .1) * TILE;
        ropes.lineStyle(2.4, 0xb91c1c, .95);
        ropes.beginPath(); ropes.moveTo(x1, y1);
        for (let i = 1; i <= 8; i++) ropes.lineTo(x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8 + Math.sin(i / 8 * Math.PI) * 5);
        ropes.strokePath();
      }
    }
    this.text(b.interior.spawn.x * TILE, h - 11, b.kind==='gangHideout'?'STAIRS ↑':'EXIT ↓', '#f3e0b3', 6);
    this.text(w / 2, -8, b.name.toUpperCase(), '#ead6ae', 9);
    this.lamps.push({ x: w / 2, y: 14 });
    if (b.id === 'rajwada') {
      // Vintage garden lamps + fountain accent for night lighting.
      for (const lamp of props.filter(prop => prop.kind === 'lamp'))
        this.lamps.push({ x: (lamp.x + .25) * TILE, y: (lamp.y + .5) * TILE - 34 });
      this.accentLights.push({ x: w / 2, y: h / 2, width: 70, color: 0x8fcbd2 });
    }
    if(b.kind==='gangHideout'){
      const color=Object.values(GANGS).find(gang=>gang.roomId===b.id)!.color;
      for(const [x,y]of[[20,7],[9,14],[26,12]]){
        this.lamps.push({x:x*TILE,y:y*TILE});
        this.accentLights.push({x:x*TILE,y:y*TILE,color,width:40});
      }
    }
    if (nightlifeVenue(b.id)) {
      const color = b.id === 'nightclub' ? 0xc476d5 : b.id === 'pub' ? 0x93bd99 : 0xe9a17c;
      for (const [lx,ly] of [[3,3],[b.interior.width-4,3],[b.interior.width/2,b.interior.height-5]]) {
        this.lamps.push({x:lx*TILE,y:ly*TILE});this.accentLights.push({x:lx*TILE,y:ly*TILE,width:42,color});
      }
      this.text(w/2,13,b.id==='nightclub'?'PULSE · DANCE / DRINK / MEET':'GOOD COMPANY · TAKE YOUR TIME','#e9c9b9',6);
    }
  }
  drawProp(p: Prop) {
    if (isBathroomArchitecture(p)) return;
    if (this.zone === 'rajwada' && drawGardenProp(this, p, obj => this.addStatic(obj))) return;
    if (p.kind === 'television') {
      const x=p.x*TILE,y=p.y*TILE,w=(p.w||2)*TILE,h=(p.h||1)*TILE;
      const casing=this.addStatic(this.add.graphics().setDepth(y+h));
      casing.fillStyle(0x29343b);casing.fillRect(x,y-12,w,h+8);
      casing.fillStyle(0x506069);casing.fillRect(x+1,y-11,w-2,2);
      casing.fillStyle(0x785a42);casing.fillRect(x+2,y+h-3,w-4,5);
      casing.fillStyle(0x11191e);casing.fillRect(x+w/2-2,y+h-6,4,4);
      const screen=this.addStatic(this.add.graphics().setDepth(y+h+.1));
      screen.setData('rectangle',{x:x+3,y:y-8,w:w-6,h:h});
      this.televisionScreens.set(p.id,screen);return;
    }
    const g = this.detail, x = p.x * TILE, y = p.y * TILE, w = (p.w || 1.5) * TILE, h = (p.h || 1) * TILE;
    if (nightlifeVenue(this.zone) && p.kind === 'dancefloor') {
      const floor = this.addStatic(this.add.graphics().setDepth(-.5).setName(p.id));
      floor.fillStyle(0x302a40);floor.fillRect(x,y,w,h);
      for(let row=0;row<Math.ceil(h/16);row++)for(let col=0;col<Math.ceil(w/16);col++){
        floor.fillStyle([0x795b83,0x506d83,0x946a7e,0x5c7c75][(row+col)%4],.85);floor.fillRect(x+col*16+1,y+row*16+1,14,14);
      }
      floor.lineStyle(2,0xd78de0,.8);floor.strokeRect(x,y,w,h);return;
    }
    if (nightlifeVenue(this.zone) && (p.kind === 'dj' || /:dj(?:-booth)?$/.test(p.id))) {
      const booth=this.addStatic(this.add.graphics().setDepth(y+h).setName(p.id));
      booth.fillStyle(0x292c43);booth.fillRect(x,y-9,w,h+9);booth.fillStyle(0x5e5273);booth.fillRect(x-2,y-13,w+4,10);
      for(const cx of [x+14,x+w-14]){booth.fillStyle(0x131d29);booth.fillEllipse(cx,y-9,19,7);booth.fillStyle(0xb78bcb);booth.fillEllipse(cx,y-9,5,3);}
      booth.fillStyle(0xa6cfc9);booth.fillRect(x+w/2-5,y-12,10,5);this.text(x+w/2,y-22,'DJ','#dec2ed',6);return;
    }
    if (nightlifeVenue(this.zone) && p.kind === 'counter') {
      const bar=this.addStatic(this.add.graphics().setDepth(y+h).setName(p.id));
      bar.fillStyle(0x624352);bar.fillRect(x,y-7,w,h+7);bar.fillStyle(0xb89584);bar.fillRect(x-2,y-11,w+4,7);
      bar.lineStyle(1,0xe6bca5);bar.lineBetween(x,y-11,x+w,y-11);
      for(let i=0;i<Math.floor(w/18);i++){const bx=x+7+i*18;bar.fillStyle([0x6b9f82,0xb47c65,0x8c86b0][i%3]);bar.fillRect(bx,y-23,5,12);bar.fillRect(bx+1,y-26,3,4);bar.fillStyle(0xe4cda2);bar.fillRect(bx,y-18,5,4);}
      this.text(x+w/2,y+5,'ORDER DRINKS','#ead2c1',5);return;
    }
    if(p.kind==='gangStairs'){
      const stairs=this.addStatic(this.add.graphics().setDepth(y+h-1).setName(p.id));
      stairs.fillStyle(0x16272b);stairs.fillRect(x-3,y-17,w+6,h+19);
      for(let step=0;step<6;step++){
        stairs.fillStyle(step%2?0x58696a:0x73807a);stairs.fillRect(x,y-15+step*5,w,4);
        stairs.fillStyle(0x293d43);stairs.fillRect(x,y-12+step*5,w,1);
      }
      stairs.fillStyle(0xb4a585);stairs.fillRect(x-3,y-17,2,31);stairs.fillRect(x+w+1,y-17,2,31);return;
    }
    if(this.zone.startsWith('gang_')&&/^.*:lab2?$/.test(p.id)){
      const station=this.addStatic(this.add.graphics().setDepth(y+h).setName(p.id));
      station.fillStyle(0x25383d);station.fillRect(x,y-5,w,h+6);
      station.fillStyle(0x687d77);station.fillRect(x-2,y-9,w+4,10);
      station.fillStyle(0xc0c7b1);station.fillRect(x-2,y-9,w+4,2);
      station.fillStyle(0x344c50);station.fillRect(x+4,y-8,w-8,6);
      for(let i=0;i<3;i++){
        station.fillStyle(0xa6c0b3);station.fillRect(x+7+i*14,y-20,7,10);
        station.fillStyle(i%2?0xb590a5:0x72a39b);station.fillRect(x+8+i*14,y-15,5,4);
        station.fillStyle(0x39464d);station.fillRect(x+9+i*14,y-22,3,3);
      }
      station.fillStyle(0xbab396);station.fillRect(x+w-16,y-7,11,5);
      this.stations.push({x,y,kind:'workbench'});return;
    }
    if(this.zone.startsWith('gang_')&&p.id.endsWith(':shelf')){
      const crates=this.addStatic(this.add.graphics().setDepth(y+h).setName(p.id));
      crates.fillStyle(0x263b40);crates.fillRect(x,y-8,w,h+8);
      for(let row=0;row<3;row++){
        crates.fillStyle(row%2?0x788b7d:0x8c8a6c);crates.fillRect(x+2,y-5+row*16,w-4,14);
        crates.fillStyle(0x465b56);crates.fillRect(x+2,y+5+row*16,w-4,3);
        crates.fillStyle(0xc3b994);crates.fillRect(x+9,y-2+row*16,10,5);
        crates.fillStyle(0x526557);crates.fillRect(x+11,y+row*16,6,1);
      }
      return;
    }
    if (p.kind === 'loot') {
      const box = this.addStatic(this.add.graphics().setDepth(y+h));
      box.fillStyle(0x46392f); box.fillRect(x,y-3,w,h+3); box.fillStyle(0x967654); box.fillRect(x+1,y-4,w-2,4);
      box.fillStyle(0xc2aa75); box.fillRect(x+w/2-1,y-2,2,5); box.lineStyle(.7,0x2c302d); box.strokeRect(x,y-4,w,h+4);
      box.setName(p.id); return;
    }
    if (p.kind === 'secretGate') {
      const gate = this.addStatic(this.add.graphics().setDepth(y+h));
      gate.fillStyle(0x34483f); gate.fillRect(x,y-15,w,18); gate.lineStyle(1,0x9a977a); gate.strokeRect(x,y-15,w,18);
      gate.fillStyle(0xd1b778); gate.fillRect(x+2,y-6,2,2); gate.setName(p.id); return;
    }
    if (p.kind === 'fence') {
      this.drawProp({...p,kind:'counter'});
      this.text(x+w/2,y-18,'💀 PRIVATE DEALER','#e3c8e7',6); return;
    }
    if (['desk', 'computer', 'laptop', 'espresso', 'stove'].includes(p.kind)) this.stations.push({ x, y, kind: p.kind });
    const electionTexture = `election-${p.kind}`;
    if (this.textures.exists(electionTexture)) {
      // Generated polling-hall textures (sprites.ts), sized to the prop.
      const rise: Record<string, number> = { voting_booth: 24, evm: 14, ballot_box: 14, ink_bottle: 8, voter_roll: 4, stanchion: 22, banner: 8, election_backdrop: 14, officer_desk: 16 };
      const obj = this.addStatic(this.add.image(x + w / 2, y + h + 2, electionTexture)
        .setOrigin(.5, 1).setDepth(y + h).setName(p.id)
        .setDisplaySize(w + (p.kind === 'voting_booth' ? 8 : 4), h + (rise[p.kind] ?? 10)));
      void obj; return;
    }
    if (drawPropArt(this, p, this.zone, obj => this.addStatic(obj))) return;
    if (p.kind === 'chair' && /home/.test(this.zone)) { this.addStatic(this.add.image(x, y + h, 'rpg', 191).setOrigin(0, 1).setDepth(y + h)); return; }
    const frames: Record<string, string> = { bed: 'bed-teal', medical: 'bed-hospital', sofa: ['sofa-blue', 'sofa-tan', 'sofa-rose'][p.id.length % 3], table: 'table-wood', chair: 'chair-wood', fridge: 'grocery-fridge', shelf: /pharmacy|grocer/.test(this.zone) ? 'grocery-shelf' : 'bookshelf-green', wardrobe: 'wardrobe-wood', plant: 'plant-palm', counter: 'counter-light', desk: 'desk-green' };
    const frame = frames[p.kind];
    if (frame && this.textures.get('interiors').has(frame)) {
      const source = this.textures.getFrame('interiors', frame);
      if (p.kind === 'counter') {
        const count = Math.max(1, Math.ceil(w / 32));
        for (let n = 0; n < count; n++) this.addStatic(this.add.image(x + n * w / count, y + h, 'interiors', frame).setOrigin(0, 1).setDepth(y + h).setDisplaySize(w / count, 28));
      } else {
        const obj = this.addStatic(this.add.image(x, y + h, 'interiors', frame).setOrigin(0, 1).setDepth(y + h));
        obj.setScale(Math.min(1.5, Math.max(.4, w / source.realWidth)));
        if (p.rotation) obj.setAngle(p.rotation);
      }
      if (p.kind === 'desk') {
        const graphics = this.addStatic(this.add.graphics().setDepth(y + h + 1)); graphics.fillStyle(0x293e47); graphics.fillRect(x + 7, y - 9, 15, 11); graphics.fillStyle(0x77a3a0); graphics.fillRect(x + 9, y - 7, 11, 7); graphics.fillStyle(0xcce4b9); graphics.fillRect(x + 10, y - 6, 7, 1); graphics.fillRect(x + 10, y - 3, 5, 1);
      }
      return;
    }
    const r = (ox: number, oy: number, rw: number, rh: number, color: number) => { g.fillStyle(color); g.fillRect(x + ox, y + oy, rw, rh); };
    r(3, 4, w, h, 0x8b795d);
    switch (p.kind) {
      case 'bed': case 'medical': case 'hospital_bed': case 'stretcher':
        r(0, -8, 19, 32, 0x596d65); r(1, -7, 17, 29, 0xeee0be); r(2, 1, 15, 20, p.kind === 'bed' ? 0x6c9c97 : 0x83b8ad); r(3, -5, 13, 7, 0xf4ebd3); r(1, 22, 17, 2, 0x435a53); break;
      case 'desk': case 'computer': case 'laptop':
        r(-2, -4, 32, 20, 0x725840); r(-1, -6, 30, 17, 0xc29765); r(6, -15, 15, 12, 0x273e42); r(8, -13, 11, 8, 0x568d94); r(9, -12, 7, 1, 0xa8d9b6); r(9, -9, 5, 1, 0xa8d9b6); r(5, 2, 18, 4, 0xe4d9bb); r(25, -3, 3, 6, 0xf0d8aa); break;
      case 'counter': case 'coffee': case 'register': case 'workstation':
        r(-2, -6, Math.max(w, 32), 22, 0x976d49); r(-3, -8, Math.max(w, 32) + 2, 8, 0xd8c8a0); r(2, -20, 16, 14, 0x556a68); r(4, -18, 12, 7, 0xadc0b7); r(7, -9, 6, 3, 0x283f3c); r(23, -12, 5, 6, 0xf4e7ca); break;
      case 'stove': case 'kitchen':
        r(0, -5, 26, 23, 0xa5aaa1); r(1, -7, 24, 7, 0xdcd6bc); r(4, -6, 6, 5, 0x3d4b46); r(15, -6, 6, 5, 0x3d4b46); r(3, 2, 20, 12, 0x475854); r(7, 4, 12, 2, 0x9cac9f); break;
      case 'fridge': case 'shelf': case 'shelves': case 'cabinet':
        r(0, -20, 22, 38, p.kind === 'fridge' ? 0xcbd0bf : 0x92734e); r(2, -18, 18, 13, p.kind === 'fridge' ? 0xe1dfcb : 0x5d5d43); r(2, -3, 18, 19, p.kind === 'fridge' ? 0xdcd9c1 : 0xb3a17a); r(17, -11, 2, 6, 0x677569); if (p.kind !== 'fridge') { r(4, -13, 4, 7, 0x8aaa85); r(10, -13, 5, 7, 0xc58c53); r(5, 4, 6, 10, 0x668c90); } break;
      case 'toilet': r(1, -10, 15, 10, 0xe7e4cf); r(2, 0, 14, 18, 0xf3ead4); r(5, 2, 8, 10, 0x9baea3); r(3, -8, 4, 2, 0xb0b8a3); break;
      case 'shower': r(-2, -13, 25, 32, 0xc4d4c7); r(0, -12, 21, 28, 0x92b0ac); r(3, -12, 2, 22, 0xdee1c8); r(3, -13, 12, 2, 0xdee1c8); r(12, -11, 6, 2, 0xdee1c8); break;
      case 'sofa': r(-2, -4, 36, 20, 0x4e7567); r(0, -7, 32, 11, 0x769984); r(3, 4, 12, 9, 0x8eaa8e); r(17, 4, 12, 9, 0x8eaa8e); break;
      case 'chair': r(0, -5, 13, 16, 0x7e6347); r(1, 0, 11, 8, 0xb39468); r(1, -7, 11, 6, 0x98724e); break;
      case 'table': r(-3, -4, 32, 20, 0x765c42); r(-4, -6, 34, 17, 0xc6a475); r(6, -3, 8, 7, 0xeee1c1); r(8, -2, 4, 4, 0xbd9865); break;
      case 'cell': {
        const cageW = Math.max(1,w), cageH = Math.max(1,h);
        r(0, 0, cageW, cageH, 0x6c7970);
        r(0, 0, cageW, 3, 0xc0c4b2); r(0, cageH - 3, cageW, 3, 0xc0c4b2);
        r(0, 0, 3, cageH, 0xc0c4b2); r(cageW - 3, 0, 3, cageH, 0xc0c4b2);
        for (let a = 8; a < cageW - 4; a += 8) r(a, 2, 2, cageH - 4, 0xc0c4b2);
        break;
      }
      case 'workbench': case 'equipment': r(-2, -5, 34, 19, 0x687e70); r(-3, -8, 36, 8, 0xa3aa8d); r(3, -14, 13, 6, 0x3c5557); r(23, -15, 3, 13, 0xc9bd8a); break;
      case 'plant': r(3, 3, 12, 12, 0xb47b55); r(0, -11, 18, 17, 0x598159); r(5, -17, 9, 17, 0x789662); break;
      case 'atm': r(0, -23, 20, 40, 0x4b716b); r(3, -18, 14, 11, 0x99c4ae); r(4, -3, 12, 2, 0x243e3d); r(5, 3, 10, 6, 0xb1b49b); break;
      default: r(0, -5, w, h + 6, 0x9a815e); r(2, -6, Math.max(4, w - 4), 4, 0xcab68b); break;
    }
    // Subtle interaction marker, functional prop identity supplied by content.
    g.fillStyle(0xf2d498, .8); g.fillRect(x - 2, y + 21, 3, 1);
  }
  drawWaypoint() {
    if (this.marker) this.tweens.killTweensOf(this.marker.list);
    this.marker?.destroy(); this.marker = undefined;
    if (!this.waypoint) return;
    const player = this.state?.players[this.api.getPlayerId()];
    const localWork = this.waypoint.buildingId === this.zone && ['work', 'delivery', 'underworld'].includes(this.waypoint.kind || '');
    const point = this.zone === 'town' ? townPoint(this.waypoint) : this.zone === this.waypoint.zone ? this.waypoint
      : localWork && this.state && player ? navigationView(this.state, player, this.waypoint).waypoint : undefined;
    if (!point) return;
    const circle = this.add.circle(0, 0, 7, 0xe6b95f, .2).setStrokeStyle(1.5, 0xf9dfa0);
    const pin = this.add.graphics(); pin.fillStyle(0xffcc70); pin.fillCircle(0, -18, 7); pin.fillTriangle(-6, -14, 6, -14, 0, -5); pin.fillStyle(0x233741); pin.fillCircle(0, -18, 3);
    this.marker = this.add.container(point.x * TILE, point.y * TILE, [circle, pin]).setDepth(9000).setScale(1 / this.cameras.main.zoom);
    this.tweens.add({ targets: pin, y: -3, duration: 600, yoyo: true, repeat: -1 });
  }
  context() {
    if (this.overview) return { text: 'Tap anywhere to place a pin · Drag to pan · M / Esc to return' };
    const player = this.state?.players[this.api.getPlayerId()]; if (!player) return { text: 'Connecting to your neighbourhood…' };
    const medical = medicalJourney(this.state!, player);
    if (player.medicalIncidentId) return {text:`E · ${medical ? medicalJourneyStatus(medical) : 'Medical assistance in progress'} · Taxi for details`,taxiMenu:true};
    if ((player.intoxication?.blackoutUntil || 0) > this.state!.minutes) return {text:'Recovering from an alcohol blackout · Medical care is on the way'};
    if (player.ridingVehicleId) return {text:'E · Your taxi journey · Request a safe stop in Taxi',taxiMenu:true};
    const ride = this.state!.taxiRides?.find(ride => ride.passengerId === player.id && activeTaxiRide(ride));
    const taxi = this.state!.vehicles.find(vehicle => vehicle.id === ride?.vehicleId);
    if ((ride?.stage === 'waiting_pickup' || ride?.stage === 'to_pickup') && taxi && player.zone === 'town' && dist(player,taxi) <= 8) return {text:genderedTemplate('E / F · Driver OTP pooch raha/rahi hai — Taxi app me chuno', ride?.driverId ? this.state!.npcs[ride.driverId]?.gender : undefined),taxiBoard:true};
    if (player.zone === 'town') {
      const pumpVehicle = this.state!.vehicles
        .filter(v => vehicleAtPetrolPump(v) && !v.companyId && v.kind !== 'police' && (v.id === player.vehicle || dist(player, v) < 3.5))
        .sort((a, b) => dist(player, a) - dist(player, b))[0];
      if (pumpVehicle) {
        if (pumpVehicle.fuel >= 99.5) return { text: `Tank full · ${pumpVehicle.name} · F · Leave vehicle` };
        const cost = Math.ceil((100 - pumpVehicle.fuel) * petrolPricePerPercent(this.state!));
        return { text: `E · Fill petrol · ${pumpVehicle.name} ${Math.round(pumpVehicle.fuel)}% → full ₹${cost.toLocaleString('en-IN')}`, refuelVehicleId: pumpVehicle.id };
      }
    }
    {
      const hud = vehicleHud(this.state!, player);
      if (hud?.prompt && (player.vehicle || hud.repairJob)) return { text: hud.prompt, vehicleService: hud.promptAction, vehicleId: hud.vehicle.id };
    }
    const attempt = this.state!.underworld?.attempts[player.id];
    if (attempt) {
      const percent = Math.max(0,Math.min(100,Math.floor((this.state!.minutes-attempt.startedAt)/(attempt.completeAt-attempt.startedAt)*100)));
      return { text:`Picking lock · ${percent}% · stay at the door · E to cancel`,cancelBreakIn:true };
    }
    const near = Object.values(this.state!.npcs).filter(n => n.zone === player.zone && dist(n, player) < 2.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
    // DilSe meetup arrival: E starts the agreed hangout/kiss/makeout/private time.
    const dilseMatch = near ? this.state!.dating?.matches.find(m => !m.blockedBy && m.meetup?.status === 'accepted' && !m.meetup.effectApplied && m.participantIds.includes(player.id) && m.participantIds.includes(near.id)) : undefined;
    if (dilseMatch && near) {
      const kind = dilseMatch.meetup!.kind || 'meet';
      return { text: `E · ${kind === 'kiss' ? 'Kiss' : kind === 'makeout' ? 'Makeout' : kind === 'intimate' ? 'Private time (fade to black)' : 'Hangout'} with ${near.name}`, datingMatchId: dilseMatch.id, npcId: near.id };
    }
    const introduction=Object.entries(player.gangRecruitment||{}).find(([,record])=>record?.status==='accepted'&&record.expiresAt>this.state!.minutes&&player.inventory.gang_intro>0);
    if(introduction){
      const [gangId,record]=introduction,target=this.state!.npcs[record!.targetId];
      if(target&&target.zone===player.zone&&dist(target,player)<=3&&target.needs.health>=30&&target.jailUntil<=this.state!.minutes&&target.hospitalUntil<=this.state!.minutes)
        return{text:`E · Hand over introductory package to ${target.name}`,gangRecruit:{gangId,action:'deliver'}};
    }
    const animal=this.state!.animals.filter(animal=>!petInteractionProblem(this.state!,player,animal,this.api.getConnection()==='connected'))
      .sort((left,right)=>dist(left,player)-dist(right,player))[0];
    const petContext=animal?{text:`E · ${petAction(player,animal)} ${animal.name}`,animalId:animal.id}:undefined;
    if (this.zone !== 'town') {
      const building = resolveBuilding(this.zone);
      const gang=Object.values(GANGS).find(gang=>gang.roomId===this.zone);
      if(gang){
        if(dist(player,building!.interior.spawn)<2.7)return{text:'E · Climb to the concealed street hatch',gangAction:'gate',gangId:gang.id,gangGateAction:'leave'};
        const props=this.state!.furniture[this.zone]||building!.interior.props;
        const lab=props.find(prop=>prop.id===`${this.zone}:lab`);
        if(lab&&propDistance(player,lab)<=1.5){
          const mission=player.gangMission;
          if(mission)return{text:mission.kind==='lab'?`Lab shift · ${Math.min(20,Math.floor(mission.progress))}/20 min · E · View assignment`:'E · View your current gang assignment',gangAction:'contact',gangId:gang.id};
          return{text:'E · Start a paid lab shift',gangAction:'lab',gangId:gang.id};
        }
        const counter=props.find(prop=>prop.id===`${this.zone}:stash`);
        if(counter&&propDistance(player,counter)<=1.5)return{text:'E · Gang jobs and supplies',gangAction:'contact',gangId:gang.id};
      }
      if (player.seatedAt?.zone === this.zone) return { text: 'E · Stand up', propId: player.seatedAt.propId };
      if (building && player.y > building.interior.height - 3 && Math.abs(player.x - building.interior.spawn.x) < 3) return { text: 'E · Leave building', exit: true };
      const props = this.state!.furniture[this.zone] || building?.interior.props || [];
      if (this.zone === 'tailor' && player.underworldAccess) {
        const gate = props.find(prop=>prop.kind==='secretGate');
        if (gate && propDistance(player,gate)<.9) return {text:'E · Leave through the secret gate',secretExit:true};
        if (dist(player,FENCE_POINT)<=2.5) return {text:'E · 💀 Trade stolen goods with the private dealer',underworldShop:true};
      }
      const cache = props.filter(prop=>prop.kind==='loot'&&propDistance(player,prop)<=2.5)
        .sort((a,b)=>propDistance(player,a)-propDistance(player,b))[0];
      const cacheLock=nightLockState(this.state!,this.zone,player);
      if (cache && cacheLock.broken && !cacheLock.hasKey) {
        if (!canReachLoot(player,cache,props)) return {text:'Move around the furniture to reach the small stash'};
        const remaining=this.state!.underworld?.loot[this.zone]?.remaining;
        return {text:remaining===0?'Search complete · nothing else here tonight':'E · Search the small stash for loot',searchLoot:remaining!==0,lootPropId:cache.id};
      }
      if (this.zone === RESTAURANT_ID && this.state!.dineInOrders?.some(order => order.customerId === player.id && ['choosing','seated','ordered','preparing','ready','serving','served','eating'].includes(order.status))) return { text: 'E - Restaurant menu / table order', restaurantMenu: true };
      const candidates = props.filter(prop => !['wall','door','loot','fence','secretGate'].includes(prop.kind) && (prop.kind!=='plant'||['home','playerhome','mayor_house','aid'].includes(building?.kind||'')) && propDistance(player, prop) < 1.5);
      const prop = candidates.filter(prop => isWorkstation(player, prop, player.zone)).sort((a,b) => propDistance(player,a)-propDistance(player,b))[0]
        || (this.zone === RESTAURANT_ID ? candidates.filter(p => p.kind === 'chair').sort((a,b) => dist(a,player)-dist(b,player))[0] : undefined)
        || candidates.sort((a,b) => (propDistance(player,a)+(a.kind==='chair'?.35:0))-(propDistance(player,b)+(b.kind==='chair'?.35:0)))[0];
      if (prop && (this.zone === 'arms' || this.zone === 'gunshop') && ['counter','table','shelf'].includes(prop.kind)) return { text: 'E · Browse Malwa Sporting Arms', propId: prop.id, shopCatalogue: true };
      if (prop && this.zone === 'showroom' && ['counter','vehicle'].includes(prop.kind)) return { text: prop.kind === 'counter' ? 'E · Browse cars and bikes / sales counter' : `E · ${prop.name} · view / buy`, showroomCatalogue: true };
      if (prop && this.zone === 'tailor' && !player.underworldAccess && isTailorDisplay(prop)) return { text: 'E · Browse clothes at Rang Tailors', tailorCatalogue: true };
      if (prop && nightlifeVenue(this.zone) && prop.kind === 'dancefloor') return {text:'E · Dance at Pulse Nightclub',nightlifeDance:true};
      if (nightlifeVenue(this.zone) && player.leisure?.seated && player.leisure.venueId === this.zone) return {text:'E · Order drinks at your table · move to stand up',nightlifeMenu:true};
      if (prop && nightlifeVenue(this.zone) && prop.kind === 'chair' && !isWorkstation(player,prop,player.zone)) return {text:'E · Sit at this table',propId:prop.id};
      if (prop && nightlifeVenue(this.zone) && ['counter','table'].includes(prop.kind) && !isWorkstation(player,prop,player.zone)) return {text:'E · Drinks, soft drinks & a ride home',nightlifeMenu:true};
      if (prop && prop.kind==='prayer' && (this.zone==='mandir'||this.zone==='masjid')) { const win=activePrayerWindow(this.state!.minutes); return { text: win ? `E · Pray / Take Prasad · ${this.zone==='mandir'?win.mandir:win.masjid}` : `E · ${prop.name} (aarti/namaz 6:30–9:30, 12:30–3:30, 7–10)`, propId: prop.id, pray: !!win }; }
      if (prop && this.zone === 'community_aid' && ['counter','desk','sign'].includes(prop.kind)) return { text: 'E · Community Aid desk · ₹400/day support, bed, job help', aidPanel: true };
      if (prop && this.zone === 'bank' && ['counter','atm','desk'].includes(prop.kind) && !isWorkstation(player,prop,player.zone)) return { text: 'E · Nagar Bank counter', bankPanel: true };
      if (prop && isShopCounterZone(this.zone) && ['counter','shelf'].includes(prop.kind) && !isWorkstation(player,prop,player.zone)) return { text: `E · Browse ${building?.name || 'shop'} counter`, shopCatalogue: true };
      if (prop && this.zone === RESTAURANT_ID && prop.kind === 'chair') return { text: 'E - Sit and view restaurant menu', restaurantMenu: true, seatId: prop.id };
      if(petContext&&(!prop||!isWorkstation(player,prop,player.zone)&&dist(animal!,player)<propDistance(player,prop)))return{text:petContext.text,animalId:petContext.animalId};
      if (prop && ['sofa','chair'].includes(prop.kind) && !['home','playerhome','mayor_house'].includes(building?.kind||'') && !isWorkstation(player,prop,player.zone)) return { text: `E · Sit on ${prop.name}`, propId: prop.id };
      if (prop && ['home','playerhome','mayor_house'].includes(building?.kind||'')) {
        const homeAction:Record<string,string>={sofa:'Sit and watch TV',television:'Sit and watch TV',desk:'Sit and use PC',shelf:'Read a book',chair:'Sit here',counter:'Make chai',table:'Sit at dining table',plant:'Water plants'};
        if (homeAction[prop.kind]) return { text: `E · ${homeAction[prop.kind]} · ${prop.name}`, propId: prop.id, npcId: near?.id };
      }
      if (prop) {
        const action = isWorkstation(player, prop, player.zone) ? player.role === 'courier'
          ? player.delivery ? 'Hand over parcel' : 'Collect parcel' : 'Work' : '';
        return { text: `E · ${action ? action + ' · ' : ''}${prop.name}`, propId: prop.id, npcId: near?.id };
      }
    } else {
      const gang=Object.values(GANGS).find(gang=>dist(player,gang.entrance)<2);
      if(gang)return{text:`E · Concealed hatch · ${player.discoveredGangs?.includes(gang.id)?gang.name:'Unknown entrance'}`,gangAction:'gate',gangId:gang.id,gangGateAction:'enter'};
      if (dist(player,SECRET_ENTRANCE)<1.9) return {text:'E · Enter the secret side gate',secretEntrance:true};
      if (player.seatedAt?.zone === 'town') return { text: 'E · Stand up', propId: player.seatedAt.propId };
      const streetProp = STREET_PROPS.filter(p => dist(p, player) < 2).sort((a, b) => dist(a, player) - dist(b, player))[0];
      if (streetProp) return { text: streetProp.kind === 'sofa' ? `E · Sit on ${streetProp.name}` : `E · ${streetProp.name}`, propId: streetProp.id };
      const building = TOWN.buildings.filter(b => b.kind !== 'petrol' && dist(b.door, player) < 2.5).sort((a, b) => dist(a.door, player) - dist(b.door, player))[0];
      if (building) {
        const status=nightLockState(this.state!,building.id,player);
        if(status.locked) {
          const tool=player.inventory.lockpick>0?'lockpick':player.inventory.crowbar>0?'crowbar':undefined;
          return {text:tool?`🔒 E · ${tool==='lockpick'?'Pick lock':'Pry open'} · ${building.name}`:`🔒 ${building.name} · ${nightlifeVenue(building.id)?`Opens ${venueHours(building.id)}`:'Locked 22:00–06:00 · Buy tools in Underworld'}`,breakInBuilding:building.id,breakInTool:tool};
        }
        return { text: `E · ${status.broken?'Enter through broken lock · ':''}${building.name}`, buildingId: building.id };
      }
      const schoolBus = this.state!.vehicles.find(v => v.id === 'school-bus' && dist(v, player) < 4);
      if (player.ridingVehicleId === 'school-bus') return { text: 'E · School bus se utro', schoolBusAlight: true } as any;
      if (schoolBus) return { text: 'E · Board Indore School Bus (students/teachers, free)', schoolBusBoard: true } as any;
      const vehicle = this.state!.vehicles.filter(v => dist(v, player) < 2.5 && (v.driver===player.id || !v.driver&&canDriveVehicle(this.state!,player,v))).sort((a,b)=>dist(a,player)-dist(b,player))[0];
      if (vehicle) return { text: `F · ${player.vehicle ? 'Leave vehicle' : 'Drive ' + vehicle.name}`, vehicleId: vehicle.id };
      if(this.state!.vehicles.some(v=>dist(v,player)<2.5&&v.companyId==='taxi'))return{text:'F · Book a passenger ride in Taxi',taxiMenu:true};
    }
    if(petContext)return{text:petContext.text,animalId:petContext.animalId};
    if (near) return { text: `E · Talk to ${near.name}`, npcId: near.id };
    return { text: player.vehicle ? 'WASD / joystick · Drive  •  F · Get out' : 'WASD / joystick · Walk · Shift · Run  •  E · Interact  •  P · Phone' };
  }
  act() {
    if (this.isTyping() || this.overview) return;
    const context = this.context();
    if ((context as any).schoolBusBoard) {this.api.send({type:'schoolBusBoard'});return;}
    if ((context as any).schoolBusAlight) {this.api.send({type:'schoolBusAlight'});return;}
    if (context.taxiMenu) {window.dispatchEvent(new Event('open-travel'));return;}
    if (context.taxiBoard) {window.dispatchEvent(new Event('open-travel'));return;}
    if ((context as any).refuelVehicleId) {this.api.send({type:'refuel',vehicleId:(context as any).refuelVehicleId});return;}
    if ((context as any).vehicleService) {this.api.send({type:(context as any).vehicleService,vehicleId:(context as any).vehicleId});return;}
    if(context.gangAction){
      const player=this.state?.players[this.api.getPlayerId()];
      if(context.gangAction==='gate'&&context.gangGateAction==='enter'
        &&player?.gangCareer?.gang!==context.gangId)
        window.dispatchEvent(new CustomEvent('open-gang',{detail:{gangId:context.gangId}}));
      else if(context.gangAction==='gate')this.api.send({type:'gangGate',gangId:context.gangId,action:context.gangGateAction});
      else if(context.gangAction==='lab')this.api.send({type:'gangJob',action:'accept',kind:'lab',gangId:context.gangId});
      else window.dispatchEvent(new CustomEvent('open-gang',{detail:{gangId:context.gangId}}));
      return;
    }
    if((context as any).datingMatchId){this.api.send({type:'datingMeetupInteract',matchId:(context as any).datingMatchId});return;}
    if(context.gangRecruit){this.api.send({type:'gangRecruit',...context.gangRecruit});return;}
    if (context.cancelBreakIn) {this.api.send({type:'cancelBreakIn'});return;}
    if (context.secretEntrance || context.secretExit) {this.api.send({type:'underworldGate',action:context.secretExit?'leave':'enter'});return;}
    if (context.underworldShop) {window.dispatchEvent(new Event('open-underworld'));return;}
    if (context.tailorCatalogue) {window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'tailor',zone:this.zone}}));return;}
    if (context.nightlifeMenu) {window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'nightlife',zone:this.zone}}));return;}
    if (context.nightlifeDance) {this.api.send({type:'dance'});return;}
    if (context.searchLoot) {this.api.send({type:'searchLoot',buildingId:this.zone,propId:context.lootPropId});return;}
    if (context.breakInBuilding) {
      if(context.breakInTool)this.api.send({type:'breakIn',buildingId:context.breakInBuilding,tool:context.breakInTool});
      else window.dispatchEvent(new Event('open-underworld'));
      return;
    }
    if (context.restaurantMenu) { window.dispatchEvent(new CustomEvent('restaurant-menu',{detail:{seatId:context.seatId}})); return; }
    if ((context as any).aidPanel) { window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'aid',zone:this.zone}})); return; }
    if ((context as any).bankPanel) { window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'bank',zone:this.zone}})); return; }
    if ((context as any).shopCatalogue) { window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'shop',zone:this.zone}})); return; } if (context.showroomCatalogue) { window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'showroom',zone:this.zone}})); return; }
    if (context.exit) this.api.send({ type: 'exit' });
    else if (context.buildingId) this.api.send({ type: 'enter', buildingId: context.buildingId });
    else if ((context as any).pray) { this.api.send({type:'pray'}); }
    else if (context.propId) {
      const props=this.zone==='town'?STREET_PROPS:this.state?.furniture[this.zone]||[];
      if(props.find(prop=>prop.id===context.propId)?.kind==='atm')window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'bank',zone:this.zone}}));
      else this.api.send({ type: 'interact', propId: context.propId });
    }
    else if (context.npcId) window.dispatchEvent(new CustomEvent('select-npc', { detail: { id: context.npcId } }));
    else if (context.animalId) this.api.send({ type: 'pet', animalId: context.animalId });
    else if (context.vehicleId) this.api.send({ type: 'vehicle', vehicleId: context.vehicleId });
  }
  inMapViewport(pointer: Phaser.Input.Pointer) {
    const camera = this.cameras.main;
    return pointer.x >= camera.x && pointer.x < camera.x + camera.width
      && pointer.y >= camera.y && pointer.y < camera.y + camera.height;
  }
  clickWorld(pointer: Phaser.Input.Pointer) {
    if (!this.state || this.isTyping()) return;
    const pos = this.cameras.main.getWorldPoint(pointer.x, pointer.y), p = { x: pos.x / TILE, y: pos.y / TILE };
    if (this.overview) {
      if (this.inMapViewport(pointer)) this.markPoint(p);
      return;
    }
    if (this.furnitureKind) { this.api.send({ type: 'furniture', action: this.furniturePlacement?.action || 'buy', kind: this.furnitureKind, propId: this.furniturePlacement?.propId, rotation: this.furniturePlacement?.rotation || 0, x: Math.floor(p.x), y: Math.floor(p.y) }); this.furnitureKind = undefined; this.furniturePlacement = undefined; this.ghost?.destroy(); this.ghost = undefined; window.dispatchEvent(new Event('furniture-placed')); return; }
    if (this.zone === 'showroom') {
      const display = (this.state.furniture.showroom || []).find(prop => prop.kind === 'vehicle' && p.x >= prop.x && p.x <= prop.x + (prop.w || 1) && p.y >= prop.y && p.y <= prop.y + (prop.h || 1));
      if (display) { window.dispatchEvent(new CustomEvent('shop-panel',{detail:{kind:'showroom',zone:'showroom'}})); return; }
    }
    if (nightlifeVenue(this.zone)) {
      const chair = (this.state.furniture[this.zone] || []).find(prop => prop.kind === 'chair' && p.x >= prop.x - .3 && p.x <= prop.x + (prop.w || 1) + .3 && p.y >= prop.y - .3 && p.y <= prop.y + (prop.h || 1) + .3);
      const me = this.state.players[this.api.getPlayerId()];
      if (chair && me && propDistance(me, chair) <= 2.5 && !me.leisure?.seated) { this.api.send({ type: 'interact', propId: chair.id }); return; }
    }
    const npc = [...Object.values(this.state.npcs), ...Object.values(this.state.players).filter(n => n.id !== this.api.getPlayerId())].filter(n => n.zone === this.zone && dist(n, p) < 1.7).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (npc) { this.selected = npc.id; window.dispatchEvent(new CustomEvent('select-npc', { detail: { id: npc.id } })); return; }
    const player = this.state.players[this.api.getPlayerId()];
    const clickedGang=this.zone==='town'&&Object.values(GANGS).find(gang=>dist(p,gang.entrance)<1.5&&player&&dist(player,gang.entrance)<2.5);
    if(clickedGang){
      if(player.gangCareer?.gang!==clickedGang.id)window.dispatchEvent(new CustomEvent('open-gang',{detail:{gangId:clickedGang.id}}));
      else this.api.send({type:'gangGate',gangId:clickedGang.id,action:'enter'});
      return;
    }
    const roomGang=Object.values(GANGS).find(gang=>gang.roomId===this.zone);
    if(roomGang&&player){
      const stairs=this.state.furniture[this.zone]?.find(prop=>prop.kind==='gangStairs');
      if(stairs&&propDistance(p,stairs)<1&&propDistance(player,stairs)<2.7){this.api.send({type:'gangGate',gangId:roomGang.id,action:'leave'});return;}
    }
    if (this.zone==='town' && dist(p,SECRET_ENTRANCE)<1.2 && player && dist(player,SECRET_ENTRANCE)<2.5) {this.api.send({type:'underworldGate',action:'enter'});return;}
    const building = this.zone === 'town' && TOWN.buildings.find(b => b.kind !== 'petrol' && dist(b.door, p) < 2);
    if (building && player && dist(player, building.door) < 3) {
      if(nightLockState(this.state,building.id,player).locked){
        const tool=player.inventory.lockpick>0?'lockpick':player.inventory.crowbar>0?'crowbar':undefined;
        if(tool)this.api.send({type:'breakIn',buildingId:building.id,tool}); else window.dispatchEvent(new Event('open-underworld'));
      } else this.api.send({ type: 'enter', buildingId: building.id });
      return;
    }
    // Click-to-move: pathfind around street furniture instead of steering
    // straight into it. WASD/touch cancels it in update().
    if (player && !player.vehicle && !player.ridingVehicleId && !this.movementLocked()) {
      const props = this.zone === 'town' ? STREET_PROPS : this.state.furniture[this.zone] || [];
      const path = findPath(this.zone, player, p, props);
      if (path.length) this.clickMove.start(path, p, this.zone, performance.now());
      else this.clickMove.cancel();
    }
  }
  markPoint(point: Point) {
    const room = resolveBuilding(this.zone);
    const width = this.zone === 'town' ? TOWN.width : room?.interior.width || 0, height = this.zone === 'town' ? TOWN.height : room?.interior.height || 0;
    if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) return;
    const gang=this.zone==='town'&&Object.values(GANGS).find(gang=>dist(point,gang.entrance)<1.8);
    const player=this.state?.players[this.api.getPlayerId()];
    if(gang&&player?.discoveredGangs?.includes(gang.id)){this.waypoint=gangWaypoint(gang.id);window.dispatchEvent(new CustomEvent('waypoint',{detail:this.waypoint}));this.fullMap?.selectById(`gang:${gang.id}`);return;}
    if(this.zone==='town'&&dist(point,SECRET_ENTRANCE)<1.8){this.waypoint=underworldWaypoint();window.dispatchEvent(new CustomEvent('waypoint',{detail:this.waypoint}));this.fullMap?.selectById('underworld-gate');return;}
    const building = this.zone === 'town' && TOWN.buildings.find(b => point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h);
    this.waypoint = building ? { ...building.door, buildingId: building.id, zone: 'town', label: building.name, kind: 'place' } : { ...point, zone: this.zone, label: 'Marked pin', kind: 'pin' };
    window.dispatchEvent(new CustomEvent('waypoint', { detail: this.waypoint }));
    if (building) this.fullMap?.selectById(building.id); else this.fullMap?.selectPin(point);
  }
  update(time: number, delta: number) {
    if (!this.state) return;
    const player = this.state.players[this.api.getPlayerId()]; if (!player) return;
    let dx = 0, dy = 0;
    // Buttons keep their native activation keys; deliberate walking still works
    // with the phone open. Text fields retain all movement keys while editing.
    if (!this.isTyping() && !this.overview) { dx = (this.keys.D.isDown || this.keys.RIGHT.isDown ? 1 : 0) - (this.keys.A.isDown || this.keys.LEFT.isDown ? 1 : 0) + this.touchVector.dx; dy = (this.keys.S.isDown || this.keys.DOWN.isDown ? 1 : 0) - (this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0) + this.touchVector.dy; }
    if (dx || dy) this.clickMove.cancel();
    else if (this.clickMove.active && !this.overview && !this.movementLocked()) {
      if (this.clickMove.zone !== player.zone || player.vehicle || player.ridingVehicleId) this.clickMove.cancel();
      else {
        const step = this.clickMove.direction(this.localMovement.pose || player, time);
        if (step.repath && this.clickMove.target) {
          const props = this.zone === 'town' ? STREET_PROPS : this.state.furniture[this.zone] || [];
          const path = findPath(this.zone, player, this.clickMove.target, props);
          if (path.length) this.clickMove.restart(path, time); else this.clickMove.cancel();
        } else { dx = step.dx; dy = step.dy; }
      }
    }
    const length = Math.hypot(dx, dy); if (length > 1) { dx /= length; dy /= length; }
    const run = !!(dx || dy) && !player.vehicle && this.keys.SHIFT.isDown;
    const input = [dx.toFixed(2),dy.toFixed(2),run].join(',');
    if (this.movementLocked()) this.previousInput = '';
    else if (input !== this.previousInput || time - this.inputAt > 33) { this.api.send({ type: 'move', dx, dy, run }); this.inputAt = time; this.previousInput = input; }
    this.lastMoveInput = this.movementLocked() ? undefined : { dx, dy, run };
    this.localMovement.update(this.state, dx, dy, delta, performance.now(), this.api.getConnection() === 'connected', run);
    gameAudio.update(this.state,player,this.api.getConnection()==='connected',this.localMovement.pose);
    this.bathroomView?.update(this.localMovement.pose || player);
    // Fade tall-building overhangs to 45% while the player walks behind
    // them (north of the facade, inside the visual bounds).
    if (this.zone === 'town') for (const over of this.buildingOverhangs) {
      const bd = over.bounds;
      const behind = player.x >= bd.x - .5 && player.x <= bd.x + bd.w + .5
        && player.y >= bd.y - .5 && player.y < bd.y + bd.h - 1;
      const target = behind ? .15 : 1;
      over.graphics.setAlpha(over.graphics.alpha + (target - over.graphics.alpha) * .25);
    }
    if (time - this.minimapAt >= 80) {
      this.minimapAt = time;
      // While a taxi is coming, the pickup bay is the destination: mark it
      // on the minimap/street automatically instead of hiding it in Travel.
      const taxiRide = this.state.taxiRides?.find(ride => ride.passengerId === player.id && activeTaxiRide(ride));
      if (taxiRide && taxiRide.boardedAt === undefined) {
        if (this.waypoint?.label !== 'Taxi pickup' || dist(this.waypoint, taxiRide.pickup) > .1) {
          this.waypoint = { ...taxiRide.pickup, zone: 'town', kind: 'pin', label: 'Taxi pickup' };
          this.drawWaypoint();
        }
      } else if (this.waypoint?.label === 'Taxi pickup') {
        this.waypoint = undefined;
        this.drawWaypoint();
      }
      const navigation = navigationView(this.state, { ...player, ...this.localMovement.pose }, this.waypoint);
      this.minimap?.update(navigation);
      // Same sticky route as minimap (in town) and phone Indore Maps.
      if (this.overview) this.refreshTownNav();
      if (this.waypoint?.buildingId === this.zone && ['work', 'delivery'].includes(this.waypoint.kind || '') && navigation.waypoint) {
        if (!this.marker) this.drawWaypoint();
        this.marker?.setPosition(navigation.waypoint.x * TILE, navigation.waypoint.y * TILE);
      }
    }
    const present = new Set<string>();
    this.effects.clear();
    this.drawWedding(time);
    {const ev=(this.state as any).townLife?.decisions?.venueEvent;const layer=((this as any).venueLayer??=this.add.graphics().setDepth(5));layer.clear();
    if(ev&&ev.phase!=='finished'&&this.zone==='sarafa'){const colors=ev.kind==='wedding'?[0xf59e0b,0xec4899,0xfacc15]:ev.kind==='birthday'?[0x38bdf8,0xa78bfa,0xf472b6]:[0x22d3ee,0xe879f9,0xfacc15];
      for(let i=0;i<14;i++){layer.fillStyle(colors[i%3],.95);layer.fillCircle((3+i*1.35)*TILE,(2.2+((i%2)*.5))*TILE,5);}
      layer.lineStyle(2,colors[0],.9);layer.lineBetween(3*TILE,2.6*TILE,20*TILE,2.6*TILE);
      for(let i=0;i<8;i++){layer.fillStyle(colors[(i+1)%3],.9);layer.fillTriangle((4+i*2)*TILE,2.7*TILE,(4.7+i*2)*TILE,2.7*TILE,(4.35+i*2)*TILE,3.5*TILE);}}}
    if(this.zone==='town'){const rw=(this.state as any).townLife?.roadworks;const layer=((this as any).potholeLayer??=this.add.graphics().setDepth(4));layer.clear();for(const p of rw?.potholes||[]){layer.fillStyle(0x2b2622,.85);layer.fillEllipse(p.x*TILE,p.y*TILE,10+p.level*3,6+p.level*2);layer.fillStyle(0x171310,.9);layer.fillEllipse(p.x*TILE,p.y*TILE,6+p.level*2,4+p.level);layer.lineStyle(1,0x8a7a63,.7);layer.strokeEllipse(p.x*TILE,p.y*TILE,12+p.level*3,8+p.level*2);}}
    this.drawFestival(time);
    if (this.renderState?.state !== this.state) this.renderState = new RenderState(this.state);
    this.cameras.main.preRender();
    const view = this.cameras.main.worldView;
    this.planActivityLabels(time, view);
    const playerPose = this.localMovement.pose || player;
    for (const actor of this.renderState?.byZone.get(this.zone) || []) {
      present.add(actor.id);
      const pose = actor.id === player.id ? this.localMovement.pose || actor : this.remoteMovement.position(actor, performance.now());
      // Perf tiering (Phase 3): full sprite/animation/labels within
      // 35 tiles or the same building; distant town residents are a
      // lightweight dot (overview stays readable at 450 NPCs).
      const fullTier = actor.id === player.id || this.zone !== 'town'
        || Math.hypot(pose.x - playerPose.x, pose.y - playerPose.y) <= 35;
      if (fullTier && (actor.id === player.id || inRenderView({ x: pose.x * TILE, y: pose.y * TILE }, view))) this.drawActor(actor, time, delta, pose);
      else {
        if (!fullTier && inRenderView({ x: pose.x * TILE, y: pose.y * TILE }, view)) {
          this.effects.fillStyle(actor.color || 0x888888, .9);
          this.effects.fillCircle(pose.x * TILE, pose.y * TILE, 4);
        }
        this.actors.get(actor.id)?.setVisible(false);
        this.labels.get(actor.id)?.setVisible(false);
        this.thoughts.get(actor.id)?.setVisible(false);
        this.speeches.get(actor.id)?.setVisible(false);
      }
    }
    for (const [id, sprite] of this.actors) if (!present.has(id)) { sprite.destroy(); this.actors.delete(id); this.labels.get(id)?.destroy(); this.labels.delete(id); this.nameplateFull.delete(id); this.thoughts.get(id)?.destroy(); this.thoughts.delete(id); this.activityLabels.forget(id); this.speeches.get(id)?.destroy(); this.speeches.delete(id); }
    this.drawUnderworldCouriers(time,delta);
    for(const [id,lock]of this.doorLocks){
      const status=nightLockState(this.state,id,player);
      lock.setVisible(this.zone==='town'&&!this.overview&&(status.secured||status.broken));
      lock.setAlpha(status.hasKey ? .72 : 1);
      if(lock.getData('open')!==status.broken){lock.setData('open',status.broken);drawDoorLock(lock.getAt(0) as Phaser.GameObjects.Graphics,status.broken);}
    }
    for(const [id,screen] of this.televisionScreens){
      const active=(this.renderState?.byZone.get(this.zone)||[]).some(a=>a.homeActivity?.televisionId===id&&(a.homeActivity.until||0)>this.state!.minutes);
      const r=screen.getData('rectangle') as {x:number;y:number;w:number;h:number};
      screen.clear().fillStyle(active?0x7cc9d9:0x14242d).fillRect(r.x,r.y,r.w,r.h);
      if(active){
        screen.fillStyle(0xb8e1bd).fillRect(r.x+2,r.y+2,r.w-4,Math.max(2,r.h/2-1));
        screen.fillStyle(0x4d759b).fillRect(r.x+2,r.y+r.h/2,r.w-4,r.h/2-2);
        screen.fillStyle(0xf3d998).fillRect(r.x+Math.floor(time/600)%Math.max(1,r.w-7)+2,r.y+4,3,4);
      }
    }
    {const scr=((this as any).cinemaScreen??=this.add.graphics().setDepth(50));scr.clear();scr.setVisible(this.zone==='multiplex');
     if(this.zone==='multiplex'){const w=22*16,h=7*16,x=16,y=16;const hue=[0x2b6cb0,0x9b2c5c,0x276749,0xb7791f][Math.floor(time/4000)%4];
      scr.fillStyle(0x111111).fillRect(x-4,y-4,w+8,h+8);scr.fillStyle(hue).fillRect(x,y,w,h);
      scr.fillStyle(0xf6e05e).fillCircle(x+((time/30)%w),y+30,14);scr.fillStyle(0x1a202c).fillRect(x,y+h-26,w,26);
      for(let i=0;i<6;i++)scr.fillStyle(0xffffff,.8).fillRect(x+20+i*52,y+h-18+((Math.floor(time/300)+i)%3)*3,8,12);
      scr.fillStyle(0xffffff,.18).fillTriangle(x+w/2,y+h+90,x+30,y+h,x+w-30,y+h);}}
    drawDiningService(this, this.state, this.zone, this.actors, this.diningPlates, this.renderState);
    // Marked parking bays under idle parked vehicles, so a properly parked
    // car/scooter reads as parked in a bay, not abandoned on the lawn.
    // Painted markings sized to each vehicle over a subtle asphalt patch
    // that ends at the bay edge — no apron slab running to the road. The
    // layer is cached: it only redraws when the parked set actually
    // changes, not on every frame.
    {const layer=((this as any).parkingBayLayer??=this.add.graphics().setDepth(3));
     layer.setVisible(this.zone==='town');
     if(this.zone==='town'){
      const parked=this.state.vehicles.filter(vehicle=>
        // Only a validated marked bay gets painted markings: temporary
        // kerbside/emergency stops and road parking never draw a bay.
        vehicle.zone==='town'&&!vehicle.driver&&vehicle.parking&&!vehicle.parking.temporary
        &&vehicleInMarkedBay(vehicle)
        &&Math.hypot(vehicle.x-vehicle.parking.x,vehicle.y-vehicle.parking.y)<=1.2);
      const signature=parked.map(v=>`${v.id}:${v.kind}:${v.x},${v.y}:${v.parking!.facing}`).join('|');
      if(signature!==(this as any).parkingBaySignature){
        (this as any).parkingBaySignature=signature;
        layer.clear();
        for(const vehicle of parked){
          // Centre the bay on the vehicle itself so the sprite sits in the
          // middle of its markings, oriented the way it is parked.
          const cx=vehicle.x*TILE,cy=vehicle.y*TILE;
          const size=parkingBayVisual(vehicle.kind,vehicle.parking!.facing);
          const w=(size.horizontal?size.length:size.width)*TILE;
          const h=(size.horizontal?size.width:size.length)*TILE;
          layer.fillStyle(0x565e55,.42);layer.fillRoundedRect(cx-w/2,cy-h/2,w,h,3);
          layer.fillStyle(0x6b7268,.28);layer.fillRoundedRect(cx-w/2+2,cy-h/2+2,w-4,h-4,2);
          layer.lineStyle(1.4,0xf5f0dc,.85);layer.strokeRoundedRect(cx-w/2+1,cy-h/2+1,w-2,h-2,2);
          // Wheel stop at the closed end, away from the road the bay
          // opens onto.
          const roadDx=vehicle.parking!.road.x-vehicle.x,roadDy=vehicle.parking!.road.y-vehicle.y;
          layer.lineStyle(2,0xd8d2ba,.8);
          if(Math.abs(roadDx)>Math.abs(roadDy)){
            const stopX=cx+(roadDx>0?-1:1)*(w/2-4);
            layer.lineBetween(stopX,cy-h/2+4,stopX,cy+h/2-4);
          }else{
            const stopY=cy+(roadDy>0?-1:1)*(h/2-4);
            layer.lineBetween(cx-w/2+4,stopY,cx+w/2-4,stopY);
          }
        }
      }
     }}
    for (const vehicle of this.state.vehicles) {
      let sprite = this.vehicles.get(vehicle.id);
      if (vehicle.zone !== this.zone) { sprite?.setVisible(false); continue; }
      // Distant vehicles (>35 tiles, not the player's / tracked taxi)
      // render as a dot instead of a full sprite.
      const trackedTaxi = (this.state as any).taxiRides?.some((ride: any) => ride.vehicleId === vehicle.id && ride.passengerId === player.id && !['completed', 'cancelled', 'failed'].includes(ride.stage));
      if (this.zone === 'town' && player.vehicle !== vehicle.id && player.ridingVehicleId !== vehicle.id && !trackedTaxi
        && Math.hypot(vehicle.x - playerPose.x, vehicle.y - playerPose.y) > 35) {
        sprite?.setVisible(false);
        if (inRenderView({ x: vehicle.x * TILE, y: vehicle.y * TILE }, view)) {
          this.effects.fillStyle(vehicle.color || 0x666666, .85);
          this.effects.fillRoundedRect(vehicle.x * TILE - 5, vehicle.y * TILE - 3, 10, 6, 2);
        }
        continue;
      }
      const texture = vehicleTexture(this, vehicle);
      if (!sprite) { sprite = this.add.sprite(vehicle.x * TILE, vehicle.y * TILE, texture).setScale(.85); this.vehicles.set(vehicle.id, sprite); }
      else if (sprite.texture.key !== texture) sprite.setTexture(texture);
      const local = player.vehicle === vehicle.id ? this.localMovement.pose : undefined;
      const pose = local || this.remoteMovement.position(vehicle, performance.now(), 'v:');
      sprite.setVisible(true); sprite.x = pose.x * TILE; sprite.y = pose.y * TILE; sprite.setDepth(sprite.y + 10);
      const targetAngle = vehicleAngle(vehicle.kind, pose.facing || vehicle.facing, !!vehicle.driver);
      // Shortest-arc heading smoothing: turns sweep instead of snapping 90°.
      let turn = ((targetAngle - sprite.angle + 540) % 360) - 180;
      sprite.setAngle(sprite.angle + turn * (1 - Math.exp(-delta / 90)));
      if (vehicle.driver && (vehicle.pursuit || /fire|ambulance/.test(vehicle.kind))) sprite.setTint(Math.sin(time / 140) > 0 ? 0xffe3dd : 0xe2efff); else sprite.clearTint();
      // Takkar FX: naya impact -> sparks, player ki gaadi ho to micro-shake.
      if (vehicle.lastImpactAt !== undefined && this.vehicleImpactSeen.get(vehicle.id) !== vehicle.lastImpactAt) {
        const first = !this.vehicleImpactSeen.has(vehicle.id);
        this.vehicleImpactSeen.set(vehicle.id, vehicle.lastImpactAt);
        if (!first && this.state.minutes - vehicle.lastImpactAt < 2) {
          this.vehicleSparks.push({ x: sprite.x, y: sprite.y, until: time + 450 });
          if (player.vehicle === vehicle.id) this.cameras.main.shake(160, 0.004);
        }
      }
      // Wrecked/buri haalat: engine se lagatar dhuaan.
      if ((vehicle.health ?? 100) < 35) {
        for (let i = 0; i < 3; i++) {
          const phase = ((time / 900) + i / 3 + hash(vehicle.x + vehicle.y)) % 1;
          this.effects.fillStyle(0x2b2b2b, 0.35 * (1 - phase));
          this.effects.fillCircle(sprite.x + Math.sin(phase * 9 + i) * 3, sprite.y - 10 - phase * 22, 3 + phase * 6);
        }
      }
    }
    this.vehicleSparks = this.vehicleSparks.filter(sp => sp.until > time);
    for (const sp of this.vehicleSparks) {
      this.effects.lineStyle(1.5, 0xffd76a, .95);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + sp.x; this.effects.lineBetween(sp.x, sp.y, sp.x + Math.cos(a) * 9, sp.y + Math.sin(a) * 9); }
    }
    const presentAnimals=new Set(this.state.animals.map(animal=>animal.id));
    for(const [id,sprite]of this.animals)if(!presentAnimals.has(id)){sprite.destroy();this.animals.delete(id);}
    for (const animal of this.state.animals) {
      let bubble=this.animalBubbles.get(animal.id);
      if(!bubble){bubble=worldText(this,animal.x*TILE,animal.y*TILE-22,'',{fontSize:'8px',color:'#39453c',backgroundColor:'#fff0d8',padding:{x:5,y:4},align:'center'}).setOrigin(.5,1).setVisible(false);this.animalBubbles.set(animal.id,bubble);}
      const barking=!!animal.speech&&animal.speech.until>this.state.minutes;
      bubble.setVisible(this.zone===animal.zone&&!this.overview&&barking); if(bubble.text!==(animal.speech?.text||''))bubble.setText(animal.speech?.text||''); bubble
        .setPosition(animal.x*TILE,animal.y*TILE-20).setDepth(8600+animal.y);
      let sprite = this.animals.get(animal.id);
      if(animal.zone!==this.zone){sprite?.setVisible(false);continue;}
      if (!sprite) { sprite = this.add.sprite(animal.x * TILE, animal.y * TILE, animal.kind, 0).setScale(.7); this.animals.set(animal.id, sprite); }
      else if(sprite.texture.key!==animal.kind)sprite.setTexture(animal.kind,0);
      const pose=this.remoteMovement.position(animal,performance.now(),'n:');
      const moving=Math.hypot(sprite.x-pose.x*TILE,sprite.y-pose.y*TILE)>.25;
      sprite.setData('zone',animal.zone).setVisible(true);
      sprite.x=pose.x*TILE;sprite.y=pose.y*TILE;
      sprite.setDepth(sprite.y+1).setFrame(moving&&this.state.speed>0?Math.floor(time/140)%4:0).setFlipX((pose.facing||animal.facing)==='left');
    }
    const activeFires = new Set<string>();
    for (const incident of this.state.incidents) if (incident.kind === 'fire' && incident.zone === this.zone && !['resolved', 'complete'].includes(incident.status)) { activeFires.add(incident.id); let fire = this.fires.get(incident.id); if (!fire) { fire = this.add.sprite(incident.x * TILE, incident.y * TILE, 'fire', 0).setScale(1.5).setOrigin(.5, 1); this.fires.set(incident.id, fire); } fire.setFrame(Math.floor(time / 130) % 4); fire.setDepth(incident.y * TILE + 30); }
    for (const [id, fire] of this.fires) if (!activeFires.has(id)) { fire.destroy(); this.fires.delete(id); }
    this.gunfireFx.update(this.state, this.zone, time, this.effects, this.actors);
    if (this.lastViewport !== `${this.scale.width},${this.scale.height},${this.overview}`) this.frameCamera();
    const self = this.actors.get(player.id);
    const cameraTarget = player.ridingVehicleId ? this.vehicles.get(player.ridingVehicleId) || self : self;
    if (cameraTarget && !this.overview) { this.cameras.main.centerOn(cameraTarget.x, cameraTarget.y - (window.innerWidth < 700 ? -10 : 15)); }
    const { darkness, color } = daylightAt(this.state.minutes);
    this.nightLighting.update(darkness, color, this.zone === 'town', this.lamps, this.windowLights, this.accentLights, cameraTarget && { x: cameraTarget.x, y: cameraTarget.y });
    if (this.state.speed > 0) this.ambientTime += delta;
    this.drawAtmosphere(this.ambientTime, darkness);
    // Interaction prompt recomputation scans props/actors; 10 Hz is plenty
    // for a prompt and keeps the render loop free for movement.
    if (time - this.contextAt >= 100) { this.contextAt = time; const c = this.context(), contextKey = JSON.stringify(c); if (contextKey !== this.lastContext) { this.lastContext = contextKey; window.dispatchEvent(new CustomEvent('game-context', { detail: c })); } }
    if (this.ghost) { const p = this.cameras.main.getWorldPoint(this.input.activePointer.x, this.input.activePointer.y); this.ghost.setPosition(Math.floor(p.x / TILE) * TILE + 10, Math.floor(p.y / TILE) * TILE + 8); }
  }
  drawUnderworldCouriers(time:number,delta:number) {
    const active=new Set<string>();
    for(const order of this.state?.underworld?.deliveries||[]) {
      const courier=order.courier;if(!courier)continue;
      active.add(courier.id);
      let group=this.underworldCouriers.get(courier.id);
      if(!group) {
        makeActor(this,'underworld-courier',0x514759,0xc58d69,0x28252e);
        const sprite=this.add.sprite(0,0,'underworld-courier','down-0').setOrigin(.5,.87).setScale(.75).setName('courier-figure');
        const parcel=this.add.rectangle(6,-9,7,6,0xad8960).setStrokeStyle(.7,0xe0c591).setName('courier-parcel');
        const label=worldText(this,8,-44,'Discreet courier',{fontSize:'7px',color:'#efdaea',backgroundColor:'#2b2838e8',padding:{x:3,y:2}}).setOrigin(.5).setName('courier-label');
        group=this.add.container(courier.x*TILE,courier.y*TILE,[sprite,parcel,label]).setName(courier.id);
        this.underworldCouriers.set(courier.id,group);
      }
      const blend=1-Math.exp(-delta/80),moving=dist({x:group.x/TILE,y:group.y/TILE},courier)>.02;
      group.setPosition(Phaser.Math.Linear(group.x,courier.x*TILE,blend),Phaser.Math.Linear(group.y,courier.y*TILE,blend));
      group.setVisible(this.zone===courier.zone&&!this.overview).setDepth(group.y+8);
      const facing=['up','down','left','right'].includes(courier.facing)?courier.facing:'down';
      (group.getAt(0) as Phaser.GameObjects.Sprite).setFrame(`${facing}-${moving?Math.floor(time/150)%4:0}`);
      group.getAt(1).setActive(order.status==='outbound');
      (group.getAt(1) as Phaser.GameObjects.Rectangle).setVisible(order.status==='outbound');
      (group.getAt(2) as Phaser.GameObjects.Text).setText(order.status==='leaving'?'Courier · leaving town':courier.name||'Discreet courier');
    }
    for(const [id,group]of this.underworldCouriers)if(!active.has(id)){group.destroy();this.underworldCouriers.delete(id);}
    const player=this.state?.players[this.api.getPlayerId()],attempt=player&&this.state?.underworld?.attempts[player.id];
    if(player&&attempt&&this.zone===player.zone&&!this.overview){
      const progress=Phaser.Math.Clamp((this.state!.minutes-attempt.startedAt)/(attempt.completeAt-attempt.startedAt),0,1);
      const x=player.x*TILE-16,y=player.y*TILE-35;
      this.effects.fillStyle(0x253137);this.effects.fillRect(x-1,y-1,34,5);
      this.effects.fillStyle(0xe3b46f);this.effects.fillRect(x,y,32*progress,3);
    }
  }
  drawAtmosphere(time: number, darkness: number) {
    const g = this.ambience, light = this.lighting, rain = this.weather;
    g.clear(); light.clear(); rain.clear();
    const camera = this.cameras.main, view = camera.worldView;
    const onScreen = (p: Point, margin = 80) => p.x > view.x - margin && p.x < view.right + margin && p.y > view.y - margin && p.y < view.bottom + margin;
    if (this.zone === 'town') {
      this.foliage.forEach((tree, i) => tree.setRotation(Math.sin(time / 1600 + i * 1.8) * .014));
      // Dust and falling leaves follow a single breeze across the neighbourhood.
      for (let i = 0; i < 55; i++) {
        const x = (hash(i + 800) * TOWN.width * TILE + time * .009) % (TOWN.width * TILE);
        const y = (hash(i + 900) * TOWN.height * TILE + time * .004 + Math.sin(time / 1100 + i) * 8) % (TOWN.height * TILE);
        if (!onScreen({ x, y })) continue;
        g.fillStyle(i % 3 ? 0xe2bd66 : 0xe5deaa, i % 3 ? .5 : .32); g.fillRect(Math.floor(x), Math.floor(y), i % 3 ? 3 : 1, 1);
      }
      // Small flocks cross the actual world, rather than being attached to the camera.
      if (darkness < .8) for (let i = 0; i < 7; i++) {
        const x = ((time * .022 + i * 211) % (TOWN.width * TILE + 80)) - 40;
        const y = 160 + hash(i + 70) * (TOWN.height * TILE - 300) + Math.sin(time / 2200 + i) * 20;
        if (!onScreen({ x, y })) continue;
        const wing = Math.sin(time / 100 + i) > 0 ? -3 : 1;
        g.lineStyle(1, 0x314655, .9); g.lineBetween(x - 4, y + wing, x, y); g.lineBetween(x, y, x + 4, y + wing);
      }
      const businesses = Object.values(this.state!.npcs).filter(a => a.zone !== 'town' && /prepar|serv|cook|work|coffee/i.test(a.activity));
      for (const b of TOWN.buildings.filter(b => /cafe|food/.test(b.kind) && businesses.some(a => a.zone === b.id))) {
        const source = { x: (b.x + b.w - 1.5) * TILE, y: (b.y + b.h - .4) * TILE };
        if (!onScreen(source)) continue;
        for (let i = 0; i < 4; i++) {
          const f = (time / 1700 + i / 4) % 1;
          g.fillStyle(0xffefce, (1 - f) * .55); g.fillCircle(source.x + Math.sin(f * 5 + i) * 3, source.y - f * 22, 1 + f * 3);
        }
      }
      // Monsoon rain follows the real town weather (same rain that soaks
      // residents, surges cab fares and opens potholes), not a fake clock.
      const hour = (this.state!.minutes % 1440) / 60;
      if ((this.state as any).townLife?.weather?.kind === 'rain' && hour > 5 && hour < 23 && !this.overview) {
        rain.fillStyle(0x204962, .08); rain.fillRect(0, 0, this.scale.width, this.scale.height);
        rain.lineStyle(1, 0xc0d5de, .45);
        for (let i = 0; i < 100; i++) {
          const x = (hash(i + 400) * this.scale.width + time * .06) % this.scale.width;
          const y = (hash(i + 500) * this.scale.height + time * .55) % this.scale.height;
          rain.lineBetween(x, y, x - 4, y + 12);
        }
      }
    } else {
      for (const station of this.stations) {
        const worker = Object.values(this.state!.npcs).concat(Object.values(this.state!.players)).find(a => a.zone === this.zone && dist({ x: a.x * TILE, y: a.y * TILE }, station) < 40 && /coding|preparing|serv|work|repair|task/.test(a.activity.toLowerCase()));
        if (!worker) continue;
        if (/desk|computer|laptop/.test(station.kind)) {
          g.fillStyle(0xb6e2b3, .8);
          for (let row = 0; row < 3; row++) g.fillRect(station.x + 10, station.y - 6 + row * 2, 3 + (Math.floor(time / 400) + row) % 6, 1);
        } else for (let i = 0; i < 3; i++) { const f = (time / 1500 + i / 3) % 1; g.fillStyle(0xffecd0, (1 - f) * .5); g.fillCircle(station.x + 10 + Math.sin(f * 6) * 2, station.y - 14 - f * 18, 1 + f * 2); }
      }
    }
    if (darkness > 0) for (const p of this.windowLights) {
      if (!onScreen(p)) continue;
      light.fillStyle(0xffc78d, darkness * .75); light.fillRect(p.x, p.y, 4, 10); light.fillRect(p.x + 6, p.y, 4, 10);
      light.fillStyle(0xffedc1, darkness * .85); light.fillRect(p.x, p.y + 9, 10, 1);
    }
    if (darkness > 0) for (const p of this.lamps) {
      if (!onScreen(p)) continue;
      const strength = darkness * (this.zone === 'town' ? 1 : .45);
      light.fillStyle(0xffefcd, strength * .95); light.fillRect(p.x - (p.street ? 4 : 2), p.y - 1, p.street ? 8 : 4, 2);
    }
    if (darkness > 0) for (const p of this.accentLights) {
      if (!onScreen(p)) continue;
      light.lineStyle(1, p.color, darkness * .72); light.lineBetween(p.x - p.width / 2, p.y, p.x + p.width / 2, p.y);
    }
    if (darkness > 0 && this.zone === 'town') for (const b of TOWN.buildings) {
      const p = { x: b.x * TILE, y: b.y * TILE };
      if (!onScreen(p, 280)) continue;
      light.lineStyle(1, 0xa8bcf0, darkness * .16);
      light.lineBetween(p.x - 2, p.y - 4, p.x + b.w * TILE + 2, p.y - 4);
      light.lineBetween(p.x - 2, p.y - 4, p.x - 2, p.y + b.h * TILE - 26);
    }
  }
  /**
   * Decide once per frame which activity boxes may show: brief pop-up on
   * change (Settings can force always/hidden), selected NPC always, hard
   * cap nearby so a crowd never becomes a wall of boxes.
   *
   * Same pass plans nameplates: the full dark name-tag only within
   * NAMEPLATE_FULL_TILES of the player, or for the hovered / selected /
   * speaking NPC (selected is also the in-conversation partner) and the
   * player themself. Everyone else on screen gets a minimal dot, and in a
   * crowd only the nearest NAMEPLATE_MAX_FULL tags stay full. Full tags
   * keep the row-stagger offsets so they stack instead of overlapping.
   */
  planActivityLabels(time: number, view: Phaser.Geom.Rectangle) {
    this.activityLabelAlpha.clear();
    const candidates: { id: string; selected: boolean; changedAt: number; distance: number; x: number; y: number; width: number }[] = [];
    const nameCandidates: { id: string; x: number; y: number; distance: number; exempt: boolean; hoverDistance: number }[] = [];
    const me = this.state!.players[this.api.getPlayerId()];
    const mePose = me ? this.localMovement.pose || me : undefined;
    const hoverPoint = !this.overview && this.hoverPointer && !this.isTyping()
      ? (() => { const w = this.cameras.main.getWorldPoint(this.hoverPointer.x, this.hoverPointer.y); return { x: w.x / TILE, y: w.y / TILE }; })()
      : undefined;
    for (const actor of this.renderState?.byZone.get(this.zone) || []) {
      const isSelf = actor.id === this.api.getPlayerId();
      const pose = isSelf ? this.localMovement.pose || actor : this.remoteMovement.position(actor, performance.now());
      if (!inRenderView({ x: pose.x * TILE, y: pose.y * TILE }, view)) continue;
      const occupantKind = vehicleKindForActor(actor, this.state!.vehicles);
      if (occupantVisible(actor, occupantKind)) {
        const speaking = !!actor.speech?.text && actor.speech.until > this.state!.minutes && !/seeti/i.test(actor.speech.text);
        nameCandidates.push({
          id: actor.id, x: pose.x * TILE, y: pose.y * TILE + 3,
          distance: me && mePose && me.zone === actor.zone ? Math.hypot(mePose.x - pose.x, mePose.y - pose.y) : Infinity,
          exempt: isSelf || actor.id === this.selected || speaking,
          hoverDistance: hoverPoint && !isSelf ? Math.hypot(hoverPoint.x - pose.x, hoverPoint.y - pose.y) : Infinity,
        });
      }
      if (isSelf || occupantKind !== undefined || actor.vehicle || actor.ridingVehicleId) continue;
      const selected = actor.id === this.selected;
      const near = !me || me.zone !== actor.zone || Math.hypot(me.x - actor.x, me.y - actor.y) <= 16;
      const diningOrder = actor.zone === RESTAURANT_ID ? this.renderState?.dining.get(actor.id) : undefined;
      if (this.overview || actor.vehicle || !(near || selected)
        || hideDiningCustomerBubble(actor, { selected, hasDiningOrder: !!diningOrder })) continue;
      const display = npcStatusBox(actor, this.state!.minutes, id => resolveBuilding(id || '')?.name);
      const labelState = this.activityLabels.observe(actor.id, display, time, this.activityLabelMode, selected);
      if (!labelState.visible) continue;
      this.activityLabelAlpha.set(actor.id, labelState.alpha);
      candidates.push({ id: actor.id, selected, changedAt: labelState.changedAt, distance: me ? Math.hypot(me.x - actor.x, me.y - actor.y) : 0, x: pose.x * TILE, y: pose.y * TILE - 30, width: Math.min(190, 40 + display.length * 3.4) });
    }
    this.activityLabelVisible = pickVisibleActivityLabels(candidates);
    // Hovered NPC (same 1.7-tile pick radius as clickWorld) keeps its tag.
    const hovered = nameCandidates.filter(c => c.hoverDistance < 1.7)
      .sort((a, b) => a.hoverDistance - b.hoverDistance)[0];
    if (hovered) hovered.exempt = true;
    const wasFull = this.fullNameLabels;
    const eligible = nameCandidates.filter(c => c.exempt
      || c.distance <= (wasFull.has(c.id) ? NAMEPLATE_KEEP_TILES : NAMEPLATE_FULL_TILES));
    const exemptCount = eligible.filter(c => c.exempt).length;
    const full = new Set(eligible.filter(c => c.exempt).map(c => c.id));
    // Nearest non-exempt tags fill the remaining slots; incumbents get a
    // small distance bonus so equal-distance crowds do not swap every frame.
    eligible.filter(c => !c.exempt)
      .sort((a, b) => (a.distance - (wasFull.has(a.id) ? .75 : 0)) - (b.distance - (wasFull.has(b.id) ? .75 : 0)) || a.id.localeCompare(b.id))
      .slice(0, Math.max(0, NAMEPLATE_MAX_FULL - exemptCount))
      .forEach(c => full.add(c.id));
    this.nameLabelOffsets = staggerNameLabels(eligible.filter(c => full.has(c.id)));
    // A tag pushed to the third stagger row is buried in a crowd: demote
    // it to a dot (exempt tags are never demoted).
    for (const c of eligible) {
      if (!c.exempt && full.has(c.id) && (this.nameLabelOffsets.get(c.id) || 0) >= 22) {
        full.delete(c.id); this.nameLabelOffsets.delete(c.id);
      }
    }
    this.fullNameLabels = full;
  }

  /** Temporary wedding mandap/arch + falling flower petals at the venue. */
  drawWedding(time:number){
    const w=(this.state?.weddings||[]).find(v=>v.phase!=='finished'&&v.venueId===this.zone);
    if(!w)return;
    const venue=resolveBuilding(w.venueId);if(!venue)return;
    const cx=venue.interior.spawn.x*TILE, cy=(venue.interior.spawn.y-2)*TILE, g=this.effects;
    // Mandap pillars + canopy + marigold garlands.
    g.fillStyle(0x7c2d3e);g.fillRect(cx-52,cy-58,5,58);g.fillRect(cx+47,cy-58,5,58);
    g.fillStyle(0xb91c3f);g.fillTriangle(cx-62,cy-56,cx+62,cy-56,cx,cy-86);
    g.fillStyle(0xf0b547);g.fillTriangle(cx-48,cy-56,cx+48,cy-56,cx,cy-78);
    g.lineStyle(2,0xf59e0b,.95);
    for(let i=0;i<9;i++){const x=cx-48+i*12;g.lineBetween(x,cy-56,x,cy-44-Math.sin(i)*4);g.fillStyle(i%2?0xf97316:0xfacc15);g.fillCircle(x,cy-42-Math.sin(i)*4,2.4);}
    g.fillStyle(0xfff7ed,.9);g.fillEllipse(cx,cy+4,86,14);
    // Falling petals (deterministic, no allocation-heavy particle system).
    for(let i=0;i<42;i++){
      const seed=hash(i*17+Math.floor(time/2600));
      const fall=((time/1400)+(i%13)/13)%1;
      const x=cx-58+seed*116+Math.sin(time/420+i)*5, y=cy-72+fall*82;
      g.fillStyle([0xf9a8c9,0xfda4af,0xfde68a,0xffffff][i%4],.92);
      g.fillEllipse(x,y,4,2.4);
    }
  }
  /** Dynamic Indian festival layer: gulal zones, Diwali diyas + fireworks,
      Makar Sankranti kites, Anant Chaudas illuminated jhanki procession. */
  drawFestival(time: number) {
    const layer = ((this as any).festivalLayer ??= this.add.graphics().setDepth(6));
    layer.clear();
    const fest = (this.state as any)?.townLife?.festival;
    if (!fest?.active || this.zone !== 'town') { layer.setVisible(false); return; }
    layer.setVisible(true);
    const minute = ((this.state!.minutes % 1440) + 1440) % 1440;
    if (fest.kind === 'rangpanchami') {
      for (const z of GULAL_ZONES) {
        layer.fillStyle(z.color, .28); layer.fillCircle(z.x * TILE, z.y * TILE, z.r * TILE * .8);
        layer.fillStyle(z.color, .5);
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4 + time / 900, r = (i % 5 + 1) * TILE * .9;
          layer.fillCircle(z.x * TILE + Math.cos(a) * r, z.y * TILE + Math.sin(a) * r * .6 - 6, 2.2);
        }
      }
    } else if (fest.kind === 'diwali') {
      const flicker = .75 + Math.sin(time / 130) * .25;
      for (const d of FESTIVAL_DIYA_POINTS) {
        layer.fillStyle(0xffb347, .35 * flicker); layer.fillCircle(d.x * TILE, d.y * TILE, 7);
        layer.fillStyle(0x8a4b1f, 1); layer.fillEllipse(d.x * TILE, d.y * TILE + 1, 6, 3);
        layer.fillStyle(0xffd76a, flicker); layer.fillCircle(d.x * TILE, d.y * TILE - 2, 2);
      }
      // Periodic firework bursts over Rajwada/Sarafa.
      const burst = Math.floor(time / 2400), phase = (time % 2400) / 2400;
      if (phase < .7) {
        const cx = (burst % 2 ? 119 : 87) * TILE, cy = (burst % 2 ? 74 : 60) * TILE;
        const colors = [0xffd76a, 0xe91e63, 0x4fc3f7, 0xaed581];
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * Math.PI * 2, r = phase * 46;
          layer.fillStyle(colors[i % colors.length], 1 - phase);
          layer.fillCircle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2);
        }
      }
    } else if (fest.kind === 'garba') {
      // Navratri garba: rotating dandiya circles at Rajwada + Sarafa.
      for (const c of [{ x: 87, y: 74 }, { x: 119, y: 74 }]) {
        const cx = c.x * TILE, cy = c.y * TILE;
        layer.lineStyle(2, 0xf59e0b, .55); layer.strokeCircle(cx, cy, 34);
        layer.lineStyle(1, 0xe91e63, .45); layer.strokeCircle(cx, cy, 22);
        for (let i = 0; i < 16; i++) {
          const a = i / 16 * Math.PI * 2 + time / 1400, r = i % 2 ? 34 : 22;
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * .62;
          layer.fillStyle([0xe91e63, 0xff9800, 0x9c27b0, 0x00bcd4][i % 4], .95);
          layer.fillCircle(x, y, 3);
          layer.lineStyle(1.5, 0xfff3c4, .9);
          layer.lineBetween(x, y - 3, x + Math.cos(a + 1.2) * 7, y - 8);
        }
        layer.fillStyle(0xffd76a, .9); layer.fillCircle(cx, cy - 4, 3.5);
      }
    } else if (fest.kind === 'makar_sankranti') {
      for (const [i, k] of FESTIVAL_KITE_POINTS.entries()) {
        const sway = Math.sin(time / 700 + i * 1.7) * 10, bob = Math.cos(time / 900 + i) * 5;
        const x = k.x * TILE + sway, y = k.y * TILE + bob;
        layer.fillStyle(0x000000, .18); layer.fillEllipse(x + 14, y + 90, 12, 4);
        layer.lineStyle(1, 0xffffff, .5); layer.lineBetween(x, y + 8, x - sway * 2, y + 90);
        layer.fillStyle(k.color, 1);
        layer.fillTriangle(x, y - 9, x - 8, y, x + 8, y);
        layer.fillTriangle(x - 8, y, x + 8, y, x, y + 11);
      }
    } else if (fest.kind === 'anant_chaudas' && fest.procession) {
      const x = fest.procession.x * TILE, y = fest.procession.y * TILE;
      const glow = .8 + Math.sin(time / 200) * .2;
      layer.fillStyle(0xffd76a, .3 * glow); layer.fillCircle(x, y - 14, 34);
      layer.fillStyle(0x7c2d12, 1); layer.fillRect(x - 18, y - 6, 36, 10);
      layer.fillStyle(0xf97316, 1); layer.fillTriangle(x - 16, y - 6, x + 16, y - 6, x, y - 30);
      layer.fillStyle(0xfff3c4, 1); layer.fillCircle(x, y - 16, 6);
      layer.fillStyle(0xf97316, 1); layer.fillCircle(x - 5, y - 22, 4); layer.fillCircle(x + 5, y - 22, 4);
      for (let i = 0; i < 10; i++) {
        layer.fillStyle(i % 2 ? 0xffd76a : 0xe91e63, glow);
        layer.fillCircle(x - 20 + i * 4.4, y - 8 + Math.sin(time / 300 + i) * 2, 1.8);
      }
      // Crowd dots trailing the jhanki.
      for (let i = 0; i < 12; i++) {
        const cx = x + ((i % 4) - 1.5) * 12, cy = y + 14 + Math.floor(i / 4) * 9;
        layer.fillStyle(0x334155, .9); layer.fillCircle(cx, cy, 3.4);
        layer.fillStyle(0xe8b48c, 1); layer.fillCircle(cx, cy - 4, 2.4);
      }
    }
  }
  drawActor(actor: Actor, time: number, delta: number, renderPose?: Point) {
    let sprite = this.actors.get(actor.id);
    const key = `person-${actor.id}-${actor.color}`;
    makeActor(this, key, actor.color, actor.skin, actor.hair);
    if (!sprite) {
      makeActor(this, key, actor.color, actor.skin, actor.hair);
      sprite = this.add.sprite(actor.x * TILE, actor.y * TILE, key, 'down-0').setScale(.9).setOrigin(.5, 1);
      this.actors.set(actor.id, sprite);
      this.labels.set(actor.id, worldText(this, sprite.x, sprite.y + NAMEPLATE_STYLE.offsetY, '', { fontSize: NAMEPLATE_STYLE.fontSize, color: '#fff6dd', stroke: '#17251f', strokeThickness: NAMEPLATE_STYLE.strokeThickness, backgroundColor: NAMEPLATE_STYLE.backgroundColor, padding: { ...NAMEPLATE_STYLE.padding } }).setOrigin(.5, 0));
      this.thoughts.set(actor.id, worldText(this, sprite.x, sprite.y - 32, '', { fontSize: '6px', color: '#fff6dd', backgroundColor: '#17251fd9', padding: { x: 4, y: 3 }, wordWrap: { width: 86, useAdvancedWrap: true }, align: 'center', lineSpacing: 1 }).setOrigin(.5, 1));
      this.speeches.set(actor.id, worldText(this, sprite.x, sprite.y - 36, '', { fontSize: '8px', color: '#39453c', backgroundColor: '#fff0d8', padding: { x: 5, y: 4 }, wordWrap: { width: 116 }, align: 'center' }).setOrigin(.5, 1).setVisible(false));
    }
    const isLocal = actor.id === this.api.getPlayerId();
    const interpolated = renderPose || (isLocal ? this.localMovement.pose || actor : this.remoteMovement.position(actor, performance.now()));
    // A seated actor renders exactly on their cushion — never interpolated
    // around it, so diners cannot flicker between sitting and standing.
    const homeSeat = actor.homeActivity?.seated && actor.homeActivity.seat
      && (actor.homeActivity.until || 0) > (this.state?.minutes ?? 0) ? actor.homeActivity : undefined;
    const pose = actor.seatedAt?.zone === actor.zone && !(isLocal && this.localMovement.isMoving)
      ? { x: actor.seatedAt.x, y: actor.seatedAt.y, facing: actor.seatedAt.facing }
      : homeSeat?.seat && !(isLocal && this.localMovement.isMoving)
        ? { x: homeSeat.seat.x, y: homeSeat.seat.y, facing: homeSeat.facing || actor.facing }
        : interpolated;
    const tx = pose.x * TILE, ty = pose.y * TILE;
    if (Math.hypot(sprite.x - tx, sprite.y - ty) > .02) this.lastMoved.set(actor.id, time);
    const moving = time - (this.lastMoved.get(actor.id) ?? -1000) < (isLocal ? 65 : 160) && this.state!.speed > 0;
    sprite.setPosition(tx, ty);
    sprite.setOrigin(.5, 1);
    const occupantKind = vehicleKindForActor(actor, this.state!.vehicles);
    if (!occupantVisible(actor, occupantKind)) {
      // Enclosed car/SUV/taxi/auto/bus/ambulance occupants sit inside the
      // vehicle: no sprite/shadow, nameplate, activity box or speech —
      // never standing on its roof. Bike/scooter riders stay visible.
      sprite.setVisible(false);
      this.labels.get(actor.id)?.setVisible(false);
      this.thoughts.get(actor.id)?.setVisible(false);
      this.speeches.get(actor.id)?.setVisible(false);
      return;
    }
    let frame = moving ? Math.floor(time / (actor.vehicle ? 80 : 140)) % 4 : 0;
    // Match the actor's condition, not patients mentioned in a work task.
    if (actor.needs.health <= 10 || /^(?:injured|incapacitated|being carried on a stretcher)\b/i.test(actor.activity)) frame = 7;
    const affectionate = /sharing a kiss|sharing a close embrace|celebrating their wedding/.test(actor.activity.toLowerCase());
    if (affectionate) frame = 4 + Math.floor(time / 260) % 2;
    const direction = isLocal ? this.localMovement.pose?.facing || actor.facing : actor.facing;
    const facing = ['down','left','right','up'].includes(direction) ? direction : 'down';
    const emote = actor.activity.startsWith('emote:') ? actor.activity.slice(6) : '';
    const diningOrder = actor.zone === RESTAURANT_ID ? this.renderState?.dining.get(actor.id) : undefined;
    const ridingTwoWheeler = isOpenVehicleKind(occupantKind);
    const seatedNow = ridingTwoWheeler || (!!actor.homeActivity?.televisionId && (actor.homeActivity.until||0)>this.state!.minutes || !!diningOrder || !!actor.leisure?.seatId && actor.zone===actor.leisure.venueId && !/^Dancing at/.test(actor.activity) || /coding|reviewing project|consulting|accounts|freelanc|emote:sit|sitting on |watching tv on sofa|relaxing on sofa|using pc at desk|reading a book|having chai at dining table|studying/.test(actor.activity.toLowerCase())) && !moving
      || isSeatedActor(actor, moving);
    // Hysteresis: once seated, stay seated until the actor actually leaves
    // the cushion (>0.6 tile) — interpolation tremble must not flicker
    // sitting/standing/lift/depth every frame.
    const latch = this.seatedLatch.get(actor.id);
    if (seatedNow) this.seatedLatch.set(actor.id, { x: pose.x, y: pose.y, zone: actor.zone });
    else if (latch && (latch.zone !== actor.zone || Math.hypot(pose.x - latch.x, pose.y - latch.y) > .6 || actor.vehicle))
      this.seatedLatch.delete(actor.id);
    const seated = seatedNow || this.seatedLatch.has(actor.id);
    // Drawn on top of the cushion: depth above the seat prop (props paint
    // at their bottom edge, which used to cover the actor's legs) and a
    // small lift so the hips rest on the seat, for every seat type.
    const seat = seated && !ridingTwoWheeler
      ? seatRender(actor, pose, this.state!.furniture[actor.zone] || [], TILE) : undefined;
    if (seat) { sprite.setPosition(tx, ty - seat.liftPx); sprite.setOrigin(.5, .92); }
    if (frame < 4 || seated) {
      const seatFacing = seat?.facing || facing;
      const frontSeat = seatFacing === 'up' || seatFacing === 'down';
      const texture = makeLimeActor(this, actor, seated ? frontSeat ? 'sit-front' : 'sit' : 'run');
      const base = seated ? (frontSeat ? seatFacing === 'up' ? 6 : 0 : seatFacing === 'left' ? 6 : 0) : { right: 0, up: 6, left: 12, down: 18 }[facing as 'right' | 'up' | 'left' | 'down'];
      sprite.setTexture(texture, base + (moving ? 1 + Math.floor(time / 140) % 4 : seated ? 0 : Math.floor(time / 900 + actor.id.length) % 2 ? 5 : 0)); sprite.setScale(.9); // kid 16x24 / teen 16x28 / adult 16x32 built into the frame
    } else { sprite.setTexture(key, `${facing}-${frame}`); sprite.setScale(actor.ageGroup==='kid'?.52:actor.ageGroup==='teen'?.65:.75); }
    // Keep the rider visible while the scooter or motorcycle moves.
    sprite.setDepth(seat ? seat.depth : sprite.y + (ridingTwoWheeler ? 14 : 5)); sprite.setVisible(true);
    const gulal = actor.festival?.tint && actor.festival.until > this.state!.minutes;
    if (gulal) sprite.setTint(actor.festival!.tint!); else sprite.clearTint();
    const dancing=emote==='dance'||/^Dancing at/.test(actor.activity);
    sprite.setAngle(ridingTwoWheeler ? 0 : dancing ? Math.sin(time / 130) * 9 : alcoholLevel(actor,this.state!.minutes)>=45&&!seated ? Math.sin(time/300+actor.id.length)*4 : emote === 'wave' ? Math.sin(time / 190) * 4 : 0);
    const treatmentBed = this.renderState?.treatmentBeds.get(actor.id);
    const bed = (isLocal && this.localMovement.isMoving) ? undefined : this.renderState?.beds.get(actor.id);
    if (treatmentBed) drawSleepingActor(this, sprite, actor, treatmentBed);
    else if (bed) drawSleepingActor(this, sprite, actor, bed);
    let action = this.activityTimes.get(actor.id);
    if (!action || action.activity !== actor.activity) { action = { activity: actor.activity, since: time }; this.activityTimes.set(actor.id, action); }
    const fx = this.effects;
    if (emote === 'wave' || emote === 'cheer') {
      fx.lineStyle(2, actor.skin); fx.lineBetween(sprite.x + 6, sprite.y - 13, sprite.x + 10 + Math.sin(time / 150) * 2, sprite.y - 25);
      if (emote === 'cheer') fx.lineBetween(sprite.x - 6, sprite.y - 13, sprite.x - 10, sprite.y - 25);
    }
    if (dancing) { fx.fillStyle(0xf0c169); fx.fillRect(sprite.x + 13, sprite.y - 22 + Math.sin(time / 250) * 3, 2, 2); fx.fillRect(sprite.x - 13, sprite.y - 29 + Math.sin(time / 200) * 3, 2, 2); }
    if (nightlifeVenue(actor.zone) && !moving && (/^Drinking /.test(actor.activity) || (actor.leisure?.drinks || 0)>0)) {
      fx.fillStyle(0xe4c99d);fx.fillRect(sprite.x+7,sprite.y-13,4,5);fx.fillStyle(0xa66e57);fx.fillRect(sprite.x+8,sprite.y-12,2,2);
    }
    if (actor.id === this.api.getPlayerId() && !ridingTwoWheeler) { fx.lineStyle(.75, 0xffdf8f, .75); fx.strokeEllipse(sprite.x, sprite.y + 1, 15, 6); }
    if (affectionate) {
      const y = sprite.y - 33 - Math.sin(time / 350) * 3;
      fx.fillStyle(0xe5a19a); fx.fillCircle(sprite.x - 2, y, 2); fx.fillCircle(sprite.x + 2, y, 2); fx.fillTriangle(sprite.x - 4, y + 1, sprite.x + 4, y + 1, sprite.x, y + 6);
    }
    if (/firing/.test(actor.activity.toLowerCase()) && time - action.since < 250) {
      const facingVector = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[facing as 'left' | 'right' | 'up' | 'down'];
      const x = sprite.x + facingVector[0] * 13, y = sprite.y - 9 + facingVector[1] * 10;
      fx.lineStyle(1, 0xffdd91, .8); fx.lineBetween(x, y, x + facingVector[0] * 50, y + facingVector[1] * 50); fx.fillStyle(0xffe8b3); fx.fillCircle(x, y, 4);
    }
    if (/paana-hammer thak-thuk/.test(actor.activity)) {
      // Mechanic bahar khada paana (spanner) ghuma raha hai aur hammer se
      // thak-thuk kar raha hai — baanh + tool + chingari har frame hilte hain.
      const swing = Math.sin(time / 130);
      const handX = sprite.x + 7, handY = sprite.y - 11 + swing * 3;
      fx.lineStyle(2, actor.skin); fx.lineBetween(sprite.x + 3, sprite.y - 13, handX, handY);
      fx.lineStyle(2, 0xb8c4c9); fx.lineBetween(handX, handY, handX + 7, handY - 4 + swing * 5);
      fx.fillStyle(0x8a5a33); fx.fillRect(handX + 6, handY - 7 + swing * 5, 5, 3);
      if (swing > .82) { fx.fillStyle(0xffd76a); fx.fillCircle(handX + 13, handY - 2, 1.6); fx.fillCircle(handX + 15, handY + 1, 1.1); }
      sprite.setAngle(swing * 2.5);
    }
    if (/hose|fighting fire/.test(actor.activity.toLowerCase())) {
      const fire = this.state?.incidents.find(i => i.kind === 'fire' && i.zone === actor.zone && i.status !== 'extinguished');
      if (fire) { fx.lineStyle(2, 0x9cd5db, .65); fx.lineBetween(sprite.x, sprite.y - 8, fire.x * TILE + Math.sin(time / 100) * 5, fire.y * TILE - 7); }
    }
    if (actor.needs.health < 90) { fx.fillStyle(0x304c43); fx.fillRect(sprite.x - 8, sprite.y - 29, 16, 2); fx.fillStyle(0xd47f6d); fx.fillRect(sprite.x - 8, sprite.y - 29, 16 * actor.needs.health / 100, 2); }
    const isSelf = actor.id === this.api.getPlayerId();
    const wanted=wantedLevel(actor.wanted);
    // Name sits compactly at the feet; the activity box floats above the
    // head. Farther than ~10 tiles (or crowded out) it shrinks to a dot;
    // planActivityLabels decides which, hovered/selected/speaking exempt.
    const fullTag = isSelf || this.fullNameLabels.has(actor.id);
    const label = this.labels.get(actor.id)!;
    const labelText = formatNameplate(actor.name, { self: isSelf, gang: !!actor.gang, wanted, full: fullTag });
    if (label.text !== labelText) label.setText(labelText);
    if (this.nameplateFull.get(actor.id) !== fullTag) {
      this.nameplateFull.set(actor.id, fullTag);
      const font = { fontFamily: 'Consolas, "Courier New", monospace', fontStyle: 'bold' };
      label.setStyle(fullTag
        ? { ...font, fontSize: NAMEPLATE_STYLE.fontSize, stroke: '#17251f', strokeThickness: NAMEPLATE_STYLE.strokeThickness, backgroundColor: NAMEPLATE_STYLE.backgroundColor, padding: { ...NAMEPLATE_STYLE.padding } }
        : { ...font, fontSize: '8px', stroke: '#17251f', strokeThickness: 1, backgroundColor: 'rgba(0,0,0,0)', padding: { x: 0, y: 0 } });
    }
    label.setAlpha(fullTag ? nameplateAlpha(isSelf, actor.id === this.selected) : .6);
    label.setPosition(sprite.x, (bed ? bed.y * TILE + 8 : sprite.y + NAMEPLATE_STYLE.offsetY + (fullTag ? this.nameLabelOffsets.get(actor.id) || 0 : 0)));
    label.setDepth(8500 + sprite.y / 10000);
    label.setVisible(!this.overview);
    const color = isSelf ? '#ffdf9e' : !fullTag && wanted ? '#ff9d8a' : !fullTag && actor.gang ? '#e0a3a3' : '#fff6dd';
    if (label.style.color !== color) label.setColor(color);
    const thought = this.thoughts.get(actor.id)!;
    const display = npcStatusBox(actor, this.state!.minutes, id => resolveBuilding(id || '')?.name);
    // Dining customers: no activity box (room full of boxes otherwise);
    // servers/staff keep theirs, selecting a customer reveals just theirs.
    const showThought = this.activityLabelVisible.has(actor.id);
    const camera = this.cameras.main;
    const bubbleBottom = (bed ? bed.y * TILE - 15 : sprite.y - (seat ? 36 : 30));
    thought.setVisible(showThought); thought.setAlpha(showThought ? this.activityLabelAlpha.get(actor.id) ?? 1 : 0); if (thought.text !== display) thought.setText(display); thought.setPosition(Phaser.Math.Clamp(sprite.x, camera.worldView.left + thought.displayWidth / 2 + 4, camera.worldView.right - thought.displayWidth / 2 - 4), bubbleBottom).setDepth(8501 + sprite.y / 10000);
    const speech = this.speeches.get(actor.id)!;
    const speechText = /seeti/i.test(actor.speech?.text || '') ? '' : actor.speech?.text || '';
    speech.setVisible(!this.overview && !ridingTwoWheeler && !!speechText && !!actor.speech && actor.speech.until > this.state!.minutes);
    if (speech.text !== speechText) speech.setText(speechText);
    speech.setPosition(sprite.x, showThought ? bubbleBottom - thought.displayHeight - 3 : bubbleBottom).setDepth(8600 + sprite.y / 10000);
  }
}
