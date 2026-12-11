import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { Simulation } from '../shared/sim.js';
import { TOWN } from '../shared/world.js';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import { managerWorkContext } from '../shared/employment.js';
import { applyNewsStories, collectNewsEvents, fallbackNewsStories } from '../shared/news-desk.js';
import { applyAiManifesto, electionAppData, electionPhaseAt } from '../shared/elections.js';
import { applyAiGramBatch, applyGramAutonomousActions, attachGramImage, ensureIndoreGram, fallbackGramAutonomous, getGramSocialContext, gramAiContext, gramAutonomousContext, gramLocation, gramViewCandidate, resolveGramDmReply } from '../shared/indoregram.js';
import { gramViewPrompt, pruneGramPhotoFiles, reserveGramImage, saveGramPhoto, serveGramPhoto } from './gram-photos.js';
import { ensureDating, resolveDatingReply } from '../shared/dating.js';
import { buildSmartAiContext } from '../shared/ai-context.js';
import { npcPersonaContext, shareRequestKind } from '../shared/npc-persona.js';
import { TYPING_BUBBLE_DELAY_MS, revealAtMs, typingMsForLength } from '../shared/typing-reveal.js';
import { PLAY_STORE_APPS, applyPlayStoreRefresh, ensurePlayStore, localPlayStoreRefresh, playStoreRefreshDue } from '../shared/play-store.js';
import type { AcknowledgedCommand, Actor, Command, CommandResult, Message, Notice, RestaurantDeliverySummary, WorkEmail, WorkEmailReply, WorldState } from '../shared/types.js';
import { Store, type Session } from './store.js';
import { TownAI, guardDirectAnswer } from './ai.js';
import { EventScheduler } from './event-scheduler.js';
import { canSendSnapshot, sendSnapshot } from './snapshot.js';
import { MovementEncoder } from '../shared/movement-sync.js';
import { applyTownDecision, townDecisionContext, townDecisionDue } from '../shared/town-decisions.js';
import { aiEligibleNpcIds, authoredAmbientLines, isNearOnlinePlayer, type BackgroundBatchKind } from '../shared/ai-quota.js';

type LiveRoom = { simulation: Simulation; peers: Map<string, WebSocket>; pendingNotices: Map<string, Notice[]>; changed: boolean; lastSave: number; lastEvent: number; eventPending: boolean; movement: Map<string, MovementEncoder> };
const store = new Store();
const ai = new TownAI(store);
const rooms = new Map<string, LiveRoom>();
const eventScheduler = new EventScheduler(context => ai.event(context), live => { save(live as LiveRoom); broadcast(live as LiveRoom); });
const socialJobs = new WeakMap<LiveRoom,{at:number;pending:boolean}>();
const ambientJobs = new WeakMap<LiveRoom,{at:number;pending:boolean}>();
const newsJobs = new WeakMap<LiveRoom,{at:number;pending:boolean}>();
const manifestoJobs = new WeakMap<LiveRoom,{electionDay:number;pending:boolean}>();
const playStoreJobs = new WeakMap<LiveRoom,{pending:boolean}>();
const gramJobs = new WeakMap<LiveRoom,{at:number;pending:boolean;dmPending?:boolean;autoAt?:number}>();
const gramImageJobs = new WeakMap<LiveRoom,{pending:boolean;attempted:Set<string>}>();
const datingJobs = new WeakMap<LiveRoom,{at:number;bioAt:number;pending:boolean}>();
const townDecisionJobs = new WeakMap<LiveRoom,{day:number;pending:boolean}>();
const workMailPending = new WeakSet<object>();
/** NPCs worth provider tokens: within 25 tiles of an online player, or
 *  in an active IndoreGram DM / DilSe thread with a player. Distant
 *  residents use authored templates instead (Phase 3 AI proximity). */
function nearNpcIds(state: WorldState): Set<string> {
  return aiEligibleNpcIds(state);
}
const limits = new Map<string, number[]>();
const staticRoot = resolve(process.cwd(), 'dist/client');
const server = createServer((req, res) => { void route(req, res).catch(error => {
  console.error('HTTP request failed:', error instanceof Error ? error.message : 'unknown error');
  if (!res.headersSent) json(res, 500, { error: 'The town server could not complete this request.' });
  else res.end();
}); });
const sockets = new WebSocketServer({ noServer: true, maxPayload: 12000, perMessageDeflate: { threshold: 1024 } });

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(data));
}
function send(ws: WebSocket, data: unknown): boolean {
  if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 1024 * 1024) return false;
  ws.send(JSON.stringify(data));
  return true;
}
/**
 * Small correlated replies (commandResult/chatComplete) must never be
 * dropped just because large snapshots are still queued: ws preserves
 * frame order, so the reply arrives after those snapshots, and the
 * client otherwise waits for its full reply timeout on an action that
 * already succeeded. Their volume is bounded by the request limiter.
 */
function sendControl(ws: WebSocket, data: unknown): boolean {
  if (ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(data));
  return true;
}
function limited(key: string, max: number, window = 60000): boolean {
  // Sliding window: a fixed window resets mid-burst, letting a second
  // full burst through immediately after the boundary. Rejected attempts
  // are not recorded, so the stored timestamps stay bounded by max.
  const now = Date.now();
  const hits = (limits.get(key) || []).filter(at => now - at < window);
  if (hits.length >= max) { limits.set(key, hits); return true; }
  hits.push(now); limits.set(key, hits);
  return false;
}
function tokenOf(req: IncomingMessage): string {
  const authorization = req.headers.authorization;
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7).trim();
  const cookie = req.headers.cookie?.split(';').find(value => value.trim().startsWith('indore_session='));
  return cookie ? cookie.trim().slice('indore_session='.length) : '';
}
function originAllowed(req: IncomingMessage): boolean {
  if (!req.headers.origin) return true;
  try {
    const origin = new URL(req.headers.origin);
    const allowed = [process.env.PUBLIC_ORIGIN, process.env.DEV_CLIENT_ORIGIN || 'http://localhost:5173', 'http://127.0.0.1:5173'].filter(Boolean);
    return allowed.includes(origin.origin) || origin.host === req.headers.host;
  } catch { return false; }
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.includes('application/json')) throw new Error('Send application/json');
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) { size += chunk.length; if (size > 8192) throw new Error('Request is too large'); chunks.push(Buffer.from(chunk)); }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid request');
  return value as Record<string, unknown>;
}
function room(id: string): LiveRoom | undefined {
  const existing = rooms.get(id); if (existing) return existing;
  const state = store.load(id); if (!state) return undefined;
  for (const player of Object.values(state.players)) player.online = false;
  const loaded = { simulation: new Simulation(state), peers: new Map<string, WebSocket>(), pendingNotices: new Map<string, Notice[]>(), changed: false, lastSave: Date.now(), lastEvent: Math.floor(state.minutes / 1440), eventPending: false, movement: new Map<string, MovementEncoder>() };
  rooms.set(id, loaded); return loaded;
}
function save(live: LiveRoom, receipt?: string, result?: CommandResult) { store.save(live.simulation.state, receipt, result); live.changed = false; live.lastSave = Date.now(); }
function playerName(input: unknown) {
  const name = typeof input === 'string' ? input.normalize('NFKC').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24) : '';
  if (name.length < 2) throw new Error('Choose a name with at least 2 characters.');
  return name;
}
function cookie(res: ServerResponse, token: string) {
  const secure = process.env.PUBLIC_ORIGIN?.startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `indore_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure}`);
}
function sessionResponse(res: ServerResponse, session: Session, token: string, status = 200) {
  cookie(res, token);
  json(res, status, { roomId: session.roomId, playerId: session.playerId, code: session.roomId, token });
}
async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://town.local');
  if (url.pathname.startsWith('/api/')) {
    if (!originAllowed(req)) return json(res, 403, { error: 'This origin cannot access the town.' });
    const ip = req.socket.remoteAddress || 'local';
    if (limited(`http:${ip}`, 150)) return json(res, 429, { error: 'Please wait before trying again.' });
    if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { ok: true, version: 1, rooms: (store.db.prepare('SELECT COUNT(*) AS count FROM rooms').get() as { count: number }).count, activeRooms: [...rooms.values()].filter(value => value.peers.size).length, aiEnabled: ai.enabled, ai: ai.status() });
    if (req.method === 'GET' && url.pathname === '/api/session') {
      const token = tokenOf(req); const session = store.session(token);
      if (!session || !room(session.roomId)?.simulation.state.players[session.playerId]) return json(res, 401, { error: 'No saved town session. Create a town or join a friend.' });
      return sessionResponse(res, session, token);
    }
    if (req.method === 'POST' && ['/api/rooms', '/api/rooms/join'].includes(url.pathname)) {
      if (limited(`join:${ip}`, 15)) return json(res, 429, { error: 'Too many town attempts. Try again in a minute.' });
      let data: Record<string, unknown>;
      try { data = await body(req); } catch (error) { return json(res, 400, { error: error instanceof Error ? error.message : 'Invalid request' }); }
      const joining = url.pathname.endsWith('/join');
      const code = typeof data.code === 'string' ? data.code.toUpperCase().replace(/\s/g, '').slice(0, 6) : '';
      if (joining && !/^[A-Z2-9]{6}$/.test(code)) return json(res, 400, { error: 'Enter your friend’s six-character town code.' });
      let live: LiveRoom;
      if (joining) {
        const found = room(code); if (!found) return json(res, 404, { error: 'That town was not found on this server.' });
        live = found;
        const token = tokenOf(req); const current = store.session(token);
        if (current?.roomId === code && live.simulation.state.players[current.playerId]) return sessionResponse(res, current, token);
        if (Object.keys(live.simulation.state.players).length >= 4) return json(res, 409, { error: 'This town already has four residents. Reconnect using your original browser/session.' });
      } else {
        let id = ''; const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        do { id = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(''); } while (rooms.has(id) || store.load(id));
        const simulation = new Simulation();
        simulation.state.roomId = id;
        simulation.state.name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 40) : 'Our Indore';
        live = { simulation, peers: new Map(), pendingNotices: new Map(), changed: true, lastSave: Date.now(), lastEvent: Math.floor(simulation.state.minutes / 1440), eventPending: false, movement: new Map<string, MovementEncoder>() };
        rooms.set(id, live);
      }
      let name: string;
      try { name = playerName(data.playerName); } catch (error) { return json(res, 400, { error: (error as Error).message }); }
      const id = `p_${randomBytes(9).toString('base64url')}`;
      const color = typeof data.color === 'number' && Number.isInteger(data.color) && data.color >= 0 && data.color <= 0xffffff ? data.color : 0xeab66c;
      live.simulation.addPlayer(id, name, data.gender === 'female' ? 'female' : 'male', color);
      live.simulation.setOnline(id, false);
      if (!live.simulation.state.hostId) live.simulation.state.hostId = id;
      save(live);
      const token = store.createSession(live.simulation.state.roomId, id);
      return sessionResponse(res, { roomId: live.simulation.state.roomId, playerId: id }, token, 201);
    }
    return json(res, 404, { error: 'Endpoint not found.' });
  }
  if (['GET', 'HEAD'].includes(req.method || 'GET') && await serveGramPhoto(req, res, url.pathname)) return;
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) return json(res, 405, { error: 'Method not allowed.' });
  let decoded: string; try { decoded = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'Invalid path' }); }
  const requested = resolve(staticRoot, `.${decoded}`);
  if (requested !== staticRoot && !requested.startsWith(staticRoot + sep)) return json(res, 403, { error: 'Invalid path' });
  let filename = requested;
  try { if (!(await stat(filename)).isFile()) filename = resolve(staticRoot, 'index.html'); } catch { filename = resolve(staticRoot, 'index.html'); }
  try {
    const bytes = await readFile(filename);
    const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
    res.writeHead(200, { 'Content-Type': mime[extname(filename)] || 'application/octet-stream', 'Cache-Control': extname(filename) === '.html' ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch { json(res, 503, { error: 'Game client is not built. Run npm run dev, or npm run build then npm start.' }); }
}

function queueNotices(live: LiveRoom) {
  const notices = live.simulation.notices.splice(0);
  for (const notice of notices) {
    const recipients = notice.playerId === '*'
      ? [...live.peers.keys()]
      : live.peers.has(notice.playerId) ? [notice.playerId] : [];
    for (const playerId of recipients) {
      const queue = live.pendingNotices.get(playerId) || [];
      queue.push(notice);
      if (queue.length > 120) queue.splice(0, queue.length - 120);
      live.pendingNotices.set(playerId, queue);
    }
  }
}
function flushNotices(live: LiveRoom) {
  queueNotices(live);
  for (const [playerId, ws] of live.peers) {
    const queue = live.pendingNotices.get(playerId);
    if (!queue) continue;
    while (queue.length && send(ws, { type: 'notice', text: queue[0].text, kind: queue[0].kind })) queue.shift();
    if (!queue.length) live.pendingNotices.delete(playerId);
  }
}
/**
 * 20 Hz compact position channel, capped at 12 KB per packet
 * (MOVEMENT_PACKET_MAX_BYTES in shared/movement-sync.ts). Each peer gets
 * its own encoder and packet: tuples are admitted by viewport priority
 * for that viewer (nearby, contacts, active incidents first), and tuples
 * dropped by the budget stay dirty in that viewer's encoder for the next
 * packet instead of being marked sent. A backpressured socket is not
 * encoded for at all, for the same reason. Encoders are kept across
 * reconnects (at most four players per room); the full snapshot sent on
 * connect covers poses while they were away.
 */
function broadcastMovement(live: LiveRoom) {
  if (!live.peers.size) return;
  for (const [playerId, ws] of live.peers) {
    if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 256 * 1024) continue;
    let encoder = live.movement.get(playerId);
    if (!encoder) { encoder = new MovementEncoder(); live.movement.set(playerId, encoder); }
    const packet = encoder.encode(live.simulation.state, false, playerId);
    if (packet.actors.length || packet.vehicles.length || packet.animals.length) {
      ws.send(JSON.stringify(packet));
    }
  }
  flushNotices(live);
}
function broadcast(live: LiveRoom, resultPlayerId?: string): boolean {
  queueNotices(live);
  const state = live.simulation.state, status = ai.status();
  let resultSnapshotSent = false;
  let summary: RestaurantDeliverySummary | undefined;
  for (const [playerId, ws] of live.peers) {
    if (!canSendSnapshot(ws)) continue;
    summary ||= npcDeliverySummary(state);
    if (sendSnapshot(ws, state, playerId, status, summary) && playerId === resultPlayerId) resultSnapshotSent = true;
  }
  flushNotices(live);
  return resultSnapshotSent;
}
/**
 * Deliver a correlated reply only after a snapshot containing its
 * effect. If the socket is backpressured (a snapshot is ~600 KB, so
 * two queued snapshots trip the 1 MB guard), retry until it drains
 * instead of silently dropping the reply; the client would otherwise
 * time out and retry an already-committed action. A replaced/closed
 * socket abandons the reply: the durable receipt replays it on the
 * next connection.
 */
function broadcastThenControl(live: LiveRoom, playerId: string, ws: WebSocket, packet: unknown) {
  const deadline = Date.now() + 35000;
  const attempt = () => {
    if (live.peers.get(playerId) !== ws || ws.readyState !== WebSocket.OPEN) return;
    if (canSendSnapshot(ws) && broadcast(live, playerId)) { sendControl(ws, packet); return; }
    if (Date.now() >= deadline) { sendControl(ws, packet); return; }
    setTimeout(attempt, 100).unref?.();
  };
  attempt();
}
/** Durable results let a reconnected client safely finish its original action. */
function acknowledgedCommand(ws: WebSocket, live: LiveRoom, playerId: string, command: AcknowledgedCommand, requestId: string, rateLimited: boolean) {
  requestId = requestId.slice(0, 80);
  const receipt = `command:${playerId}:${requestId}`;
  let rollback: WorldState | undefined;
  let result: CommandResult;
  try {
    if (store.hasReceipt(receipt)) {
      const saved = store.receiptResult(receipt);
      result = saved || { type: 'commandResult', requestId, ok: false, text: 'This action was already received. Check Food orders or Work email before trying again.' };
      // Older receipts carry no result; record a safe refusal without executing again.
      if (!saved) save(live, receipt, result);
    } else {
      if (rateLimited) result = { type: 'commandResult', requestId, ok: false, text: 'Too many actions. Slow down a little.' };
      else {
        rollback = structuredClone(live.simulation.state);
        result = live.simulation.commandResult(playerId, command, requestId);
      }
      save(live, receipt, result);
      rollback = undefined;
    }
  } catch {
    // A failed command/save must not leave a charge that a later retry can repeat.
    if (rollback) live.simulation = new Simulation(rollback);
    result = { type: 'commandResult', requestId, ok: false, text: 'That action could not be completed. Check its status before trying again.' };
    try { save(live, receipt, result); } catch { live.changed = true; }
  }
  // A slow socket receives the result only after its snapshot, never dropped.
  broadcastThenControl(live, playerId, ws, result);
  // Start the manager's AI reply immediately instead of waiting for a tick.
  if (command.type === 'workEmailReply' && result.ok) void enrichWorkMail(live).catch(() => {});
}
server.on('upgrade', (req, socket, head) => {
  if (!originAllowed(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
  const url = new URL(req.url || '/', 'http://town.local');
  const token = tokenOf(req);
  const session = url.pathname === '/ws' ? store.session(token) : undefined;
  const live = session ? room(session.roomId) : undefined;
  if (!session || !live || !live.simulation.state.players[session.playerId]) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
  sockets.handleUpgrade(req, socket, head, ws => connect(ws, session, live));
});
function connect(ws: WebSocket, session: Session, live: LiveRoom) {
  const { playerId } = session;
  const previous = live.peers.get(playerId);
  live.peers.set(playerId, ws);
  previous?.close(4002, 'Session opened in another tab');
  live.simulation.setOnline(playerId, true);
  if (!live.simulation.state.players[live.simulation.state.hostId]?.online) live.simulation.state.hostId = playerId;
  let alive = true;
  ws.on('pong', () => { alive = true; });
  const heartbeat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 20000);
  ws.on('error', () => { /* close handler persists disconnection */ });
  ws.on('close', () => {
    clearInterval(heartbeat);
    if (live.peers.get(playerId) !== ws) return;
    live.peers.delete(playerId);
    if (!live.peers.size) eventScheduler.suspend(live);
    live.simulation.setOnline(playerId, false);
    if (live.simulation.state.hostId === playerId && live.peers.size) live.simulation.state.hostId = live.peers.keys().next().value!;
    save(live); broadcast(live);
  });
  ws.on('message', raw => {
    // A replaced tab may still send frames while its close handshake is pending.
    // Only the current, open socket owns this resident's actions.
    if (live.peers.get(playerId) !== ws || ws.readyState !== WebSocket.OPEN) return;
    const rateLimited = limited(`ws:${playerId}`, 100, 1000);
    let value: unknown; try { value = JSON.parse(raw.toString()); } catch { return; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const packet = value as Record<string, unknown>;
    if (packet.type === 'command' && packet.command && typeof packet.command === 'object' && !Array.isArray(packet.command)
      && typeof packet.requestId === 'string') {
      const command = packet.command as Command;
      if (['foodOrder','workEmailReply','invitationRespond','relationship','dateCancel','moveOut','financialSharing','jointTransfer','emergencyCall'].includes(command.type)) {
        acknowledgedCommand(ws, live, playerId, command as AcknowledgedCommand, packet.requestId, rateLimited);
        return;
      }
    }
    if (rateLimited) {
      const error = 'Too many actions. Slow down a little.';
      if (packet.type === 'chat' && typeof packet.requestId === 'string') sendControl(ws, {type:'chatComplete',requestId:packet.requestId.slice(0,80),error});
      else send(ws, {type:'notice',text:error});
      return;
    }
    if (packet.type === 'command') {
      const command = packet.command;
      if (!command || typeof command !== 'object' || Array.isArray(command)) return;
      const action = command as Command;
      if (typeof action.type !== 'string' || action.type.length > 40) return;
      if (action.type === 'move') {
        if (typeof action.dx !== 'number' || !Number.isFinite(action.dx) || typeof action.dy !== 'number' || !Number.isFinite(action.dy)) return;
        action.dx = Math.max(-1, Math.min(1, action.dx)); action.dy = Math.max(-1, Math.min(1, action.dy));
      }
      try {
        const receipt = typeof packet.requestId === 'string' && action.type !== 'move' ? `command:${playerId}:${packet.requestId.slice(0, 80)}` : undefined;
        if (receipt && store.hasReceipt(receipt)) return;
        const notice = live.simulation.command(playerId, action);
        if (live.simulation.state.speed <= 0 || !live.simulation.state.eventsEnabled) eventScheduler.suspend(live);
        if (notice) send(ws, { type: 'notice', text: notice });
        live.changed = true;
        if (!['move', 'look'].includes(action.type)) { save(live, receipt); broadcast(live); }
      } catch { send(ws, { type: 'notice', text: 'That action could not be completed.' }); }
    } else if (packet.type === 'chat') {
      void chat(ws, live, playerId, packet).catch(error => {
        console.error('Conversation failed:', error instanceof Error ? error.message : 'unknown error');
        sendControl(ws, { type: 'chatComplete', requestId: packet.requestId, error: 'Conversation failed. Please try again.' });
      });
    } else if (packet.type === 'ping') send(ws, { type: 'pong' });
  });
  save(live); broadcast(live);
  if (!ai.enabled) send(ws, { type: 'notice', text: 'Offline dialogue is active. The town works without an API key; connect Google AI in .env for generative conversations.' });
}
function message(live: LiveRoom, from: string, to: string, text: string, channel: Message['channel'], source?: Message['source'], requestId?: string) {
  live.simulation.state.messages.push({ id: randomBytes(9).toString('base64url'), from, to, text: text.slice(0, 1000), at: live.simulation.state.minutes, channel, ...(source ? { source } : {}), ...(requestId ? {requestId} : {}) });
  // Keep the durable transcript bounded; important personal facts live separately in NPC memory.
  if (live.simulation.state.messages.length > 4000) live.simulation.state.messages.splice(0, 500);
}
const pendingChats = new Set<string>();
const completedChats = new Map<string, number>();
async function chat(ws: WebSocket, live: LiveRoom, playerId: string, packet: Record<string, unknown>) {
  const requestId = typeof packet.requestId === 'string' ? packet.requestId.slice(0, 80) : randomBytes(6).toString('hex');
  const key = `${playerId}:${requestId}`;
  if (completedChats.has(key) || store.hasReceipt(`chat:${key}`)) { broadcastThenControl(live, playerId, ws, { type: 'chatComplete', requestId }); return; }
  if (pendingChats.has(key)) return;
  const player = live.simulation.state.players[playerId];
  const targetId = typeof packet.npcId === 'string' ? packet.npcId : '';
  const npc = Object.hasOwn(live.simulation.state.npcs, targetId) ? live.simulation.state.npcs[targetId] : undefined;
  const otherPlayer = Object.hasOwn(live.simulation.state.players, targetId) && targetId !== playerId ? live.simulation.state.players[targetId] : undefined;
  const target = npc || otherPlayer;
  const text = typeof packet.text === 'string' ? packet.text.trim().slice(0, 700) : '';
  const channel = packet.channel === 'phone' ? 'phone' : 'nearby';
  const decline = (error: string) => sendControl(ws, { type: 'chatComplete', requestId, error });
  if (!text || !target) return decline('Select a resident and write a message.');
  const accepted = live.simulation.state.messages.find(entry=>entry.from===playerId&&entry.requestId===requestId);
  if(accepted&&(accepted.to!==target.id||accepted.text!==text||accepted.channel!==channel))return decline('That message request was already used. Send a new message.');
  if (channel === 'phone' && !player.contacts.includes(target.id)) return decline('Exchange contact numbers in person first.');
  if (channel === 'nearby' && (player.zone !== target.zone || Math.hypot(player.x - target.x, player.y - target.y) > 5 || otherPlayer && !otherPlayer.online)) return decline('Walk closer to speak to this resident.');
  if (otherPlayer) {
    if (limited(`chat:${playerId}`, 35)) return decline('Take a moment before sending more messages.');
    message(live, player.id, otherPlayer.id, text, channel, undefined, requestId);
    completedChats.set(key, Date.now());
    save(live, `chat:${key}`); broadcastThenControl(live, playerId, ws, { type: 'chatComplete', requestId });
    return;
  }
  if (!npc) return;
  if (channel === 'nearby') {
    const availability = live.simulation.conversationAvailability(playerId, npc.id);
    if (!availability.available) return decline(availability.reason);
  }
  if (pendingChats.has(`${playerId}:active`)) return decline('Wait for your current conversation reply.');
  if (limited(`chat:${playerId}`, 35)) return decline('Take a moment before sending more messages.');
  pendingChats.add(key); pendingChats.add(`${playerId}:active`);
  const releaseConversation = channel === 'nearby' ? live.simulation.beginConversation(playerId, npc.id) : undefined;
  try {
    // Reconnecting after a server restart resumes the saved request, preserving one outgoing bubble.
    if(!accepted)message(live, player.id, npc.id, text, channel, undefined, requestId);
    save(live); broadcast(live);
    const context = {
      ...live.simulation.getContext(playerId, npc.id),
      smart: buildSmartAiContext(live.simulation.state, player, npc, text, { channel,
        history: live.simulation.state.messages.filter(entry => entry.from === playerId && entry.to === npc.id || entry.from === npc.id && entry.to === playerId).slice(-6)
          .map(entry => ({ from: entry.from === playerId ? player.name : npc.name, text: entry.text })) }).context,
    };
    const result = await ai.dialogue(player, npc, live.simulation.state, context, text, channel);
    // Revalidate after every network wait. A player may have moved, disconnected, or been arrested.
    let replyText: string, replySource: Message['source'];
    if (!live.simulation.state.players[playerId]?.online) {
      replyText = 'You went offline before we could finish. Let’s speak when you are back.'; replySource = 'offline';
    } else {
      const reply = live.simulation.applyAI(playerId, npc.id, result.proposal, channel, text);
      const proposed = result.proposal.reply || '', brief = proposed.slice(0,240);
      const usesProposedReply = !!proposed && (reply === proposed.slice(0,1600) || reply === brief || reply.startsWith(`${brief} I need to get back to `));
      replyText = reply; replySource = usesProposedReply ? result.offline ? 'offline' : 'ai' : undefined;
    }
    // Reply words are final now: hold them (not yet in state, so no snapshot
    // can leak them) behind a 1-3s typing bubble, then reveal once.
    await new Promise(resolve => setTimeout(resolve, TYPING_BUBBLE_DELAY_MS + typingMsForLength(replyText.length)));
    message(live, npc.id, playerId, replyText, channel, replySource, requestId);
    if (result.offline) send(ws, { type: 'notice', text: result.reason?.slice(0, 220) || 'Using authored offline dialogue.' });
    completedChats.set(key, Date.now());
    save(live, `chat:${key}`); broadcastThenControl(live, playerId, ws, { type: 'chatComplete', requestId });
  } finally { releaseConversation?.(); pendingChats.delete(key); pendingChats.delete(`${playerId}:active`); }
}

async function enrichWorkMail(live: LiveRoom) {
  const state = live.simulation.state;
  // Every waiting boss reply starts now (not one-at-a-time behind a slow
  // Kilo job), so a manager answer lands the same workday. Delivered
  // manager notices are already final and are never rewritten in place.
  const waiting: { email: WorkEmail; reply: WorkEmailReply }[] = [];
  for (const email of state.workEmails || []) {
    if (email.kind === 'remote' || !state.players[email.playerId]) continue;
    for (const reply of email.replies || [])
      if (reply.from === 'boss' && reply.pending && !workMailPending.has(reply)) waiting.push({ email, reply });
  }
  await Promise.all(waiting.map(({ email, reply }) => revealWorkMailReply(live, email, reply)));
}

async function revealWorkMailReply(
  live: LiveRoom,
  email: WorkEmail,
  reply: WorkEmailReply
) {
  if (workMailPending.has(reply)) return;
  workMailPending.add(reply);
  const state = live.simulation.state;
  const player = state.players[email.playerId];
  reply.aiAttempted = true;
  if (!reply.pendingSince) reply.pendingSince = Date.now();
  // Old saves may carry the authored words in text: hold them again so the
  // player never sees a placeholder that later changes.
  if (!reply.fallback && reply.text) reply.fallback = reply.text;
  reply.text = '';
  let finalText = reply.fallback || reply.decision || 'Noted. Please continue with your shift and update me on progress.';
  let source: 'ai' | 'authored' = 'authored';
  try {
    if (player && ai.enabledFor('workEmail')) {
      // Kilo Auto first; on timeout/failure TownAI falls to Z AI, then
      // Gemini (bounded per-provider timeouts in server/ai.ts).
      const result = await ai.workEmail(managerWorkContext(state, player, email, reply));
      if (result?.body?.trim()) { finalText = result.body.trim(); source = 'ai'; }
    }
  } catch { /* authored fallback below stands */ }
  try {
    // Final words are ready: show the writing bubble for 1-3s, then reveal
    // the message exactly once. Nothing was visible before this point.
    const waitMs = Math.max(0, revealAtMs(reply.pendingSince, Date.now(), finalText.length) - Date.now());
    if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    reply.text = finalText;
    reply.source = source;
    reply.pending = false;
    reply.at = state.minutes;
    save(live); broadcast(live);
  } finally { workMailPending.delete(reply); }
}


/** Random NPC-to-NPC talk: non-immediate, generated by Kilo Auto in the background. */
function ambientTalk(live: LiveRoom, batchKind?: BackgroundBatchKind) {
  const state = live.simulation.state, job = ambientJobs.get(live);
  if (state.speed <= 0 || !ai.enabledFor('background') || ai.queued || job?.pending || (job && state.minutes - job.at < 45)) return;
  const awake = Object.values(state.npcs).filter(a => !a.vehicle && !a.jailUntil && !a.hospitalUntil && !/sleep/i.test(a.activity));
  const players = Object.values(state.players);
  const pairs: [Actor, Actor][] = [];
  const distantPairs: [Actor, Actor][] = [];
  // Grid buckets (5-tile cells) instead of an O(n^2) scan: at 450
  // residents the pair search must stay cheap.
  const cells = new Map<string, Actor[]>();
  for (const a of awake) {
    const key = `${a.zone}:${Math.floor(a.x / 5)}:${Math.floor(a.y / 5)}`;
    cells.set(key, [...(cells.get(key) || []), a]);
  }
  const seenPair = new Set<string>();
  for (const a of awake) {
    const cx = Math.floor(a.x / 5), cy = Math.floor(a.y / 5);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const b of cells.get(`${a.zone}:${cx + dx}:${cy + dy}`) || []) {
        if (b.id <= a.id || Math.hypot(a.x - b.x, a.y - b.y) > 5) continue;
        const key = `${a.id}|${b.id}`;
        if (seenPair.has(key)) continue;
        seenPair.add(key);
        // Proximity gating: provider tokens only for talk a player can
        // hear (<=25 tiles); distant pairs use authored templates.
        if (isNearOnlinePlayer(a, players) || isNearOnlinePlayer(b, players)) pairs.push([a, b]);
        else if (distantPairs.length < 8) distantPairs.push([a, b]);
      }
    }
    if (pairs.length >= 12) break;
  }
  if (!pairs.length && !distantPairs.length) return;
  const entry = { at: state.minutes, pending: true }; ambientJobs.set(live, entry);
  const brief = (x: Actor, other: Actor) => ({ id: x.id, name: x.name, gender: x.gender, job: x.job, activity: x.activity, zone: x.zone, needs: { hunger: Math.round(x.needs.hunger), energy: Math.round(x.needs.energy), social: Math.round(x.needs.social) }, relationship: x.relationships[other.id]?.status || 'acquaintance' });
  const speak = (lines: { actorId: string; text: string }[]) => {
    lines.forEach((line, index) => {
      setTimeout(() => {
        const actor = state.npcs[line.actorId];
        if (!actor || !live.peers.size) return;
        actor.speech = { text: line.text, until: state.minutes + 8 };
        actor.needs.social = Math.min(100, actor.needs.social + 2);
        broadcast(live);
      }, index * 4500).unref?.();
    });
  };
  if (!pairs.length) {
    // Nobody near a player: distant residents still chat, from authored
    // templates only. No provider call is spent offscreen.
    const [a, b] = distantPairs[randomInt(distantPairs.length)];
    speak(authoredAmbientLines([a, b], Math.floor(state.minutes / 45)));
    entry.pending = false;
    return;
  }
  if (batchKind !== 'ambient') {
    // Between 5-minute batches (and after restarts) nearby talk is authored:
    // same town feel, zero provider calls.
    const [a, b] = pairs[randomInt(pairs.length)];
    speak(authoredAmbientLines([a, b], Math.floor(state.minutes / 45)));
    entry.pending = false;
    return;
  }
  // One batched JSON call writes 6-8 lines for up to four nearby pairs.
  const chosen = pairs.slice(0, 4);
  const allowed = new Set(chosen.flatMap(([a, b]) => [a.id, b.id]));
  void ai.ambientTalk({
    minutes: Math.floor(state.minutes),
    pairs: chosen.map(([a, b]) => [brief(a, b), brief(b, a)]),
  }).then(lines => {
    if (!live.peers.size) return;
    speak(lines?.filter(line => allowed.has(line.actorId)).slice(0, 8)
      || authoredAmbientLines(chosen[0], Math.floor(state.minutes / 45)));
  }).catch(() => {}).finally(() => { entry.pending = false; });
}

/** The Indore Post: Kilo writes khabar + afwah from real in-game events, twice a game day. */
function newsDesk(live: LiveRoom) {
  const state = live.simulation.state, job = newsJobs.get(live), minute = ((state.minutes % 1440) + 1440) % 1440;
  if (state.speed <= 0 || ai.queued || job?.pending || (job && state.minutes - job.at < 360)) return;
  if (!((minute >= 480 && minute < 600) || (minute >= 1200 && minute < 1320))) return;
  const events = collectNewsEvents(state);
  if (events.length < 2) return;
  const entry = { at: state.minutes, pending: true }; newsJobs.set(live, entry);
  void (async () => {
    const aiStories = await ai.newsDesk(events);
    if (!live.peers.size) return;
    const added = applyNewsStories(state, aiStories?.length ? aiStories : fallbackNewsStories(events), !!aiStories?.length);
    if (added.length) { save(live); broadcast(live); }
  })().catch(() => {}).finally(() => { entry.pending = false; });
}

/** Kilo Auto manifesto during campaign; authored bundles stay if AI is unavailable. */
function electionManifesto(live: LiveRoom) {
  const state = live.simulation.state;
  if (state.speed <= 0 || ai.queued || electionPhaseAt(state) !== 'campaign') return;
  const data = electionAppData(state);
  if (data.manifestoSource === 'ai') return;
  const job = manifestoJobs.get(live);
  if (job?.pending || job?.electionDay === data.electionDay) return;
  const entry = { electionDay: data.electionDay, pending: true }; manifestoJobs.set(live, entry);
  void (async () => {
    const proposal = await ai.electionManifesto({ electionDay: data.electionDay, mayorParty: data.mayorParty, candidates: data.candidates });
    if (proposal && live.peers.size && applyAiManifesto(state, proposal)) { save(live); broadcast(live); }
  })().catch(() => {}).finally(() => { entry.pending = false; });
}

/** Play Store reviews: Z.ai refreshes ALL apps every 3-4 game days (one
 *  batched call), local generator if Z.ai fails/unconfigured. Triggered by
 *  game time in the ticker, whether or not anyone opens the store. */
function playStoreReviews(live: LiveRoom) {
  const state = live.simulation.state;
  const store = ensurePlayStore(state);
  if (!playStoreRefreshDue(store, state.minutes)) return;
  const job = playStoreJobs.get(live);
  if (job?.pending) return;
  const entry = { pending: true }; playStoreJobs.set(live, entry);
  void (async () => {
    const generated = await ai.playStoreReviews({
      day: Math.floor(state.minutes / 1440) + 1,
      apps: PLAY_STORE_APPS.map(a => ({ id: a.id, name: a.name, features: a.features, rating: store.apps[a.id]?.rating })),
    });
    // Game time may have moved on during the AI call; stamp against now.
    if (generated) applyPlayStoreRefresh(store, generated, state.minutes, 'zai');
    else localPlayStoreRefresh(store, state.minutes);
    save(live); broadcast(live);
  })().catch(() => {
    try { localPlayStoreRefresh(store, state.minutes); save(live); broadcast(live); } catch { /* next tick retries */ }
  }).finally(() => { entry.pending = false; });
}

/** IndoreGram AI: (1) DM replies finalised fast (Cloudflare -> Kilo ->
 *  authored) with typing reveal; (2) Kilo autonomous social tick every
 *  ~35-50 game-minutes (mass_like/follow/initiate_dm/comment/post), queue
 *  empty only, authored fallback when Kilo off/busy; (3) Kilo post batch. */
function indoreGramAi(live: LiveRoom, batchKind?: BackgroundBatchKind) {
  const state = live.simulation.state;
  if (!live.peers.size || !state.indoreGram) return;
  ensureIndoreGram(state);
  const job = gramJobs.get(live) || { at: 0, pending: false };
  gramJobs.set(live, job);
  // Reveal held DM replies whose typing time is done.
  let revealed = false;
  for (const dm of state.indoreGram.dms || []) {
    if (dm.aiPending && dm.typingUntil && Date.now() >= dm.typingUntil) {
      dm.aiPending = false; delete dm.typingUntil; delete dm.pendingSince; revealed = true;
    }
  }
  if (revealed) { save(live); broadcast(live); }
  const staleDm = (state.indoreGram.dms || []).find(dm => dm.aiPending && !dm.typingUntil && dm.pendingSince && Date.now() - dm.pendingSince > 25000);
  if (staleDm) { console.info('[GramAI] dm watchdog authored reveal'); resolveGramDmReply(state, staleDm, undefined); staleDm.aiPending=false; delete staleDm.pendingSince; save(live); broadcast(live); }
  const pendingDm = (state.indoreGram.dms || []).find(dm => dm.aiPending && !dm.typingUntil && state.npcs[dm.fromId]);
  if (pendingDm && !job.dmPending) {
    const npc = state.npcs[pendingDm.fromId];
    const other = state.players[pendingDm.toId] || state.npcs[pendingDm.toId];
    const finish = (result?: Awaited<ReturnType<typeof ai.indoreGramDmReply>>) => {
      if (!pendingDm.aiPending) return;
      console.info(`[GramAI] dm reply ${result ? 'ai' : 'authored-fallback'} npc=${npc.name}`);
      resolveGramDmReply(state, pendingDm, result);
      const busy = /work|duty|shift|sleep/i.test(npc.activity || '');
      pendingDm.typingUntil = Math.max(
        revealAtMs(pendingDm.pendingSince || Date.now(), Date.now(), pendingDm.text.length),
        busy ? Date.now() + 12000 : 0);
      pendingDm.aiPending = pendingDm.typingUntil > Date.now();
      if (!pendingDm.aiPending) { delete pendingDm.typingUntil; delete pendingDm.pendingSince; }
      save(live); broadcast(live);
    };
    if (!other || (!ai.enabledFor('phone') && !ai.enabledFor('background'))
      || Date.now() - (pendingDm.pendingSince || 0) > 25000) { finish(undefined); return; }
    job.dmPending = true;
    const thread = (state.indoreGram.dms || []).filter(dm => dm !== pendingDm
      && ((dm.fromId === npc.id && dm.toId === other.id) || (dm.fromId === other.id && dm.toId === npc.id)));
    void ai.indoreGramDmReply({
      npc: { id: npc.id, name: npc.name, gender: npc.gender, age: npc.age, job: npc.job, zone: npc.zone, location: gramLocation(npc).location, activity: npc.activity },
      partner: { id: other.id, name: other.name, gender: other.gender, age: other.age, job: other.job },
      social: getGramSocialContext(state, npc.id, other.id),
      playerTriggered: !!state.players[other.id],
      recentDms: thread.slice(-6).map(dm => ({ from: dm.fromId === npc.id ? 'me' : 'them', text: dm.text, storyReplyText: dm.storyReplyText })),
      authoredDraft: pendingDm.text,
    }).then(finish).catch(() => finish(undefined)).finally(() => { job.dmPending = false; });
    return;
  }
  if (state.speed <= 0 || job.pending) return;
  // Autonomous social tick: AI only inside the claimed 5-minute gram
  // batch; authored fallback keeps the feed alive between batches.
  if (state.minutes - (job.autoAt ?? 0) >= 40) {
    if (batchKind === 'gram' && ai.enabledFor('background') && ai.queued) return; // retry next tick
    job.pending = true; job.autoAt = state.minutes;
    void (async () => {
      const proposal = batchKind === 'gram' && ai.enabledFor('background')
        ? await ai.indoreGramAutonomousTick(gramAutonomousContext(state, nearNpcIds(state))) : undefined;
      if (!live.peers.size) return;
      const applied = proposal ? applyGramAutonomousActions(state, proposal) : 0;
      if (!applied) fallbackGramAutonomous(state);
      live.changed = true; save(live); broadcast(live);
    })().catch(() => {
      try { if (fallbackGramAutonomous(state)) { save(live); broadcast(live); } } catch { /* next cycle */ }
    }).finally(() => { job.pending = false; });
    return;
  }
  // Kilo post batch, only in the claimed gram batch slot and only for
  // NPCs near an online player.
  if (batchKind !== 'gram' || !ai.enabledFor('background') || ai.queued || (job.at && state.minutes - job.at < 45)) return;
  const entry = { ...job, at: state.minutes, pending: true }; gramJobs.set(live, entry);
  void (async () => {
    const batch = await ai.indoreGramPost(gramAiContext(state, nearNpcIds(state)));
    if (batch && live.peers.size && applyAiGramBatch(state, batch)) { live.changed = true; save(live); broadcast(live); }
  })().catch(() => {}).finally(() => { entry.pending = false; });
}

/** DilSe AI: fast-lane final words for held NPC chat replies (one at a time,
 *  fire-and-forget), plus a rare Kilo background bio refresh when the AI
 *  queue is empty. Match/stage/meetup stay game logic; sharing photo/insta/
 *  number is the NPC AI's own choice (authored fallback if AI is down). */
function datingAi(live: LiveRoom, batchKind?: BackgroundBatchKind) {
  const state = live.simulation.state;
  if (!live.peers.size || !state.dating) return;
  const job = datingJobs.get(live) || { at: 0, bioAt: 0, pending: false };
  datingJobs.set(live, job);
  if (job.pending) return;
  // Reveal held replies whose typing time is done: final words appear once.
  let revealed = false;
  for (const match of state.dating.matches) for (const message of match.messages) {
    if (message.aiPending && message.typingUntil && Date.now() >= message.typingUntil) {
      message.aiPending = false; delete message.typingUntil; delete message.pendingSince;
      for (const id of match.participantIds) if (id !== message.fromId) match.unreadBy[id] = (match.unreadBy[id] || 0) + 1;
      revealed = true;
    }
  }
  if (revealed) { save(live); broadcast(live); }
  const pendingMessage = state.dating.matches.flatMap(match => match.messages.map(message => ({ match, message })))
    .find(({ message }) => message.aiPending && !message.typingUntil && state.npcs[message.fromId]);
  // No AI configured, or AI hung >25s: authored words are final, typing then reveal.
  if (pendingMessage && (!ai.enabledFor('phone') || Date.now() - (pendingMessage.message.pendingSince || 0) > 25000)) {
    const { match, message } = pendingMessage;
    resolveDatingReply(state, match, message); // authored personality/trust decision
    message.typingUntil = revealAtMs(message.pendingSince || Date.now(), Date.now(), message.text.length);
    save(live); broadcast(live); return;
  }
  if (pendingMessage && ai.enabledFor('phone')) {
    const { match, message } = pendingMessage;
    const npc = state.npcs[message.fromId];
    const otherId = match.participantIds.find(id => id !== npc.id)!;
    const other = state.players[otherId] || state.npcs[otherId];
    const profile = state.dating.profiles[npc.id];
    job.pending = true;
    const playerText=[...match.messages].reverse().find(m=>m.fromId===otherId)?.text||'';
    void ai.datingReply({
      ...(other ? buildSmartAiContext(state, other, npc, playerText, { channel: 'dilse', stage: match.stage,
        history: match.messages.filter(m => !m.aiPending).slice(-6).map(m => ({ from: m.fromId === npc.id ? npc.name : other.name, text: m.text })) }).context : {}),
      playerTriggered: !!state.players[otherId],
      autonomy: other?live.simulation.getContext(otherId,npc.id):undefined,
      persona: npcPersonaContext(state, npc, other, match),
      requestKind: shareRequestKind(playerText) || 'chat',
      npc: { name: npc.name, age: npc.age, gender: npc.gender, job: npc.job, workplace: TOWN.buildings.find(b => b.id === npc.workplace)?.name, home: TOWN.buildings.find(b => b.id === npc.home)?.name, location: TOWN.buildings.find(b => b.id === npc.zone)?.name || 'Indore', activity: npc.activity, bio: profile?.bio, interests: profile?.interests, lookingFor: profile?.lookingFor },
      partner: other ? { name: other.name, gender: other.gender, age: other.age, job: other.job } : undefined,
      stage: match.stage, lateReply: /sorry|maaf|der ho|busy din|so gaya|so gayi/i.test(message.text),
      recentChat: match.messages.filter(m => m !== message).slice(-6).map(m => ({ from: m.fromId === npc.id ? 'me' : 'them', text: m.text })),
      authoredDraft: message.text,
    }).then(result => {
      resolveDatingReply(state, match, message, result);
      message.text = guardDirectAnswer(message.text,
        { name: npc.name, age: npc.age, gender: npc.gender, job: npc.job, workplace: TOWN.buildings.find(b => b.id === npc.workplace)?.name, location: TOWN.buildings.find(b => b.id === npc.zone)?.name },
        match.messages.filter(m => m !== message).slice(-6).map(m => ({ from: m.fromId === npc.id ? 'me' as const : 'them' as const, text: m.text })));
      // Autonomy: an agreed physical action actually moves the NPC.
      const notice=live.simulation.applyAutonomyFromChat(otherId,npc.id,playerText,result?.intent,message.text);
      if(notice)live.simulation.notices.push({playerId:otherId,text:notice});
      message.typingUntil = revealAtMs(message.pendingSince || Date.now(), Date.now(), message.text.length);
      save(live); broadcast(live);
    }).catch(() => {
      resolveDatingReply(state, match, message);
      message.typingUntil = revealAtMs(message.pendingSince || Date.now(), Date.now(), message.text.length);
      save(live); broadcast(live);
    }).finally(() => { job.pending = false; });
    return;
  }
  // Background bio refresh: only in the claimed dating batch slot.
  if (batchKind !== 'dating' || state.speed <= 0 || !ai.enabledFor('background') || ai.queued || state.minutes - job.bioAt < 720) return;
  const dating = ensureDating(state);
  const day = Math.floor(state.minutes / 1440);
  const stale = Object.values(state.npcs)
    .filter(npc => dating.profiles[npc.id] && Math.floor((dating.profiles[npc.id].updatedAt || 0) / 1440) < day)
    .slice(0, 4);
  if (!stale.length) return;
  job.pending = true; job.bioAt = state.minutes;
  void ai.datingBackgroundBatch({
    npcs: stale.map(npc => ({ actorId: npc.id, name: npc.name, gender: npc.gender, age: npc.age, job: npc.job, interests: dating.profiles[npc.id].interests, lookingFor: dating.profiles[npc.id].lookingFor })),
  }).then(batch => {
    if (!batch) return;
    let changed = false;
    for (const item of batch.profiles) {
      const profile = dating.profiles[item.actorId];
      if (!profile || profile.isPlayer) continue;
      profile.bio = item.bio.slice(0, 220);
      if (item.prompts?.length) profile.prompts = item.prompts;
      profile.updatedAt = state.minutes; changed = true;
    }
    if (changed) { save(live); broadcast(live); }
  }).catch(() => {}).finally(() => { job.pending = false; });
}

/** Real Gemini photo for the newest NPC IndoreGram VIEW post/story.
 *  Scenery only (never player camera, never selfie/person closeups):
 *  gramViewCandidate enforces NPC + view kind + no aiArt. Strict caps in
 *  reserveGramImage (8/game-day/room, 30 game-min interval); background
 *  async, pixel-art fallback on any failure. Kilo still writes captions. */
function indoreGramViewPhoto(live: LiveRoom) {
  const state = live.simulation.state;
  if (state.speed <= 0 || !live.peers.size) return;
  let job = gramImageJobs.get(live);
  if (!job) { job = { pending: false, attempted: new Set() }; gramImageJobs.set(live, job); }
  if (job.pending) return;
  ensureIndoreGram(state);
  const candidate = gramViewCandidate(state, job.attempted);
  if (!candidate) return;
  if (!reserveGramImage(state)) return;
  job.pending = true;
  job.attempted.add(candidate.id);
  if (job.attempted.size > 120) job.attempted = new Set([...job.attempted].slice(-60));
  void (async () => {
    const image = await ai.gramViewImage(gramViewPrompt(state, candidate), candidate.aspect);
    if (!image) return;
    const imageId = await saveGramPhoto(candidate.id, image.mime, image.bytes);
    if (!imageId) return;
    if (attachGramImage(state, candidate.type, candidate.id, imageId)) {
      live.changed = true; save(live); broadcast(live);
      const referenced = new Set<string>();
      for (const post of state.indoreGram?.posts || []) if (post.photo.imageId) referenced.add(post.photo.imageId);
      for (const story of state.indoreGram?.stories || []) if (story.photo.imageId) referenced.add(story.photo.imageId);
      void pruneGramPhotoFiles(referenced).catch(() => {});
    }
  })().catch(error => {
    console.info(`[GramPhoto] reason=${error instanceof Error ? error.message.slice(0, 120) : 'failed'}`);
  }).finally(() => { job.pending = false; });
}

/** Town-decision review every 2 game-days (06:00): Kilo Auto proposes
 *  Community Aid taxes, gang market/export and the venue event kind; the
 *  simulation clamps and applies. No Kilo / failure = authored fallback
 *  same cycle, so the review never silently skips. */
function townDecisions(live: LiveRoom) {
  const state = live.simulation.state;
  if (state.speed <= 0 || !townDecisionDue(state)) return;
  const day = Math.floor(state.minutes / 1440);
  const job = townDecisionJobs.get(live);
  if (job?.pending || job?.day === day) return;
  if (ai.enabledFor('background') && ai.queued) return; // retry next tick
  const entry = { day, pending: true }; townDecisionJobs.set(live, entry);
  void (async () => {
    const proposal = ai.enabledFor('background') ? await ai.townDecision(townDecisionContext(state)) : undefined;
    if (!townDecisionDue(state)) return; // sim fallback already applied
    const record = applyTownDecision(state, proposal, proposal ? 'kilo-auto' : 'fallback');
    if (record) { save(live); broadcast(live); }
  })().catch(() => {
    try { if (applyTownDecision(state)) { save(live); broadcast(live); } } catch { /* sim fallback at 18:00 */ }
  }).finally(() => { entry.pending = false; });
}

let previousTick = performance.now(); let snapshotCounter = 0;
const ticker = setInterval(() => {
  const now = performance.now(); const seconds = Math.min(0.5, Math.max(0, (now - previousTick) / 1000)); previousTick = now;
  for (const live of rooms.values()) {
    if (!live.peers.size) continue;
    try {
      live.simulation.tick(seconds); live.changed = true;
      void enrichWorkMail(live).catch(() => {});
      // One persisted 5-minute background batch slot for the whole town:
      // ambient/gram/social/dating/event rotate through it (max 20/game-day),
      // so restarts and fast game speed cannot re-fire every job at once.
      // Rare essential calls (news, town decision, manifesto, Play Store
      // reviews) keep their own slow cadences below.
      const batchKind = live.simulation.state.speed > 0 && ai.queued === 0
        ? ai.claimBackgroundBatch(Math.floor(live.simulation.state.minutes / 1440)) : undefined;
      ambientTalk(live, batchKind); newsDesk(live); townDecisions(live); electionManifesto(live); playStoreReviews(live); indoreGramAi(live, batchKind); indoreGramViewPhoto(live); datingAi(live, batchKind);
      const socialJob=socialJobs.get(live), plannedAt=live.simulation.state.minutes;
      if(batchKind === 'social' && live.simulation.state.speed>0 && ai.enabledFor('background') && ai.queued===0 && !socialJob?.pending && (!socialJob || plannedAt-socialJob.at>=30)) {
        const job={at:plannedAt,pending:true};socialJobs.set(live,job);
        void ai.socialPlan(live.simulation.socialPlanningContext()).then(proposal=>{
          if(proposal&&live.peers.size&&live.simulation.applySocialPlan(proposal,plannedAt)){save(live);broadcast(live);}
        }).catch(()=>{}).finally(()=>{job.pending=false;});
      }
      if (live.changed && Date.now() - live.lastSave > 10000) save(live);
      broadcastMovement(live);
      if (snapshotCounter % 20 === 0) broadcast(live);
      if (batchKind === 'event' && ai.enabled && ai.queued === 0) eventScheduler.tick(live);
    } catch (error) { console.error(`Simulation ${live.simulation.state.roomId}:`, error instanceof Error ? error.message : 'tick failed'); }
  }
  snapshotCounter++;
}, 50);
const maintenance = setInterval(() => {
  const now = Date.now();
  for (const [key, hits] of limits) if (!hits.length || now - hits[hits.length - 1] > 120000) limits.delete(key);
  for (const [key, at] of completedChats) if (now - at > 3600000) completedChats.delete(key);
  for (const [id, live] of rooms) if (!live.peers.size && now - live.lastSave > 5 * 60000 && !live.eventPending) { if (live.changed) save(live); rooms.delete(id); }
  store.cleanup(rooms.keys());
}, 60000);

let closing = false;
function shutdown() {
  if (closing) return; closing = true; clearInterval(ticker); clearInterval(maintenance);
  for (const live of rooms.values()) { for (const player of Object.values(live.simulation.state.players)) player.online = false; save(live); for (const peer of live.peers.values()) peer.close(1001, 'Town server restarting'); }
  server.close(() => { store.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
const port = Number(process.env.PORT || 8787); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT'); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error();
server.listen(port, '0.0.0.0', () => { console.log(`Indore Life server listening on http://0.0.0.0:${port} · ${ai.enabled ? 'Google AI configured (connection verified on first reply)' : 'authored offline dialogue'} · SQLite persistence`); });
