import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { VEHICLE_CATALOGUE } from '../shared/vehicle-catalogue';
import { renderShowroomCatalogue } from '../client/showroom';

const css = readFileSync('client/shop-panel.css', 'utf8');

describe('shop panel scrolling', () => {
  it('panel receives pointer events so wheel/touch reach it, not the canvas', () => {
    // #ui is pointer-events:none; only buttons/inputs opt back in globally.
    expect(css).toMatch(/\.shop-panel\{[^}]*pointer-events:auto/);
  });

  it('content is a real scroll region inside the viewport-sized panel', () => {
    expect(css).toMatch(/\.shop-panel\{[^}]*max-height:calc\(100dvh/);
    expect(css).toMatch(/\.shop-panel-content\{[^}]*overflow-y:auto/);
    expect(css).toMatch(/\.shop-panel-content\{[^}]*min-height:0/);
    expect(css).toMatch(/\.shop-panel-content\{[^}]*overscroll-behavior:contain/);
    expect(css).toMatch(/\.shop-panel-content\{[^}]*touch-action:pan-y/);
    expect(css).toContain('.shop-panel-content::-webkit-scrollbar');
    expect(css).toMatch(/scrollbar-color:/);
  });

  it('mouse drag scrolls and does not swallow buy clicks', () => {
    const ts = readFileSync('client/shop-panel.ts', 'utf8');
    expect(ts).toContain("addEventListener('pointerdown'");
    expect(ts).toContain('content.scrollTop = startScroll - dy');
    expect(ts).toContain("closest('button,input,select,textarea,a')");
  });

  it('showroom cards are styled inside the panel, not only in the phone', () => {
    for (const cls of ['showroom-models', 'showroom-model', 'showroom-vehicle-art', 'showroom-price']) {
      expect(css).toContain(`.shop-panel .${cls}`);
    }
    expect(css).toMatch(/\.shop-panel \.showroom-vehicle-art\{[^}]*width:152px/);
  });

  it('all 7 vehicles render with reachable buy buttons in person', () => {
    const state = createState();
    const player = Object.values(state.players)[0] ?? Object.values(state.npcs)[0];
    const html = renderShowroomCatalogue(state, player as never, true);
    expect(VEHICLE_CATALOGUE).toHaveLength(7);
    for (const model of VEHICLE_CATALOGUE) {
      expect(html).toContain(`data-model-id="${model.id}"`);
      expect(html).toContain(model.name);
    }
    expect(html.match(/data-action="vehicle-purchase"/g)).toHaveLength(7);
    expect(html).not.toContain('Find the showroom');
    const ui = readFileSync('client/ui.ts', 'utf8');
    expect(ui).toContain('renderShowroomCatalogue(this.state, this.player, true)');
  });

  it('other long overlay panels scroll too', () => {
    const game = readFileSync('client/game.css', 'utf8');
    expect(game).toMatch(/\.help-panel\{[^}]*pointer-events:auto/);
    expect(game).toMatch(/\.person-panel\{[^}]*overflow-y:auto[^}]*pointer-events:auto/);
    const restaurant = readFileSync('client/restaurant-menu.css', 'utf8');
    expect(restaurant).toContain('pointer-events:auto');
    expect(restaurant).toContain('overflow:auto');
  });
});
