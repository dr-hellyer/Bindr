import { PAGE } from './site';

export interface Variant { id: string; label: string; /** where it shines: on the picture, or on the card around it */ foil?: 'holo' | 'reverse' }
export interface Card {
  i: number; key: string; set: number; name: string; number: string;
  rarity: string | null; picture: string; dex: number[]; variants: Variant[];
  language: string; /** the name as printed, when that isn't English */ printed?: string; artists: string[];
}
export interface CardSet { language: string; id: string; name: string; date: string; count: number }
export interface Species {
  dex: number; name: string; gen: number; types: string[]; /** same number: same evolution family */ family: number;
  status: string; /** types of its regional forms */ forms?: Record<string, string[]>;
}

export let cards: Card[] = [];
export let sets: CardSet[] = [];
export let species: Species[] = [];
/** everyone who drew a loaded card */
export let artists: string[] = [];
export const nameOf = (dex: number | null): string | undefined => species.find((s) => s.dex === dex)?.name;
export const byKey = new Map<string, Card>();
export const byDex = new Map<number, Card[]>();
let hay: string[] = [];

/** CardCorpus's catalogs: [id, name, short tag, megabytes of fingerprints]. */
export const LANGUAGES: [string, string, string, number][] = [
  ['english', 'English', 'EN', 21], ['japanese', 'Japanese', 'JA', 19], ['zh-hans', 'Chinese (Simplified)', 'ZH-S', 11],
  ['zh-hant', 'Chinese (Traditional)', 'ZH-T', 9], ['korean', 'Korean', 'KO', 12], ['french', 'French', 'FR', 16],
  ['german', 'German', 'DE', 15], ['italian', 'Italian', 'IT', 15], ['spanish', 'Spanish', 'ES', 10],
  ['latin-american-spanish', 'Spanish (Latin America)', 'ES-LA', 2], ['portuguese', 'Portuguese', 'PT', 9],
  ['indonesian', 'Indonesian', 'ID', 8], ['thai', 'Thai', 'TH', 8], ['russian', 'Russian', 'RU', 1],
  ['dutch', 'Dutch', 'NL', 1], ['polish', 'Polish', 'PL', 1],
];
export const languageName = (id: string) => LANGUAGES.find((l) => l[0] === id)?.[1] ?? id;
export const languageTag = (id: string) => LANGUAGES.find((l) => l[0] === id)?.[2] ?? id;
/** Loaded languages, and where each one's cards start in `cards`. */
export let loaded: { language: string; from: number }[] = [];

const FINISH: Record<string, string> = { non_holo: 'Normal', holo: 'Holo', reverse_holo: 'Reverse holo' };
const words = (s: string) => { const t = s.replace(/[_-]/g, ' '); return t[0].toUpperCase() + t.slice(1); };

/** Ball and energy patterns, and Japan's mirror foils, are on the card around the picture, as on a reverse holo. */
export const foilOf = (finish: string): Variant['foil'] =>
  !finish || /^(non_holo|glossy|lenticular)$/.test(finish) ? undefined : /reverse|mirror|_ball$|energy_symbol/.test(finish) ? 'reverse' : 'holo';

export function variantLabel(id: string, name: string, finish: string): string {
  const f = finish ? FINISH[finish] ?? words(finish) : '';
  let label = name && name !== 'Standard' ? name : f || 'Normal';
  if (/edition|shadowless|print$|unlimited/i.test(name) && f && f !== 'Normal') label += ` ${f.toLowerCase()}`;
  const stamp = /(?:^|holo-)((?:(?!holo-).)+)-stamp$/.exec(id)?.[1];
  if (stamp && !/stamp/i.test(label)) label += `, ${words(stamp).toLowerCase()} stamp`;
  return label;
}

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const files = new Map<string, any>();
async function get(name: string): Promise<any> {
  if (!files.has(name)) {
    const res = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error('The card list did not download.');
    files.set(name, await res.json());
  }
  return files.get(name);
}

export async function loadCatalog(languages: string[]): Promise<void> {
  const [kinds, ...packs] = await Promise.all([get('species'), ...languages.map(get)]);
  species = kinds.map(([dex, name, gen, types, family, status, forms]: any[]) => ({ dex, name, gen, types, family, status, forms }));
  sets = []; cards = []; loaded = [];
  byKey.clear(); byDex.clear();
  packs.forEach((d, n) => {
    const language = languages[n], firstSet = sets.length;
    loaded.push({ language, from: cards.length });
    for (const [id, name, date, count] of d.sets) sets.push({ language, id, name, date, count });
    const copies: Variant[] = d.variants.map(([id, name, finish]: string[]) => ({ id, label: variantLabel(id, name, finish), foil: foilOf(finish) }));
    d.cards.forEach(([s, id, name, number, rarity, picture, dex, vs, printed]: any[], n: number) => {
      const set = firstSet + s;
      const card: Card = {
        i: cards.length, key: `${sets[set].id}/${id}`, set, name, number, rarity: d.rarities[rarity], picture, dex,
        variants: vs.map((v: number) => copies[v]), language, printed, artists: [d.by?.[n] ?? -1].flat().filter((a: number) => a >= 0).map((a: number) => d.artists[a]),
      };
      cards.push(card);
      byKey.set(card.key, card);
      for (const x of dex) { const list = byDex.get(x); if (list) list.push(card); else byDex.set(x, [card]); }
    });
  });
  artists = [...new Set(packs.flatMap((d) => (d.artists ?? []) as string[]))];
  hay = cards.map((c) => plain(`${c.name} ${c.printed ?? ''} ${c.number} ${sets[c.set].name}`));
}

export function searchCards(text: string, set: number | null, dex: number | null, language = ''): Card[] {
  const terms = plain(text).split(/\s+/).filter(Boolean);
  const from = dex !== null ? byDex.get(dex) ?? [] : cards;
  return from.filter((c) => (set === null || c.set === set) && (!language || c.language === language) && terms.every((t) => hay[c.i].includes(t)));
}

/** On the test page, the pictures it carries: each one's CSS. */
/**
 * Reprints that are the ordinary card with a stamp, a signature or another back:
 * same name, same number, same picture. How far ahead of it (in hundredths) the
 * scanner must put one to be believed. In 280 pictures of each as a phone sees
 * them, 17% of ordinary cards were taken for a Play! Pokémon one without this,
 * and 2.5% with it.
 */
export function stampLead(): Uint8Array {
  const lead = (c: Card) => { const id = sets[c.set].id; return /world-championships-deck/.test(id) ? 4 : /prize-pack|trick-or-trade|holiday-calendar|battle-academy/.test(id) ? 2 : 0; };
  const plainOnes = new Set(cards.filter((c) => !lead(c)).map((c) => `${c.language} ${c.name} ${c.number}`));
  return Uint8Array.from(cards, (c) => { const n = lead(c); return n && plainOnes.has(`${c.language} ${c.name} ${c.number}`) ? n : 0; });
}

export const pictures = new Map<string, string>();
export const picture = (id: string, width: 240 | 480 | 960 = 240) => PAGE ? '' : `https://img.cardcorpus.com/s1/${width}/${id}.avif`;
