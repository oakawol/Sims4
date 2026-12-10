import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ui = readFileSync(new URL('../client/ui.ts', import.meta.url), 'utf8');
const bagCss = readFileSync(new URL('../client/bag-panel.css', import.meta.url), 'utf8');

describe('HUD Bag / Map / Phone actions', () => {
  it('renders three distinct footer buttons with distinct actions', () => {
    expect(ui).toContain('class="inventory-toggle" data-action="inventory"');
    expect(ui).toContain('class="town-view-toggle" data-action="town-view"');
    expect(ui).toContain('class="phone-toggle" data-action="phone"');
    expect(ui).toContain('aria-controls="bag-panel"');
    expect(ui).toContain('aria-controls="phone-wrap"');
  });

  it('bag opens its own panel, never the phone inventory app', () => {
    expect(ui).toContain('id="bag-panel"');
    expect(ui).toContain("case 'inventory': this.toggleBag(); break;");
    expect(ui).not.toContain('toggleInventory');
    expect(ui).not.toContain("navigate('inventory')");
    // Opening one panel closes the other so they never stack.
    expect(ui).toContain('if (open && this.phoneOpen) this.togglePhone(false);');
    expect(ui).toContain('if (open && this.bagOpen) this.toggleBag(false);');
  });

  it('map closes bag and phone before toggling town view', () => {
    expect(ui).toContain("case 'town-view': if (this.bagOpen) this.toggleBag(false); if (this.phoneOpen) this.togglePhone(false); dispatch('toggle-town-view'); break;");
  });

  it('keyboard shortcuts are distinct: I bag, P phone, Escape closes bag first', () => {
    expect(ui).toContain("e.key.toLowerCase() === 'i') { e.preventDefault(); this.toggleBag(); }");
    expect(ui).toContain("e.key.toLowerCase() === 'p')");
    expect(ui).toContain('else if (this.bagOpen) this.toggleBag(false); else if (this.phoneOpen) this.togglePhone(false);');
  });

  it('HUD toggles are not disabled by the pending-button lockout', () => {
    expect(ui).toContain("!['app','phone-home','phone','inventory','town-view','help'].includes(action)");
  });

  it('footer sits above panels and only its buttons capture clicks', () => {
    expect(bagCss).toContain('.game-ui .game-footer { z-index: 80; pointer-events: none; }');
    expect(bagCss).toContain('.game-ui .game-footer > button { pointer-events: auto;');
    expect(bagCss).toContain('z-index: 65;');
    expect(bagCss).toContain('pointer-events: auto; isolation: isolate;');
  });
});
