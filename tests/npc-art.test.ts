import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { npcAppearance, npcStyle, NPC_SPRITE_SOURCES } from '../client/npc-art';
import { createState } from '../shared/world';

describe('downloaded resident art', () => {
  it('keeps every downloaded layer available at its runtime URL', () => {
    for (const url of Object.values(NPC_SPRITE_SOURCES)) expect(existsSync(resolve('public', url.slice(1))), url).toBe(true);
  });

  it('gives workplaces distinct clothing while preserving player art', () => {
    const state=createState();
    for(const id of ['rajesh','kavita','manav','aparna','imtiyaz']) expect(npcStyle(state.npcs[id]),id).toBe('police');
    expect(npcStyle(state.npcs.viren)).toBe('medical');
    expect(npcStyle(state.npcs.aditi)).toBe('office');
    expect(npcStyle(state.npcs.anil)).toBe('workwear');
    expect(npcStyle(state.npcs.ajay)).toBe('civilian');
    expect(npcStyle({...state.npcs.rajesh,online:true})).toBeUndefined();
    expect(npcStyle({...state.npcs.rajesh,online:false})).toBeUndefined();
  });

  it('invalidates world and portrait art when a resident changes clothes or work', () => {
    const actor=createState().npcs.manav, original=npcAppearance(actor);
    expect(npcAppearance({...actor,color:0x005577})).not.toBe(original);
    expect(npcAppearance({...actor,job:'Doctor'})).not.toBe(original);
    expect(npcAppearance({...actor,skin:0xc9946e})).not.toBe(original);
    expect(npcAppearance({...actor,online:false})).toBeUndefined();
  });
});
