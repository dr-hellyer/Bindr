export interface Variant { id: string; label: string }
export interface Card {
  i: number; key: string; set: number; name: string; number: string;
  rarity: string | null; picture: string; dex: number[]; variants: Variant[];
}
export interface CardSet { id: string; name: string; date: string; count: number }
export interface Species { dex: number; name: string; gen: number }

export let cards: Card[] = [];
export let sets: CardSet[] = [];
export let species: Species[] = [];
export const byKey = new Map<string, Card>();
export const byDex = new Map<number, Card[]>();
let hay: string[] = [];

const FINISH: Record<string, string> = { non_holo: 'Normal', holo: 'Holo', reverse_holo: 'Reverse holo' };
const words = (s: string) => { const t = s.replace(/[_-]/g, ' '); return t[0].toUpperCase() + t.slice(1); };

export function variantLabel(id: string, name: string, finish: string): string {
  const f = finish ? FINISH[finish] ?? words(finish) : '';
  let label = name && name !== 'Standard' ? name : f || 'Normal';
  if (/edition|shadowless|print$|unlimited/i.test(name) && f && f !== 'Normal') label += ` ${f.toLowerCase()}`;
  const stamp = /(?:^|holo-)((?:(?!holo-).)+)-stamp$/.exec(id)?.[1];
  if (stamp && !/stamp/i.test(label)) label += `, ${words(stamp).toLowerCase()} stamp`;
  return label;
}

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function setCatalog(d: any): void {
  sets = d.sets.map(([id, name, date, count]: any[]) => ({ id, name, date, count }));
  species = d.species.map(([dex, name, gen]: any[]) => ({ dex, name, gen }));
  const kinds: Variant[] = d.variants.map(([id, name, finish]: string[]) => ({ id, label: variantLabel(id, name, finish) }));
  byKey.clear(); byDex.clear();
  cards = d.cards.map(([set, id, name, number, rarity, picture, dex, vs]: any[], i: number) => {
    const card: Card = {
      i, key: `${sets[set].id}/${id}`, set, name, number, rarity: d.rarities[rarity], picture, dex,
      variants: vs.map((v: number) => kinds[v]),
    };
    byKey.set(card.key, card);
    for (const n of dex) byDex.set(n, [...(byDex.get(n) ?? []), card]);
    return card;
  });
  hay = cards.map((c) => plain(`${c.name} ${c.number} ${sets[c.set].name}`));
}

export async function loadCatalog(): Promise<void> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/catalog.json`);
  if (!res.ok) throw new Error('The card list did not download.');
  setCatalog(await res.json());
}

export function searchCards(text: string, set: number | null, dex: number | null): Card[] {
  const terms = plain(text).split(/\s+/).filter(Boolean);
  const from = dex !== null ? byDex.get(dex) ?? [] : cards;
  return from.filter((c) => (set === null || c.set === set) && terms.every((t) => hay[c.i].includes(t)));
}

export const picture = (id: string, width: 240 | 480 | 960 = 240) => `https://img.cardcorpus.com/s1/${width}/${id}.avif`;
