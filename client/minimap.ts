import type { Point, Prop } from '../shared/types';
import { TOWN } from '../shared/world';
import type { NavigationView, Waypoint } from './navigation';
import './minimap.css';
import { SECRET_ENTRANCE } from '../shared/underworld';

const MINIMIZED_KEY = 'indore-hud-minimized';

function text(node: HTMLElement, value: string) { if (node.textContent !== value) node.textContent = value; }
function attribute(node: HTMLElement, name: string, value: string) { if (node.getAttribute(name) !== value) node.setAttribute(name, value); }

/** A small view of the same destination and current route used by the town map. */
export class HudMinimap {
  readonly element: HTMLElement;
  private canvas: HTMLCanvasElement;
  private title: HTMLElement;
  private destination: HTMLElement;
  private distance: HTMLElement;
  private instruction: HTMLElement;
  private expand: HTMLButtonElement;
  private collapse: HTMLButtonElement;
  private clear: HTMLButtonElement;
  private view?: NavigationView;
  private resizeObserver: ResizeObserver;
  private background = document.createElement('canvas');
  private backgroundKey = '';
  private geometryKey = '';
  private bounds?: { width: number; height: number };

  constructor(private onWaypoint: (waypoint?: Waypoint) => void) {
    this.element = document.createElement('aside');
    this.element.id = 'hud-minimap';
    this.element.className = 'hud-minimap';
    this.element.setAttribute('aria-label', 'Minimap and navigation');
    this.element.innerHTML = `<div class="minimap-heading-row">
      <button type="button" class="minimap-expand" aria-label="Expand minimap to town map" title="Open Indore Maps · M">
        <span class="minimap-heading"><span class="minimap-title">Neighbourhood</span><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg></span>
      </button>
      <button type="button" class="minimap-collapse" aria-label="Minimize HUD" title="Minimize HUD">−</button>
    </div>
    <span class="minimap-stage"><canvas aria-hidden="true"></canvas><span class="minimap-north" aria-hidden="true">N ↑</span></span>
    <div class="minimap-info"><div class="minimap-destination"><strong>Choose a destination</strong><span class="minimap-distance"></span><button type="button" class="minimap-clear" aria-label="Clear navigation destination" title="Clear destination" hidden>×</button></div><p class="minimap-instruction">Open the map to choose a destination.</p></div>`;
    this.canvas = this.element.querySelector('canvas')!;
    this.title = this.element.querySelector('.minimap-title')!;
    this.destination = this.element.querySelector('.minimap-destination strong')!;
    this.distance = this.element.querySelector('.minimap-distance')!;
    this.instruction = this.element.querySelector('.minimap-instruction')!;
    this.expand = this.element.querySelector('.minimap-expand')!;
    this.clear = this.element.querySelector('.minimap-clear')!;
    this.collapse = this.element.querySelector('.minimap-collapse')!;
    this.collapse.addEventListener('click', event => { event.stopPropagation(); this.setMinimized(!this.element.classList.contains('minimized')); });
    this.expand.addEventListener('click', event => { event.stopPropagation(); window.dispatchEvent(new Event('toggle-town-view')); });
    this.clear.addEventListener('click', event => { event.stopPropagation(); this.onWaypoint(undefined); });
    (document.querySelector('.player-hud-map') || document.querySelector('#ui .game-ui') || document.getElementById('ui') || document.body).append(this.element);
    const minimized = (() => { try { return localStorage.getItem(MINIMIZED_KEY) === '1'; } catch { return false; } })();
    this.setMinimized(minimized, false);
    this.resizeObserver = new ResizeObserver(entries => {
      const bounds = entries[0]?.contentRect;
      if (bounds) this.bounds = { width: bounds.width, height: bounds.height };
      this.draw();
    });
    this.resizeObserver.observe(this.canvas);
  }

  update(view: NavigationView) {
    this.view = view;
    // Snapshots may replace props, or a local furniture preview may edit them in place.
    this.geometryKey = JSON.stringify([view.zone, view.width, view.height,
      view.zone === 'town' ? [] : view.props.map(p => [p.kind,p.x,p.y,p.w,p.h])]);
    attribute(this.element, 'data-zone', view.zone);
    this.element.classList.toggle('has-destination', view.hasWaypoint);
    text(this.title, view.zone === 'town' ? 'Neighbourhood' : view.title);
    attribute(this.title, 'title', view.title);
    const destination = view.hasWaypoint ? view.waypointLabel || 'Marked pin' : 'Choose a destination';
    text(this.destination, destination); attribute(this.destination, 'title', destination);
    text(this.instruction, view.instruction);
    text(this.distance, view.distance === undefined || !view.hasWaypoint ? '' : `${Math.max(0, Math.ceil(view.distance))} steps`);
    if (this.clear.hidden !== !view.hasWaypoint) this.clear.hidden = !view.hasWaypoint;
    attribute(this.expand, 'aria-description', `${view.title}. ${view.instruction}${view.hasWaypoint ? `. ${view.waypointLabel || 'Marked pin'}` : ''}`);
    this.draw();
  }

  private draw() {
    const view = this.view, ctx = this.canvas.getContext('2d');
    if (!view || !ctx || !view.width || !view.height) return;
    const bounds = this.bounds ||= this.canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const width = bounds.width, height = bounds.height, dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) { this.canvas.width = pixelWidth; this.canvas.height = pixelHeight; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const centeredTown = view.zone === 'town' && window.matchMedia('(pointer: coarse) and (max-width: 1000px)').matches;
    const scale = centeredTown
      ? Math.min((width - 16) / 26, (height - 12) / 13)
      : Math.min((width - 16) / view.width, (height - 12) / view.height);
    const ox = centeredTown ? width / 2 - view.player.x * scale : (width - view.width * scale) / 2;
    const oy = centeredTown ? height / 2 - view.player.y * scale : (height - view.height * scale) / 2;
    const point = (p: Point): Point => ({ x: ox + p.x * scale, y: oy + p.y * scale });
    const box = (p: Point, w: number, h: number, color: string) => { const at = point(p); ctx.fillStyle = color; ctx.fillRect(at.x, at.y, Math.max(1, w * scale), Math.max(1, h * scale)); };
    const line = (points: Point[], color: string, thickness: number) => {
      if (!points.length) return;
      ctx.beginPath(); points.forEach((p, i) => { const at = point(p); i ? ctx.lineTo(at.x, at.y) : ctx.moveTo(at.x, at.y); });
      ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    };
    const backgroundKey = `${this.geometryKey}:${width}:${height}:${dpr}:${centeredTown ? `${Math.floor(view.player.x)}:${Math.floor(view.player.y)}` : ''}`;
    if (backgroundKey !== this.backgroundKey) {
      this.background.width = pixelWidth; this.background.height = pixelHeight;
      const base = this.background.getContext('2d')!;
      base.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawBackground(base, view, width, height, scale, ox, oy);
      this.backgroundKey = backgroundKey;
    }
    ctx.drawImage(this.background, 0, 0, width, height);
    for (const resident of view.residents) { const at = point(resident); if (resident.police) { ctx.fillStyle = resident.pursuing ? (Math.floor(Date.now() / 280) % 2 ? '#e11d48' : '#2563eb') : '#2563eb'; ctx.beginPath(); ctx.arc(at.x, at.y, resident.pursuing ? 3 : 2.2, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); } else { ctx.fillStyle = '#d4d5b699'; ctx.beginPath(); ctx.arc(at.x, at.y, 1.3, 0, Math.PI * 2); ctx.fill(); } }
    for (const vehicle of view.vehicles) box({ x: vehicle.x - .6, y: vehicle.y - .3 }, 1.2, .6, '#b5cad1');
    if (view.route.length) { line(view.route, '#11292a', 4); line(view.route, '#ffd173', 2); }
    const marker = (p: Point | undefined, color: string, kind: 'home' | 'work' | 'pin') => {
      if (!p) return;
      const at = point(p);
      ctx.strokeStyle = '#102528'; ctx.lineWidth = 2; ctx.fillStyle = color;
      ctx.beginPath();
      if (kind === 'home') { ctx.moveTo(at.x - 4, at.y); ctx.lineTo(at.x, at.y - 4); ctx.lineTo(at.x + 4, at.y); ctx.lineTo(at.x + 3, at.y); ctx.lineTo(at.x + 3, at.y + 4); ctx.lineTo(at.x - 3, at.y + 4); ctx.lineTo(at.x - 3, at.y); }
      else if (kind === 'work') { ctx.rect(at.x - 3.5, at.y - 3, 7, 6); }
      else { ctx.moveTo(at.x, at.y - 5); ctx.lineTo(at.x + 4, at.y); ctx.lineTo(at.x, at.y + 5); ctx.lineTo(at.x - 4, at.y); }
      ctx.closePath(); ctx.stroke(); ctx.fill();
    };
    marker(view.home, '#a9dfab', 'home');
    marker(view.work, '#c6b2ef', 'work');
    marker(view.delivery, '#ffb877', 'work');
    marker(view.waypoint, '#ffcf70', 'pin');
    if (view.zone === 'town') {
      const dealer = point(SECRET_ENTRANCE);
      ctx.fillStyle = '#182531'; ctx.beginPath(); ctx.arc(dealer.x, dealer.y, 7.5, 0, Math.PI*2); ctx.fill();
      ctx.font = '12px "Segoe UI Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('💀',dealer.x,dealer.y);
    }
    const player = point(view.player), angle = ({ up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 } as Record<string,number>)[view.player.facing] || 0;
    ctx.save(); ctx.translate(player.x, player.y); ctx.rotate(angle);
    ctx.fillStyle = '#9ae1ea33'; ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -5.5); ctx.lineTo(4.3, 4); ctx.lineTo(0, 2); ctx.lineTo(-4.3, 4); ctx.closePath();
    ctx.strokeStyle = '#10262e'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#bcf2f6'; ctx.fill(); ctx.restore();
  }

  private drawBackground(ctx: CanvasRenderingContext2D, view: NavigationView, width: number, height: number, scale: number, ox: number, oy: number) {
    ctx.fillStyle = '#172b2b'; ctx.fillRect(0, 0, width, height);
    const box = (p: Point, w: number, h: number, color: string) => {
      ctx.fillStyle = color; ctx.fillRect(ox + p.x * scale, oy + p.y * scale, Math.max(1, w * scale), Math.max(1, h * scale));
    };
    if (view.zone === 'town') {
      box({ x: 0, y: 0 }, view.width, view.height, '#34473b');
      for (const road of TOWN.roads) for (const [color, thickness] of [['#778174', road.width * scale + 2], ['#4b5552', road.width * scale]] as const) {
        ctx.beginPath(); road.points.forEach((p, i) => i ? ctx.lineTo(ox + p.x * scale, oy + p.y * scale) : ctx.moveTo(ox + p.x * scale, oy + p.y * scale));
        ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      }
      for (const stop of TOWN.busStops) box(stop,1.2,1.2,'#facc15');
      for (const building of TOWN.buildings) {
        const color = building.kind === 'home' || building.kind === 'playerhome' ? '#7b8973'
          : building.id === 'cafe' ? '#c29b67' : ['hospital','firestation','police'].includes(building.id) ? '#a57570'
          : building.kind === 'office' || building.kind === 'bank' ? '#8595a0' : building.kind === 'landmark' ? '#a7ab7c' : '#a48d71';
        box(building, building.w, building.h, '#20352f');
        box({ x: building.x + .5, y: building.y + .5 }, building.w - 1, building.h - 1, color);
        box({ x: building.door.x - .6, y: building.door.y - .5 }, 1.2, 1, '#e2d7ad');
      }
    } else {
      box({ x: .7, y: .7 }, view.width - 1.4, view.height - 1.4, '#465b59');
      ctx.strokeStyle = '#81948b'; ctx.lineWidth = 1;
      ctx.strokeRect(ox + .7 * scale, oy + .7 * scale, (view.width - 1.4) * scale, (view.height - 1.4) * scale);
      for (const prop of view.props) box(prop, prop.w || 1, prop.h || 1, this.propColor(prop));
    }
  }

  private propColor(prop: Prop): string {
    if (prop.kind === 'wall') return '#a7b9ad';
    if (prop.kind === 'door') return '#b8d2a3';
    if (prop.kind === 'bed' || prop.kind === 'medical') return '#9aafc1';
    if (prop.kind === 'table' || prop.kind === 'counter') return '#b99a72';
    if (prop.kind === 'chair' || prop.kind === 'sofa') return '#829c85';
    if (prop.kind === 'plant') return '#77976d';
    return '#778d8d';
  }

  destroy() { this.resizeObserver.disconnect(); this.background.width = this.background.height = 0; this.element.remove(); }

  private setMinimized(value: boolean, persist = true) {
    this.element.classList.toggle('minimized', value);
    this.element.closest('.player-hud')?.classList.toggle('minimized', value);
    this.collapse.textContent = value ? '+' : '−';
    this.collapse.setAttribute('aria-label', value ? 'Expand HUD' : 'Minimize HUD');
    this.collapse.title = value ? 'Expand HUD' : 'Minimize HUD';
    if (persist) { try { localStorage.setItem(MINIMIZED_KEY, value ? '1' : '0'); } catch { /* storage unavailable */ } }
  }
}
