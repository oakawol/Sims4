import { expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { WebSocket } from 'ws';
import { Simulation } from '../shared/sim';
import type { FoodOrder } from '../shared/types';
import { Store } from './store';

it('broadcasts NPC activity while keeping other residents’ individual deliveries private', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'indore-delivery-status-'));
  let server: ChildProcess | undefined, socket: WebSocket | undefined;
  try {
    const sim = new Simulation(); sim.addPlayer('p1', 'Delivery viewer', 'male'); sim.addPlayer('p2', 'Other player', 'female');
    sim.state.roomId = 'FOOD22'; sim.state.minutes = 2240; sim.state.speed = 0;
    const order = (id: string, customerId: string, status: FoodOrder['status'], createdAt = 2100): FoodOrder => ({
      id, customerId, playerId: customerId, item: 'poha', quantity: 1, total: 35, status, createdAt, updatedAt: 2200,
      expiresAt: 2500, destination: { x: 15, y: 20 }, destinationZone: 'playerhome',
    });
    sim.state.foodOrders = [order('npc-queued', 'rahul', 'queued'), order('npc-delivering', 'ananya', 'delivering', 1400),
      order('npc-delivered', 'vikram', 'delivered'), order('my-order', 'p1', 'preparing'), order('private-order', 'p2', 'delivered')];
    const filename = join(folder, 'world.sqlite'), store = new Store(filename);
    store.save(sim.state); const token = store.createSession(sim.state.roomId, 'p1'); store.close();
    const probe = createServer();
    await new Promise<void>(accept => probe.listen(0, '127.0.0.1', accept));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((accept, reject) => probe.close(error => error ? reject(error) : accept()));
    server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: process.cwd(), env: { ...process.env, DATA_FILE: filename, PORT: String(port), ZAI_API_KEY: '', KILO_API_KEY: '', GROQ_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_API_KEY: '' },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    await new Promise<void>((accept, reject) => {
      const timer = setTimeout(() => reject(new Error('Delivery fixture server did not start')), 12000);
      const read = (data: Buffer) => { if (data.toString().includes('Indore Life server listening')) { clearTimeout(timer); accept(); } };
      server!.stdout!.on('data', read); server!.once('error', reject);
    });
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Cookie: `indore_session=${token}` } });
    const packet = await new Promise<any>((accept, reject) => {
      const timer = setTimeout(() => reject(new Error('No delivery activity snapshot')), 12000);
      socket!.on('message', data => { const packet = JSON.parse(String(data)); if (packet.type === 'snapshot') { clearTimeout(timer); accept(packet); } });
      socket!.once('error', reject);
    });
    expect(packet.state.restaurantDeliverySummary).toEqual({ day: 1, queued: 1, preparing: 0, delivering: 1, deliveredToday: 1, orderedToday: 2 });
    expect(packet.state.foodOrders.map((entry: FoodOrder) => entry.id)).toEqual(['my-order']);
    expect(packet.state.foodOrders[0].customerId).toBe('p1');
  } finally {
    socket?.terminate();
    if (server && server.exitCode === null) {
      const stopped = new Promise<void>(accept => server!.once('exit', () => accept())); server.kill(); await stopped;
    }
    if (resolve(folder).startsWith(resolve(tmpdir()) + sep)) rmSync(folder, { recursive: true, force: true });
  }
}, 30000);
