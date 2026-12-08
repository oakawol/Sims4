import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createServer } from 'node:net';
import { WebSocket } from 'ws';
import { Simulation } from '../shared/sim';
import { Store } from './store';

describe('resident conversations over the real server connection', () => {
  let server: ChildProcess;
  let socket: WebSocket;
  let folder: string;
  let token: string;
  let port: number;
  const packets: any[] = [];
  let sequence = 0;
  const waitFor = <T>(read: () => T | undefined): Promise<T> => new Promise((accept, reject) => {
    const deadline = Date.now() + 10000;
    const poll = () => {
      const value = read();
      if (value !== undefined) return accept(value);
      if (Date.now() >= deadline) return reject(new Error('Timed out waiting for a chat server response'));
      setTimeout(poll, 20);
    };
    poll();
  });
  const latest = () => [...packets].reverse().find(packet => packet.type === 'snapshot');
  const connect = async () => {
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
    socket.on('message', data => packets.push(JSON.parse(data.toString())));
    await new Promise<void>((accept, reject) => { socket.once('open', accept); socket.once('error', reject); });
    await waitFor(() => latest());
  };
  const chat = async (text: string, channel = 'nearby', requestId = `chat-${++sequence}`, npcId = 'rahul') => {
    socket.send(JSON.stringify({ type: 'chat', npcId, text, channel, requestId }));
    return waitFor(() => packets.find(packet => packet.type === 'chatComplete' && packet.requestId === requestId));
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'indore-chat-'));
    const filename = join(folder, 'world.sqlite');
    const sim = new Simulation();
    const player = sim.addPlayer('p1', 'Chat tester', 'male');
    sim.state.roomId = 'CHAT22'; sim.state.speed = 0;
    Object.assign(sim.state.npcs.rahul, { zone: player.zone, x: player.x + 1, y: player.y });
    Object.assign(sim.state.npcs.ananya, { zone: player.zone, x: player.x + 2, y: player.y, shift: [0, 1440], activity: 'Coding at laptop' });
    Object.assign(sim.state.npcs.yash,{zone:player.zone,x:player.x+1,y:player.y,job:'Unemployed',workplace:'',activity:'Meeting neighbours'});
    sim.state.messages.push({id:'saved-outgoing',from:player.id,to:'yash',text:'Hello again after reconnecting.',channel:'nearby',at:sim.state.minutes,requestId:'resume-saved'});
    const store = new Store(filename);
    store.save(sim.state); token = store.createSession(sim.state.roomId, player.id); store.close();
    const probe = createServer();
    await new Promise<void>(accept => probe.listen(0, '127.0.0.1', accept));
    port = (probe.address() as { port: number }).port;
    await new Promise<void>((accept, reject) => probe.close(error => error ? reject(error) : accept()));
    server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: process.cwd(), env: { ...process.env, DATA_FILE: filename, PORT: String(port), ZAI_API_KEY: '', KILO_API_KEY: '', GROQ_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_API_KEY: '' },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let logs = '';
    server.stdout!.on('data', data => { logs += data; });
    server.stderr!.on('data', data => { logs += data; });
    await waitFor(() => logs.includes('Indore Life server listening') ? true : undefined);
    await connect();
  }, 20000);

  afterAll(async () => {
    socket?.terminate();
    if (server && server.exitCode === null) {
      const stopped = new Promise<void>(accept => server.once('exit', () => accept()));
      server.kill(); await stopped;
    }
    // Only remove the exact temporary fixture directory created above.
    if (folder && resolve(folder).startsWith(resolve(tmpdir()) + sep)) rmSync(folder, { recursive: true, force: true });
  });

  it('returns both sides of nearby dialogue and truthfully identifies offline replies', async () => {
    const result = await chat('Hello, I just moved into the neighbourhood.','nearby','first-reply');
    expect(result.error).toBeUndefined();
    const snapshot = latest();
    expect(snapshot.state.messages.filter((entry: any) => entry.from === 'p1' && entry.to === 'rahul')).toHaveLength(1);
    expect(snapshot.state.messages.some((entry: any) => entry.from === 'rahul' && entry.to === 'p1' && entry.text.length > 0)).toBe(true);
    expect(snapshot.state.messages.find((entry: any) => entry.from === 'rahul').source).toBe('offline');
    expect(snapshot.state.messages.filter((entry:any)=>entry.requestId==='first-reply').map((entry:any)=>entry.from)).toEqual(['p1','rahul']);
    expect(snapshot.ai.status).toBe('disabled');
  });

  it('refuses early number requests through both the button and chat without farming trust', async () => {
    const trust = latest().state.npcs.rahul.relationships.p1.trust;
    socket.send(JSON.stringify({ type: 'command', command: { type: 'contact', npcId: 'rahul' }, requestId: 'early-contact' }));
    await waitFor(() => packets.find(packet => packet.type === 'notice' && /know|trust|conversation/i.test(packet.text)));
    await chat('Can I have your phone number?');
    expect(latest().state.players.p1.contacts).not.toContain('rahul');
    expect(latest().state.npcs.rahul.relationships.p1.trust).toBe(trust);
    expect(latest().state.messages.at(-1).text).toMatch(/know|trust|conversation|jaan|pehchaan/i);
    expect(latest().state.messages.at(-1).source).not.toBe('ai');
  });

  it('rejects remote messages before exchanging numbers and does not duplicate retried requests', async () => {
    expect((await chat('Hello from my phone', 'phone')).error).toMatch(/contact|number/i);
    await chat('How was your day?', 'nearby', 'same-request');
    const count = latest().state.messages.length;
    const before = packets.length;
    socket.send(JSON.stringify({ type: 'chat', npcId: 'rahul', text: 'How was your day?', channel: 'nearby', requestId: 'same-request' }));
    await waitFor(() => packets.slice(before).find(packet => packet.type === 'chatComplete' && packet.requestId === 'same-request'));
    expect(latest().state.messages).toHaveLength(count);
    expect(packets.slice(before).some(packet=>packet.type==='snapshot'&&packet.state.messages.some((entry:any)=>entry.requestId==='same-request'&&entry.from==='rahul'))).toBe(true);
  });

  it('keeps the transcript and refusal across reconnect', async () => {
    const count = latest().state.messages.length;
    const closed = new Promise<void>(accept => socket.once('close', () => accept()));
    socket.close(); await closed;
    packets.length = 0; await connect();
    expect(latest().state.messages).toHaveLength(count);
    expect(latest().state.messages.some((entry:any)=>entry.requestId==='first-reply'&&entry.from==='rahul')).toBe(true);
    expect(latest().state.players.p1.contacts).not.toContain('rahul');
  });

  it('resumes a saved outgoing request once after restart instead of duplicating or losing the reply',async()=>{
    const result=await chat('Hello again after reconnecting.','nearby','resume-saved','yash');
    expect(result.error).toBeUndefined();
    const matching=latest().state.messages.filter((entry:any)=>entry.requestId==='resume-saved');
    expect(matching.filter((entry:any)=>entry.from==='p1')).toHaveLength(1);
    expect(matching.filter((entry:any)=>entry.from==='yash')).toHaveLength(1);
    expect(matching.find((entry:any)=>entry.from==='yash').source).toBe('offline');
  });

  it('limits on-duty residents to a brief exchange before they return to work', async () => {
    expect((await chat('Hi, how is your shift?', 'nearby', 'busy-1', 'ananya')).error).toBeUndefined();
    expect((await chat('Hope the work goes well.', 'nearby', 'busy-2', 'ananya')).error).toBeUndefined();
    expect(latest().state.messages.at(-1).text).toMatch(/back|later|kaam|duty/i);
    const count = latest().state.messages.length;
    expect((await chat('Keep talking to me.', 'nearby', 'busy-3', 'ananya')).error).toMatch(/get back|later/i);
    expect(latest().state.messages).toHaveLength(count);
  });

  it('rejects commands and chats from a replaced socket during its close handshake', async () => {
    const previous = socket;
    const transport = (previous as unknown as {_socket:{pause():void;resume():void}})._socket;
    previous.pause();
    const received: any[] = [];
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
    socket.on('message', data => {
      const packet = JSON.parse(data.toString()); received.push(packet); packets.push(packet);
    });
    await new Promise<void>((accept,reject) => { socket.once('open',accept); socket.once('error',reject); });
    await waitFor(() => received.find(packet => packet.type==='snapshot'));
    const before = received.filter(packet => packet.type==='snapshot').at(-1);
    expect(before.state.speed).toBe(0);
    try {
      // Holding reads leaves this client OPEN after the server starts closing it.
      expect(previous.readyState).toBe(WebSocket.OPEN);
      previous.send(JSON.stringify({type:'command',command:{type:'time',speed:5},requestId:'stale-socket-command'}));
      previous.send(JSON.stringify({type:'chat',npcId:'yash',text:'An obsolete tab must not send this.',channel:'nearby',requestId:'stale-socket-chat'}));
      const snapshots = received.filter(packet=>packet.type==='snapshot').length;
      await waitFor(() => received.filter(packet=>packet.type==='snapshot').length>=snapshots+2 ? true : undefined);
      const after = received.filter(packet => packet.type==='snapshot').at(-1);
      expect(after.state.speed).toBe(0);
      expect(after.state.players.p1.online).toBe(true);
      expect(after.state.messages.some((entry:any)=>entry.requestId==='stale-socket-chat')).toBe(false);
    } finally {
      previous.resume(); previous.terminate();
    }
    socket.send(JSON.stringify({type:'ping'}));
    await waitFor(() => received.find(packet=>packet.type==='pong'));
  });

  it('completes a rate-limited chat with its request ID instead of leaving it pending',async()=>{
    const before=packets.length,count=latest().state.messages.length;
    for(let i=0;i<110;i++)socket.send(JSON.stringify({type:'ping'}));
    socket.send(JSON.stringify({type:'chat',npcId:'rahul',text:'Hello after too many actions',channel:'nearby',requestId:'limited-chat'}));
    const response=await waitFor(()=>packets.slice(before).find(packet=>packet.type==='chatComplete'&&packet.requestId==='limited-chat'));
    expect(response.error).toContain('Too many actions');
    expect(latest().state.messages).toHaveLength(count);
  });
});
