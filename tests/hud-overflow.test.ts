import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = (name: string) => readFileSync(new URL(`../client/${name}`, import.meta.url), 'utf8');
const rule = (sheet: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sheet.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `missing rule ${selector}`).toBeTruthy();
  return match![1];
};

describe('HUD panel text containment', () => {
  it('wraps the full vehicle name inside the card instead of clipping it', () => {
    const sheet = css('vehicle-hud.css');
    expect(rule(sheet, '.vehicle-hud-name')).toContain('minmax(0, 1fr)');
    const name = rule(sheet, '.vehicle-hud-name strong');
    expect(name).toContain('min-width: 0');
    expect(name).toContain('white-space: normal');
    expect(name).toContain('overflow-wrap: anywhere');
    expect(name).not.toContain('nowrap');
  });

  it('keeps meters, warning and service button within the panel', () => {
    const sheet = css('vehicle-hud.css');
    expect(rule(sheet, '.vehicle-meter')).toContain('minmax(0, 1fr)');
    expect(rule(sheet, '.vehicle-hud-warning')).toContain('overflow-wrap: anywhere');
    const button = rule(sheet, '.vehicle-hud-refuel');
    expect(button).toContain('width: 100%');
    expect(button).toContain('white-space: normal');
    expect(rule(sheet, '.vehicle-repair-progress')).toContain('minmax(0, 1fr)');
  });

  it('contains long player name, role and activity labels', () => {
    const sheet = css('game.css');
    expect(sheet).toContain('width: min(232px, calc(100vw - 32px))');
    expect(sheet).toContain('overflow-x: hidden');
    const activity = rule(sheet, '.player-hud .activity-line > span:last-child');
    expect(activity).toContain('min-width: 0');
    expect(activity).toContain('white-space: normal');
    expect(activity).toContain('overflow-wrap: anywhere');
    expect(sheet).toContain('.player-hud .life-card-heading > div:nth-child(2) { flex: 1 1 auto; min-width: 0; }');
  });

  it('keeps minimap title, destination and instruction readable', () => {
    const game = css('game.css');
    const minimap = css('minimap.css');
    expect(game).toContain('.player-hud-map .minimap-stage { height: 104px; }');
    expect(rule(minimap, '.minimap-title')).toContain('min-width: 0');
    expect(rule(minimap, '.minimap-destination > strong')).toContain('min-width: 0');
    const instruction = rule(minimap, '.minimap-instruction');
    expect(instruction).toContain('overflow-wrap: anywhere');
    expect(instruction).not.toContain('nowrap');
  });
});
