import { describe, expect, it } from 'vitest';
import {
  fixAddresseeGender, fixProfileGender, fixSelfGender, genderedTemplate,
  genderInstruction, gf, siblingAddress,
} from '../shared/gender-grammar';
import { authoredNpcProfile, decideNumberShare, ensureDating, ensureProfile } from '../shared/dating';
import { Simulation } from '../shared/sim';

describe('gender grammar helper', () => {
  it('picks male/female forms by subject gender', () => {
    expect(gf('male', 'doga', 'dogi')).toBe('doga');
    expect(gf('female', 'doga', 'dogi')).toBe('dogi');
    expect(siblingAddress('male')).toBe('bhai');
    expect(siblingAddress('female')).toBe('behen');
  });

  it('resolves slash templates for the subject only', () => {
    const text = 'Main aa raha/rahi hoon, number dunga/dungi, kal gaya/gayi tha/thi.';
    expect(genderedTemplate(text, 'female')).toBe('Main aa rahi hoon, number dungi, kal gayi thi.');
    expect(genderedTemplate(text, 'male')).toBe('Main aa raha hoon, number dunga, kal gaya tha.');
    expect(genderedTemplate('Woh intezaar kar raha/rahi hai, jawab dega/degi.', 'female'))
      .toBe('Woh intezaar kar rahi hai, jawab degi.');
    expect(genderedTemplate('Kya tum apna number doge/dogi?', 'female'))
      .toBe('Kya tum apna number dogi?');
    expect(genderedTemplate('Kya tum apna number doge/dogi?', 'male'))
      .toBe('Kya tum apna number doge?');
  });

  it('fixes AI first-person replies to the NPC gender', () => {
    expect(fixSelfGender('Main aa raha hoon, number de dunga. Samajh gaya.', 'female'))
      .toBe('Main aa rahi hoon, number de dungi. Samajh gayi.');
    expect(fixSelfGender('Main aa rahi hoon, number de dungi. Samajh gayi.', 'male'))
      .toBe('Main aa raha hoon, number de dunga. Samajh gaya.');
    expect(fixSelfGender('Main kaam karta hoon aur chahta hoon ki milen.', 'female'))
      .toBe('Main kaam karti hoon aur chahti hoon ki milen.');
    expect(fixSelfGender('So gaya tha, abhi utha. Phone dekh hi nahi paya.', 'female'))
      .toBe('So gayi thi, abhi uthi. Phone dekh hi nahi payi.');
  });

  it('never swaps noun-gender possessives', () => {
    expect(fixSelfGender('Mera number hai ye, meri gaadi wahan khadi hai.', 'female'))
      .toBe('Mera number hai ye, meri gaadi wahan khadi hai.');
    expect(fixSelfGender('Mera number hai ye, meri gaadi wahan khadi hai.', 'male'))
      .toBe('Mera number hai ye, meri gaadi wahan khadi hai.');
  });

  it('profile phrases agree with the profile owner', () => {
    expect(fixProfileGender('Dil ka saaf', 'female')).toBe('Dil ki saaf');
    expect(fixProfileGender('Dil ki saaf', 'male')).toBe('Dil ka saaf');
    expect(fixProfileGender('Thoda pagal, par pyaara', 'female')).toBe('Thodi pagal, par pyaari');
    expect(fixProfileGender('Thodi pagal, par pyaari', 'male')).toBe('Thoda pagal, par pyaara');
    expect(fixProfileGender('Seedha-saadha insaan. Main thoda shy hoon.', 'female'))
      .toBe('Seedhi-saadhi insaan. Main thodi shy hoon.');
    expect(fixProfileGender('Indore mein naya hoon.', 'female')).toBe('Indore mein nayi hoon.');
    // Noun gender stays: dil is masculine for everyone.
    expect(fixProfileGender('Indore wala dil, simple si zindagi.', 'female'))
      .toBe('Indore wala dil, simple si zindagi.');
  });

  it('addressee forms agree with the player gender', () => {
    expect(fixAddresseeGender('Tum aaoge? Number doge? Kahan rehte ho?', 'female'))
      .toBe('Tum aaogi? Number dogi? Kahan rehti ho?');
    expect(fixAddresseeGender('Tum aaogi? Number dogi? Kahan rehti ho?', 'male'))
      .toBe('Tum aaoge? Number doge? Kahan rehte ho?');
    expect(fixAddresseeGender('Tum kya kar rahe ho, chai wale ho?', 'female'))
      .toBe('Tum kya kar rahi ho, chai wali ho?');
  });

  it('AI instruction pins both genders', () => {
    const female = genderInstruction('female', 'male', 'Reshma Ali');
    expect(female).toContain('Reshma Ali is FEMALE');
    expect(female).toContain('aa rahi hoon');
    expect(female).toContain('player is MALE');
    expect(female).toContain('number doge');
    const male = genderInstruction('male', 'female', 'Rahul');
    expect(male).toContain('Rahul is MALE');
    expect(male).toContain('aa raha hoon');
    expect(male).toContain('player is FEMALE');
    expect(male).toContain('number dogi');
    expect(male).toContain('behen, never bhai');
  });
});

describe('DilSe gender in profiles and replies', () => {
  it('authored NPC profiles are gender-correct for both genders', () => {
    for (const gender of ['male', 'female'] as const) {
      const sim = new Simulation();
      for (const npc of Object.values(sim.state.npcs).filter(n => n.gender === gender)) {
        const profile = authoredNpcProfile(npc);
        const all = [profile.bio, ...profile.prompts.map(p => p.answer)].join(' ');
        expect(all).not.toMatch(/\w+\/\w+/);
        if (gender === 'female') {
          expect(all).not.toMatch(/dil ka saaf|thoda pagal|seedha-saadha|main thoda shy/i);
        } else {
          expect(all).not.toMatch(/dil ki saaf|thodi pagal|seedhi-saadhi|main thodi shy/i);
        }
      }
    }
  });

  it('old-save NPC profiles are normalised on ensure', () => {
    const sim = new Simulation();
    const female = Object.values(sim.state.npcs).find(n => n.gender === 'female')!;
    ensureDating(sim.state);
    const profile = ensureProfile(sim.state, female);
    profile.bio = 'Dil ka saaf. Main thoda shy hoon.';
    profile.prompts = [{ question: 'Log mujhe kehte hain', answer: 'Thoda pagal, par pyaara' }];
    const fixed = ensureProfile(sim.state, female);
    expect(fixed.bio).toContain('Dil ki saaf');
    expect(fixed.bio).toContain('thodi shy');
    expect(fixed.prompts[0].answer).toBe('Thodi pagal, par pyaari');
  });

  it('number-share refusal uses dunga for male and dungi for female', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Aviral', 'male');
    const player = sim.state.players.p1;
    for (const gender of ['male', 'female'] as const) {
      const npc = Object.values(sim.state.npcs).find(n => n.gender === gender && (n.age ?? 0) >= 18)!;
      const match: any = {
        id: `m-${gender}`, participantIds: [player.id, npc.id], stage: 'talking',
        messages: [], unreadBy: {}, meetupsDone: 0, createdAt: 0, updatedAt: 0,
      };
      const decision = decideNumberShare(sim.state, match, player, npc);
      expect(decision.shared).toBe(false);
      expect(decision.reply).toContain(gender === 'female' ? 'dungi' : 'dunga');
      expect(decision.reply).not.toContain('/');
    }
  });
});
