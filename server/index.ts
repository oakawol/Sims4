import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { Simulation } from '../shared/sim.js';
import { TOWN } from '../shared/world.js';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import { remoteWorkStatus, REMOTE_WORK_POLICY } from '../shared/remote-work.js';
import type { AcknowledgedCommand, Actor, Command, CommandResult, Message, Notice, RestaurantDeliverySummary, WorldState } from '../shared/types.js';
import { Store, type Session } from './store.js';
import { TownAI } from './ai.js';
import { EventScheduler } from './event-scheduler.js';
import { canSendSnapshot, sendSnapshot } from './snapshot.js';

type LiveRoom = { simulation: Simulation; peers: Map<string, WebSocket>; pendingNotices: Map<string, Notice[]>; changed: boolean; lastSave: number; lastEvent: number; eventPending: boolean };
const store = new Store();
const ai = new TownAI(store);
const rooms = new Map<string, LiveRoom>();
const eventScheduler = new EventScheduler(context => ai.event(context), live => { save(live as LiveRoom); broadcast(live as LiveRoom); });
const socialJobs = new WeakMap<LiveRoom,{at:number;pending:boolean}>();
const workMailPending = new WeakSet<LiveRoom>();
const limits = new Map<string, { start: number; count: number }>();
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
function limited(key: string, max: number, window = 60000): boolean {
  const now = Date.now(); let item = limits.get(key);
  if (!item || now - item.start > window) { item = { start: now, count: 0 }; limits.set(key, item); }
  return ++item.count > max;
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
  const loaded = { simulation: new Simulation(state), peers: new Map<string, WebSocket>(), pendingNotices: new Map<string, Notice[]>(), changed: false, lastSave: Date.now(), lastEvent: Math.floor(state.minutes / 1440), eventPending: false };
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
        live = { simulation, peers: new Map(), pendingNotices: new Map(), changed: true, lastSave: Date.now(), lastEvent: Math.floor(simulation.state.minutes / 1440), eventPending: false };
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

function broadcast(live: LiveRoom, resultPlayerId?: string): boolean {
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
  const state = live.simulation.state, status = ai.status();
  let resultSnapshotSent = false;
  let summary: RestaurantDeliverySummary | undefined;
  for (const [playerId, ws] of live.peers) {
    if (!canSendSnapshot(ws)) continue;
    summary ||= npcDeliverySummary(state);
    if (sendSnapshot(ws, state, playerId, status, summary) && playerId === resultPlayerId) resultSnapshotSent = true;
    const queue = live.pendingNotices.get(playerId);
    if (queue) {
      while (queue.length && send(ws, { type: 'notice', text: queue[0].text, kind: queue[0].kind })) queue.shift();
      if (!queue.length) live.pendingNotices.delete(playerId);
    }
  }
  return resultSnapshotSent;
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
  // A slow socket will receive neither an out-of-order result nor a premature success.
  if (broadcast(live, playerId)) send(ws, result);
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
      if (packet.type === 'chat' && typeof packet.requestId === 'string') send(ws, {type:'chatComplete',requestId:packet.requestId.slice(0,80),error});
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
        send(ws, { type: 'chatComplete', requestId: packet.requestId, error: 'Conversation failed. Please try again.' });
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
  if (completedChats.has(key) || store.hasReceipt(`chat:${key}`)) { sendSnapshot(ws,live.simulation.state,playerId,ai.status()); return send(ws, { type: 'chatComplete', requestId }); }
  if (pendingChats.has(key)) return;
  const player = live.simulation.state.players[playerId];
  const targetId = typeof packet.npcId === 'string' ? packet.npcId : '';
  const npc = Object.hasOwn(live.simulation.state.npcs, targetId) ? live.simulation.state.npcs[targetId] : undefined;
  const otherPlayer = Object.hasOwn(live.simulation.state.players, targetId) && targetId !== playerId ? live.simulation.state.players[targetId] : undefined;
  const target = npc || otherPlayer;
  const text = typeof packet.text === 'string' ? packet.text.trim().slice(0, 700) : '';
  const channel = packet.channel === 'phone' ? 'phone' : 'nearby';
  const decline = (error: string) => send(ws, { type: 'chatComplete', requestId, error });
  if (!text || !target) return decline('Select a resident and write a message.');
  const accepted = live.simulation.state.messages.find(entry=>entry.from===playerId&&entry.requestId===requestId);
  if(accepted&&(accepted.to!==target.id||accepted.text!==text||accepted.channel!==channel))return decline('That message request was already used. Send a new message.');
  if (channel === 'phone' && !player.contacts.includes(target.id)) return decline('Exchange contact numbers in person first.');
  if (channel === 'nearby' && (player.zone !== target.zone || Math.hypot(player.x - target.x, player.y - target.y) > 5 || otherPlayer && !otherPlayer.online)) return decline('Walk closer to speak to this resident.');
  if (otherPlayer) {
    if (limited(`chat:${playerId}`, 35)) return decline('Take a moment before sending more messages.');
    message(live, player.id, otherPlayer.id, text, channel, undefined, requestId);
    completedChats.set(key, Date.now());
    save(live, `chat:${key}`); broadcast(live); send(ws, { type: 'chatComplete', requestId });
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
      places: TOWN.buildings.map(building => ({ id: building.id, name: building.name, kind: building.kind })),
      recentDialogue: live.simulation.state.messages.filter(entry => entry.from === playerId && entry.to === npc.id || entry.from === npc.id && entry.to === playerId).slice(-14),
    };
    const result = await ai.dialogue(player, npc, live.simulation.state, context, text, channel);
    // Revalidate after every network wait. A player may have moved, disconnected, or been arrested.
    if (!live.simulation.state.players[playerId]?.online) {
      message(live, npc.id, playerId, 'You went offline before we could finish. Let’s speak when you are back.', channel, 'offline', requestId);
    } else {
      const reply = live.simulation.applyAI(playerId, npc.id, result.proposal, channel, text);
      const proposed = result.proposal.reply || '', brief = proposed.slice(0,240);
      const usesProposedReply = !!proposed && (reply === proposed.slice(0,1600) || reply === brief || reply.startsWith(`${brief} I need to get back to `));
      message(live, npc.id, playerId, reply, channel, usesProposedReply ? result.offline ? 'offline' : 'ai' : undefined, requestId);
    }
    if (result.offline) send(ws, { type: 'notice', text: result.reason?.slice(0, 220) || 'Using authored offline dialogue.' });
    completedChats.set(key, Date.now());
    save(live, `chat:${key}`); broadcast(live);
    send(ws, { type: 'chatComplete', requestId });
  } finally { releaseConversation?.(); pendingChats.delete(key); pendingChats.delete(`${playerId}:active`); }
}

async function enrichWorkMail(live: LiveRoom) {
  if (!ai.enabledFor('background') || ai.queued || workMailPending.has(live)) return;
  // Laptop approval and completion records must retain their exact saved facts.
  const email = live.simulation.state.workEmails?.find(item => item.kind!=='remote' && live.simulation.state.players[item.playerId]?.online && (!item.aiAttempted || item.replies?.some(reply => reply.from === 'boss' && !reply.aiAttempted)));
  if (!email) return;
  const player = live.simulation.state.players[email.playerId];
  if (!player?.online) return;
  const reply = email.aiAttempted ? email.replies?.find(item => item.from === 'boss' && !item.aiAttempted) : undefined;
  if (reply) reply.aiAttempted = true; else email.aiAttempted = true;
  workMailPending.add(live);
  try {
    const result = await ai.workEmail({
      player: { name: player.name, job: player.job, shift: player.shift, workdays: player.workdays, employment: player.employment },
      ...(player.role==='coder'?{remoteWork:{...remoteWorkStatus(player,live.simulation.state.minutes),policy:REMOTE_WORK_POLICY}}:{}),
      kind: email.kind, at: email.at,
      authoredDraft: reply ? { subject: email.subject, body: reply.text } : { subject: email.subject, body: email.body },
      correspondence: email.replies?.slice(-6),
    });
    if (result) {
      if (reply) { reply.text = result.body; reply.source = 'ai'; }
      else { email.subject = result.subject; email.body = result.body; email.source = 'ai'; }
    }
    if (!result) email.aiAttempted = false; save(live); broadcast(live);
  } catch { email.aiAttempted = false; } finally { workMailPending.delete(live); }
}

let previousTick = performance.now(); let snapshotCounter = 0;
const ticker = setInterval(() => {
  const now = performance.now(); const seconds = Math.min(0.5, Math.max(0, (now - previousTick) / 1000)); previousTick = now;
  for (const live of rooms.values()) {
    if (!live.peers.size) continue;
    try {
      live.simulation.tick(seconds); live.changed = true;
      void enrichWorkMail(live).catch(() => {});
      const socialJob=socialJobs.get(live), plannedAt=live.simulation.state.minutes;
      if(live.simulation.state.speed>0 && ai.enabledFor('background') && ai.queued===0 && !socialJob?.pending && (!socialJob || plannedAt-socialJob.at>=30)) {
        const job={at:plannedAt,pending:true};socialJobs.set(live,job);
        void ai.socialPlan(live.simulation.socialPlanningContext()).then(proposal=>{
          if(proposal&&live.peers.size&&live.simulation.applySocialPlan(proposal,plannedAt)){save(live);broadcast(live);}
        }).catch(()=>{}).finally(()=>{job.pending=false;});
      }
      if (live.changed && Date.now() - live.lastSave > 10000) save(live);
      if (snapshotCounter % 2 === 0) broadcast(live);
      if (ai.enabled && ai.queued === 0) eventScheduler.tick(live);
    } catch (error) { console.error(`Simulation ${live.simulation.state.roomId}:`, error instanceof Error ? error.message : 'tick failed'); }
  }
  snapshotCounter++;
}, 100);
const maintenance = setInterval(() => {
  const now = Date.now();
  for (const [key, limit] of limits) if (now - limit.start > 120000) limits.delete(key);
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
