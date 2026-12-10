import { afterEach, describe, expect, it, vi } from 'vitest';
import { TownAI } from './ai';
import { Store } from './store';
import type { Actor, WorldState } from '../shared/types';

const fixture = () => ({
  player: { id:'player', name:'Aviral', contacts:[], relationships:{}, activity:'idle' } as unknown as Actor,
  npc: { id:'npc', name:'Riya', job:'Developer', activity:'idle', relationships:{player:{trust:45,affection:15,attraction:15,status:'friend',memories:[]}} } as unknown as Actor,
  state: { minutes:480 } as WorldState,
});
const cf = (reply:string, neurons=12) => ({ ok:true, headers:new Headers({'cf-ai-neurons':String(neurons)}), json:async()=>({success:true,result:{response:JSON.stringify({reply})}}) });
const gemini = (reply:string) => ({ ok:true, headers:new Headers(), json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({reply})}]}}]}) });
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('Cloudflare Workers AI fast chat',()=>{
  it('routes phone chat to Cloudflare 70B first with short output',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct-test');vi.stubEnv('CLOUDFLARE_API_TOKEN','token-test');
    vi.stubEnv('GEMINI_API_KEY','gemini-test');vi.stubEnv('ZAI_API_KEY','');
    const fetchMock=vi.fn(async(..._args:any[])=>cf('Cloudflare se fast jawab'));vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    const result=await ai.dialogue(player,npc,state,{},'Hi','phone');
    expect(result.proposal.reply).toContain('Cloudflare');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.cloudflare.com/client/v4/accounts/acct-test/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_tokens).toBeLessThanOrEqual(384);
    expect(ai.status().routes.phone.provider).toBe('cloudflare');
    store.close();
  });
  it('uses Cloudflare 8B fallback then Gemini on 429',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct-test');vi.stubEnv('CLOUDFLARE_API_TOKEN','token-test');
    vi.stubEnv('GEMINI_API_KEY','gemini-test');vi.stubEnv('ZAI_API_KEY','');
    const fetchMock=vi.fn()
      .mockResolvedValueOnce({ok:false,status:429,headers:new Headers(),text:async()=>'rate limited'})
      .mockResolvedValueOnce({ok:false,status:429,headers:new Headers(),text:async()=>'rate limited'})
      .mockResolvedValueOnce(gemini('Gemini fallback'));
    vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).proposal.reply).toContain('Gemini');
    expect(fetchMock.mock.calls.map(c=>String(c[0]))).toEqual([
      'https://api.cloudflare.com/client/v4/accounts/acct-test/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      'https://api.cloudflare.com/client/v4/accounts/acct-test/ai/run/@cf/meta/llama-3.1-8b-instruct-fp8-fast',
      expect.stringContaining('gemini-3.5-flash-lite'),
    ]);
    store.close();
  });
  it('skips Cloudflare silently without both env values',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct-test');vi.stubEnv('CLOUDFLARE_API_TOKEN','');
    vi.stubEnv('GEMINI_API_KEY','gemini-test');vi.stubEnv('ZAI_API_KEY','');
    const fetchMock=vi.fn(async(..._args:any[])=>gemini('Gemini only'));vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    expect((await ai.dialogue(player,npc,state,{},'Hi','phone')).proposal.reply).toContain('Gemini');
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('cloudflare');
    store.close();
  });
  it('daily neuron budget guard falls back after usage header',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct-test');vi.stubEnv('CLOUDFLARE_API_TOKEN','token-test');
    vi.stubEnv('CLOUDFLARE_DAILY_NEURONS','50');vi.stubEnv('GEMINI_API_KEY','gemini-test');vi.stubEnv('ZAI_API_KEY','');
    const fetchMock=vi.fn().mockResolvedValueOnce(cf('First',100)).mockResolvedValue(gemini('Budget fallback'));
    vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    await ai.dialogue(player,npc,state,{},'Hi','phone');
    expect((await ai.dialogue(player,npc,state,{},'Again','phone')).proposal.reply).toContain('Budget');
    expect(fetchMock.mock.calls.filter(c=>String(c[0]).includes('cloudflare'))).toHaveLength(1);
    store.close();
  });
  it('DilSe uses Cloudflare first',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct-test');vi.stubEnv('CLOUDFLARE_API_TOKEN','token-test');
    vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('ZAI_API_KEY','');
    const fetchMock=vi.fn(async(..._args:any[])=>cf('DilSe fast'));vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store);
    expect((await ai.datingReply({message:'hi'}))?.reply).toContain('DilSe');
    expect(String(fetchMock.mock.calls[0][0])).toContain('cloudflare');
    store.close();
  });
});

describe('final routing',()=>{
  it('in-person chat Gemini 3.5 -> 3.1 -> Z',async()=>{
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID','acct');vi.stubEnv('CLOUDFLARE_API_TOKEN','tok');
    vi.stubEnv('GEMINI_API_KEY','gemini-test');vi.stubEnv('ZAI_API_KEY','zai-test');
    const fetchMock=vi.fn(async(...args:any[])=>{
      const model=JSON.parse(args[1].body).model;
      if(model.startsWith('gemini'))return {ok:false,status:503,headers:new Headers(),text:async()=>'busy',json:async()=>({})};
      return {ok:true,headers:new Headers(),json:async()=>({choices:[{message:{content:JSON.stringify({reply:'Z nearby'})}}]})};
    });vi.stubGlobal('fetch',fetchMock);
    const store=new Store(':memory:'),ai=new TownAI(store),{player,npc,state}=fixture();
    expect((await ai.dialogue(player,npc,state,{},'Hi','nearby')).proposal.reply).toContain('Z nearby');
    expect(fetchMock.mock.calls.map(c=>JSON.parse(c[1].body).model)).toEqual(['gemini-3.5-flash-lite','gemini-3.1-flash-lite','glm-4.7-flash']);
    expect(ai.status().routes.nearby.model).toBe('glm-4.7-flash');
    store.close();
  });
});
