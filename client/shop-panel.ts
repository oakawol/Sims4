import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { SHOP_COUNTER_ZONES } from '../shared/counter-hint';
import { nightlifeVenue, venueHours } from '../shared/nightlife';
import './shop-panel.css';

export type ShopPanelKind = 'shop' | 'showroom' | 'tailor' | 'nightlife' | 'bank' | 'aid';

/** Which in-world panel (never the phone) an in-person counter opens. */
export function shopPanelKindForZone(zone: string | undefined): ShopPanelKind | undefined {
  if (!zone) return undefined;
  if (zone === 'bank') return 'bank';
  if (zone === 'community_aid') return 'aid';
  if (zone === 'showroom') return 'showroom';
  if (zone === 'tailor') return 'tailor';
  if (nightlifeVenue(zone)) return 'nightlife';
  if (SHOP_COUNTER_ZONES.has(zone)) return 'shop';
  return undefined;
}

/** Pressing E at the same counter again closes the panel. */
export function nextShopPanelState(
  current: { kind: ShopPanelKind; zone: string } | undefined,
  next: { kind: ShopPanelKind; zone: string },
): { kind: ShopPanelKind; zone: string } | undefined {
  return current?.kind === next.kind && current.zone === next.zone ? undefined : next;
}

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function shopPanelHeader(kind: ShopPanelKind, state: WorldState, player: Actor): { title: string; subtitle: string } {
  const zone = player.zone;
  const title = zone === 'town' ? 'Nagar Bank ATM' : building(zone)?.name || 'Local shop';
  const staff = [...Object.values(state.npcs), ...Object.values(state.players)]
    .find(a => a.id !== player.id && a.zone === zone && a.workplace === zone);
  const hours = kind === 'nightlife' ? venueHours(zone)
    : kind === 'bank' ? 'Banking hours · ATM always available'
    : kind === 'aid' ? 'Aid office · dormitory for unemployed residents'
    : kind === 'showroom' ? 'Sales counter · staff hours apply'
    : 'Staff hours and stock apply';
  return { title, subtitle: `${staff ? `${staff.name} serving` : 'Counter service'} · ${hours}` };
}

/**
 * In-world counter panel. E at a shop/showroom/tailor/bar/bank counter opens
 * this overlay, never the smartphone and never a Play Store download gate.
 * Content reuses the existing catalogue renderers, so buy buttons keep using
 * the same server commands (buy / vehiclePurchase / clothingBuy / buyDrink /
 * bank forms) handled by GameUI's delegated root handlers.
 */
export class ShopPanel {
  private element: HTMLElement;
  private state?: WorldState;
  private player?: Actor;
  private openState?: { kind: ShopPanelKind; zone: string };
  private renderKey = '';
  private suppressClick = false;
  private readonly openListener = (event: Event) => {
    const detail = (event as CustomEvent<{ kind?: ShopPanelKind; zone?: string }>).detail || {};
    this.open(detail.kind, detail.zone);
  };

  constructor(
    parent: HTMLElement,
    private renderContent: (kind: ShopPanelKind, state: WorldState, player: Actor) => string,
    private onToggle?: (open: boolean) => void,
  ) {
    this.element = document.createElement('section');
    this.element.id = 'shop-panel';
    this.element.className = 'shop-panel';
    this.element.setAttribute('aria-label', 'Shop counter');
    this.element.hidden = true;
    parent.append(this.element);
    this.element.addEventListener('click', event => {
      if (this.suppressClick) { this.suppressClick = false; event.preventDefault(); event.stopPropagation(); return; }
      if ((event.target as HTMLElement).closest('[data-shop-panel-close]')) {
        event.stopPropagation();
        this.close();
      }
    });
    // Drag-to-scroll for mouse users (wheel and touch pan natively now that
    // the panel receives pointer events). Drags starting on controls are
    // left alone so buy buttons and form fields keep working.
    this.element.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      const target = event.target as HTMLElement;
      const content = target.closest<HTMLElement>('.shop-panel-content');
      if (!content || target.closest('button,input,select,textarea,a')) return;
      const startY = event.clientY, startScroll = content.scrollTop;
      const move = (e: PointerEvent) => {
        const dy = e.clientY - startY;
        if (Math.abs(dy) > 5) this.suppressClick = true;
        content.scrollTop = startScroll - dy;
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.setTimeout(() => { this.suppressClick = false; }, 0);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    window.addEventListener('shop-panel', this.openListener);
  }

  get isOpen(): boolean { return !!this.openState; }

  open(kind?: ShopPanelKind, zone?: string): void {
    if (!this.state || !this.player) return;
    const resolvedZone = zone || this.player.zone;
    const resolvedKind = kind || shopPanelKindForZone(resolvedZone);
    if (!resolvedKind) return;
    this.openState = nextShopPanelState(this.openState, { kind: resolvedKind, zone: resolvedZone });
    this.renderKey = '';
    this.onToggle?.(!!this.openState);
    this.update(this.state, this.player);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = undefined;
    this.element.hidden = true;
    this.onToggle?.(false);
  }

  update(state: WorldState, player: Actor): void {
    this.state = state; this.player = player;
    if (this.openState && player.zone !== this.openState.zone && !(this.openState.kind === 'bank' && player.zone === 'town')) {
      this.openState = undefined;
      this.onToggle?.(false);
    }
    this.element.hidden = !this.openState;
    if (!this.openState) return;
    const html = this.renderContent(this.openState.kind, state, player);
    const header = shopPanelHeader(this.openState.kind, state, player);
    const key = `${this.openState.kind}:${this.openState.zone}:${header.subtitle}:${html}`;
    if (key === this.renderKey) return;
    const content = this.element.querySelector<HTMLElement>('.shop-panel-content');
    const scrollTop = content?.scrollTop || 0;
    const values = new Map<string, string>();
    this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[name],select[name]')
      .forEach(field => values.set(field.name, field.value));
    const focusedName = this.element.contains(document.activeElement)
      ? (document.activeElement as HTMLInputElement).name : undefined;
    this.renderKey = key;
    this.element.innerHTML = `<header class="shop-panel-header"><div><small>IN PERSON · NO PHONE NEEDED</small><h2>${esc(header.title)}</h2><p>${esc(header.subtitle)}</p></div><button type="button" class="shop-panel-close" data-shop-panel-close aria-label="Close shop panel">×</button></header><div class="shop-panel-content">${html}</div><footer class="shop-panel-footer">Scroll for more · Esc to close · walk away and it closes itself</footer>`;
    const nextContent = this.element.querySelector<HTMLElement>('.shop-panel-content');
    if (nextContent) nextContent.scrollTop = scrollTop;
    this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[name],select[name]').forEach(field => {
      const value = values.get(field.name);
      if (value !== undefined) field.value = value;
      if (field.name === focusedName) field.focus({ preventScroll: true });
    });
  }

  destroy(): void {
    window.removeEventListener('shop-panel', this.openListener);
    this.element.remove();
  }
}
