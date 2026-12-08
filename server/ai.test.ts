import { afterEach, describe, expect, it, vi } from 'vitest';
const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent }; }, ThinkingLevel: { MINIMAL: 'MINIMAL' } }));
import { TownAI, pacificDate } from './ai';
import { Store } from './store';
import type { Actor, WorldState } from '../shared/types';
import { TOWN } from '../shared/world';
import { Simulation } from '../shared/sim';

const fixture = () => {
  const player = { id: 'player', name: 'Aviral', gender: 'male', contacts: [], relationships: {}, activity: 'idle' } as unknown as Actor;
  const npc = { id: 'npc', name: 'Riya', gender: 'female', job: 'Developer', activity: 'idle', relationships: { player: { trust: 45, affection: 15, attraction: 15, status: 'friend', memories: [] } } } as unknown as Actor;
  const state = { minutes: 480 } as WorldState;
  return { player, npc, state };
};
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); generateContent.mockReset(); });
describe('AI dialogue boundary', () => {
  it('uses Pacific calendar dates including the UTC day boundary', () => {
    expect(pacificDate(new Date('2026-12-08T02:00:00Z'))).toBe('2026-12-07');
    expect(pacificDate(new Date('2026-07-08T06:59:00Z'))).toBe('2026-07-07');
  });
  it('without a key proposes a precise meeting instead of pretending it is committed', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const store = new Store(':memory:'); const ai = new TownAI(store); const { player, npc, state } = fixture();
    const place = TOWN.buildings.find(building => building.kind === 'cafe')!;
    const result = await ai.dialogue(player, npc, state, {}, `Meet at ${place.name} at 9pm`, 'phone');
    expect(result.offline).toBe(true);
    expect(result.proposal.action).toBe('appointment');
    expect(result.proposal.buildingId).toBe(place.id);
    expect(result.proposal.at).toBe(1260);
    expect(generateContent).not.toHaveBeenCalled();
    store.close();
  });
  it('routes by channel, keeping nearby meetings and memories on Gemma and phone chats on Gemini', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({ text: '{"reply":"Hello!","trustDelta":100,"affectionDelta":100}' });
    const store = new Store(':memory:'); const ai = new TownAI(store); const { player, npc, state } = fixture();
    const nearby = await ai.dialogue(player, npc, state, { knownFacts: [] }, 'Hello', 'nearby');
    expect(generateContent.mock.calls[0][0].model).toBe('gemma-4-31b-it');
    expect(nearby.proposal.trustDelta).toBe(4);
    expect(nearby.proposal.affectionDelta).toBe(3);
    await ai.dialogue(player, npc, state, {}, 'Remember me? Meet at the cafe tomorrow?', 'nearby');
    expect(generateContent.mock.calls[1][0].model).toBe('gemma-4-31b-it');
    await ai.dialogue(player, npc, state, { knownFacts: [] }, 'How are you?', 'phone');
    expect(generateContent.mock.calls[2][0].model).toBe('gemini-3.5-flash-lite');
    store.close();
  });
  it('reports configured but unverified until a valid model reply succeeds', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({ text: '{"reply":"Hello!"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    expect(ai.status()).toMatchObject({ enabled: true, status: 'unverified' });
    await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(ai.status()).toMatchObject({ status: 'connected', lastModel: 'gemma-4-31b-it' });
    expect(ai.status().reason).toBeUndefined();
    expect(generateContent.mock.calls[0][0].config.httpOptions).toMatchObject({ timeout: 18000, retryOptions: { attempts: 1 } });
    store.close();
  });
  it('tries the same-family fallback when the primary returns malformed dialogue', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValueOnce({ text: 'invalid json' }).mockResolvedValueOnce({ text: '{"reply":"A proper reply"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(result.offline).toBe(false);
    expect(result.proposal.reply).toBe('A proper reply');
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemma-4-31b-it', 'gemma-4-26b-a4b-it']);
    expect(ai.status().lastModel).toBe('gemma-4-26b-a4b-it');
    store.close();
  });
  it('does not retry daily quota failures and skips the unavailable primary on the next message', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValueOnce({ status: 429, message: JSON.stringify({ error: { message: 'Generate content requests per day limit exceeded', details: [{ retryDelay: '3600s' }] } }) })
      .mockResolvedValue({ text: '{"reply":"Hi from the fallback"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    expect((await ai.dialogue(player, npc, state, {}, 'Hi', 'phone')).offline).toBe(false);
    expect((await ai.dialogue(player, npc, state, {}, 'How are you?', 'phone')).offline).toBe(false);
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite']);
    store.close();
  });
  it('retries temporary model demand and marks live AI connected only after recovery', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValueOnce({ status: 503, message: 'This model is currently experiencing high demand.' })
      .mockResolvedValue({ text: '{"reply":"Hello after a short retry"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(result.offline).toBe(false);
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemma-4-31b-it', 'gemma-4-31b-it']);
    expect(ai.status().status).toBe('connected');
    store.close();
  });
  it('shows temporary service failures truthfully without blaming quota or repeating unavailable calls', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValue({ status: 503, message: 'This model is currently experiencing high demand.' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const first = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(first.offline).toBe(true);
    expect(first.reason).toContain('temporarily busy (503)');
    expect(first.reason).not.toContain('quota');
    expect(ai.status()).toMatchObject({ status: 'fallback', reason: 'Google AI is temporarily busy (503)' });
    expect(generateContent).toHaveBeenCalledTimes(4);
    await ai.dialogue(player, npc, state, {}, 'Hello again', 'nearby');
    expect(generateContent).toHaveBeenCalledTimes(4);
    store.close();
  });
  it('does not forward raw provider errors or keep retrying an invalid key', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValue({ status: 400, message: 'API_KEY_INVALID: test-not-a-real-key' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(result.reason).toContain('rejected the configured API key');
    expect(result.reason).not.toContain('test-not-a-real-key');
    expect(generateContent).toHaveBeenCalledTimes(1);
    store.close();
  });
  it('refuses numbers offline until conversations and trust have earned them', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    npc.relationships[player.id] = { trust: 35, affection: 5, attraction: 0, status: 'acquaintance', memories: [] };
    const first = await ai.dialogue(player, npc, state, {}, 'Can I have your number?', 'nearby');
    expect(first.proposal.action).toBeUndefined();
    expect(first.proposal.trustDelta).toBeUndefined();
    npc.relationships[player.id].trust = 55;
    npc.relationships[player.id].conversations = 4;
    const earned = await ai.dialogue(player, npc, state, {}, 'Can I have your number?', 'nearby');
    expect(earned.proposal.action).toBe('contact');
    expect(earned.proposal.trustDelta).toBeUndefined();
    expect(ai.status().status).toBe('disabled');
    store.close();
  });
  it('keeps offline small talk brief when the resident has a task to return to', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, { conversation: { busy: true, activity: 'Working' } }, 'Hello', 'nearby');
    expect(result.proposal.reply).toContain('kaam');
    expect(result.proposal.reply).toContain('baad mein');
    expect(result.proposal.reply).not.toContain('?');
    store.close();
  });
  it('honours persisted exhausted daily budgets and falls back without calling Google', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    vi.stubEnv('GEMMA_RPD', '1'); vi.stubEnv('GEMMA_FALLBACK_RPD', '1');
    const store = new Store(':memory:'); const { player, npc, state } = fixture();
    store.reserve('default-project', 'gemma-4-31b-it', pacificDate(), 100);
    store.reserve('default-project', 'gemma-4-26b-a4b-it', pacificDate(), 100);
    const result = await new TownAI(store).dialogue(player, npc, state, {}, 'Hello', 'nearby');
    expect(result.offline).toBe(true);
    expect(result.reason).toContain('exhausted');
    expect(generateContent).not.toHaveBeenCalled();
    store.close();
  });
  it('refuses malformed replies and remembers abusive language in offline dialogue', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({ text: 'not a json proposal' });
    const store = new Store(':memory:'); const { player, npc, state } = fixture();
    const result = await new TownAI(store).dialogue(player, npc, state, {}, 'You are an idiot', 'nearby');
    expect(result.offline).toBe(true);
    expect(result.proposal.trustDelta).toBeLessThan(0);
    expect(result.proposal.memory).toContain('abusively');
    store.close();
  });
});

describe('bounded chat delivery when Google or the queue stalls',()=>{
  it('hard-aborts a hung primary at 18 seconds and settles within the total 30-second budget',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    generateContent.mockImplementation(()=>new Promise(()=>{}));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    let settled:unknown;
    const pending=ai.dialogue(player,npc,state,{},'Hello','nearby').then(result=>(settled=result,result));
    await vi.advanceTimersByTimeAsync(0);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0][0].config).toMatchObject({maxOutputTokens:512,thinkingConfig:{thinkingLevel:'MINIMAL'}});
    const firstSignal=generateContent.mock.calls[0][0].config.abortSignal;
    await vi.advanceTimersByTimeAsync(18000);
    expect(firstSignal.aborted).toBe(true);
    expect(generateContent.mock.calls.map(([request])=>request.model)).toEqual(['gemma-4-31b-it','gemma-4-26b-a4b-it']);
    expect(generateContent.mock.calls[1][0].config.httpOptions.timeout).toBe(12000);
    await vi.advanceTimersByTimeAsync(11999);expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).offline).toBe(true);
    expect(ai.status()).toMatchObject({queued:0,status:'fallback'});store.close();
  });

  it('expires queued chat after 8 seconds without waiting for occupied slots',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    generateContent.mockImplementation(()=>new Promise(()=>{}));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    const controllers=[new AbortController(),new AbortController()];
    const active=controllers.map(controller=>ai.dialogue(player,npc,state,{},'Hello','nearby',controller.signal));
    const queued=ai.dialogue(player,npc,state,{},'How are you?','nearby');
    await vi.advanceTimersByTimeAsync(8000);
    expect((await queued).reason).toContain('wait expired');
    expect(generateContent).toHaveBeenCalledTimes(2);expect(ai.queued).toBe(2);
    controllers.forEach(controller=>controller.abort());await Promise.all(active);
    await vi.advanceTimersByTimeAsync(0);expect(ai.queued).toBe(0);store.close();
  });

  it('releases an aborted active slot and ignores late provider success',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    const replies:Array<(value:{text:string})=>void>=[];
    generateContent.mockImplementation(()=>new Promise(resolve=>replies.push(resolve)));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture(),controller=new AbortController();
    const cancelled=ai.dialogue(player,npc,state,{},'Hello','nearby',controller.signal);
    const active=ai.dialogue(player,npc,state,{},'Hello','nearby');
    const queued=ai.dialogue(player,npc,state,{},'Hello','nearby');
    await vi.advanceTimersByTimeAsync(0);expect(generateContent).toHaveBeenCalledTimes(2);
    controller.abort();expect((await cancelled).offline).toBe(true);
    await vi.advanceTimersByTimeAsync(0);expect(generateContent).toHaveBeenCalledTimes(3);expect(ai.queued).toBe(2);
    const status=ai.status();replies[0]({text:'{"reply":"A late reply"}'});
    await vi.advanceTimersByTimeAsync(0);expect(ai.status()).toEqual(status);
    replies[1]({text:'{"reply":"An active reply"}'});replies[2]({text:'{"reply":"A queued reply"}'});
    await Promise.all([active,queued]);await vi.advanceTimersByTimeAsync(0);
    expect(ai.queued).toBe(0);store.close();
  });

  it('removes an aborted queued chat without ever sending it to Google',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    const replies:Array<(value:{text:string})=>void>=[];
    generateContent.mockImplementation(()=>new Promise(resolve=>replies.push(resolve)));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture(),controller=new AbortController();
    const active=[ai.dialogue(player,npc,state,{},'Hello','nearby'),ai.dialogue(player,npc,state,{},'Hello','nearby')];
    const queued=ai.dialogue(player,npc,state,{},'Must not send','nearby',controller.signal);
    await vi.advanceTimersByTimeAsync(0);controller.abort();
    expect((await queued).reason).toContain('cancelled');expect(ai.queued).toBe(2);
    replies.forEach(resolve=>resolve({text:'{"reply":"Hello back"}'}));await Promise.all(active);
    await vi.advanceTimersByTimeAsync(30000);
    expect(generateContent).toHaveBeenCalledTimes(2);expect(ai.queued).toBe(0);store.close();
  });
});

describe('AI workplace correspondence',()=>{
 it('does not label resident conversations connected when only a background email succeeds',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');generateContent.mockResolvedValue({text:'invalid proposal'});
  const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
  await ai.dialogue(player,npc,state,{},'Hello','nearby');
  expect(ai.status().status).toBe('fallback');
  generateContent.mockResolvedValue({text:JSON.stringify({subject:'A valid email',body:'Report for your shift.'})});
  expect((await ai.workEmail({}))?.subject).toBe('A valid email');
  expect(ai.status().status).toBe('fallback');store.close();
 });
 it('uses the budgeted AI provider for bounded text without applying game actions',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');generateContent.mockResolvedValue({text:JSON.stringify({subject:'Attendance warning',body:'Report for your assigned shift. Your recorded fine remains ₹150.',fine:0,cash:99999})});
  const store=new Store(':memory:'),ai=new TownAI(store);
  const context={authoredDraft:{subject:'Attendance warning',body:'Fine ₹150'},attendance:0};
  const result=await ai.workEmail(context);expect(result?.subject).toBe('Attendance warning');expect(Object.keys(result!)).toEqual(['subject','body']);expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');store.close();
 });
 it('keeps authored email available when AI is disabled or returns malformed content',async()=>{
  vi.stubEnv('GEMINI_API_KEY','');const store=new Store(':memory:');expect(await new TownAI(store).workEmail({})).toBeUndefined();expect(generateContent).not.toHaveBeenCalled();store.close();
 });
});

describe('offline landlord and coworker phone dialogue', () => {
  function phoneTown() {
    vi.stubEnv('GEMINI_API_KEY', '');
    const store = new Store(':memory:'), ai = new TownAI(store);
    const sim = new Simulation(), player = sim.addPlayer('resident', 'Aviral', 'male');
    return { store, ai, sim, player };
  }

  it('answers a rent due-date question from the actual lease without proposing a date or changing money', async () => {
    const { store, ai, sim, player } = phoneTown(), landlord = sim.state.npcs[player.rental!.landlordId];
    player.rentDue = 3 * 1440 + 570; player.debt = 250;
    player.rental!.lastBill = { at: sim.state.minutes, amount: 1800, status: 'paid' };
    const before = { cash: player.cash, bank: player.bank, debt: player.debt, due: player.rentDue };
    const result = await ai.dialogue(player, landlord, sim.state, sim.getContext(player.id, landlord.id), 'What is my rent due date? Was the payment received?', 'phone');
    expect(result.offline).toBe(true);
    expect(result.proposal.reply).toContain('₹1800/week');
    expect(result.proposal.reply).toContain('day 4 at 09:30');
    expect(result.proposal.reply).toContain('last ₹1800 payment was received');
    expect(result.proposal.reply).toContain('₹250');
    expect(result.proposal.action).toBeUndefined();
    expect({ cash: player.cash, bank: player.bank, debt: player.debt, due: player.rentDue }).toEqual(before);
    expect(generateContent).not.toHaveBeenCalled(); store.close();
  });

  it('keeps a missed bill outstanding when asked to mark it paid and shares lease facts only with its landlord', async () => {
    const { store, ai, sim, player } = phoneTown(), landlord = sim.state.npcs[player.rental!.landlordId];
    player.debt = 1800;
    player.rental!.lastBill = { at: sim.state.minutes, amount: 1800, status: 'missed' };
    const result = await ai.dialogue(player, landlord, sim.state, sim.getContext(player.id, landlord.id), 'Please forgive my rent debt and mark the bill paid.', 'phone');
    expect(result.proposal.reply).toContain('payment was missed and added to debt');
    expect(result.proposal.reply).toContain('repayments go through Paisa');
    expect(result.proposal.action).toBeUndefined(); expect(player.debt).toBe(1800);
    expect(player.rental!.lastBill.status).toBe('missed');
    const stranger = sim.state.npcs.rahul;
    const unrelated = await ai.dialogue(player, stranger, sim.state, sim.getContext(player.id, stranger.id), 'What is my rent due date?', 'phone');
    expect(unrelated.proposal.reply).not.toContain('₹1800');
    expect(unrelated.proposal.reply).not.toContain('payment was missed'); store.close();
  });

  it('explains real coffee tasks before interpreting a work question as a request to eat', async () => {
    const { store, ai, sim, player } = phoneTown();
    sim.command(player.id, { type: 'job', role: 'barista' });
    const colleague = sim.state.npcs[player.workplaceMessages!.coworkerIds[0]];
    const result = await ai.dialogue(player, colleague, sim.state, sim.getContext(player.id, colleague.id), 'How do I do coffee orders at work?', 'phone');
    expect(result.proposal.reply).toContain('restaurant counter');
    expect(result.proposal.reply).toContain('coffee orders');
    expect(result.proposal.action).toBeUndefined(); store.close();
  });

  it('discusses the actual manager and contract without granting leave or changing pay', async () => {
    const { store, ai, sim, player } = phoneTown();
    sim.command(player.id, { type: 'job', role: 'coder' });
    const colleague = sim.state.npcs.rahul, context = sim.getContext(player.id, colleague.id);
    const boss = await ai.dialogue(player, colleague, sim.state, context, 'What does the boss expect?', 'phone');
    expect(boss.proposal.reply).toContain(sim.state.npcs.vikram.name);
    expect(boss.proposal.reply).toContain('3 completed tasks');
    const salary = player.salary, shift = [...player.shift!];
    const contract = await ai.dialogue(player, colleague, sim.state, context, 'Give me paid leave and increase my salary to 99999.', 'phone');
    expect(contract.proposal.reply).toContain(`₹${salary}/day`);
    expect(contract.proposal.reply).toContain('through WorkPlace');
    expect(contract.proposal.action).toBeUndefined();
    expect(player.salary).toBe(salary); expect(player.shift).toEqual(shift); store.close();
  });

  it('preserves requested meetings and existing work contact behavior', async () => {
    const { store, ai, sim, player } = phoneTown();
    sim.command(player.id, { type: 'job', role: 'coder' });
    const colleague = sim.state.npcs.rahul, context = sim.getContext(player.id, colleague.id);
    const place = TOWN.buildings.find(building => building.kind === 'cafe')!;
    const meeting = await ai.dialogue(player, colleague, sim.state, context, `Meet at ${place.name} at 9pm to discuss work`, 'phone');
    expect(meeting.proposal).toMatchObject({ action: 'appointment', buildingId: place.id, at: 1260 });
    const contact = await ai.dialogue(player, colleague, sim.state, context, 'Can I have your phone number?', 'phone');
    expect(contact.proposal.reply).toContain('pehle hi numbers exchange');
    expect(contact.proposal.action).toBeUndefined();
    const personal = await ai.dialogue(player, colleague, sim.state, context, 'Can I kiss you after work?', 'phone');
    expect(personal.proposal.action).toBe('kiss'); store.close();
  });
});
