import Phaser from 'phaser';
import { building as resolveBuilding, STREET_PROPS, TOWN } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import type { Actor, Building, ClientApi, Point, Prop, WorldSnapshot, WorldState } from '../shared/types';
import { makeActor, makeLimeActor, makeObjects } from './sprites';
import { NPC_SPRITE_SOURCES, npcStyle } from './npc-art';
import { LocalMovement, RemoteMovement } from './movement';
import { StaticLayers } from './static-layers';
import { drawPropArt } from './prop-art';
import { drawInteriorArt } from './interior-art';
import { worldText } from './world-text';
import { drawBathroomArt, isBathroomArchitecture, type BathroomView } from './bathroom-art';
import { drawRoadArt } from './road-art';
import { RenderState, inRenderView } from './render-state';
import { propDistance } from '../shared/work';
import { isTailorDisplay } from '../shared/clothing';
import { drawSleepingActor } from './sleep-art';
import { entranceConnection } from '../shared/streets';
import { createMapControls, layoutMapLabels } from './map-labels';
import { gameAudio } from './audio';
import { RESTAURANT_ID } from '../shared/restaurant';
import { drawDiningService } from './restaurant-art';
import { FOOD_ART_PATHS, foodTextureKey } from './food-art';
import { gangWaypoint, navigationView, resolveWaypoint, townPoint, underworldWaypoint, type Waypoint } from './navigation';
import { HudMinimap } from './minimap';
import { isWorkstation } from '../shared/workplace';
import { vehicleTexture } from './vehicle-art';
import { FENCE_POINT, SECRET_ENTRANCE, canReachLoot, nightLockState } from '../shared/underworld';
import { daylightAt } from './daylight';
import { NightLighting, type TownLamp, type AccentLight } from './night-lighting';
import { alcoholLevel, nightlifeVenue, venueHours } from '../shared/nightlife';
import { activeTaxiRide } from '../shared/taxis';
import { wantedLevel } from './police-ui';
import { petAction, petInteractionProblem } from './pet-ui';
import { canDriveVehicle } from '../shared/vehicle-economy';
import { medicalJourney, medicalJourneyStatus } from './emergency-ui';

const TILE = 16;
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
  animals = new Map<string, Phaser.GameObjects.Sprite>();
  fires = new Map<string, Phaser.GameObjects.Sprite>();
  underworldCouriers = new Map<string, Phaser.GameObjects.Container>();
  doorLocks = new Map<string, Phaser.GameObjects.Container>();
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
  mapControls?: HTMLElement;
  mapDrag?: { id: number; x: number; y: number; scrollX: number; scrollY: number; moved: boolean };
  ambientTime = 0;
  lastViewport = '';
  effects!: Phaser.GameObjects.Graphics;
  activityTimes = new Map<string, { activity: string; since: number }>();
  ground!: Phaser.GameObjects.Graphics;
  detail!: Phaser.GameObjects.Graphics;
  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  touchVector = { dx: 0, dy: 0 };
  previousInput = '';
  inputAt = 0;
  furnitureKind?: string;
  furniturePlacement?: { kind: string; propId?: string; rotation?: number; action?: 'move' | 'buy' };
  ghost?: Phaser.GameObjects.Rectangle;
  marker?: Phaser.GameObjects.Container;
  waypoint?: Waypoint;
  minimap?: HudMinimap;
  minimapAt = -Infinity;
  lastContext = '';
  furnitureVersion = '';
  selected?: string;
  disposers: (() => void)[] = [];
  localMovement = new LocalMovement();
  remoteMovement = new RemoteMovement();
  lastMoved = new Map<string, number>();
  staticLayers!: StaticLayers;
  bathroomView?: BathroomView;
  constructor(api: ClientApi) { super({ key: 'town' }); this.api = api; }
  preload() {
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
    this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,F,V,SHIFT,ESC,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>;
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
    this.input.keyboard!.on('keydown-ESC', () => { if (this.isTyping()) return; if (this.overview) this.toggleTownView(false); this.furnitureKind = undefined; this.furniturePlacement = undefined; this.ghost?.destroy(); this.ghost = undefined; window.dispatchEvent(new Event('furniture-placed')); });
    this.input.keyboard!.on('keydown-SPACE', (e: KeyboardEvent) => { if (!this.keyboardCaptured()) { e.preventDefault(); this.api.send({ type: 'work' }); } });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.overview) {
        if (this.inMapViewport(pointer)) this.mapDrag = { id: pointer.id, x: pointer.x, y: pointer.y, scrollX: this.cameras.main.scrollX, scrollY: this.cameras.main.scrollY, moved: false };
      }
      else this.clickWorld(pointer);
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const drag = this.mapDrag; if (!this.overview || !drag || drag.id !== pointer.id || !pointer.isDown) return;
      const dx = pointer.x - drag.x, dy = pointer.y - drag.y;
      if (Math.hypot(dx, dy) > 6) drag.moved = true;
      if (drag.moved) { this.cameras.main.scrollX = drag.scrollX - dx / this.cameras.main.zoom; this.cameras.main.scrollY = drag.scrollY - dy / this.cameras.main.zoom; }
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const drag = this.mapDrag; this.mapDrag = undefined;
      if (this.overview && drag?.id === pointer.id && !drag.moved) this.clickWorld(pointer);
    });
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => { if (this.overview) this.zoomOverview(dy > 0 ? 1 / 1.15 : 1.15, pointer); });
    this.mapControls = createMapControls(factor => this.zoomOverview(factor), () => { this.overviewZoom = undefined; this.frameCamera(); }, () => {
      this.overviewZoom = this.fittedMapZoom();
      this.frameCamera();
    });
    this.minimap = new HudMinimap(waypoint => window.dispatchEvent(new CustomEvent('waypoint', { detail: waypoint })));
    this.listen('game-move', (e: Event) => { this.touchVector = (e as CustomEvent).detail; });
    this.listen('game-action', () => this.act());
    this.listen('game-vehicle', () => this.vehicleAction());
    this.listen('selected-resident', (e: Event) => { this.selected = String((e as CustomEvent).detail || ''); });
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
    this.listen('blur', () => { this.touchVector = { dx: 0, dy: 0 }; if (!this.movementLocked()) this.api.send({ type: 'move', dx: 0, dy: 0 }); this.previousInput = ''; });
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
      const zone = this.overview ? 'town' : player?.zone;
      if (zone && zone !== this.zone) this.setZone(zone);
      if (player && !this.overview && this.zone !== 'town') { const version = JSON.stringify(this.state.furniture[this.zone]); if (version !== this.furnitureVersion) { this.furnitureVersion = version; this.setZone(this.zone); } }
    };
    this.api.onSnapshot(receiveSnapshot);
    this.disposers.push(() => (this.api as ClientApi & {offSnapshot?(listener:(snapshot:WorldSnapshot)=>void):void}).offSnapshot?.(receiveSnapshot));
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      this.disposers.splice(0).forEach(dispose => dispose());
      this.staticLayers.destroy(); this.mapControls?.remove(); this.minimap?.destroy();
      this.state = undefined;
    };
    this.events.once('shutdown', cleanup);
    this.events.once('destroy', cleanup);
  }
  listen(name: string, callback: EventListener) { window.addEventListener(name, callback); this.disposers.push(() => window.removeEventListener(name, callback)); }
  isTyping() { const target = document.activeElement; return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLElement && target.isContentEditable; }
  keyboardCaptured() {
    const target=document.activeElement;
    return this.isTyping() || target instanceof HTMLElement && !target.closest('[hidden]')
      && !!target.closest('button,a[href],summary,[role="button"],[role="slider"],[role="tab"]');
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
    if (player && (ride?.stage === 'waiting_pickup' || ride?.stage === 'to_pickup') && taxi && player.zone === 'town' && dist(player,taxi) <= 8) this.api.send({type:'taxiBoard'});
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
    this.overview = value;
    this.mapDrag = undefined;
    this.mapControls!.hidden = !value;
    this.touchVector = { dx: 0, dy: 0 };
    if (!this.movementLocked()) this.api.send({ type: 'move', dx: 0, dy: 0 });
    this.setZone(value ? 'town' : this.state.players[this.api.getPlayerId()].zone);
    window.dispatchEvent(new CustomEvent('town-view-changed', { detail: { active: value, overview: value } }));
  }
  fittedMapZoom() {
    const reservedHeight = window.innerWidth < 700 ? 196 : 170;
    return Math.max(.1, Math.min((this.scale.width - 40) / (TOWN.width * TILE), (this.scale.height - reservedHeight) / (TOWN.height * TILE)));
  }
  frameCamera() {
    const camera = this.cameras.main;
    if (this.overview) {
      camera.removeBounds();
      const top = window.innerWidth < 700 ? 104 : 86, bottom = window.innerWidth < 700 ? 78 : 70;
      camera.setViewport(0, top, this.scale.width, Math.max(100, this.scale.height - top - bottom));
      const fit = this.fittedMapZoom();
      // Use the available width for the existing town instead of shrinking it
      // into a narrow height-fitted island. Dragging explores north and south.
      const widerView = Math.min(1, (this.scale.width - 80) / (TOWN.width * TILE));
      camera.setZoom(this.overviewZoom || Math.max(fit, widerView, window.innerWidth < 700 ? .65 : .1));
      camera.centerOn(TOWN.width * TILE / 2, TOWN.height * TILE / 2);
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
    layoutMapLabels(this.overviewLabels, this.cameras.main.zoom, window.innerWidth < 700);
    this.marker?.setScale(1 / this.cameras.main.zoom);
    this.underworldMapMarker?.setScale(1 / this.cameras.main.zoom);
  }
  zoomOverview(factor: number, pointer?: Phaser.Input.Pointer) {
    if (!this.overview) return;
    const camera = this.cameras.main, anchor = pointer ? camera.getWorldPoint(pointer.x, pointer.y) : camera.midPoint.clone();
    const fit = this.fittedMapZoom();
    this.overviewZoom = Phaser.Math.Clamp(camera.zoom * factor, Math.max(fit, window.innerWidth < 700 ? .55 : .1), 2);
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
    this.doorLocks.clear(); this.underworldMapMarker = undefined;
    if (zone === 'town') { this.drawTown(); this.cameras.main.setBounds(0, 0, TOWN.width * TILE, TOWN.height * TILE); }
    else { const b = resolveBuilding(zone); if (b) { this.drawInterior(b); this.cameras.main.setBounds(-30, -25, b.interior.width * TILE + 60, b.interior.height * TILE + 50); } }
    this.frameCamera();
    this.staticLayers.bake(zone, TOWN.width * TILE, TOWN.height * TILE);
    window.dispatchEvent(new CustomEvent('zone-changed', { detail: { zone, name: resolveBuilding(zone)?.name || 'Rajwada · Indore' } }));
    this.drawWaypoint();
  }
  drawTown() {
    const g = this.ground, d = this.detail;
    g.fillStyle(0x78a55e); g.fillRect(0, 0, TOWN.width * TILE, TOWN.height * TILE);
    for (let n = 0; n < 4200; n++) { g.fillStyle([0x699653, 0x8db966, 0xa7c575, 0x639652][n % 4], .75); g.fillRect(Math.floor(hash(n + 2) * TOWN.width) * TILE + hash(n + 5) * 12, hash(n + 8) * TOWN.height * TILE, 2 + n % 3, 1); }
    drawRoadArt(g);
    // Every entrance has a paved connection to its nearest straight street.
    for (const b of TOWN.buildings) {
      const nearest = entranceConnection(b);
      if (nearest) { g.lineStyle(15, 0xd3b787); g.lineBetween(b.door.x * TILE, b.door.y * TILE, nearest.x * TILE, nearest.y * TILE); }
    }
    for (const b of TOWN.buildings) this.drawBuilding(b);
    // A plain service hatch keeps the cloth shop facade ordinary. The skull is
    // a map marker, not a sign advertising the concealed dealer on the street.
    const hatch = this.addStatic(this.add.graphics().setDepth(SECRET_ENTRANCE.y*TILE+4));
    hatch.fillStyle(0x37433d); hatch.fillRect(SECRET_ENTRANCE.x*TILE-4,SECRET_ENTRANCE.y*TILE-15,7,17);
    hatch.lineStyle(1,0x807d65); hatch.strokeRect(SECRET_ENTRANCE.x*TILE-4,SECRET_ENTRANCE.y*TILE-15,7,17);
    hatch.fillStyle(0xb29b6a); hatch.fillRect(SECRET_ENTRANCE.x*TILE-2,SECRET_ENTRANCE.y*TILE-7,1,2);
    for(const gang of Object.values(GANGS)){
      const x=gang.entrance.x*TILE,y=gang.entrance.y*TILE;
      const hatch=this.addStatic(this.add.graphics().setDepth(y+2).setName(`gang-hatch-${gang.id}`));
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
    if (!this.overview) { this.text(58 * TILE, 10 * TILE, 'RAJWADA  /  INDORE', '#ffe5a3', 11); this.text(84 * TILE, 56 * TILE, 'SARAFA BAZAAR', '#ffe5a3', 9); }
    if (this.overview) for (const b of TOWN.buildings) {
      const label = this.text(0, 0, b.name, '#fff2cf', 13);
      label.setBackgroundColor('#10222cf0').setStroke('#10222c', 0).setPadding(4, 3).setDepth(8500).setData('buildingId', b.id); this.overviewLabels.push(label);
    }
    if (this.overview) this.underworldMapMarker = this.addStatic(worldText(this,SECRET_ENTRANCE.x*TILE,SECRET_ENTRANCE.y*TILE,'💀',{fontFamily:'"Segoe UI Emoji",sans-serif',fontSize:'20px',backgroundColor:'#182531ee',padding:{x:3,y:2}}).setOrigin(.5).setDepth(8600).setName('underworld-map-marker'));
  }
  drawBuilding(b: Building) {
    const g = this.ground, d = this.detail;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
    const home = /home|apartment/.test(b.kind);
    const character = [...b.id].reduce((n, c, i) => n + c.charCodeAt(0) * (i + 1), 0);
    const homeColors: Record<string, number[]> = {
      home_office: [0xe7d9bd, 0x637f7f], home_cafe: [0xf0b682, 0xb86d50],
      home_medical: [0xcbdcce, 0x679688], home_police: [0xd8d5c6, 0x64768c],
      home_shop: [0xe7bf70, 0xa77e50], home_craft: [0xc5ceba, 0x8e6958],
      home_river: [0xb6d6db, 0x627f93], home_vendor: [0xe7b29a, 0xb66e5e],
      home_elite: [0xf4e5c2, 0x718274], home_courier: [0xccbcdf, 0x7f708b],
      home_sale: [0xddd6a9, 0x857b5d], playerhome: [0xf1cb83, 0x8f7568],
    };
    const palette: Record<string, number[]> = { home: [0xf1c48c, [0xbf7058, 0xa97160, 0x9d8065][b.id.length % 3]], playerhome: [0xf3c87d, 0xa07762], office: [0xabcbd0, 0x47747f], cafe: [0xf8ce85, 0xb66b4f], hospital: [0xf1ebd4, 0x6bada6], police: [0xc7d3d0, 0x526c87], firestation: [0xe4c3a1, 0xb35e4e], landmark: [0xe1a66b, 0x9b5441], bank: [0xe8ddb8, 0x758b79] };
    const colors = homeColors[b.id] || (nightlifeVenue(b.id) ? b.id === 'nightclub' ? [0x705379,0x35354e] : b.id === 'pub' ? [0xb0996c,0x4c665c] : [0xbb8b93,0x664955] : palette[b.kind]) || [0xe7c48e, 0x99715b];
    g.fillStyle(0xddc395); g.fillRect(x - 7, y - 5, w + 14, h + 20);
    g.fillStyle(0x293f3c, .25); g.fillRect(x + 7, y + 8, w + 3, h + 5);
    g.fillStyle(colors[0]); g.fillRect(x, y, w, h);const signColors:Record<string,number>={cafe:0xb45309,shop:0x0f766e,gunshop:0x334155,police:0x1d4ed8,hospital:0xdc2626,bank:0x166534,office:0x475569,bar:0x7c2d12,pub:0x713f12,nightclub:0x6d28d9,community_aid:0x16a34a,road_depot:0x92400e,utility:0xeab308,cleaner:0x0891b2,mandir:0xf97316,masjid:0x059669,venue:0xdb2777}; const sc=signColors[b.kind]??signColors[b.id]; if(sc){g.fillStyle(sc,1);g.fillRect(x+8,y+6,Math.min(w-16,96),11);g.fillStyle(0xffffff,.92);g.fillRect(x+13,y+10,Math.min(w-26,66),3);g.lineStyle(3,sc,1);g.lineBetween(x,y+2,x+w,y+2);} 
    g.fillStyle(colors[1]); g.fillRect(x - 2, y - 4, w + 4, h - 21);
    g.fillStyle(0x000000, .12); g.fillRect(x, y + h - 26, w, 5);
    // Roof tiles, parapets, water tank and facade windows.
    for (let ry = 3; ry < h - 25; ry += 7) { g.lineStyle(1, 0x332b26, .15); g.lineBetween(x, y + ry, x + w, y + ry); for (let rx = (ry % 2) * 7; rx < w; rx += 16) g.lineBetween(x + rx, y + ry, x + rx, y + ry + 6); }
    g.fillStyle(0xffdc9c, .8); g.fillRect(x - 2, y - 4, w + 4, 3);
    // Raised rooftop terrace, with the things a lived-in roof actually holds.
    const terraceX = x + (home && character % 2 ? w * .4 : 13);
    const terraceW = home && character % 3 === 0 ? w * .3 : w * .46;
    g.fillStyle(home && character % 3 === 1 ? 0xc6c5b1 : 0xe9d0a5); g.fillRect(terraceX, y + 13, terraceW, h * .44);
    g.fillStyle(colors[1], .2); g.fillRect(terraceX + 4, y + 17, terraceW - 8, h * .44 - 8);
    g.lineStyle(1, 0x5b5146, .35); g.strokeRect(terraceX, y + 13, terraceW, h * .44);
    if (home) {
      const lineY = y + h * .48;
      if (!['home_elite', 'home_sale', 'home_office'].includes(b.id)) {
      d.lineStyle(1, 0x513c37); d.lineBetween(x + 20, lineY, x + w * .65, lineY + 3);
      for (let n = 0; n < 2 + character % 3; n++) { const lx = x + 23 + n * 16; d.fillStyle([0xc9d8d5, 0xe5a058, 0x6d93a2, 0xc25f70][(n + character) % 4]); d.fillRect(lx, lineY + 1, 10, 11 + n % 2 * 4); d.fillStyle(0xf8e2b4); d.fillRect(lx + 2, lineY, 1, 2); }
      } else {
        for (let n = 0; n < 3; n++) { const px = x + w * .2 + n * 17; d.fillStyle(0x985d45); d.fillRect(px, lineY, 9, 6); d.fillStyle(0x4b7d4e); d.fillRect(px - 2, lineY - 7, 13, 8); d.fillStyle(0xb9c77c); d.fillRect(px + 2, lineY - 10, 4, 7); }
      }
      d.fillStyle(0x645344); d.fillRect(x + w - 46, y + 34, 2, 10); d.fillStyle(0xd8ccb2); d.fillEllipse(x + w - 45, y + 30, 20, 7); d.lineStyle(1, 0x6f6d5b); d.lineBetween(x + w - 45, y + 30, x + w - 38, y + 22);
    } else if (/office|hospital|bank/.test(b.kind)) {
      for (let n = 0; n < 3; n++) { const sx = x + w * .57, sy = y + 18 + n * 15; g.fillStyle(0x2c525f); g.fillRect(sx, sy, w * .26, 11); g.lineStyle(.5, 0x94bdc0); g.strokeRect(sx + 1, sy + 1, w * .26 - 2, 9); g.lineBetween(sx + 12, sy + 1, sx + 12, sy + 10); g.lineBetween(sx + 25, sy + 1, sx + 25, sy + 10); }
    }
    g.fillStyle(0x3a5555); g.fillRect(x + w - 21, y + 7, 12, 13); g.fillStyle(0x5f7771); g.fillRect(x + w - 22, y + 6, 14, 3);
    for (let wx = 8; wx < w - 10; wx += 23) {
      d.fillStyle(0x5a5650); d.fillRect(x + wx - 1, y + h - 21, 12, 13); d.fillStyle(0x8ab0ae); d.fillRect(x + wx, y + h - 20, 10, 10); d.lineStyle(1, 0xd7d5b7); d.lineBetween(x + wx + 5, y + h - 20, x + wx + 5, y + h - 10); d.fillStyle(0xefdab5); d.fillRect(x + wx - 2, y + h - 9, 14, 2);
      if ((character + wx) % 5 < 3) this.windowLights.push({ x: x + wx, y: y + h - 20 });
    }
    const dx = b.door.x * TILE, dy = b.door.y * TILE;
    g.fillStyle(0xc8bda2); g.fillRect(dx - 12, Math.min(y + h, dy), 24, Math.abs(dy - (y + h)) + 8);
    d.fillStyle(0x385253); d.fillRect(dx - 7, dy - 20, 14, 20); d.fillStyle(home ? [0x725043,0x477675,0x66618a,0x9b733e][character % 4] : 0x987754); d.fillRect(dx - 5, dy - 18, 10, 17); d.fillStyle(0xdccc90); d.fillRect(dx + 2, dy - 9, 2, 2);
    if (home) { d.fillStyle(colors[1]); d.fillRect(dx - 14, dy - 25, 28, 4); d.lineStyle(1, 0xf2d3a0, .7); d.lineBetween(dx - 13, dy - 25, dx + 13, dy - 25); }
    if (!home) { d.fillStyle(b.kind === 'hospital' ? 0x318b7b : b.kind === 'police' ? 0x344e71 : 0x375e54); d.fillRect(x + 4, y + h - 31, w - 8, 12); if (!this.overview) this.text(x + w / 2, y + h - 25, b.name, '#fff0c9', 8).setWordWrapWidth(w - 14, true); }
    if (['cafe', 'pharmacy', 'tailor', 'bank'].includes(b.id)) this.accentLights.push({ x: x + w / 2, y: y + h - 22, width: w - 14, color: /cafe|tailor/.test(b.id) ? 0xed93aa : 0x74d9ce });
    if (nightlifeVenue(b.id)) {
      const neon = b.id === 'nightclub' ? 0xd688de : b.id === 'pub' ? 0x95c6a6 : 0xf0b180;
      d.lineStyle(2,neon,.9);d.strokeRoundedRect(x+5,y+h-33,w-10,15,3);
      this.accentLights.push({x:x+w/2,y:y+h-27,width:w-5,color:neon});
      if(!this.overview)this.text(x+w/2,y+h-43,venueHours(b.id),'#f4d2ec',6);
    }
    if (/cafe|food|shop|grocery|market|pharmacy|tailor|arms/.test(b.kind)) { for (let n = 0; n < w; n += 8) { d.fillStyle(n % 16 ? 0xf1d6ad : b.kind === 'cafe' ? 0xbb624f : 0x648e74); d.fillRect(x + n, y + h - 17, 8, 5); } }
    if (b.kind === 'hospital') { d.fillStyle(0xb35649); d.fillRect(x + w / 2 - 2, y + 9, 4, 15); d.fillRect(x + w / 2 - 7, y + 14, 14, 4); }
    if (b.id === 'rajwada') { for (let a = 0; a < 5; a++) { const ax = x + (a + .5) * w / 5; d.fillStyle(0x693c32); d.fillRoundedRect(ax - 7, y + 9, 14, 20, 7); d.fillStyle(0xf0c180); d.fillRect(ax - 9, y + 29, 18, 3); } g.fillStyle(0xd1a272); g.fillRect(x + 6, y - 12, w - 12, 10); }
    if (home && !this.overview) this.text(x + w / 2, y + h - 32, b.name, '#fff0ca', 8).setWordWrapWidth(w - 12, true);
    // Balcony plants and doorstep pots break up the flat facades.
    for (let n = 0; n < 2; n++) { const px = x + 14 + n * (w - 30), py = y + h + 3; d.fillStyle(0xad5941); d.fillRect(px - 3, py - 4, 7, 7); d.fillStyle(0x3e7f4e); d.fillRect(px - 5, py - 9, 10, 5); d.fillStyle(0x78a85d); d.fillRect(px - 2, py - 13, 5, 8); }
    const cityProps = b.kind === 'home' || b.kind === 'playerhome' ? [496, 625] : [587, 533];
    this.addStatic(this.add.image(x + 5, y + h + 9, 'modern', cityProps[0]).setOrigin(.5, 1).setDepth(y + h + 10));
    this.addStatic(this.add.image(x + w - 8, y + h + 8, 'modern', cityProps[1]).setOrigin(.5, 1).setDepth(y + h + 9));
    if (['cafe', 'food', 'shop'].includes(b.kind)) {
      this.addStatic(this.add.image(x + w - 27, y + h + 8, 'tiny-town', 57).setOrigin(.5, 1).setDepth(y + h + 9));
      this.addStatic(this.add.image(x + w - 28, y + h, 'interiors', 'basket-produce').setOrigin(.5, 1).setDepth(y + h + 10).setScale(.7));
      d.fillStyle(0x75543e); d.fillRect(x + 18, y + h - 1, 11, 15); d.fillStyle(0x294b43); d.fillRect(x + 19, y + h, 9, 10); d.fillStyle(0xe8db9c); d.fillRect(x + 21, y + h + 2, 5, 1); d.fillRect(x + 21, y + h + 5, 4, 1);
    }
    if (/cafe|food/.test(b.kind)) {
      this.steam.push({ x: x + w - 24, y: y + h - 7 });
      for (let n = 0; n < 4; n++) { d.fillStyle([0xf4cb61, 0xe3894c, 0x8baf5d, 0xf0d3a0][n]); d.fillRect(x + w - 44 + n * 6, y + h - 2, 5, 4); }
    }
    this.lamps.push({ x: dx, y: dy - 14 });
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
    this.text(b.interior.spawn.x * TILE, h - 11, b.kind==='gangHideout'?'STAIRS ↑':'EXIT ↓', '#f3e0b3', 6);
    this.text(w / 2, -8, b.name.toUpperCase(), '#ead6ae', 9);
    this.lamps.push({ x: w / 2, y: 14 });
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
    if (this.overview) return { text: 'Tap anywhere to place a pin · Drag to pan · V / Esc to return' };
    const player = this.state?.players[this.api.getPlayerId()]; if (!player) return { text: 'Connecting to your neighbourhood…' };
    const medical = medicalJourney(this.state!, player);
    if (player.medicalIncidentId) return {text:`E · ${medical ? medicalJourneyStatus(medical) : 'Medical assistance in progress'} · Travel for details`,taxiMenu:true};
    if ((player.intoxication?.blackoutUntil || 0) > this.state!.minutes) return {text:'Recovering from an alcohol blackout · Medical care is on the way'};
    if (player.ridingVehicleId) return {text:'E · Your taxi journey · Request a safe stop in Travel',taxiMenu:true};
    const ride = this.state!.taxiRides?.find(ride => ride.passengerId === player.id && activeTaxiRide(ride));
    const taxi = this.state!.vehicles.find(vehicle => vehicle.id === ride?.vehicleId);
    if ((ride?.stage === 'waiting_pickup' || ride?.stage === 'to_pickup') && taxi && player.zone === 'town' && dist(player,taxi) <= 8) return {text:'E / F · Board your taxi',taxiBoard:true};
    const attempt = this.state!.underworld?.attempts[player.id];
    if (attempt) {
      const percent = Math.max(0,Math.min(100,Math.floor((this.state!.minutes-attempt.startedAt)/(attempt.completeAt-attempt.startedAt)*100)));
      return { text:`Picking lock · ${percent}% · stay at the door · E to cancel`,cancelBreakIn:true };
    }
    const near = Object.values(this.state!.npcs).filter(n => n.zone === player.zone && dist(n, player) < 2.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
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
      const candidates = props.filter(prop => !['wall','plant','door','loot','fence','secretGate'].includes(prop.kind) && propDistance(player, prop) < 1.5);
      const prop = candidates.filter(prop => isWorkstation(player, prop, player.zone)).sort((a,b) => propDistance(player,a)-propDistance(player,b))[0]
        || (this.zone === RESTAURANT_ID ? candidates.filter(p => p.kind === 'chair').sort((a,b) => dist(a,player)-dist(b,player))[0] : undefined)
        || candidates.sort((a,b) => Number(a.kind === 'chair')-Number(b.kind === 'chair') || propDistance(player,a)-propDistance(player,b))[0];
      if (prop && (this.zone === 'arms' || this.zone === 'gunshop') && ['counter','table','shelf'].includes(prop.kind)) return { text: 'E · Browse Malwa Sporting Arms', propId: prop.id, shopCatalogue: true };
      if (prop && this.zone === 'showroom' && ['counter','vehicle'].includes(prop.kind)) return { text: prop.kind === 'counter' ? 'E · Browse cars and bikes / sales counter' : 'E · View showroom catalogue', showroomCatalogue: true };
      if (prop && this.zone === 'tailor' && !player.underworldAccess && isTailorDisplay(prop)) return { text: 'E · Browse clothes at Rang Tailors', tailorCatalogue: true };
      if (prop && nightlifeVenue(this.zone) && prop.kind === 'dancefloor') return {text:'E · Dance at Pulse Nightclub',nightlifeDance:true};
      if (prop && nightlifeVenue(this.zone) && ['counter','table','chair'].includes(prop.kind) && !isWorkstation(player,prop,player.zone)) return {text:'E · Drinks, soft drinks & a ride home',nightlifeMenu:true};
      if (prop && this.zone === RESTAURANT_ID && prop.kind === 'chair') return { text: 'E - Sit and view restaurant menu', restaurantMenu: true, seatId: prop.id };
      if(petContext&&(!prop||!isWorkstation(player,prop,player.zone)&&dist(animal!,player)<propDistance(player,prop)))return{text:petContext.text,animalId:petContext.animalId};
      if (prop) {
        const action = isWorkstation(player, prop, player.zone) ? player.role === 'courier'
          ? player.delivery ? 'Hand over parcel' : 'Collect parcel' : 'Work' : '';
        return { text: `E · ${action ? action + ' · ' : ''}${prop.name}`, propId: prop.id, npcId: near?.id };
      }
    } else {
      const gang=Object.values(GANGS).find(gang=>dist(player,gang.entrance)<2);
      if(gang)return{text:`E · Concealed hatch · ${player.discoveredGangs?.includes(gang.id)?gang.name:'Unknown entrance'}`,gangAction:'gate',gangId:gang.id,gangGateAction:'enter'};
      if (dist(player,SECRET_ENTRANCE)<1.9) return {text:'E · Enter the secret side gate',secretEntrance:true};
      const streetProp = STREET_PROPS.filter(p => dist(p, player) < 2).sort((a, b) => dist(a, player) - dist(b, player))[0];
      if (streetProp) return { text: `E · ${streetProp.name}`, propId: streetProp.id };
      const building = TOWN.buildings.filter(b => dist(b.door, player) < 2.5).sort((a, b) => dist(a.door, player) - dist(b.door, player))[0];
      if (building) {
        const status=nightLockState(this.state!,building.id,player);
        if(status.locked) {
          const tool=player.inventory.lockpick>0?'lockpick':player.inventory.crowbar>0?'crowbar':undefined;
          return {text:tool?`🔒 E · ${tool==='lockpick'?'Pick lock':'Pry open'} · ${building.name}`:`🔒 ${building.name} · ${nightlifeVenue(building.id)?`Opens ${venueHours(building.id)}`:'Locked 22:00–06:00 · Buy tools in Underworld'}`,breakInBuilding:building.id,breakInTool:tool};
        }
        return { text: `E · ${status.broken?'Enter through broken lock · ':''}${building.name}`, buildingId: building.id };
      }
      const vehicle = this.state!.vehicles.filter(v => dist(v, player) < 2.5 && (v.driver===player.id || !v.driver&&canDriveVehicle(this.state!,player,v))).sort((a,b)=>dist(a,player)-dist(b,player))[0];
      if (vehicle) return { text: `F · ${player.vehicle ? 'Leave vehicle' : 'Drive ' + vehicle.name}`, vehicleId: vehicle.id };
      if(this.state!.vehicles.some(v=>dist(v,player)<2.5&&v.companyId==='taxi'))return{text:'F · Book a passenger ride in Travel',taxiMenu:true};
    }
    if(petContext)return{text:petContext.text,animalId:petContext.animalId};
    if (near) return { text: `E · Talk to ${near.name}`, npcId: near.id };
    return { text: player.vehicle ? 'WASD / joystick · Drive  •  F · Get out' : 'WASD / joystick · Walk · Shift · Run  •  E · Interact  •  P · Phone' };
  }
  act() {
    if (this.isTyping() || this.overview) return;
    const context = this.context();
    if (context.taxiMenu) {window.dispatchEvent(new Event('open-travel'));return;}
    if (context.taxiBoard) {this.api.send({type:'taxiBoard'});return;}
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
    if(context.gangRecruit){this.api.send({type:'gangRecruit',...context.gangRecruit});return;}
    if (context.cancelBreakIn) {this.api.send({type:'cancelBreakIn'});return;}
    if (context.secretEntrance || context.secretExit) {this.api.send({type:'underworldGate',action:context.secretExit?'leave':'enter'});return;}
    if (context.underworldShop) {window.dispatchEvent(new Event('open-underworld'));return;}
    if (context.tailorCatalogue) {window.dispatchEvent(new Event('open-tailor'));return;}
    if (context.nightlifeMenu) {window.dispatchEvent(new Event('open-nightlife'));return;}
    if (context.nightlifeDance) {this.api.send({type:'dance'});return;}
    if (context.searchLoot) {this.api.send({type:'searchLoot',buildingId:this.zone,propId:context.lootPropId});return;}
    if (context.breakInBuilding) {
      if(context.breakInTool)this.api.send({type:'breakIn',buildingId:context.breakInBuilding,tool:context.breakInTool});
      else window.dispatchEvent(new Event('open-underworld'));
      return;
    }
    if (context.restaurantMenu) { window.dispatchEvent(new CustomEvent('restaurant-menu',{detail:{seatId:context.seatId}})); return; }
    if ((context as any).shopCatalogue) { window.dispatchEvent(new CustomEvent('open-shop')); return; } if (context.showroomCatalogue) { window.dispatchEvent(new CustomEvent('showroom-catalogue')); return; }
    if (context.exit) this.api.send({ type: 'exit' });
    else if (context.buildingId) this.api.send({ type: 'enter', buildingId: context.buildingId });
    else if (context.propId) {
      const props=this.zone==='town'?STREET_PROPS:this.state?.furniture[this.zone]||[];
      if(props.find(prop=>prop.id===context.propId)?.kind==='atm')window.dispatchEvent(new Event('open-bank'));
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
    const building = this.zone === 'town' && TOWN.buildings.find(b => dist(b.door, p) < 2);
    if (building && player && dist(player, building.door) < 3) {
      if(nightLockState(this.state,building.id,player).locked){
        const tool=player.inventory.lockpick>0?'lockpick':player.inventory.crowbar>0?'crowbar':undefined;
        if(tool)this.api.send({type:'breakIn',buildingId:building.id,tool}); else window.dispatchEvent(new Event('open-underworld'));
      } else this.api.send({ type: 'enter', buildingId: building.id });
      return;
    }
  }
  markPoint(point: Point) {
    const room = resolveBuilding(this.zone);
    const width = this.zone === 'town' ? TOWN.width : room?.interior.width || 0, height = this.zone === 'town' ? TOWN.height : room?.interior.height || 0;
    if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) return;
    const gang=this.zone==='town'&&Object.values(GANGS).find(gang=>dist(point,gang.entrance)<1.8);
    const player=this.state?.players[this.api.getPlayerId()];
    if(gang&&player?.discoveredGangs?.includes(gang.id)){this.waypoint=gangWaypoint(gang.id);window.dispatchEvent(new CustomEvent('waypoint',{detail:this.waypoint}));return;}
    if(this.zone==='town'&&dist(point,SECRET_ENTRANCE)<1.8){this.waypoint=underworldWaypoint();window.dispatchEvent(new CustomEvent('waypoint',{detail:this.waypoint}));return;}
    const building = this.zone === 'town' && TOWN.buildings.find(b => point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h);
    this.waypoint = building ? { ...building.door, buildingId: building.id, zone: 'town', label: building.name, kind: 'place' } : { ...point, zone: this.zone, label: 'Marked pin', kind: 'pin' };
    window.dispatchEvent(new CustomEvent('waypoint', { detail: this.waypoint }));
  }
  update(time: number, delta: number) {
    if (!this.state) return;
    const player = this.state.players[this.api.getPlayerId()]; if (!player) return;
    let dx = 0, dy = 0;
    // Buttons keep their native activation keys; deliberate walking still works
    // with the phone open. Text fields retain all movement keys while editing.
    if (!this.isTyping() && !this.overview) { dx = (this.keys.D.isDown || this.keys.RIGHT.isDown ? 1 : 0) - (this.keys.A.isDown || this.keys.LEFT.isDown ? 1 : 0) + this.touchVector.dx; dy = (this.keys.S.isDown || this.keys.DOWN.isDown ? 1 : 0) - (this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0) + this.touchVector.dy; }
    const length = Math.hypot(dx, dy); if (length > 1) { dx /= length; dy /= length; }
    const run = !!(dx || dy) && !player.vehicle && this.keys.SHIFT.isDown;
    const input = [dx.toFixed(2),dy.toFixed(2),run].join(',');
    if (this.movementLocked()) this.previousInput = '';
    else if (input !== this.previousInput || time - this.inputAt > 80) { this.api.send({ type: 'move', dx, dy, run }); this.inputAt = time; this.previousInput = input; }
    this.localMovement.update(this.state, dx, dy, delta, performance.now(), this.api.getConnection() === 'connected', run);
    gameAudio.update(this.state,player,this.api.getConnection()==='connected',this.localMovement.pose);
    this.bathroomView?.update(this.localMovement.pose || player);
    if (time - this.minimapAt >= 80) {
      this.minimapAt = time;
      const navigation = navigationView(this.state, { ...player, ...this.localMovement.pose }, this.waypoint);
      this.minimap?.update(navigation);
      if (this.waypoint?.buildingId === this.zone && ['work', 'delivery'].includes(this.waypoint.kind || '') && navigation.waypoint) {
        if (!this.marker) this.drawWaypoint();
        this.marker?.setPosition(navigation.waypoint.x * TILE, navigation.waypoint.y * TILE);
      }
    }
    const present = new Set<string>();
    this.effects.clear();
    if (this.renderState?.state !== this.state) this.renderState = new RenderState(this.state);
    this.cameras.main.preRender();
    const view = this.cameras.main.worldView;
    for (const actor of this.renderState?.byZone.get(this.zone) || []) {
      present.add(actor.id);
      const pose = actor.id === player.id ? this.localMovement.pose || actor : this.remoteMovement.position(actor, performance.now());
      if (actor.id === player.id || inRenderView({ x: pose.x * TILE, y: pose.y * TILE }, view)) this.drawActor(actor, time, delta, pose);
      else {
        this.actors.get(actor.id)?.setVisible(false);
        this.labels.get(actor.id)?.setVisible(false);
        this.thoughts.get(actor.id)?.setVisible(false);
        this.speeches.get(actor.id)?.setVisible(false);
      }
    }
    for (const [id, sprite] of this.actors) if (!present.has(id)) { sprite.destroy(); this.actors.delete(id); this.labels.get(id)?.destroy(); this.labels.delete(id); this.thoughts.get(id)?.destroy(); this.thoughts.delete(id); this.speeches.get(id)?.destroy(); this.speeches.delete(id); }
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
    drawDiningService(this, this.state, this.zone, this.actors, this.diningPlates, this.renderState);
    for (const vehicle of this.state.vehicles) {
      let sprite = this.vehicles.get(vehicle.id);
      if (vehicle.zone !== this.zone) { sprite?.setVisible(false); continue; }
      const texture = vehicleTexture(this, vehicle);
      if (!sprite) { sprite = this.add.sprite(vehicle.x * TILE, vehicle.y * TILE, texture).setScale(.85); this.vehicles.set(vehicle.id, sprite); }
      else if (sprite.texture.key !== texture) sprite.setTexture(texture);
      const local = player.vehicle === vehicle.id ? this.localMovement.pose : undefined;
      const blend = 1 - Math.exp(-delta / 70);
      sprite.setVisible(true); sprite.x = local ? local.x * TILE : Phaser.Math.Linear(sprite.x, vehicle.x * TILE, blend); sprite.y = local ? local.y * TILE : Phaser.Math.Linear(sprite.y, vehicle.y * TILE, blend); sprite.setDepth(sprite.y + 10); const facing = local?.facing || vehicle.facing; sprite.setAngle(facing === 'left' ? -90 : facing === 'right' ? 90 : facing === 'down' ? 180 : 0);
      if (vehicle.driver && /police|fire|ambulance/.test(vehicle.kind)) sprite.setTint(Math.sin(time / 140) > 0 ? 0xffe3dd : 0xe2efff); else sprite.clearTint();
    }
    const presentAnimals=new Set(this.state.animals.map(animal=>animal.id));
    for(const [id,sprite]of this.animals)if(!presentAnimals.has(id)){sprite.destroy();this.animals.delete(id);}
    for (const animal of this.state.animals) {
      let sprite = this.animals.get(animal.id);
      if(animal.zone!==this.zone){sprite?.setVisible(false);continue;}
      if (!sprite) { sprite = this.add.sprite(animal.x * TILE, animal.y * TILE, animal.kind, 0).setScale(.7); this.animals.set(animal.id, sprite); }
      else if(sprite.texture.key!==animal.kind)sprite.setTexture(animal.kind,0);
      const snap=sprite.getData('zone')!==animal.zone||!sprite.visible||Math.hypot(sprite.x-animal.x*TILE,sprite.y-animal.y*TILE)>8*TILE;
      if(snap)sprite.setPosition(animal.x*TILE,animal.y*TILE);
      const blend = 1 - Math.exp(-delta / 80);
      const moving=!snap&&Math.hypot(sprite.x-animal.x*TILE,sprite.y-animal.y*TILE)>.25;
      sprite.setData('zone',animal.zone).setVisible(true);
      sprite.x=Phaser.Math.Linear(sprite.x,animal.x*TILE,blend);sprite.y=Phaser.Math.Linear(sprite.y,animal.y*TILE,blend);
      sprite.setDepth(sprite.y+1).setFrame(moving&&this.state.speed>0?Math.floor(time/140)%4:0).setFlipX(animal.facing==='left');
    }
    const activeFires = new Set<string>();
    for (const incident of this.state.incidents) if (incident.kind === 'fire' && incident.zone === this.zone && !['resolved', 'complete'].includes(incident.status)) { activeFires.add(incident.id); let fire = this.fires.get(incident.id); if (!fire) { fire = this.add.sprite(incident.x * TILE, incident.y * TILE, 'fire', 0).setScale(1.5).setOrigin(.5, 1); this.fires.set(incident.id, fire); } fire.setFrame(Math.floor(time / 130) % 4); fire.setDepth(incident.y * TILE + 30); }
    for (const [id, fire] of this.fires) if (!activeFires.has(id)) { fire.destroy(); this.fires.delete(id); }
    if (this.lastViewport !== `${this.scale.width},${this.scale.height},${this.overview}`) this.frameCamera();
    const self = this.actors.get(player.id);
    const cameraTarget = player.ridingVehicleId ? this.vehicles.get(player.ridingVehicleId) || self : self;
    if (cameraTarget && !this.overview) { this.cameras.main.centerOn(cameraTarget.x, cameraTarget.y - (window.innerWidth < 700 ? -10 : 15)); }
    const { darkness, color } = daylightAt(this.state.minutes);
    this.nightLighting.update(darkness, color, this.zone === 'town', this.lamps, this.windowLights, this.accentLights, cameraTarget && { x: cameraTarget.x, y: cameraTarget.y });
    if (this.state.speed > 0) this.ambientTime += delta;
    this.drawAtmosphere(this.ambientTime, darkness);
    const c = this.context(), contextKey = JSON.stringify(c); if (contextKey !== this.lastContext) { this.lastContext = contextKey; window.dispatchEvent(new CustomEvent('game-context', { detail: c })); }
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
      // A light, deterministic afternoon shower on occasional game days.
      const hour = (this.state!.minutes % 1440) / 60;
      if (Math.floor(this.state!.minutes / 1440) % 4 === 2 && hour > 15 && hour < 18 && !this.overview) {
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
  drawActor(actor: Actor, time: number, delta: number, renderPose?: Point) {
    let sprite = this.actors.get(actor.id);
    const key = `person-${actor.id}-${actor.color}`;
    makeActor(this, key, actor.color, actor.skin, actor.hair);
    if (!sprite) {
      makeActor(this, key, actor.color, actor.skin, actor.hair);
      sprite = this.add.sprite(actor.x * TILE, actor.y * TILE, key, 'down-0').setScale(.75).setOrigin(.5, .87);
      this.actors.set(actor.id, sprite);
      this.labels.set(actor.id, worldText(this, sprite.x, sprite.y - 24, '', { fontSize: '8px', backgroundColor: '#233d36e6', padding: { x: 3, y: 2 } }).setOrigin(.5));
      this.thoughts.set(actor.id, worldText(this, sprite.x, sprite.y - 36, '', { fontSize: '7px', color: '#304344', backgroundColor: '#fff0d8', padding: { x: 4, y: 3 }, wordWrap: { width: 160, useAdvancedWrap: true }, align: 'center' }).setOrigin(.5, 1));
      this.speeches.set(actor.id, worldText(this, sprite.x, sprite.y - 36, '', { fontSize: '8px', color: '#39453c', backgroundColor: '#fff0d8', padding: { x: 5, y: 4 }, wordWrap: { width: 116 }, align: 'center' }).setOrigin(.5, 1).setVisible(false));
    }
    const isLocal = actor.id === this.api.getPlayerId();
    const pose = renderPose || (isLocal ? this.localMovement.pose || actor : this.remoteMovement.position(actor, performance.now()));
    const tx = pose.x * TILE, ty = pose.y * TILE;
    if (Math.hypot(sprite.x - tx, sprite.y - ty) > .02) this.lastMoved.set(actor.id, time);
    const moving = time - (this.lastMoved.get(actor.id) ?? -1000) < (isLocal ? 65 : 160) && this.state!.speed > 0;
    sprite.setPosition(tx, ty);
    sprite.setOrigin(.5, .87);
    if (actor.ridingVehicleId) {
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
    const seated = (!!actor.homeActivity?.televisionId && (actor.homeActivity.until||0)>this.state!.minutes || !!diningOrder || !!actor.leisure?.seatId && actor.zone===actor.leisure.venueId && !/^Dancing at/.test(actor.activity) || /coding|reviewing project|consulting|accounts|freelanc|emote:sit/.test(actor.activity.toLowerCase())) && !moving;
    const deskSeat = seated && !diningOrder && !actor.leisure?.seatId && /coding|reviewing project|consulting|accounts/.test(actor.activity.toLowerCase())
      && this.state!.furniture[actor.zone]?.some(prop => prop.kind === 'chair'
        && Math.hypot(pose.x - prop.x - (prop.w || 1) / 2, pose.y - prop.y - (prop.h || 1) / 2) < .85);
    // Desk chairs rise above their floor footprint. Lift only the artwork so
    // the head clears the backrest without changing movement or depth sorting.
    if (deskSeat) sprite.setOrigin(.5, 1.3);
    if (frame < 4 || seated || npcStyle(actor)) {
      const frontSeat = facing === 'up' || facing === 'down';
      const texture = makeLimeActor(this, actor, seated ? frontSeat ? 'sit-front' : 'sit' : 'run');
      const base = seated ? (frontSeat ? facing === 'up' ? 6 : 0 : facing === 'left' ? 6 : 0) : { right: 0, up: 6, left: 12, down: 18 }[facing as 'right' | 'up' | 'left' | 'down'];
      sprite.setTexture(texture, base + (moving || seated ? Math.floor(time / 160) % 6 : 0)); sprite.setScale(.9);
    } else { sprite.setTexture(key, `${facing}-${frame}`); sprite.setScale(.75); }
    // Keep the rider visible while the scooter or motorcycle moves.
    sprite.setDepth(sprite.y + (actor.vehicle ? 14 : 5)); sprite.setVisible(true);
    const dancing=emote==='dance'||/^Dancing at/.test(actor.activity);
    sprite.setAngle(dancing ? Math.sin(time / 130) * 9 : alcoholLevel(actor,this.state!.minutes)>=45&&!seated ? Math.sin(time/300+actor.id.length)*4 : emote === 'wave' ? Math.sin(time / 190) * 4 : 0);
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
    if (actor.id === this.api.getPlayerId() && !actor.vehicle) { fx.lineStyle(.75, 0xffdf8f, .75); fx.strokeEllipse(sprite.x, sprite.y + 1, 15, 6); }
    if (affectionate) {
      const y = sprite.y - 33 - Math.sin(time / 350) * 3;
      fx.fillStyle(0xe5a19a); fx.fillCircle(sprite.x - 2, y, 2); fx.fillCircle(sprite.x + 2, y, 2); fx.fillTriangle(sprite.x - 4, y + 1, sprite.x + 4, y + 1, sprite.x, y + 6);
    }
    if (/firing/.test(actor.activity.toLowerCase()) && time - action.since < 250) {
      const facingVector = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[facing as 'left' | 'right' | 'up' | 'down'];
      const x = sprite.x + facingVector[0] * 13, y = sprite.y - 9 + facingVector[1] * 10;
      fx.lineStyle(1, 0xffdd91, .8); fx.lineBetween(x, y, x + facingVector[0] * 50, y + facingVector[1] * 50); fx.fillStyle(0xffe8b3); fx.fillCircle(x, y, 4);
    }
    if (/hose|fighting fire/.test(actor.activity.toLowerCase())) {
      const fire = this.state?.incidents.find(i => i.kind === 'fire' && i.zone === actor.zone && i.status !== 'extinguished');
      if (fire) { fx.lineStyle(2, 0x9cd5db, .65); fx.lineBetween(sprite.x, sprite.y - 8, fire.x * TILE + Math.sin(time / 100) * 5, fire.y * TILE - 7); }
    }
    if (actor.needs.health < 90) { fx.fillStyle(0x304c43); fx.fillRect(sprite.x - 8, sprite.y - 29, 16, 2); fx.fillStyle(0xd47f6d); fx.fillRect(sprite.x - 8, sprite.y - 29, 16 * actor.needs.health / 100, 2); }
    const isSelf = actor.id === this.api.getPlayerId();
    const labelY = bed ? bed.y * TILE - 15 : sprite.y - (deskSeat ? 43 : 27);
    const wanted=wantedLevel(actor.wanted);
    const selected = actor.id === this.selected;
    const label = this.labels.get(actor.id)!; label.setText(`${isSelf ? '◆ ' : actor.gang ? '· ' : ''}${actor.name}${wanted ? ' ★'.repeat(wanted) : ''}`); label.setPosition(sprite.x, labelY); label.setDepth(8500 + sprite.y / 10000); label.setVisible(!this.overview && (isSelf || selected)); const color = isSelf ? '#ffdf9e' : '#fff0cf'; if (label.style.color !== color) label.setColor(color);
    const thought = this.thoughts.get(actor.id)!;
    const display = emote ? ({ wave: 'Hey!', dance: '♪ ♫', cheer: 'Woo!', sit: 'Taking a break' }[emote] || actor.activity) : actor.activity;
    const showThought = !this.overview && !actor.vehicle && !isSelf && selected;
    const camera = this.cameras.main, wrapWidth = Math.max(32, Math.min(160, Math.floor(camera.width / camera.zoom - 24)));
    if (thought.style.wordWrapWidth !== wrapWidth) thought.setWordWrapWidth(wrapWidth, true);
    const bubbleBottom = labelY - label.displayHeight / 2 - 3;
    thought.setVisible(showThought).setText(display).setPosition(Phaser.Math.Clamp(sprite.x, camera.worldView.left + thought.displayWidth / 2 + 4, camera.worldView.right - thought.displayWidth / 2 - 4), bubbleBottom).setDepth(8501 + sprite.y / 10000);
    const speech = this.speeches.get(actor.id)!;
    speech.setVisible(!this.overview && !actor.vehicle && !!actor.speech && actor.speech.until > this.state!.minutes)
      .setText(actor.speech?.text || '').setPosition(sprite.x, showThought ? bubbleBottom - thought.displayHeight - 3 : bubbleBottom).setDepth(8600 + sprite.y / 10000);
  }
}
