import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextShopPanelState, shopPanelKindForZone } from '../client/shop-panel';
import { VEHICLE_CATALOGUE } from '../shared/vehicle-economy';

describe('in-world shop panel routing', () => {
  it('E at every shop counter opens a panel kind, never the phone', () => {
    expect(shopPanelKindForZone('showroom')).toBe('showroom');
    expect(shopPanelKindForZone('grocer')).toBe('shop');
    expect(shopPanelKindForZone('pharmacy')).toBe('shop');
    expect(shopPanelKindForZone('gunshop')).toBe('shop');
    expect(shopPanelKindForZone('cafe')).toBe('shop');
    expect(shopPanelKindForZone('poha')).toBe('shop');
    expect(shopPanelKindForZone('tailor')).toBe('tailor');
    expect(shopPanelKindForZone('bank')).toBe('bank');
  });

  it('bar, pub and nightclub open the nightlife panel with no Play Store gate', () => {
    for (const zone of ['bar', 'pub', 'nightclub']) {
      expect(shopPanelKindForZone(zone)).toBe('nightlife');
    }
    const scene = readFileSync('client/scene.ts', 'utf8');
    const ui = readFileSync('client/ui.ts', 'utf8');
    expect(scene).toContain("kind:'nightlife'");
    expect(scene).not.toContain("new Event('open-nightlife')");
    expect(ui).not.toContain("navigate('nightlife')");
  });

  it('non-shop counters do not open a shop panel', () => {
    for (const zone of ['election_bhavan', 'hospital', 'police', 'office', 'town', undefined]) {
      expect(shopPanelKindForZone(zone)).toBeUndefined();
    }
  });

  it('pressing E again at the same counter closes the panel (movement returns)', () => {
    const open = nextShopPanelState(undefined, { kind: 'showroom', zone: 'showroom' });
    expect(open).toEqual({ kind: 'showroom', zone: 'showroom' });
    expect(nextShopPanelState(open, { kind: 'showroom', zone: 'showroom' })).toBeUndefined();
    expect(nextShopPanelState(open, { kind: 'shop', zone: 'grocer' })).toEqual({ kind: 'shop', zone: 'grocer' });
  });

  it('scene dispatches shop-panel events and ui never opens the phone for them', () => {
    const scene = readFileSync('client/scene.ts', 'utf8');
    const ui = readFileSync('client/ui.ts', 'utf8');
    for (const kind of ['shop', 'showroom', 'tailor', 'nightlife', 'bank']) {
      expect(scene).toContain(`kind:'${kind}'`);
    }
    expect(scene).not.toContain("'open-shop'");
    expect(scene).not.toContain("'showroom-catalogue'");
    expect(scene).not.toContain("'open-bank'");
    expect(ui).toContain('this.shopPanel.isOpen) this.shopPanel.close()');
    expect(ui).toContain("dispatch('game-move', { dx: 0, dy: 0 })");
  });

  it('buy buttons keep the existing server commands', () => {
    const ui = readFileSync('client/ui.ts', 'utf8');
    expect(ui).toContain("{ type: 'buy', item: target.dataset.item, quantity: 1 }");
    expect(ui).toContain("case 'vehicle-purchase'");
    expect(ui).toContain("{ type:'vehiclePurchase',modelId }");
    expect(ui).toContain("{type:'buyDrink',item:target.dataset.item,quantity:1");
    expect(ui).toContain("case 'clothing-buy'");
    expect(readFileSync('client/nightlife-ui.ts', 'utf8')).toContain('data-action="buy-drink"');
    expect(readFileSync('client/nightlife-ui.ts', 'utf8')).toContain('data-action="book-taxi-home"');
  });

  it('showroom panel lists every catalogue model', () => {
    const showroom = readFileSync('client/showroom.ts', 'utf8');
    expect(showroom).toMatch(/VEHICLE_CATALOGUE\.(map|filter)/);
    expect(VEHICLE_CATALOGUE.length).toBeGreaterThanOrEqual(7);
    expect(new Set(VEHICLE_CATALOGUE.map(model => model.id)).size).toBe(VEHICLE_CATALOGUE.length);
  });
});
