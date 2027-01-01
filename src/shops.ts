// Every link to a shop is made here, so that this is the one place to add a
// partner code. (An app that earns from its links has to say so beside them.)
import { languageName, sets, type Card } from './catalog';
import { file, PAGE } from './site';
import { state } from './store';

export interface Shop { name: string; url: string }
/** Sites to check a price on, as opposed to those Bindr's own prices come from. */
export type Site = 'pricecharting' | 'ebay' | 'skwiz';

const EBAY: Record<string, string> = { USD: 'com', CAD: 'ca', GBP: 'co.uk', AUD: 'com.au' };
const ebay = (words: string, more = '') => `https://www.ebay.${EBAY[state.currency] ?? 'com'}/sch/i.html?_nkw=${encodeURIComponent(words)}${more}`;

/** The card in words a shop's search understands. */
function words(card: Card, variant?: string): string {
  const finish = card.variants.find((v) => v.id === variant)?.label ?? '', language = card.language === 'english' ? '' : languageName(card.language).replace(/ \(.*/, '');
  return [card.name, card.number, sets[card.set].name, language, /^(Normal|Holo)?$/.test(finish) ? '' : finish].filter(Boolean).join(' ');
}

export const sold = (card: Card, variant?: string): (Shop & { id: Site })[] => [
  { id: 'ebay', name: 'eBay sold', url: ebay(words(card, variant), '&LH_Sold=1&LH_Complete=1') },
  { id: 'pricecharting', name: 'PriceCharting', url: `https://www.pricecharting.com/search-products?type=prices&q=${encodeURIComponent(words(card, variant))}` },
  // Australian sold prices. Its terms allow no copying of them, so a link is all there can be
  ...(state.currency === 'AUD' || state.check === 'skwiz' ? [{ id: 'skwiz' as const, name: 'SKWIZ', url: `https://skwiz.com.au/?q=${encodeURIComponent(`${card.name} ${card.number}`)}` }] : []),
];

type Entry = [tcgplayer: number, cardmarket: number, other?: Record<string, [number, number]>];
const files = new Map<string, Promise<Record<string, Entry>>>();
/** Where a set's cards are sold; nothing when that can't be loaded, and the links search instead. */
const listings = (set: string): Promise<Record<string, Entry>> => {
  if (PAGE) return Promise.resolve({});
  if (!files.has(set)) files.set(set, fetch(file(`shops/${set}.json`)).then((r) => (r.ok ? r.json() : {})).catch(() => { files.delete(set); return {}; }));
  return files.get(set)!;
};

/** Where to buy a card: its own page where one is known, else a search. */
export async function shopsFor(card: Card, variant?: string): Promise<Shop[]> {
  const set = sets[card.set].id, e = (await listings(set))[card.key.slice(set.length + 1)];
  return shops(card, variant, e?.[2]?.[variant ?? ''] ?? (e ? [e[0], e[1]] : undefined));
}
export function shops(card: Card, variant?: string, [tcgplayer, cardmarket]: [number, number] = [0, 0]): Shop[] {
  const q = encodeURIComponent(`${card.name} ${card.number}`);
  return [
    { name: 'eBay', url: ebay(`Pokemon ${words(card, variant)}`) },
    ...(tcgplayer || /^(english|japanese)$/.test(card.language) ? [{ name: 'TCGplayer', url: tcgplayer ? `https://www.tcgplayer.com/product/${tcgplayer}` : `https://www.tcgplayer.com/search/pokemon/product?q=${q}` }] : []),
    { name: 'Cardmarket', url: cardmarket ? `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${cardmarket}` : `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(card.name)}` },
  ];
}
