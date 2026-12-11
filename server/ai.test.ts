import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
beforeEach(()=>{vi.spyOn(Math,'random').mockReturnValue(0.1);vi.stubEnv('AI_PROVIDER_PACING_MS','0');vi.stubEnv('ZAI_API_KEY','test-zai');vi.stubEnv('KILO_API_KEY','test-kilo');vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','');vi.stubEnv('CLOUDFLARE_API_TOKEN','');vi.stubEnv('GOOGLE_API_KEY','');vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY','');vi.stubGlobal('fetch',vi.fn(async (_url,options)=>{
  const request=JSON.parse(options.body);
  const value=await generateContent({...request,model:request.model||String(_url).match(/models\/([^:]+)/)?.[1],signal:options.signal});
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:value.text}]}}],choices:[{message:{content:value.text}}]})};
}));});

import { TownAI, pacificDate, buildNpcChatMessages, WORK_EMAIL_KILO_TIMEOUT_MS } from './ai';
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
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals();vi.restoreAllMocks(); generateContent.mockReset(); });
describe('AI dialogue boundary', () => {
  it('routes nighttime proposals through the configured background provider with shared IDs', async () => {
    generateContent.mockResolvedValue({text:JSON.stringify({kind:'injury',targetId:'resident_a',buildingId:'garage',summary:'An accident'})});
    const store = new Store(':memory:'), ai = new TownAI(store);
    const context = {minutes:1200,actorIds:['resident_a'],buildingIds:['garage']};
    expect(await ai.event(context)).toMatchObject({kind:'injury',targetId:'resident_a',buildingId:'garage'});
    const request = generateContent.mock.calls[0][0];
    expect(request.model).toBe('kilo-auto/free');
    expect(JSON.parse(request.messages[1].content)).toEqual(context);
    store.close();
  });
  it('routes random NPC ambient talk to Kilo Auto only', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({text:JSON.stringify({lines:[{actorId:'a',text:'Chai piyoge?'},{actorId:'b',text:'Haan, chalo.'}]})});
    const store = new Store(':memory:'), ai = new TownAI(store);
    expect(await ai.ambientTalk({actors:[{id:'a'},{id:'b'}]})).toHaveLength(2);
    expect(generateContent.mock.calls[0][0].model).toBe('kilo-auto/free');
    store.close();
  });
  it('routes news desk khabar and afwah to Kilo Auto only', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({text:JSON.stringify({stories:[
      {kind:'khabar',title:'Cafe fire controlled',body:'Firefighters controlled the cafe fire.',basedOn:['e1']},
      {kind:'afwah',title:'Afwah at chai stall',body:'Unconfirmed afwah says the cafe will stay shut.',basedOn:['e1']},
    ]})});
    const store = new Store(':memory:'), ai = new TownAI(store);
    const stories = await ai.newsDesk([{id:'e1',at:10,kind:'town',summary:'Firefighters controlled a cafe fire.'}]);
    expect(stories?.map(story=>story.kind)).toEqual(['khabar','afwah']);
    expect(generateContent.mock.calls[0][0].model).toBe('kilo-auto/free');
    store.close();
  });
  it('uses Pacific calendar dates including the UTC day boundary', () => {
    expect(pacificDate(new Date('2026-12-08T02:00:00Z'))).toBe('2026-12-07');
    expect(pacificDate(new Date('2026-07-08T06:59:00Z'))).toBe('2026-07-07');
  });
  it('without a key proposes a precise meeting instead of pretending it is committed', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');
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
  it('routes nearby to Gemini 3.5 first and phone without Cloudflare to Gemini 3.5 (full chains in status)', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({ text: '{"reply":"Hello!","trustDelta":100,"affectionDelta":100}' });
    const store = new Store(':memory:'); const ai = new TownAI(store); const { player, npc, state } = fixture();
    const nearby = await ai.dialogue(player, npc, state, { knownFacts: [] }, 'Hello', 'nearby');
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(nearby.proposal.trustDelta).toBe(4);
    expect(nearby.proposal.affectionDelta).toBe(3);
    await ai.dialogue(player, npc, state, {}, 'Remember me? Meet at the cafe tomorrow?', 'nearby');
    expect(generateContent.mock.calls[1][0].model).toBe('gemini-3.5-flash-lite');
    await ai.dialogue(player, npc, state, { knownFacts: [] }, 'How are you?', 'phone');
    expect(generateContent.mock.calls[2][0].model).toBe('gemini-3.5-flash-lite');
    expect(ai.status().routes.phone).toMatchObject({provider:'google',model:'gemini-3.5-flash-lite → gemini-3.1-flash-lite → glm-4.7-flash'});
    store.close();
  });
  it('reports configured but unverified until a valid model reply succeeds', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValue({ text: '{"reply":"Hello!"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    expect(ai.status()).toMatchObject({ enabled: true, status: 'unverified' });
    await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(ai.status()).toMatchObject({ status: 'connected', lastModel: 'gemini-3.5-flash-lite' });
    expect(ai.status().reason).toBeUndefined();
    expect(generateContent.mock.calls[0][0].response_format).toMatchObject({type:'json_object'});
    store.close();
  });
  it('falls back to Gemini 3.1 when Gemini 3.5 returns malformed output', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockResolvedValueOnce({ text: 'invalid json' }).mockResolvedValueOnce({ text: '{"reply":"A proper reply"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(result.offline).toBe(false);
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
    expect(ai.status().models).toEqual(['gemini-3.1-flash-lite','glm-4.7-flash','kilo-auto/free','gemini-3.5-flash-lite']);
    store.close();
  });
  it('does not retry daily quota failures and skips the unavailable primary on the next message', async () => {
    vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValueOnce({ status: 429, message: JSON.stringify({ error: { message: 'Generate content requests per day limit exceeded', details: [{ retryDelay: '3600s' }] } }) })
      .mockResolvedValue({ text: '{"reply":"Hi from the fallback"}' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    expect((await ai.dialogue(player, npc, state, {}, 'Hi', 'phone')).offline).toBe(true);
    expect((await ai.dialogue(player, npc, state, {}, 'How are you?', 'phone')).offline).toBe(true);
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite']);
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
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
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
    expect(first.reason).toContain('gemini-3.5-flash-lite: google AI is temporarily busy (503)');
    expect(first.reason).toContain('gemini-3.1-flash-lite: google AI is temporarily busy (503)');
    expect(first.reason).toContain('glm-4.7-flash: zai AI is temporarily busy (503)');
    expect(first.reason).not.toContain('quota');
    expect(ai.status()).toMatchObject({ status: 'fallback' });
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'glm-4.7-flash']);
    const second = await ai.dialogue(player, npc, state, {}, 'Hello again', 'nearby');
    expect(second.offline).toBe(true);
    expect(generateContent).toHaveBeenCalledTimes(3);
    store.close();
  });
  it('does not forward raw provider errors or keep retrying an invalid key', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    generateContent.mockRejectedValue({ status: 400, message: 'API_KEY_INVALID: test-not-a-real-key' });
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, {}, 'Hi', 'nearby');
    expect(result.offline).toBe(true);
    expect(result.reason).toContain('google rejected the configured API key');
    expect(result.reason).toContain('zai rejected the configured API key');
    expect(result.reason).not.toContain('test-not-a-real-key');
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'glm-4.7-flash']);
    await ai.dialogue(player, npc, state, {}, 'Hi again', 'nearby');
    expect(generateContent).toHaveBeenCalledTimes(2);
    store.close();
  });
  it('offline number NPC ki marzi se: stranger ko mana, bharosa ho to haan', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    npc.relationships[player.id] = { trust: 35, affection: 5, attraction: 0, status: 'acquaintance', memories: [] };
    const first = await ai.dialogue(player, npc, state, {}, 'Can I have your number?', 'nearby');
    expect(first.proposal.share).toBe('none');
    npc.relationships[player.id].trust = 55;
    npc.relationships[player.id].status = 'friend';
    npc.relationships[player.id].conversations = 4;
    const earned = await ai.dialogue(player, npc, state, {}, 'Can I have your number?', 'nearby');
    expect(earned.proposal.share).toBe('share_number');
    expect(earned.proposal.reply).toContain('+91');
    expect(ai.status().status).toBe('disabled');
    store.close();
  });
  it('keeps offline small talk brief when the resident has a task to return to', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');
    const store = new Store(':memory:'), ai = new TownAI(store);
    const { player, npc, state } = fixture();
    const result = await ai.dialogue(player, npc, state, { conversation: { busy: true, activity: 'Working' } }, 'Hello', 'nearby');
    expect(result.proposal.reply).toContain('kaam');
    expect(result.proposal.reply).toContain('baad mein');
    expect(result.proposal.reply).not.toContain('?');
    store.close();
  });
  it('honours persisted exhausted daily budgets and falls through Gemini without calling budget-exhausted ZAI', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key');
    vi.stubEnv('ZAI_RPD', '1');
    generateContent.mockRejectedValue({ status: 503, message: 'busy' });
    const store = new Store(':memory:'); const { player, npc, state } = fixture();
    store.reserve('default-project', 'zai:glm-4.7-flash', pacificDate(), 100);
    store.reserve('default-project', 'zai:glm-4.7-flash', pacificDate(), 100);
    const result = await new TownAI(store).dialogue(player, npc, state, {}, 'Hello', 'nearby');
    expect(result.offline).toBe(true);
    expect(generateContent.mock.calls.map(([request]) => request.model)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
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

describe('bounded chat delivery when Google Gemini or the queue stalls',()=>{
  it('hard-aborts each nearby model at six seconds and bounds the hung chain',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    generateContent.mockImplementation(()=>new Promise(()=>{}));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    let settled:unknown;
    const pending=ai.dialogue(player,npc,state,{},'Hello','nearby').then(result=>(settled=result,result));
    await vi.advanceTimersByTimeAsync(0);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0][0].max_tokens).toBe(512);
    const firstSignal=generateContent.mock.calls[0][0].signal;
    await vi.advanceTimersByTimeAsync(6000);
    expect(firstSignal.aborted).toBe(true);
    expect(generateContent.mock.calls.map(([request])=>request.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite']);
    await vi.advanceTimersByTimeAsync(6000);
    expect(generateContent.mock.calls.map(([request])=>request.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite','glm-4.7-flash']);
    await vi.advanceTimersByTimeAsync(6000);

    expect(settled).toBeDefined();
    expect((await pending).offline).toBe(true);
    expect(ai.status()).toMatchObject({queued:0,status:'fallback'});store.close();
  });

  it('expires queued chat after 8 seconds without waiting for occupied slots',async()=>{
    vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
    generateContent.mockImplementation(()=>new Promise(()=>{}));
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    const controllers=[new AbortController(),new AbortController()];
    const active=controllers.map(controller=>ai.dialogue(player,npc,state,{},'Hello','phone',controller.signal));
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

  it('removes an aborted queued chat without ever sending it to Google Gemini',async()=>{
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
  vi.useFakeTimers();
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');generateContent.mockResolvedValue({text:'invalid proposal'});
  const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
  await ai.dialogue(player,npc,state,{},'Hello','nearby');
  expect(ai.status().status).toBe('fallback');
  await vi.advanceTimersByTimeAsync(16000);
  generateContent.mockResolvedValue({text:JSON.stringify({subject:'A valid email',body:'Report for your shift.'})});
  expect((await ai.workEmail({}))?.subject).toBe('A valid email');
  expect(ai.status().status).toBe('fallback');store.close();
 });
 it('uses the budgeted AI provider for bounded text without applying game actions',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');generateContent.mockResolvedValue({text:JSON.stringify({subject:'Attendance warning',body:'Report for your assigned shift. Your recorded fine remains ₹150.',fine:0,cash:99999})});
  const store=new Store(':memory:'),ai=new TownAI(store);
  const context={authoredDraft:{subject:'Attendance warning',body:'Fine ₹150'},attendance:0};
  const result=await ai.workEmail(context);expect(result?.subject).toBe('Attendance warning');expect(Object.keys(result!)).toEqual(['subject','body']);expect(generateContent.mock.calls[0][0].model).toBe('kilo-auto/free');store.close();
 });
 it('keeps authored email available when AI is disabled or returns malformed content',async()=>{
  vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');const store=new Store(':memory:');expect(await new TownAI(store).workEmail({})).toBeUndefined();expect(generateContent).not.toHaveBeenCalled();store.close();
 });
 it('routes boss review email Kilo first, then ZAI, Gemini last',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
  generateContent.mockRejectedValueOnce({status:503,message:'busy'}).mockRejectedValueOnce({status:503,message:'busy'})
   .mockResolvedValue({text:JSON.stringify({subject:'Shift review',body:'Good pace. Keep attendance up.'})});
  const store=new Store(':memory:'),ai=new TownAI(store);
  expect(ai.status().routes.workEmail).toMatchObject({enabled:true,model:'kilo-auto/free → glm-4.7-flash → gemini-3.5-flash-lite'});
  expect((await ai.workEmail({kind:'review'}))?.subject).toBe('Shift review');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['kilo-auto/free','glm-4.7-flash','gemini-3.5-flash-lite']);
  store.close();
 });
 it('manager reply answers the message: a Kilo policy dump is rejected and ZAI answers the leave decision',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
  generateContent.mockResolvedValueOnce({text:JSON.stringify({subject:'Re: leave',body:'Software developers may work from their own home laptop on at most two distinct days per calendar week. The allowance resets on Monday.'})})
   .mockResolvedValue({text:JSON.stringify({subject:'Re: leave',body:'Yes Aviral, take today off. Your paid holiday leave is approved and recorded. See you on your next shift.'})});
  const store=new Store(':memory:'),ai=new TownAI(store);
  const result=await ai.workEmail({mode:'reply',playerMessage:'can i take leave today',decision:'Yes, Aviral — take today off. Your holiday leave is approved and recorded (paid). Balance left: sick 5, holiday 9.',player:{name:'Aviral',job:'Software Developer',salary:585}});
  expect(result?.body).toContain('approved');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['kilo-auto/free','glm-4.7-flash']);
  const prompt=generateContent.mock.calls[0][0].messages[1].content;
  expect(prompt).toContain('can i take leave today');expect(prompt).toContain('approved and recorded');
  store.close();
 });
 it('manager reply returns undefined when Kilo, ZAI and Gemini all fail, so the short logic fallback stands',async()=>{
  vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
  generateContent.mockRejectedValue({status:503,message:'busy'});
  const store=new Store(':memory:'),ai=new TownAI(store);
  expect(await ai.workEmail({mode:'reply',playerMessage:'can i take leave today',decision:'Approved.'})).toBeUndefined();
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['kilo-auto/free','glm-4.7-flash','gemini-3.5-flash-lite']);
  store.close();
 });
 it('manager reply: Kilo timeout falls through to ZAI instead of waiting all day',async()=>{
  vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
  generateContent.mockImplementation((request:any)=>request.model==='kilo-auto/free'
    ? new Promise(()=>{})
    : Promise.resolve({text:JSON.stringify({subject:'Re: leave',body:'Yes Aviral, take today off. Leave approved.'})}));
  const store=new Store(':memory:'),ai=new TownAI(store);
  const pending=ai.workEmail({mode:'reply',playerMessage:'can i take leave today',decision:'Approved.'});
  await vi.advanceTimersByTimeAsync(WORK_EMAIL_KILO_TIMEOUT_MS);
  expect((await pending)?.body).toContain('Leave approved');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['kilo-auto/free','glm-4.7-flash']);
  store.close();
 });
 it('boss email still works when only ZAI or only Gemini is configured',async()=>{
  generateContent.mockResolvedValue({text:JSON.stringify({subject:'Shift review',body:'Report on time.'})});
  vi.stubEnv('KILO_API_KEY','');vi.stubEnv('GEMINI_API_KEY','');
  let store=new Store(':memory:');expect((await new TownAI(store).workEmail({}))?.subject).toBe('Shift review');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['glm-4.7-flash']);store.close();
  generateContent.mockClear();vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
  store=new Store(':memory:');expect((await new TownAI(store).workEmail({}))?.subject).toBe('Shift review');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite']);store.close();
 });
});

describe('offline landlord and coworker phone dialogue', () => {
  function phoneTown() {
    vi.stubEnv('GEMINI_API_KEY', '');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');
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

it('posts server-side Google Gemini structured output requests and handles HTTP rate limits',async()=>{
 vi.stubEnv('GEMINI_API_KEY','test-not-real');
 const fetchMock=vi.fn().mockResolvedValueOnce({ok:false,status:429,headers:new Headers({'retry-after':'1'}),text:async()=>'{"error":{"message":"rate limited"}}'})
 .mockResolvedValue({ok:true,json:async()=>({choices:[{message:{content:'{"reply":"Recovered"}'}}]})});
 vi.stubGlobal('fetch',fetchMock);
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 expect((await ai.dialogue(player,npc,state,{},'Hi','nearby')).offline).toBe(false);
 const [url,options]=fetchMock.mock.calls[0];
 expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
 const body=JSON.parse(options.body);expect(body.model).toBe('gemini-3.5-flash-lite');expect(body.response_format).toEqual({type:'json_object'});
 expect(body.messages[0].content).toContain('reply');
 expect(options.headers.Authorization).toBe('Bearer test-not-real');
 expect(fetchMock).toHaveBeenCalledTimes(2);
 expect(JSON.parse(fetchMock.mock.calls[1][1].body).model).toBe('gemini-3.1-flash-lite');store.close();
});

it('rejects nonfinite sentiment deltas from malformed numeric model output',async()=>{
 vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
 generateContent.mockResolvedValue({text:'{"reply":"Hello","trustDelta":1e999,"affectionDelta":-1e999}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 const result=await ai.dialogue(player,npc,state,{},'Hi','nearby');
 expect(result.proposal.trustDelta).toBe(0);expect(result.proposal.affectionDelta).toBe(0);
 store.close();
});

it('preserves complete bounded social pairs and authoritative duty constraints in the planning prompt',async()=>{
 vi.stubEnv('GEMINI_API_KEY','test-not-a-real-key');
 generateContent.mockResolvedValue({text:'{"fromId":"rahul","toId":"p1","kind":"date","buildingId":"cafe"}'});
 const store=new Store(':memory:'),ai=new TownAI(store);
 const context={minutes:600,actors:[{id:'rahul',duty:{start:540,end:1020},nextShift:{start:1980,end:2460},activity:'Working',relationships:{}}],
 pairs:[{fromId:'rahul',toId:'p1',available:false,reason:'On duty',partner:true}],places:[{id:'cafe'}],rules:['Respect obligations']};
 await ai.socialPlan(context);
 const prompt=generateContent.mock.calls[0][0].messages[1].content;
 expect(JSON.parse(prompt)).toEqual(context);
 expect(prompt).toContain('nextShift');expect(prompt).toContain('On duty');store.close();
});

it('uses Gemini for nearby and boss email last when ZAI/Kilo are missing while other background stays offline',async()=>{
 vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');vi.stubEnv('GEMINI_API_KEY','google-test');
 generateContent.mockResolvedValue({text:'{"reply":"Phone connected"}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 expect((await ai.dialogue(player,npc,state,{},'Hi','nearby')).offline).toBe(false);
 expect(await ai.event({})).toBeUndefined();expect(await ai.socialPlan({})).toBeUndefined();generateContent.mockResolvedValue({text:JSON.stringify({subject:'Shift review',body:'Report on time.'})});expect((await ai.workEmail({}))?.subject).toBe('Shift review');expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.5-flash-lite']);generateContent.mockResolvedValue({text:'{"reply":"Phone connected"}'});
 expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).offline).toBe(false);
 expect(ai.status().routes.nearby.status).toBe('connected');expect(ai.status().routes.phone.status).toBe('connected');store.close();
});
it('routes background jobs to Kilo first without unsupported response format and isolates provider failures',async()=>{
 vi.stubEnv('GEMINI_API_KEY','google-test');
 generateContent.mockResolvedValueOnce({text:'{"kind":"gathering"}'}).mockResolvedValueOnce({text:'{"subject":"Shift","body":"Report on time"}'}).mockResolvedValueOnce({text:'{"fromId":"rahul","toId":"p1","kind":"date"}'});
 const store=new Store(':memory:'),ai=new TownAI(store);
 await ai.event({});await ai.workEmail({});await ai.socialPlan({});
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['kilo-auto/free','kilo-auto/free','kilo-auto/free']);
 for(const [r] of generateContent.mock.calls){expect(r.response_format).toBeUndefined();expect(r.messages[0].content).toContain('JSON');}
 generateContent.mockRejectedValueOnce({status:401,message:'invalid key'});
 expect(await ai.event({})).toBeUndefined();
 expect(ai.status().routes.background.status).toBe('fallback');
 generateContent.mockResolvedValue({text:'{"reply":"Google works"}'});
 const {player,npc,state}=fixture();expect((await ai.dialogue(player,npc,state,{},'Hi','nearby')).offline).toBe(false);
 expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).offline).toBe(false);
 expect(generateContent.mock.calls.slice(3).map(([r])=>r.model)).toEqual(['kilo-auto/free','gemini-3.5-flash-lite','gemini-3.5-flash-lite']);
 expect(ai.status().routes.phone.status).toBe('connected');expect(ai.status().routes.nearby.status).toBe('connected');store.close();
});
it('phone chat without ZAI prefers Gemini 3.5 Flash Lite through Google structured JSON',async()=>{
 vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY','google-test');
 generateContent.mockResolvedValue({text:'{"reply":"Phone reply"}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();await ai.dialogue(player,npc,state,{},'Hi','phone');
 expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
 expect(generateContent.mock.calls[0][0].generationConfig.responseMimeType).toBe('application/json');store.close();
});

it('phone Gemini fallback reserves separate persisted budgets for 3.5 then 3.1 Flash Lite',async()=>{
 vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY','google-test');vi.stubEnv('GEMINI_RPD','1');
 generateContent.mockResolvedValue({text:'{"reply":"Hello on phone"}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 expect((await ai.dialogue(player,npc,state,{},'First','phone')).offline).toBe(false);
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite']);
 expect((await ai.dialogue(player,npc,state,{},'Second','phone')).offline).toBe(false);
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite']);
 expect(store.usage('default-project','google:gemini-3.5-flash-lite',pacificDate())).toBe(1);
 expect(store.usage('default-project','google:gemini-3.1-flash-lite',pacificDate())).toBe(1);
 expect((await ai.dialogue(player,npc,state,{},'Third','phone')).offline).toBe(true);
 expect(generateContent).toHaveBeenCalledTimes(2);store.close();
});


describe('nearby chat routing regressions',()=>{
 it('caps dialogue including the recorded current turn and removes transcript context',()=>{
  const history=Array.from({length:20},(_,i)=>({role:i%2?'assistant':'user',content:`turn ${i}`}));
  history.push({role:'user',content:'current'});
  const messages=buildNpcChatMessages('system',{recentDialogue:['hidden old'],nested:{transcript:'hidden transcript'},known:'fact'},'current',history);
  expect(messages[0]).toEqual({role:'system',content:'system'});
  expect(messages.slice(2)).toHaveLength(7); // last 6 history turns + current (quota trim)
  expect(messages.filter(m=>m.content==='current')).toHaveLength(1);
  expect(JSON.stringify(messages)).not.toContain('hidden');
  const large=buildNpcChatMessages('system',{},'x'.repeat(25000),history);
  expect(large.reduce((n,m)=>n+m.content.length,0)).toBeLessThanOrEqual(20000);
  expect(()=>buildNpcChatMessages('s'.repeat(20001),{},'hi',[])).toThrow('budget');
 });
 it('concurrent nearby chats do not block each other; hung first times out to Gemini 3.1 and late reply is ignored',async()=>{
  vi.useFakeTimers();vi.stubEnv('GEMINI_API_KEY','test-google');
  let late!:(value:{text:string})=>void;
  generateContent.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;})).mockResolvedValue({text:'{"reply":"Gemini reply"}'});
  const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
  const first=ai.dialogue(player,npc,state,{},'first','nearby');
  const second=ai.dialogue(player,npc,state,{},'second','nearby');
  await vi.advanceTimersByTimeAsync(0);
  expect((await second).offline).toBe(false);
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.5-flash-lite']);
  await vi.advanceTimersByTimeAsync(6000);expect((await first).offline).toBe(false);
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.5-flash-lite','gemini-3.1-flash-lite']);
  const status=ai.status();late({text:'{"reply":"Late Gemini reply"}'});await vi.advanceTimersByTimeAsync(0);expect(ai.status()).toEqual(status);
  await ai.dialogue(player,npc,state,{},'third','nearby');expect(generateContent.mock.calls.at(-1)![0].model).toBe('gemini-3.1-flash-lite');store.close();
 });
 it.each([429,500,503,'network'])('falls back once for %s',async failure=>{
  vi.stubEnv('GEMINI_API_KEY','test-google');
  generateContent.mockRejectedValueOnce(typeof failure==='number'?{status:failure}:new Error('network')).mockResolvedValue({text:'{"reply":"Fallback"}'});
  const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
  expect((await ai.dialogue(player,npc,state,{},'hi','nearby')).offline).toBe(false);
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite']);
  expect(ai.status().routes.nearby).toMatchObject({model:'gemini-3.1-flash-lite',provider:'google',status:'connected'});store.close();
 });
 it.each([400,401,403,404])('falls through the chain for HTTP %s, cools down the failed model, next message uses the next model',async status=>{
  vi.stubEnv('GEMINI_API_KEY','test-google');generateContent.mockRejectedValueOnce({status}).mockResolvedValue({text:'{"reply":"Recovered"}'});
  const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
  // 401 = invalid key: both Gemini models share it, so skip straight to ZAI.
  const chain=status===401?['gemini-3.5-flash-lite','glm-4.7-flash']:['gemini-3.5-flash-lite','gemini-3.1-flash-lite'];
  expect((await ai.dialogue(player,npc,state,{},'hi','nearby')).offline).toBe(false);
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(chain);
  await ai.dialogue(player,npc,state,{},'again','nearby');
  expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual([...chain,chain[1]]);store.close();
 });
});

it('phone chat: Gemini 3.5 failure falls back to Gemini 3.1 Flash Lite with NPC context',async()=>{
 vi.stubEnv('GEMINI_API_KEY','google-test');
 generateContent.mockRejectedValueOnce({status:503,message:'busy'}).mockResolvedValue({text:'{"reply":"I work at Aangan Family Restaurant, serving customers."}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 npc.name='Isha Mehta';npc.job='Waitress';(npc as any).workplace='restaurant';npc.activity='serving customers';
 const result=await ai.dialogue(player,npc,state,{npc:{name:'Isha Mehta',job:'Waitress',workplace:'Aangan Family Restaurant',activity:'serving customers'},relationship:{trust:38},knownMemories:['landlord at Aangan Rental Apartments']},'where do you work ?','phone');
 expect(result.offline).toBe(false);
 expect(result.proposal.reply).toContain('Aangan Family Restaurant');
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite']);
 const prompt=generateContent.mock.calls[1][0].contents?.[0]?.parts?.[0]?.text||generateContent.mock.calls[1][0].messages?.[1]?.content||'';
 expect(prompt).toContain('Aangan Family Restaurant');expect(prompt).toContain('where do you work');
 expect(ai.status().routes.phone.enabled).toBe(true);
 expect(ai.status().routes.phone.model).toContain('gemini-3.5-flash-lite');
 store.close();
});
it('phone chat order without Cloudflare: 3.5 -> 3.1 -> ZAI -> canned',async()=>{
 vi.stubEnv('GEMINI_API_KEY','google-test');
 generateContent.mockRejectedValueOnce({status:503,message:'busy'}).mockRejectedValueOnce({status:503,message:'busy'}).mockResolvedValue({text:'{"reply":"ZAI last resort"}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 const result=await ai.dialogue(player,npc,state,{},'Hi','phone');
 expect(result.offline).toBe(false);expect(result.proposal.reply).toContain('ZAI last resort');
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite','glm-4.7-flash']);
 store.close();
 const store2=new Store(':memory:'),ai2=new TownAI(store2);
 generateContent.mockClear();generateContent.mockRejectedValue({status:503,message:'busy'});
 const canned=await ai2.dialogue(player,npc,state,{},'Hi again','phone');
 expect(canned.offline).toBe(true);
 expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite','glm-4.7-flash']);
 store2.close();
});
it('phone chat works with only ZAI configured (no Gemini key)',async()=>{
 vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('GOOGLE_API_KEY','');
 generateContent.mockResolvedValue({text:'{"reply":"Phone par ZAI se jawab."}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 expect(ai.enabledFor('phone')).toBe(true);
 expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).offline).toBe(false);
 expect(generateContent.mock.calls[0][0].model).toBe('glm-4.7-flash');
 store.close();
});
it('GOOGLE_API_KEY alias configures Gemini phone fallback',async()=>{
 vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('GOOGLE_API_KEY','google-alias-test');
 generateContent.mockResolvedValue({text:'{"reply":"Alias works"}'});
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 expect(ai.enabledFor('phone')).toBe(true);
 expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).offline).toBe(false);
 expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
 store.close();
});
it('offline phone reply still answers where NPC works, in English, even when busy',async()=>{
 vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('GOOGLE_API_KEY','');vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('KILO_API_KEY','');
 const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
 npc.name='Isha Mehta';npc.job='Waitress';npc.activity='serving customers';
 const place=TOWN.buildings.find(b=>b.kind==='restaurant')||TOWN.buildings[0];
 (npc as any).workplace=place.id;
 const result=await ai.dialogue(player,npc,state,{conversation:{busy:true}},'where do you work ?','phone');
 expect(result.offline).toBe(true);
 expect(result.proposal.reply).toContain(place.name);
 expect(result.proposal.reply).toContain('Waitress');
 expect(result.proposal.reply).not.toContain('kaam ke beech');
 expect(generateContent).not.toHaveBeenCalled();
 store.close();
});

describe('Play Store reviews routing', () => {
  it('routes reviews to ZAI only, even when Kilo and Gemini are configured', async () => {
    vi.stubEnv('GEMINI_API_KEY','google-test');
    generateContent.mockResolvedValue({text:JSON.stringify({apps:{bank:[{author:'Asha',stars:5,text:'Mast app hai',helpful:3}]}})});
    const store=new Store(':memory:'),ai=new TownAI(store);
    expect(await ai.playStoreReviews({apps:[{id:'bank'}]})).toEqual({bank:[{author:'Asha',stars:5,text:'Mast app hai',helpful:3}]});
    expect(generateContent.mock.calls.map(([r])=>r.model)).toEqual(['glm-4.7-flash']);
    store.close();
  });
  it('without a ZAI key returns undefined so the local review fallback runs', async () => {
    vi.stubEnv('ZAI_API_KEY','');vi.stubEnv('GEMINI_API_KEY','google-test');
    const store=new Store(':memory:'),ai=new TownAI(store);
    expect(await ai.playStoreReviews({apps:[{id:'bank'}]})).toBeUndefined();
    expect(generateContent).not.toHaveBeenCalled();
    store.close();
  });
});

describe('IndoreGram AI post routing', () => {
  it('routes IndoreGram art post to Kilo Auto only', async () => {
    generateContent.mockResolvedValue({text:JSON.stringify({posts:[{authorId:'npc1',mode:'art',location:'Sarafa Bazaar',filter:'warm',caption:'Sarafa drawing #IndoreGram',aiArt:{bg:'#1a2340',shapes:[{t:'c',coords:[80,20,10],fill:'#ffd166'}]},comments:[{authorId:'npc2',text:'Mast!'}]}]})});
    const store = new Store(':memory:'), ai = new TownAI(store);
    const result = await ai.indoreGramPost({npcs:[{id:'npc1'}]});
    expect((result?.posts[0] as any)?.mode).toBe('art');
    expect(generateContent.mock.calls[0][0].model).toBe('kilo-auto/free');
    store.close();
  });
  it('without Kilo key returns undefined so authored fallback runs', async () => {
    vi.stubEnv('KILO_API_KEY','');
    const store = new Store(':memory:'), ai = new TownAI(store);
    expect(await ai.indoreGramPost({npcs:[]})).toBeUndefined();
    expect(generateContent).not.toHaveBeenCalled();
    store.close();
  });
});
