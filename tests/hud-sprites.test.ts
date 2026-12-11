import { describe, expect, it } from 'vitest';
import { characterAppearanceKey, characterDescriptor, paintCharacterSheet, SPRITE_VERSION } from '../client/character-sprites';
import { formatNameplate, NAMEPLATE_MAX_CHARS, NAMEPLATE_STYLE, nameplateAlpha } from '../client/nameplate';
import { refreshAllNpcSprites } from '../shared/sprite-refresh';
import type { Actor, WorldState } from '../shared/types';

const actor = (patch: Partial<Actor>): Actor => ({
  id: 'npc_test', name: 'Test Person', gender: 'male', zone: 'town', home: 'home', job: 'Unemployed',
  workplace: '', color: 0x3366aa, skin: 0xc68863, hair: 0x201510, facing: 'down', activity: 'Idle',
  cash: 0, bank: 0, needs: {} as Actor['needs'], inventory: {}, relationships: {}, contacts: [],
  wanted: 0, jailUntil: 0, hospitalUntil: 0, x: 0, y: 0, ...patch,
} as Actor);

describe('Stardew-style character sprites', () => {
  it.each([
    [{ job: 'Mandir Pujari' }, 'poojari'], [{ job: 'Police officer' }, 'police'],
    [{ job: 'Doctor' }, 'doctor'], [{ job: 'Teacher' }, 'teacher'],
    [{ ageGroup: 'kid' as const }, 'kid'], [{ ageGroup: 'teen' as const }, 'teen'],
    [{ ageGroup: 'elder' as const }, 'elder'], [{ gang: 'malwa' }, 'gang'],
  ])('role %o -> %s with directional frames + portrait', (patch, role) => {
    const d = characterDescriptor(actor(patch as Partial<Actor>));
    expect(d.role).toBe(role); expect(d.version).toBe(SPRITE_VERSION); expect(d.width).toBe(16);
    expect(d.frames).toHaveLength(24);
    for (const dir of ['right', 'up', 'left', 'down']) expect(d.frames.filter(f => f.startsWith(dir))).toHaveLength(6);
    expect(d.portrait).toContain(role);
  });
  it('kid 16x24, teen 16x28, adult 16x32', () => {
    expect(characterDescriptor(actor({ ageGroup: 'kid' })).height).toBe(24);
    expect(characterDescriptor(actor({ ageGroup: 'teen' })).height).toBe(28);
    expect(characterDescriptor(actor({ ageGroup: 'adult' })).height).toBe(32);
  });
  it('paints a full sheet and appearance key carries spriteVersion 3', () => {
    let rects = 0;
    const ctx = { fillStyle: '', fillRect: () => { rects++; } } as unknown as CanvasRenderingContext2D;
    paintCharacterSheet(ctx, actor({ job: 'Mandir Pujari', name: 'Pandit Ramesh Shastri' }), 'run');
    expect(rects).toBeGreaterThan(500);
    expect(characterAppearanceKey(actor({}))).toMatch(/^v3-/);
  });
  it('distinct roles get distinct palettes/portraits', () => {
    const a = characterDescriptor(actor({ job: 'Police officer' }));
    const b = characterDescriptor(actor({ job: 'Doctor' }));
    expect(a.palette.top).not.toBe(b.palette.top); expect(a.portrait).not.toBe(b.portrait);
  });
});

describe('compact nameplates', () => {
  it('truncates long names within bounds', () => {
    const text = formatNameplate('Pandit Ramesh Chandra Shastri Ji');
    expect(text.length).toBeLessThanOrEqual(NAMEPLATE_MAX_CHARS);
    expect(formatNameplate('Aviral', { self: true })).toBe('✦ Aviral');
    expect(formatNameplate('Anyone', { full: false })).toBe('•');
  });
  it('tight pill style + dimmed background NPCs', () => {
    expect(NAMEPLATE_STYLE.backgroundColor).toBe('rgba(12,18,28,0.68)');
    expect(NAMEPLATE_STYLE.offsetY).toBe(4);
    expect(nameplateAlpha(false, false)).toBe(.78); expect(nameplateAlpha(true, false)).toBe(1);
  });
});

describe('legacy save sprite refresh', () => {
  it('stamps spriteVersion=3 on every NPC and player', () => {
    const state = { npcs: { a: actor({ id: 'a' }), b: actor({ id: 'b', spriteVersion: 3 }) },
      players: { p: actor({ id: 'p', spriteVersion: 1 }) } } as unknown as WorldState;
    expect(refreshAllNpcSprites(state)).toBe(2);
    expect(state.npcs.a.spriteVersion).toBe(3); expect(state.players.p.spriteVersion).toBe(3);
    expect(refreshAllNpcSprites(state)).toBe(0);
  });
});
