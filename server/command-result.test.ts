import { expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { WebSocket } from 'ws';
import { Simulation } from '../shared/sim';
import type { AcknowledgedCommand, CommandResult, WorldState } from '../shared/types';
import { Store } from './store';

const waitFor = <T>(read: () => T | undefined, label = 'an acknowledged action', timeoutMs = 60000): Promise<T> => new Promise((accept, reject) => {
  const deadline = Date.now() + timeoutMs;
  const poll = () => {
    let value: T | undefined;
    try { value = read(); } catch (error) { reject(error); return; }
    if (value !== undefined) return accept(value);
    if (Date.now() >= deadline) return reject(new Error(`Timed out waiting for ${label}`));
    setTimeout(poll, 15);
  };
  poll();
});

function fixture(setup?: (store: Store, state: WorldState) => void) {
  const folder = mkdtempSync(join(tmpdir(), 'indore-command-result-'));
  const filename = join(folder, 'world.sqlite');
  const sim = new Simulation(), player = sim.addPlayer('p1', 'Acknowledgment tester', 'female');
  sim.state.roomId = 'ACK222'; sim.state.minutes = 600; sim.state.speed = 0; sim.state.eventsEnabled = false;
  player.cash = 10000;
  sim.state.workEmails = [{ id: 'manager-email', playerId: player.id, subject: 'Shift', body: 'Please reply.', at: 600, kind: 'assignment', source: 'authored', needsReply: true }];
  const store = new Store(filename);
  store.save(sim.state); const token = store.createSession(sim.state.roomId, player.id);
  setup?.(store, sim.state); store.close();
  // Never load the developer's dotenv file or use their database/server ports.
  const dotenv = join(folder, 'empty.env'); writeFileSync(dotenv, '');
  let server: ChildProcess | undefined, socket: WebSocket | undefined, port = 0;
  const packets: any[] = [];
  const latest = () => packets.filter(packet => packet.type === 'snapshot').at(-1);
  const closeSocket = async () => {
    if (!socket || socket.readyState === WebSocket.CLOSED) return;
    const closed = new Promise<void>(accept => socket!.once('close', () => accept()));
    socket.close(); await closed;
  };
  const connect = async () => {
    packets.length = 0;
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Cookie: `indore_session=${token}` } });
    socket.on('message', data => {
      const packet = JSON.parse(data.toString());
      // Movement/pong frames are not asserted; retaining every 20 Hz
      // movement packet and every ~600 KB snapshot for the whole test
      // makes the harness itself the bottleneck under parallel load.
      if (packet.type === 'movement' || packet.type === 'pong') return;
      packets.push(packet);
      if (packet.type === 'snapshot') {
        let kept = 0;
        for (let i = packets.length - 1; i >= 0; i--) {
          if (packets[i].type !== 'snapshot') continue;
          if (++kept > 3) packets[i].state = undefined;
        }
      }
    });
    await new Promise<void>((accept, reject) => { socket!.once('open', accept); socket!.once('error', reject); });
    await waitFor(() => latest(), 'the first snapshot after connect');
  };
  const start = async () => {
    const probe = createServer();
    await new Promise<void>(accept => probe.listen(0, '127.0.0.1', accept));
    port = (probe.address() as { port: number }).port;
    await new Promise<void>((accept, reject) => probe.close(error => error ? reject(error) : accept()));
    server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: process.cwd(),
      env: { ...process.env, DATA_FILE: filename, PORT: String(port), DOTENV_CONFIG_PATH: dotenv, DOTENV_CONFIG_QUIET: 'true', ZAI_API_KEY: '', KILO_API_KEY: '', GROQ_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_API_KEY: '', GOOGLE_GENERATIVE_AI_API_KEY: '', CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let logs = '';
    server.stdout!.on('data', data => { logs += data; });
    server.stderr!.on('data', data => { logs += data; });
    await waitFor(() => {
      if (server!.exitCode !== null) throw new Error(`Fixture server exited: ${logs}`);
      return logs.includes('Indore Life server listening') ? true : undefined;
    }, 'the fixture server to start', 120000);
    await connect();
  };
  const stop = async () => {
    await closeSocket();
    if (server && server.exitCode === null) {
      const stopped = new Promise<void>(accept => server!.once('exit', () => accept()));
      server.kill(); await stopped;
    }
  };
  const command = (command: Record<string, unknown>, requestId?: string) => socket!.send(JSON.stringify({ type: 'command', command, requestId }));
  const request = async (action: AcknowledgedCommand, requestId: string) => {
    const start = packets.length;
    command(action, requestId);
    const result = await waitFor(() => packets.slice(start).find(packet => packet.type === 'commandResult' && packet.requestId === requestId), `commandResult ${requestId}`) as CommandResult;
    const index = packets.indexOf(result);
    const before = packets.slice(start, index).filter(packet => packet.type === 'snapshot').at(-1);
    expect(before, 'the updated snapshot must arrive before its acknowledgment').toBeDefined();
    return { result, state: before.state as WorldState };
  };
  // A fixed ping count can be spread over more than the limiter's
  // one-second window on a loaded machine and never trip it. Flood in
  // small batches until the server itself reports limiting.
  const floodUntilLimited = async () => {
    const start = packets.length;
    const limited = () => packets.slice(start).some(packet => packet.type === 'notice' && /Too many actions/.test(packet.text));
    for (let sent = 0; sent < 2000 && !limited(); sent += 25) {
      for (let i = 0; i < 25; i++) socket!.send(JSON.stringify({ type: 'ping' }));
      await new Promise(accept => setTimeout(accept, 25));
    }
    await waitFor(() => limited() ? true : undefined, 'the rate limiter to trip');
  };
  // Even then, the window can expire before the next command is handled
  // when the machine is overloaded. Callers pass an action that is
  // rejected without side effects if it slips through (invalid dish or
  // email), and retry with fresh request IDs until one is rate-limited;
  // that final request ID is the one whose replay is verified.
  const rateLimitedRequest = async (action: AcknowledgedCommand, baseId: string) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      await floodUntilLimited();
      const requestId = `${baseId}-${attempt}`;
      const outcome = await request(action, requestId);
      if (!outcome.result.ok && outcome.result.text?.includes('Too many actions')) return { ...outcome, requestId };
    }
    throw new Error(`No rate-limited result for ${baseId} after 20 attempts`);
  };
  return {
    filename, start, stop, latest, command, request, floodUntilLimited, rateLimitedRequest,
    ping: () => socket!.send(JSON.stringify({ type: 'ping' })),
    reconnect: async () => { await closeSocket(); await connect(); },
    dispose: async () => {
      await stop();
      if (resolve(folder).startsWith(resolve(tmpdir()) + sep)) rmSync(folder, { recursive: true, force: true });
    },
  };
}

it('migrates legacy receipts and commits immutable command results atomically through restart and cleanup', () => {
  const folder = mkdtempSync(join(tmpdir(), 'indore-command-store-')), filename = join(folder, 'world.sqlite');
  let store: Store | undefined;
  try {
    const state = { roomId: 'STORE2', minutes: 600, players: {}, npcs: {} } as WorldState;
    const legacy = new Database(filename);
    legacy.exec('CREATE TABLE rooms (id TEXT PRIMARY KEY, state TEXT NOT NULL, saved_at INTEGER NOT NULL); CREATE TABLE action_receipts (id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), created_at INTEGER NOT NULL)');
    legacy.prepare('INSERT INTO rooms VALUES(?,?,?)').run(state.roomId, JSON.stringify(state), 0);
    legacy.prepare('INSERT INTO action_receipts VALUES(?,?,?)').run('legacy', state.roomId, 0); legacy.close();
    store = new Store(filename);
    expect(store.hasReceipt('legacy')).toBe(true);
    expect(store.receiptResult('legacy')).toBeUndefined();
    const result: CommandResult = { type: 'commandResult', requestId: 'saved', ok: true, text: 'Order accepted.' };
    store.save(state, 'command:p1:saved', result);
    store.save(state, 'command:p1:saved', { ...result, ok: false });
    expect(store.receiptResult('command:p1:saved')).toEqual(result);
    store.db.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON action_receipts WHEN NEW.id='fail' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
    state.minutes = 700;
    expect(() => store!.save(state, 'fail', { ...result, requestId: 'fail' })).toThrow('fixture failure');
    expect(store.load(state.roomId)?.minutes).toBe(600);
    expect(store.hasReceipt('fail')).toBe(false);
    store.db.prepare('UPDATE action_receipts SET created_at=0').run();
    store.cleanup([], Date.now());
    expect(store.hasReceipt('command:p1:saved')).toBe(true);
    store.close(); store = new Store(filename);
    expect(store.receiptResult('command:p1:saved')).toEqual(result);
    expect(store.load(state.roomId)?.minutes).toBe(600);
  } finally {
    store?.close();
    if (resolve(folder).startsWith(resolve(tmpdir()) + sep)) rmSync(folder, { recursive: true, force: true });
  }
});

it('replays successful food and email results over real WebSockets after reconnect and server restart without repeating effects', async () => {
  const test = fixture();
  try {
    await test.start();
    test.command({ type: 'time', speed: 1 });
    await waitFor(() => test.latest()?.state.speed === 1 ? true : undefined);
    const food = await test.request({ type: 'foodOrder', item: 'poha', quantity: 1 }, 'food-once');
    expect(food.result.ok, food.result.text).toBe(true);
    expect(food.state.foodOrders).toHaveLength(1);
    expect(food.state.players.p1.cash).toBe(10000 - food.state.foodOrders![0].total);
    test.command({ type: 'time', speed: 0 });
    await waitFor(() => test.latest()?.state.speed === 0 ? true : undefined);
    const mail = await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'I received your assignment.' }, 'mail-once');
    expect(mail.result.ok, mail.result.text).toBe(true);
    const playerReplies = (state: WorldState) => state.workEmails!.find(email => email.id === 'manager-email')!.replies!.filter(reply => reply.from === 'player');
    expect(playerReplies(mail.state)).toHaveLength(1);
    await test.reconnect();
    const reconnect = await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'This changed retry must not append.' }, 'mail-once');
    expect(reconnect.result).toEqual(mail.result);
    expect(playerReplies(reconnect.state)).toHaveLength(1);
    const foodReconnect = await test.request({ type: 'foodOrder', item: 'pizza' }, 'food-once');
    expect(foodReconnect.result).toEqual(food.result);
    expect(foodReconnect.state.foodOrders).toHaveLength(1);
    expect(foodReconnect.state.players.p1.cash).toBe(food.state.players.p1.cash);
    await test.stop();
    // Completing the first order makes another food command valid, exposing replay bugs.
    const store = new Store(test.filename), state = store.load('ACK222')!;
    state.foodOrders![0].status = 'delivered'; state.speed = 1;
    store.save(state); store.close();
    await test.start();
    const foodReplay = await test.request({ type: 'foodOrder', item: 'pizza', quantity: 2 }, 'food-once');
    expect(foodReplay.result).toEqual(food.result);
    expect(foodReplay.state.foodOrders).toHaveLength(1);
    expect(foodReplay.state.players.p1.cash).toBe(food.state.players.p1.cash);
    const mailReplay = await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'This restart retry must not append.' }, 'mail-once');
    expect(mailReplay.result).toEqual(mail.result);
    expect(playerReplies(mailReplay.state)).toHaveLength(1);
  } finally { await test.dispose(); }
}, 180000);

it('persists rejected, legacy, rate-limited and failed-save results without charging or appending replies on retry', async () => {
  const test = fixture((store, state) => {
    store.save(state, 'command:p1:legacy-food');
    store.db.exec(`CREATE TRIGGER reject_success BEFORE INSERT ON action_receipts
      WHEN NEW.id='command:p1:save-error' AND json_extract(NEW.resultJSON,'$.ok')=1
      BEGIN SELECT RAISE(ABORT,'fixture receipt failure'); END`);
  });
  try {
    await test.start();
    const rejected = await test.request({ type: 'foodOrder', item: 'poha' }, 'paused-food');
    expect(rejected.result).toMatchObject({ ok: false, text: expect.stringMatching(/paused/) });
    test.command({ type: 'time', speed: 1 });
    await waitFor(() => test.latest()?.state.speed === 1 ? true : undefined);
    const corrected = await test.request({ type: 'foodOrder', item: 'poha' }, 'paused-food');
    expect(corrected.result).toEqual(rejected.result);
    expect(corrected.state.foodOrders).toHaveLength(0);
    const legacy = await test.request({ type: 'foodOrder', item: 'poha' }, 'legacy-food');
    expect(legacy.result).toMatchObject({ ok: false, text: expect.stringMatching(/already received.*Check/) });
    expect(legacy.state.foodOrders).toHaveLength(0);
    const saveError = await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'This must roll back.' }, 'save-error');
    expect(saveError.result.ok).toBe(false);
    expect(saveError.state.workEmails!.find(email => email.id === 'manager-email')!.replies).toBeUndefined();
    expect((await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'Retry.' }, 'save-error')).result).toEqual(saveError.result);
    // Invalid dish/email: attempts that slip past the limiter on an
    // overloaded machine are rejected without charging or appending.
    const foodLimit = await test.rateLimitedRequest({ type: 'foodOrder', item: 'not-a-dish' }, 'limited-food');
    const mailLimit = await test.rateLimitedRequest({ type: 'workEmailReply', emailId: 'not-an-email', text: 'Too many actions.' }, 'limited-mail');
    const limitedAt = Date.now();
    expect(foodLimit.result).toMatchObject({ ok: false, text: expect.stringContaining('Too many actions') });
    expect(mailLimit.result).toMatchObject({ ok: false, text: expect.stringContaining('Too many actions') });
    await waitFor(() => Date.now() - limitedAt > 1600 ? true : undefined);
    const replay = await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'The limiter has cleared.' }, mailLimit.requestId);
    expect(replay.result).toEqual(mailLimit.result);
    expect(replay.state.workEmails!.find(email => email.id === 'manager-email')!.replies).toBeUndefined();
    expect(replay.state.players.p1.cash).toBe(10000);
    expect(replay.state.foodOrders).toHaveLength(0);
    expect((await test.request({ type: 'workEmailReply', emailId: 'manager-email', text: 'A new request can succeed.' }, 'fresh-mail')).result.ok).toBe(true);
  } finally { await test.dispose(); }
}, 180000);

it('durably replays relationship acceptance and joint withdrawals while hiding unrelated social and money state',async()=>{
 const test=fixture((store,state)=>{
   state.speed=1;
   const p=state.players.p1,n=state.npcs.rahul;
   n.shift=undefined;n.npcRoster=Array(7).fill(null);n.role=undefined;n.workplace='';
   n.home=p.home;n.zone=p.zone;n.x=p.x;n.y=p.y;n.activity='Idle';n.age=p.age=25;
   // Keep Rahul beside the player for the proximity-gated acceptance:
   // at 1x his morning-toilet and darshan routines otherwise walk him
   // away within the first game minute, before the request can land.
   n.engagedUntil=600+1440;n.needs={energy:90,health:100,hunger:90,hygiene:90,social:90,water:90};
   n.morningRoutine={day:0,step:5,done:true};n.lastWorshipDay=0;
   n.relationships={};p.relationships={};n.marriedTo=undefined;p.marriedTo=undefined;
   state.invitations=[{id:'dating-once',fromId:n.id,toId:p.id,kind:'dating',createdAt:600,expiresAt:600+1440,night:0,status:'pending'},
     {id:'hidden-invitation',fromId:'vikram',toId:'isha',kind:'dating',createdAt:600,expiresAt:600+1440,night:0,status:'pending'}];
   state.jointAccounts={shared:{id:'shared',memberIds:[p.id,n.id],balance:500,active:true,createdAt:600,transactions:[]},
     hidden:{id:'hidden',memberIds:['vikram','isha'],balance:9876,active:true,createdAt:600,transactions:[]}};
   p.jointAccountId=n.jointAccountId='shared';store.save(state);
 });
 try {
   await test.start();
   const accepted=await test.request({type:'invitationRespond',invitationId:'dating-once',accept:true},'dating-response');
   expect(accepted.result.ok, accepted.result.text).toBe(true);
   expect(accepted.state.invitations?.find(v=>v.id==='dating-once')?.status).toBe('accepted');
   expect(accepted.state.players.p1.relationships.rahul.status).toBe('dating');
   expect(accepted.state.invitations?.some(v=>v.id==='hidden-invitation')).toBe(false);
   expect(accepted.state.jointAccounts?.hidden).toBeUndefined();
   const withdrawn=await test.request({type:'jointTransfer',accountId:'shared',action:'withdraw',amount:125},'withdraw-once');
   expect(withdrawn.result.ok, withdrawn.result.text).toBe(true);
   expect(withdrawn.state.jointAccounts?.shared.balance).toBe(375);
   expect(withdrawn.state.jointAccounts?.shared.transactions.filter(t=>t.reason==='Joint withdrawal')).toHaveLength(1);
   expect(withdrawn.state.players.p1.cash).toBe(10125);
   await test.reconnect();
   for(const replay of [
     await test.request({type:'invitationRespond',invitationId:'dating-once',accept:false},'dating-response'),
     await test.request({type:'jointTransfer',accountId:'shared',action:'withdraw',amount:300},'withdraw-once'),
   ]) {
     expect(replay.state.jointAccounts?.shared.balance).toBe(375);
     expect(replay.state.players.p1.cash).toBe(10125);
     expect(replay.state.invitations?.find(v=>v.id==='dating-once')?.status).toBe('accepted');
   }
   await test.stop();await test.start();
   const moneyReplay=await test.request({type:'jointTransfer',accountId:'shared',action:'withdraw',amount:300},'withdraw-once');
   const relationshipReplay=await test.request({type:'invitationRespond',invitationId:'dating-once',accept:false},'dating-response');
   expect(moneyReplay.result).toEqual(withdrawn.result);expect(relationshipReplay.result).toEqual(accepted.result);
   expect(moneyReplay.state.jointAccounts?.shared.balance).toBe(375);
   expect(moneyReplay.state.jointAccounts?.shared.transactions.filter(t=>t.reason==='Joint withdrawal')).toHaveLength(1);
   expect(moneyReplay.state.players.p1.cash).toBe(10125);
   expect(relationshipReplay.state.players.p1.relationships.rahul.status).toBe('dating');
   expect(relationshipReplay.state.jointAccounts?.hidden).toBeUndefined();
 }finally{await test.dispose();}
},180000);
