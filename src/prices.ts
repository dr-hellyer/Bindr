// Prices come from CardCorpus's daily feed of TCGplayer and Cardmarket.
import { file, PAGE } from './site';
import { sets, type Card } from './catalog';
import { state, update, type OwnPrice, type Slot, type Source } from './store';

type SetPrices = Record<string, Record<string, Partial<Record<Source, { price: number }>>>>;
const HOST = 'https://prices.cardcorpus.com';
const FRESH = 12 * 3600e3;
const got = new Map<string, SetPrices>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
let queue = new Set<string>(), timer = 0;
let rates: Record<string, number> | null = null;
export let priceError = false;

export const onPrices = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const changed = () => listeners.forEach((f) => f());

async function cached(url: string, /** a missing file means there is none */ maybe = false): Promise<any> {
  const store = await Promise.resolve().then(() => globalThis.caches?.open('bindr-prices')).catch(() => undefined);
  const hit = await store?.match(url);
  if (hit && Date.now() - Number(hit.headers.get('x-at')) < FRESH) return hit.json();
  try {
    const res = await fetch(url);
    if (maybe && res.status === 404) return null;
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    store?.put(url, new Response(text, { headers: { 'x-at': String(Date.now()) } })).catch(() => {});
    return JSON.parse(text);
  } catch (e) {
    if (hit) return hit.json(); // yesterday's price beats none
    throw e;
  }
}

/** One copy's price on each day there was one, from the feed's daily history. Null if it never had any. */
export interface Trend { source: Source; points: { day: string; value: number }[] }
const historyUrl = (card: Card) => { const set = sets[card.set].id; return `${HOST}/history/${set}/${encodeURIComponent(card.key.slice(set.length + 1))}.json`; };
export async function trendOf(card: Card, variant: string): Promise<Trend | null> {
  const d = await cached(historyUrl(card), true);
  const first = sourceOf(card);
  for (const source of [first, first === 'tcgplayer' ? 'cardmarket' : 'tcgplayer'] as Source[]) {
    const points = ((d?.copies?.[variant]?.[source] ?? []) as (number | null)[]).flatMap((value, i) => (value === null ? [] : [{ day: d.days[i] as string, value }]));
    if (points.length > 1) return { source, points };
  }
  return null;
}

/** What these copies together were worth on each day, in the chosen currency. A day without a price has the last one
 *  before it; before a card's first price it counts at that first price, so that a new card doesn't look like a gain. */
export async function trendOfAll(copies: { card: Card; variant: string; count: number }[], fixed: number, step: (done: number) => void): Promise<{ day: string; value: number }[]> {
  const files = new Map<Card, any>(), todo = [...new Set(copies.map((c) => c.card))];
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < todo.length) { const card = todo[next++]; files.set(card, await cached(historyUrl(card), true)); step(files.size); }
  }));
  return addUp(copies.flatMap(({ card, variant, count }) => {
    const d = files.get(card), from = sourceOf(card), prices = d?.copies?.[variant]?.[from] as (number | null)[] | undefined;
    const one = convert(1, NATIVE[from]);
    return prices && one.currency === state.currency ? [{ days: d.days as string[], prices, times: count * one.amount }] : [];
  }), fixed);
}
export function addUp(some: { days: string[]; prices: (number | null)[]; times: number }[], fixed = 0): { day: string; value: number }[] {
  const all = [...new Set(some.flatMap((s) => s.days))].sort(), sum = all.map(() => fixed);
  for (const { days, prices, times } of some) {
    const first = prices.find((p) => p !== null);
    if (first == null) continue;
    let last = first, i = 0;
    all.forEach((day, n) => { while (i < days.length && days[i] <= day) { last = prices[i] ?? last; i++; } sum[n] += last * times; });
  }
  return all.map((day, n) => ({ day, value: sum[n] }));
}

/** The test page's own prices: { set: { card: { copy: [tcgplayer, cardmarket] } } }. */
const packs = new Map<string, Promise<any>>();
async function fromPack(set: string): Promise<SetPrices> {
  const language = set.split('/')[0];
  if (!packs.has(language)) packs.set(language, fetch(file(`prices/${language}.json`)).then((r) => r.json()));
  const cards = (await packs.get(language))[set] ?? {}, out: SetPrices = {};
  for (const c in cards) for (const v in cards[c]) {
    const [t, m] = cards[c][v];
    (out[c] ??= {})[v] = { ...(t != null && { tcgplayer: { price: t } }), ...(m != null && { cardmarket: { price: m } }) };
  }
  return out;
}

async function flush() {
  if (PAGE) {
    const ids = [...queue]; queue = new Set(); timer = 0;
    for (const id of ids) got.set(id, await fromPack(id).catch(() => ({})));
    rates ??= await fetch(file('prices/rates.json')).then((r) => r.json()).then((r) => ({ EUR: 1, ...r.rates }), () => null);
    return changed();
  }
  const ids = [...queue].sort();
  queue = new Set(); timer = 0;
  for (let i = 0; i < ids.length; i += 64) {
    const part = ids.slice(i, i + 64);
    try {
      const d = await cached(`${HOST}/sets.json?sets=${part.join(',')}`);
      for (const id of part) got.set(id, d.sets[id] ?? {});
      priceError = false;
    } catch {
      priceError = true;
      setTimeout(() => part.forEach((id) => asked.delete(id)), 15000); // try again later
    }
  }
  if (!rates) rates = await cached(`${HOST}/rates.json`).then((r) => ({ EUR: 1, ...r.rates }), () => null);
  changed();
}

function need(set: string) {
  if (asked.has(set)) return;
  asked.add(set); queue.add(set);
  timer ||= setTimeout(flush, 60) as unknown as number;
}

export const NATIVE: Record<Source, string> = { tcgplayer: 'USD', cardmarket: 'EUR' };

export function convert(amount: number, from: string, to = state.currency): { amount: number; currency: string } {
  if (from === to || !rates?.[from] || !rates[to]) return { amount, currency: from };
  return { amount: (amount / rates[from]) * rates[to], currency: to };
}

export interface Price { amount: number; currency: string }

/** TCGplayer sells English and Japanese cards only: the rest are priced by Cardmarket, whichever is chosen. */
export const sourceOf = (card: Card): Source => (card.language === 'english' || card.language === 'japanese' ? state.source : 'cardmarket');

/** The price set by hand for this card in this finish. */
export const ownPrice = (card: Card, variant: string): OwnPrice | undefined => state.own[`${card.key} ${variant}`];
export const setOwnPrice = (card: Card, variant: string, amount: number | null) => update((s) => {
  const k = `${card.key} ${variant}`;
  if (amount === null) delete s.own[k]; else s.own[k] = { amount, currency: s.currency, day: new Date().toLocaleDateString('en-CA') };
});

/** Whose prices these are, where that is not plain from the currency: "US prices in AUD". */
export function origin(cards: (Card | null | undefined)[], one = false): string {
  const from = new Set(cards.flatMap((c) => (c ? [sourceOf(c)] : [])));
  if (!from.size || [...from].every((s) => NATIVE[s] === state.currency)) return '';
  return `${[from.has('tcgplayer') && 'US', from.has('cardmarket') && 'European'].filter(Boolean).join(' and ')} price${one ? '' : 's'} in ${state.currency}`;
}

/** What one is worth here: the price set by hand, or else the market's. null: none for that copy. undefined: still on its way. */
export function priceOf(card: Card, variant: string): Price | null | undefined {
  const market = marketPrice(card, variant), own = ownPrice(card, variant);
  return own ? convert(own.amount, own.currency) : market;
}
export function marketPrice(card: Card, variant: string): Price | null | undefined {
  const set = sets[card.set].id;
  need(set);
  const prices = got.get(set);
  if (!prices) return priceError ? null : undefined;
  const from = sourceOf(card), p = prices[card.key.slice(set.length + 1)]?.[variant]?.[from]?.price;
  return p === undefined ? null : convert(p, NATIVE[from]);
}

export function slotPrice(slot: Slot | null, find: (key: string) => Card | undefined): Price | null | undefined {
  if (slot?.manual) return slot.manual.price === null ? null : convert(slot.manual.price, slot.manual.currency);
  const card = slot?.card ? find(slot.card) : undefined;
  return card ? priceOf(card, slot!.variant ?? card.variants[0].id) : null;
}

/** A copy's price at each source, in that source's own currency. undefined: not loaded, or loading failed. */
export function rawPrices(card: Card, variant: string): [tcgplayer: number | null, cardmarket: number | null] | undefined {
  const set = sets[card.set].id;
  need(set);
  const prices = got.get(set);
  if (!prices || !rates) return undefined;
  const own = ownPrice(card, variant);
  if (own) { const [t, c] = [NATIVE.tcgplayer, NATIVE.cardmarket].map((to) => convert(own.amount, own.currency, to)); return [t.currency === NATIVE.tcgplayer ? t.amount : null, c.currency === NATIVE.cardmarket ? c.amount : null]; }
  const p = prices[card.key.slice(set.length + 1)]?.[variant];
  const europe = p?.cardmarket?.price ?? null;
  if (card.language === 'english' || card.language === 'japanese') return [p?.tcgplayer?.price ?? null, europe];
  const c = europe === null ? null : convert(europe, NATIVE.cardmarket, NATIVE.tcgplayer);
  return [c && c.currency === NATIVE.tcgplayer ? c.amount : null, europe];
}

export const money = (p: Price) => new Intl.NumberFormat(undefined, {
  style: 'currency', currency: p.currency, currencyDisplay: 'symbol',
  maximumFractionDigits: p.amount >= 1000 ? 0 : 2, minimumFractionDigits: p.amount >= 1000 ? 0 : 2,
}).format(p.amount);

/** Adds up prices in the chosen currency; anything that couldn't be converted is left out, and counted. */
export function total(list: (Price | null | undefined)[]): { text: string; missing: number } {
  let sum = 0, missing = 0, currency = '';
  for (const p of list) {
    if (!p) { missing++; continue; }
    currency ||= p.currency;
    if (p.currency === currency) sum += p.amount; else missing++;
  }
  return { text: money({ amount: sum, currency: currency || state.currency }), missing };
}
