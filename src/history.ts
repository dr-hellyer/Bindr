// What the whole collection was worth on each day Bindr was open. Kept on this
// phone, and in backups. Each source is kept in its own currency, so that
// neither a change of currency in Settings nor exchange rates look like a gain.
import { byKey } from './catalog';
import { changed, convert, NATIVE, ownPrice, rawPrices } from './prices';
import { held, state, type Slot } from './store';

type Two = [tcgplayer: number, cardmarket: number];
type Prices = [tcgplayer: number | null, cardmarket: number | null];
export interface Day { /** YYYY-MM-DD */ day: string; cards: number; value: Two; /** how much of the change since the day before came from cards put in or taken out; prices did the rest */ added: Two }
export interface History { days: Day[]; /** each copy, as last seen */ last: Record<string, { n: number; p: Prices }> }

const KEY = 'bindr-worth';
const cents = (n: number) => Math.round(n * 100) / 100;

/** The history with what is held now written in for that day. */
export function record(h: History, now: History['last'], day: string): History {
  const last: History['last'] = {}, value: Two = [0, 0], added: Two = [0, 0];
  let cards = 0;
  for (const k of new Set([...Object.keys(h.last), ...Object.keys(now)])) {
    const was = h.last[k], is = now[k], n = is?.n ?? 0, more = n - (was?.n ?? 0);
    // a price missing from today's list is not a loss: the last known one stands
    const p = [0, 1].map((i) => is?.p[i] ?? was?.p[i] ?? null) as Prices;
    for (const i of [0, 1]) { value[i] += n * (p[i] ?? 0); added[i] += more * (p[i] ?? 0); }
    cards += n;
    if (n) last[k] = { n, p };
  }
  const end = h.days[h.days.length - 1], again = end && end.day >= day; // the same day, or a clock put back
  const before = again ? end.added : [0, 0];
  const d: Day = { day: again ? end.day : day, cards, value: [cents(value[0]), cents(value[1])], added: [cents(before[0] + added[0]), cents(before[1] + added[1])] };
  return { days: [...(again ? h.days.slice(0, -1) : h.days), d], last };
}

/** The days to show for a period, from the last one before it began, and what changed over them. */
export function over(days: Day[], source: 0 | 1, length: number | null) {
  const end = days[days.length - 1], from = length === null ? '' : new Date(Date.parse(end.day) - length * 86_400_000).toISOString().slice(0, 10);
  let start = 0;
  for (let i = 0; i < days.length; i++) if (days[i].day <= from) start = i;
  const some = days.slice(start), change = cents(end.value[source] - some[0].value[source]);
  const added = cents(some.slice(1).reduce((n, d) => n + d.added[source], 0));
  return { some, change, added, prices: cents(change - added), /** the period goes back further than the history */ short: length === null || some[0].day > from };
}

const usable = (h: any): h is History => Array.isArray(h?.days) && h.days.every((d: any) => typeof d?.day === 'string' && d.value?.length === 2 && d.added?.length === 2) && !!h.last && typeof h.last === 'object';
function read(): History { try { const h = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (usable(h)) return h; } catch { /* starts again */ } return { days: [], last: {} }; }
export let history = read();
/** Takes over a backup's history, if it has one. */
export function restore(h: unknown): void { if (usable(h)) keep(h); }
function keep(h: History) { history = h; try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* storage full or blocked: kept until the page closes */ } }

// a price set by hand makes it another entry: setting one is no rise or fall of the market
const copyOf = (s: Slot, own: boolean) => (s.card ? `${s.card} ${s.variant ?? ''}${own ? ' own' : ''}` : `? ${JSON.stringify([s.manual?.name, s.manual?.number, s.manual?.price, s.manual?.currency])}`);
/** Writes today in, once every price is there: half a list would look like a crash. */
export function track(): void {
  const now: History['last'] = {}; let all = true;
  for (const { slot, count } of held(state)) {
    const card = slot.card ? byKey.get(slot.card) : undefined, k = copyOf(slot, !!card && !!ownPrice(card, slot.variant ?? card.variants[0].id));
    if (now[k]) { now[k].n += count; continue; }
    let p: Prices | undefined = [null, null];
    if (card) p = rawPrices(card, slot.variant ?? card.variants[0].id);
    else if (slot.manual?.price) { const { price, currency } = slot.manual; p = [NATIVE.tcgplayer, NATIVE.cardmarket].map((to) => { const c = convert(price, currency, to); return c.currency === to ? c.amount : null; }) as Prices; }
    if (!p) all = false; else now[k] = { n: count, p };
  }
  if (!all || (!history.days.length && !Object.keys(now).length)) return;
  const next = record(history, now, new Date().toLocaleDateString('en-CA'));
  if (JSON.stringify(next) !== JSON.stringify(history)) { keep(next); changed(); }
}
