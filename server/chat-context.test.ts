import { afterEach, describe, expect, it, vi } from 'vitest';
import { TownAI, guardDirectAnswer } from './ai';
import { Store } from './store';

const facts = { name: 'Priya Sharma', age: 27, gender: 'female', job: 'Cafe worker', workplace: 'Aangan Family Restaurant', location: 'Aangan Family Restaurant' };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('DilSe/phone direct-question guard', () => {
  it('age+earn: income may be declined but real age is stated', () => {
    const out = guardDirectAnswer('Seedhe sawaal! Income discuss karne nahi aayi hoon, genuine connection ke liye aayi hoon.', facts,
      [{ from: 'them', text: 'What is your age and how much do you earn ?' }]);
    expect(out).toContain('27');
    expect(out).toContain('Income discuss');
  });
  it("'age ?' follow-up: unrelated Rajwada reply gets the age, flip-back removed", () => {
    const out = guardDirectAnswer('Haan, Rajwada ki shaam sach mein bahut pyaari hoti hai. Par aap mere sawaal se bach kyun rahe ho, age aur earnings toh batao?', facts, [
      { from: 'them', text: 'What is your age and how much do you earn ?' },
      { from: 'me', text: 'Income discuss karne nahi aayi hoon.' },
      { from: 'them', text: 'age ?' },
    ]);
    expect(out.startsWith("I'm 27 years old.")).toBe(true);
    expect(out).not.toContain('age aur earnings toh batao');
  });
  it('vague short follow-up revives the unanswered question', () => {
    const out = guardDirectAnswer('Chai peete hain kabhi!', facts, [
      { from: 'them', text: 'tumhari umar kitni hai?' },
      { from: 'me', text: 'Rajwada chalein kabhi?' },
      { from: 'them', text: 'batao na' },
    ]);
    expect(out).toContain('27 saal ki hoon');
  });
  it('name/job/location answers are appended when the AI wanders', () => {
    expect(guardDirectAnswer('Hi! Din kaisa gaya?', facts, [{ from: 'them', text: 'tumhara naam kya hai?' }])).toContain('Priya Sharma');
    expect(guardDirectAnswer('Hi! Din kaisa gaya?', facts, [{ from: 'them', text: 'kya kaam karti ho?' }])).toContain('Cafe worker');
    expect(guardDirectAnswer('Hi!', facts, [{ from: 'them', text: 'where are you?' }])).toContain('Aangan Family Restaurant');
  });
  it('leaves a reply that already answers untouched', () => {
    const reply = 'Main 27 saal ki hoon, cafe pe kaam karti hoon.';
    expect(guardDirectAnswer(reply, facts, [{ from: 'them', text: 'age ?' }])).toBe(reply);
  });
  it('datingReply sends exact facts + recent chat and guards the AI words', async () => {
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct'); vi.stubEnv('CLOUDFLARE_API_TOKEN', 'tok');
    vi.stubEnv('GEMINI_API_KEY', ''); vi.stubEnv('ZAI_API_KEY', '');
    const fetchMock = vi.fn(async (..._args: any[]) => ({ ok: true, headers: new Headers(), json: async () => ({ success: true, result: { response: JSON.stringify({ reply: 'Rajwada ki shaam pyaari hoti hai, tumhari age batao?' }) } }) }));
    vi.stubGlobal('fetch', fetchMock);
    const store = new Store(':memory:'), ai = new TownAI(store);
    const out = await ai.datingReply({ npc: facts, recentChat: [{ from: 'them', text: 'age ?' }] });
    expect(out?.reply).toContain('27');
    const sent = JSON.stringify(fetchMock.mock.calls[0][1]);
    expect(sent).toContain('27'); expect(sent).toContain('age ?'); expect(sent).toContain('never flip');
    store.close();
  });
});
