import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './store';
import type { WorldState } from '../shared/types';
import { Simulation } from '../shared/sim';

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
describe('durable town storage', () => {
  it('keeps sessions, a world and quota reservations across a server restart', () => {
    const folder = mkdtempSync(join(tmpdir(), 'indore-store-')); folders.push(folder);
    const filename = join(folder, 'world.sqlite');
    const first = new Store(filename);
    const state = { roomId: 'TOWN22', name: 'Saved town', minutes: 1250, players: { p1: { id: 'p1' } }, npcs: {} } as unknown as WorldState;
    first.save(state, 'command:p1:unique-purchase');
    const token = first.createSession(state.roomId, 'p1');
    first.reserve('project-a', 'model-a', '2026-12-07', 1450);
    first.close();
    const second = new Store(filename);
    expect(second.session(token)).toEqual({ roomId: 'TOWN22', playerId: 'p1' });
    expect(second.load('TOWN22')?.minutes).toBe(1250);
    expect(second.hasReceipt('command:p1:unique-purchase')).toBe(true);
    expect(second.hasReceipt('command:p1:another-purchase')).toBe(false);
    expect(second.usage('project-a', 'model-a', '2026-12-07')).toBe(1);
    expect(second.recent('project-a', 'model-a')).toHaveLength(1);
    expect(second.usage('project-a', 'model-a', '2026-12-08')).toBe(0);
    expect(second.session(token + 'invalid')).toBeUndefined();
    const raw = second.db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    expect(raw.token_hash).not.toContain(token);
    second.close();
  });
  it('isolates model and project budgets', () => {
    const store = new Store(':memory:');
    store.reserve('one', 'model', 'day', 200);
    expect(store.usage('two', 'model', 'day')).toBe(0);
    expect(store.usage('one', 'other-model', 'day')).toBe(0);
    store.close();
  });

  it('retains unresolved warrants, settled case history and adopted pets through SQLite restart', () => {
    const folder = mkdtempSync(join(tmpdir(), 'indore-records-')); folders.push(folder);
    const filename = join(folder, 'world.sqlite'), first = new Store(filename);
    const sim = new Simulation(), player = sim.addPlayer('p1','Saved resident','female');
    sim.state.roomId = 'MEMO22'; sim.state.minutes = 2400;
    Object.assign(player,{zone:'town',x:50,y:30,wanted:2,online:false,suspendedAt:2400});
    player.crimeMemory = [
      {id:'served',kind:'robbery',at:1200,identified:true,witnessIds:['rajesh'],wantedPoints:1,resolvedAt:1500},
      {id:'open',kind:'assault',at:2350,identified:true,witnessIds:['imtiyaz'],wantedPoints:2},
    ];
    player.relationships.rajesh = {trust:10,affection:0,attraction:0,status:'acquaintance',memories:['I remember the earlier arrest.']};
    Object.assign(sim.state.animals[0],{owner:player.id,zone:'playerhome',x:10,y:15,homeZone:'playerhome',home:{x:10,y:15},interactionUntil:2402});
    const savedPlayer = structuredClone(player), savedPet = structuredClone(sim.state.animals[0]);
    first.save(sim.state); const token = first.createSession(sim.state.roomId,player.id); first.close();
    const second = new Store(filename), loaded = second.load('MEMO22')!;
    expect(second.session(token)).toEqual({roomId:'MEMO22',playerId:'p1'});
    expect(loaded.players.p1).toEqual(savedPlayer);
    expect(loaded.animals[0]).toEqual(savedPet);
    second.close();
  });
});
