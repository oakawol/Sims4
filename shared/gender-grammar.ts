import type { Gender } from './types';

/**
 * Hindi/Hinglish gender agreement for NPC (and player) speech.
 * Hindi verbs/adjectives agree with the SUBJECT: female NPC "main aa rahi
 * hoon / dungi / gayi thi", male NPC "main aa raha hoon / dunga / gaya tha".
 * Possessives (mera/meri) agree with the NOUN ("mera number", "meri gaadi"
 * for everyone), so this helper never blanket-swaps mera<->meri.
 */
export const isFemale = (gender?: string): boolean => gender === 'female';
export function gf<T>(gender: Gender | string | undefined, male: T, female: T): T {
  return isFemale(gender) ? female : male;
}
export const GENDER_FORMS: Record<string, string> = {
  raha: 'rahi', karta: 'karti', gaya: 'gayi', tha: 'thi',
  dega: 'degi', doge: 'dogi', dunga: 'dungi', aayega: 'aayegi', poochega: 'poochegi',
  karega: 'karegi', chahta: 'chahti', sakta: 'sakti', hoga: 'hogi',
  lagta: 'lagti', bolta: 'bolti', jaata: 'jaati', jata: 'jati',
  aata: 'aati', rehta: 'rehti', khaata: 'khaati', khata: 'khati',
  peeta: 'peeti', soya: 'soyi', utha: 'uthi', baitha: 'baithi',
  khada: 'khadi', pyaara: 'pyaari', achha: 'achhi', accha: 'acchi',
  bura: 'buri', naya: 'nayi', seedha: 'seedhi', saadha: 'saadhi',
  thoda: 'thodi', bada: 'badi', chhota: 'chhoti', lamba: 'lambi',
  phansa: 'phansi', paya: 'payi', leta: 'leti', sunta: 'sunti',
  dekhta: 'dekhti', jaanta: 'jaanti', janta: 'janti', samajhta: 'samajhti',
  karunga: 'karungi', aaunga: 'aaungi', aunga: 'aungi',
  jaunga: 'jaungi', bolunga: 'bolungi', pahunchunga: 'pahunchungi',
  dikhega: 'dikhegi', dekhega: 'dekhegi', sunega: 'sunegi',
  bolega: 'bolegi', jayega: 'jayegi', lega: 'legi', chalta: 'chalti',
  rahunga: 'rahungi', aaya: 'aayi', liya: 'li', diya: 'di', kiya: 'ki',
  'kar raha': 'kar rahi', 'ho gaya': 'ho gayi', wala: 'wali', ka: 'ki', ke: 'ki',
};
export function form(maleForm: string, gender: Gender | string | undefined): string {
  return isFemale(gender) ? (GENDER_FORMS[maleForm] || maleForm) : maleForm;
}
export const siblingAddress = (gender: Gender | string | undefined): string =>
  gf(gender, 'bhai', 'behen');

const SLASH_PAIRS: [string, string][] = [
  ['raha', 'rahi'], ['karta', 'karti'], ['gaya', 'gayi'], ['tha', 'thi'],
  ['dega', 'degi'], ['doge', 'dogi'], ['dunga', 'dungi'], ['aayega', 'aayegi'], ['poochega', 'poochegi'],
  ['karega', 'karegi'], ['chahta', 'chahti'], ['sakta', 'sakti'], ['hoga', 'hogi'],
  ['lagta', 'lagti'], ['bolta', 'bolti'], ['jaata', 'jaati'], ['aata', 'aati'],
  ['rehta', 'rehti'], ['phansa', 'phansi'], ['paya', 'payi'], ['utha', 'uthi'],
  ['leta', 'leti'], ['naya', 'nayi'], ['pyaara', 'pyaari'], ['achha', 'achhi'],
  ['karunga', 'karungi'], ['aaunga', 'aaungi'], ['jaunga', 'jaungi'],
  ['pahunchunga', 'pahunchungi'], ['dikhega', 'dikhegi'], ['dekhega', 'dekhegi'],
  ['sunta', 'sunti'], ['jaanta', 'jaanti'], ['aaya', 'aayi'], ['soya', 'soyi'],
  ['khada', 'khadi'], ['baitha', 'baithi'], ['seedha', 'seedhi'],
  ['bolunga', 'bolungi'], ['jayega', 'jayegi'], ['sunega', 'sunegi'],
  ['bolega', 'bolegi'], ['chalta', 'chalti'], ['rahunga', 'rahungi'],
  ['lega', 'legi'], ['dekhunga', 'dekhungi'],
];

// These helpers are pure and run over the same authored lines for every
// resident on every dating/profile pass, so compile each pattern once and
// memoise results (bounded) instead of building ~80 RegExps per call.
const memoCache = new Map<string, string>();
function memoised(key: string, compute: () => string): string {
  const hit = memoCache.get(key);
  if (hit !== undefined) return hit;
  const value = compute();
  if (memoCache.size >= 1024) memoCache.clear();
  memoCache.set(key, value);
  return value;
}

const SLASH_PATTERNS = SLASH_PAIRS.map(([male, female]) =>
  [new RegExp(`\\b${male}/${female}\\b`, 'gi'), male, female] as const);

/** Resolve authored "male/female" slash templates for one subject. */
export function genderedTemplate(text: string, gender: Gender | string | undefined): string {
  if (!text.includes('/')) return text;
  return memoised(`t|${gender}|${text}`, () => {
    let out = text.replace(/\bchalti\/chalta\b/gi, gf(gender, 'chalta', 'chalti'));
    for (const [pattern, male, female] of SLASH_PATTERNS) {
      out = out.replace(pattern, (match) => {
        const picked = gf(gender, male, female);
        return match[0] === match[0].toUpperCase() ? picked[0].toUpperCase() + picked.slice(1) : picked;
      });
    }
    out = out.replace(/\bki\/guy\b/gi, gf(gender, 'ka ladka', 'ki ladki'));
    out = out.replace(/\bka\/ki\b/gi, gf(gender, 'ka', 'ki'));
    return out;
  });
}

const SELF_PHRASES: [RegExp, string, string][] = [
  [/\bdil ka saaf\b/gi, 'Dil ka saaf', 'Dil ki saaf'],
  [/\bdil ki saaf\b/gi, 'Dil ka saaf', 'Dil ki saaf'],
  [/\bthoda pagal, par pyaara\b/gi, 'Thoda pagal, par pyaara', 'Thodi pagal, par pyaari'],
  [/\bthodi pagal, par pyaari\b/gi, 'Thoda pagal, par pyaara', 'Thodi pagal, par pyaari'],
  [/\bseedha-saadha insaan\b/gi, 'Seedha-saadha insaan', 'Seedhi-saadhi insaan'],
  [/\bseedhi-saadhi insaan\b/gi, 'Seedha-saadha insaan', 'Seedhi-saadhi insaan'],
  [/\bmain thoda shy\b/gi, 'Main thoda shy', 'Main thodi shy'],
  [/\bmain thodi shy\b/gi, 'Main thoda shy', 'Main thodi shy'],
  [/\bek achha sa saathi\b/gi, 'ek achha sa saathi', 'ek achhi si saathi'],
  [/\bek achhi si saathi\b/gi, 'ek achha sa saathi', 'ek achhi si saathi'],
  [/\bindore mein naya hoon\b/gi, 'Indore mein naya hoon', 'Indore mein nayi hoon'],
  [/\bindore mein nayi hoon\b/gi, 'Indore mein naya hoon', 'Indore mein nayi hoon'],
];

function applyPhrases(text: string, gender: Gender | string | undefined): string {
  let out = text;
  for (const [pattern, male, female] of SELF_PHRASES) {
    out = out.replace(pattern, (match) => {
      const picked = gf(gender, male, female);
      return match[0] === match[0].toUpperCase()
        ? picked[0].toUpperCase() + picked.slice(1)
        : picked[0].toLowerCase() + picked.slice(1);
    });
  }
  return out;
}

type SwapPair = readonly [RegExp, string, RegExp, string];
const compileSwaps = (pairs: [string, string][]): SwapPair[] => pairs.map(([male, fem]) => [
  new RegExp(`\\b${male}\\b`, 'gi'), fem,
  new RegExp(`\\b${fem}\\b`, 'gi'), male,
] as const);

function applySwaps(text: string, swaps: SwapPair[], female: boolean): string {
  let out = text;
  for (const [malePattern, fem, femPattern, male] of swaps) {
    const [pattern, to] = female ? [malePattern, fem] : [femPattern, male];
    out = out.replace(pattern, (match) =>
      match[0] === match[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);
  }
  return out;
}

/**
 * Guard an AI/authored first-person reply so the speaker's own verbs agree
 * with their gender. Conservative: first-person contexts only, never
 * noun-gender possessives or verbs about other people/things.
 */
const SELF_SWAPS = compileSwaps([
    ['raha hoon', 'rahi hoon'], ['karta hoon', 'karti hoon'],
    ['chahta hoon', 'chahti hoon'], ['sakta hoon', 'sakti hoon'],
    ['rehta hoon', 'rehti hoon'], ['jaanta hoon', 'jaanti hoon'],
    ['samajhta hoon', 'samajhti hoon'], ['bolta hoon', 'bolti hoon'],
    ['sun raha hoon', 'sun rahi hoon'], ['aa raha hoon', 'aa rahi hoon'],
    ['ja raha hoon', 'ja rahi hoon'], ['kar raha hoon', 'kar rahi hoon'],
    ['dunga', 'dungi'], ['karunga', 'karungi'], ['aaunga', 'aaungi'],
    ['aunga', 'aungi'], ['jaunga', 'jaungi'], ['bolunga', 'bolungi'],
    ['pahunchunga', 'pahunchungi'], ['de dunga', 'de dungi'],
    ['bata dunga', 'bata dungi'], ['bhej dunga', 'bhej dungi'],
    ['aa jaunga', 'aa jaungi'], ['le leta hoon', 'le leti hoon'],
    ['leta hoon', 'leti hoon'], ['samajh gaya', 'samajh gayi'],
    ['so gaya tha', 'so gayi thi'], ['so gaya', 'so gayi'],
    ['phansa tha', 'phansi thi'], ['nahi paya', 'nahi payi'],
    ['abhi utha', 'abhi uthi'], ['main gaya tha', 'main gayi thi'],
    ['main aaya tha', 'main aayi thi'],
    ['distance rakhna chahta', 'distance rakhna chahti'],
    ['baat kar sakta hoon', 'baat kar sakti hoon'], ['sununga', 'sunungi'],
    ['main sunta hoon', 'main sunti hoon'],
  ] as [string, string][]);

export function fixSelfGender(text: string, gender: Gender | string | undefined): string {
  if (gender !== 'male' && gender !== 'female') return genderedTemplate(text, 'male');
  return memoised(`s|${gender}|${text}`, () =>
    applySwaps(applyPhrases(genderedTemplate(text, gender), gender), SELF_SWAPS, isFemale(gender)));
}

/** Guard second-person ("tum ...") forms for the person addressed. */
const ADDRESSEE_SWAPS = compileSwaps([
    ['kar rahe ho', 'kar rahi ho'], ['aa rahe ho', 'aa rahi ho'],
    ['ja rahe ho', 'ja rahi ho'], ['tum doge', 'tum dogi'],
    ['number doge', 'number dogi'], ['photo bhejoge', 'photo bhejogi'],
    ['insta bataoge', 'insta bataogi'], ['tum aaoge', 'tum aaogi'],
    ['tum karoge', 'tum karogi'], ['baat karoge', 'baat karogi'],
    ['poochhoge', 'poochhogi'], ['tum jaoge', 'tum jaogi'],
    ['kar sakte ho', 'kar sakti ho'], ['aa sakte ho', 'aa sakti ho'],
    ['tum chahte ho', 'tum chahti ho'], ['tum gaye the', 'tum gayi thi'],
    ['tum aaye the', 'tum aayi thi'], ['tum rehte ho', 'tum rehti ho'],
    ['kahan rehte ho', 'kahan rehti ho'], ['chai wale ho', 'chai wali ho'],
    ['coffee wale ho', 'coffee wali ho'],
  ] as [string, string][]);

export function fixAddresseeGender(text: string, gender: Gender | string | undefined): string {
  if (gender !== 'male' && gender !== 'female') return text;
  return memoised(`a|${gender}|${text}`, () => applySwaps(text, ADDRESSEE_SWAPS, isFemale(gender)));
}

export function fixProfileGender(text: string, gender: Gender | string | undefined): string {
  return fixSelfGender(text, gender);
}

/** Prompt instruction pinning Hindi agreement to the actual genders. */
export function genderInstruction(
  npcGender: Gender | string | undefined,
  playerGender?: Gender | string | undefined,
  npcName = 'You',
): string {
  const npc = isFemale(npcGender)
    ? `${npcName} is FEMALE: in Hindi/Hinglish use feminine forms for yourself — "main aa rahi hoon", "karti hoon", "gayi thi", "dungi", "karungi", "chahti hoon", "sakti hoon", "dil ki saaf", "thodi pagal par pyaari". Never "raha/karta/gaya/dunga" for yourself.`
    : `${npcName} is MALE: in Hindi/Hinglish use masculine forms for yourself — "main aa raha hoon", "karta hoon", "gaya tha", "dunga", "karunga", "chahta hoon", "sakta hoon", "dil ka saaf", "thoda pagal par pyaara". Never "rahi/karti/gayi/dungi" for yourself.`;
  const player = playerGender
    ? isFemale(playerGender)
      ? ' The player is FEMALE: address her with feminine forms — "tum aaogi", "number dogi", "kar rahi ho", "kahan rehti ho"; call her behen, never bhai.'
      : ' The player is MALE: address him with masculine forms — "tum aaoge", "number doge", "kar rahe ho", "kahan rehte ho"; call him bhai, never behen.'
    : '';
  return `GENDER GRAMMAR (strict): ${npc}${player} Possessives agree with the noun, not the speaker ("mera number", "meri gaadi" for everyone). Never write slash forms like raha/rahi or doge/dogi — pick the one correct form.`;
}
