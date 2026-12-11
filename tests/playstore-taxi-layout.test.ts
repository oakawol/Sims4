import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createState } from '../shared/world';
import { panTaxiMapByDrag, recenterTaxiMap, renderTaxi, resetTaxiUiState, taxiUiState, zoomTaxiMap } from '../client/taxi-ui';

const css = (f: string) => readFileSync(new URL(`../client/${f}`, import.meta.url), 'utf8');

describe('play store detail layout', () => {
  it('contains detail width so icon/text never clip left', () => {
    const s = css('play-store.css');
    expect(s).toContain('.ps-store,.ps-detail{color:#f1f5f9;width:100%;max-width:100%;min-width:0;overflow-x:clip}');
    expect(s).toContain('.ps-detail .app-download{flex:1 1 auto;min-width:0;max-width:100%}');
    expect(s).toContain('.ps-detail-head>div{flex:1;min-width:0}');
  });
});

describe('taxi map pan/zoom/recenter + route layout', () => {
  it('drag pans, zoom clamps, recenter resets', () => {
    resetTaxiUiState(); taxiUiState.mapViewW = 58; taxiUiState.mapViewH = 34;
    panTaxiMapByDrag({ x: 0, y: 0 }, 34, -19, { width: 340, height: 190 });
    expect(taxiUiState.mapPanX).toBeCloseTo(-5.8);
    expect(taxiUiState.mapPanY).toBeCloseTo(3.4);
    expect(taxiUiState.mapFollow).toBe(false);
    zoomTaxiMap(10); expect(taxiUiState.mapZoom).toBe(3.5);
    zoomTaxiMap(0.01); expect(taxiUiState.mapZoom).toBe(1);
    recenterTaxiMap();
    expect(taxiUiState).toMatchObject({ mapZoom: 1, mapPanX: 0, mapPanY: 0, mapFollow: true });
  });

  it('renders map controls and full-width pickup/drop + fare chip', () => {
    resetTaxiUiState();
    const state = createState(); state.minutes = 720;
    const player = Object.values(state.players)[0] || Object.values(state.npcs)[0];
    const html = renderTaxi(state as any, player as any);
    expect(html).toContain('data-taxi-map-viewport');
    expect(html).toContain('data-action="taxi-map-zoom-in"');
    expect(html).toContain('data-action="taxi-map-recenter"');
    const s = css('taxi-app.css');
    expect(s).toContain('grid-template-columns: 11px minmax(0,1fr)');
    expect(s).toContain('grid-column: 1 / -1');
    expect(s).not.toContain('grid-row: 1 / span 2');
  });

  it('clears stale pan/zoom when ride clears', () => {
    resetTaxiUiState();
    const state = createState(); state.minutes = 720;
    const player = Object.values(state.players)[0] || Object.values(state.npcs)[0];
    taxiUiState.lastRideId = 'old-ride';
    taxiUiState.mapZoom = 3; taxiUiState.mapPanX = 40; taxiUiState.mapFollow = false;
    renderTaxi(state as any, player as any);
    expect(taxiUiState).toMatchObject({ lastRideId: '', mapZoom: 1, mapPanX: 0, mapFollow: true });
  });
});
