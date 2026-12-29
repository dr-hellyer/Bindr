// Many people file cards in Pokédex order. When the cards on a page show that,
// the pockets between them can be named too.
import { byKey } from './catalog';
import type { Binder, Slot } from './store';

/** What to add to a pocket's place to get its Pokédex number, if the cards agree on it. */
export function inOrder(cards: { at: number; dex: number[] }[]): number | null {
  const known = cards.filter((c) => c.dex.length), votes = new Map<number, number>();
  for (const c of known) for (const d of new Set(c.dex)) votes.set(d - c.at, (votes.get(d - c.at) ?? 0) + 1);
  const [shift, n] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return n >= 3 && n >= known.length * 0.8 ? shift : null;
}

const cardsIn = (slots: (Slot | null)[], from = 0) =>
  slots.flatMap((s, i) => (s?.card ? [{ at: from + i, dex: byKey.get(s.card)?.dex ?? [] }] : []));

/** The Pokémon each pocket of a page is for: judged by the page itself, else by the whole binder. */
export function dexOf(b: Binder, page: number): (at: number) => number | null {
  const here = inOrder(cardsIn(b.pages[page]?.slots ?? []));
  if (here !== null) return (at) => at + here;
  const size = b.rows * b.cols, all = inOrder(b.pages.flatMap((p, n) => cardsIn(p.slots, n * size)));
  return (at) => (all === null ? null : at + page * size + all);
}
