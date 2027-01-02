import { SCAN } from './scan';
import { DIM, type Match, type Track } from './tracker';

/** How build-models.py scaled the stored numbers. */
export const SCALE = 508;

/** The query's numbers are stored as whole ones, this many to 1. */
const FINE = 8192, PAGE = 65536;

/** Every reference picture's fingerprint, 8 bits a number, and the card it shows. */
export class Index {
  private readonly cards: Uint32Array;
  private readonly memory: WebAssembly.Memory;
  private readonly scan: (vectors: number, count: number, query: number, out: number) => void;
  private readonly at: { query: number; out: number };

  constructor(packs: { vectors: Int8Array; cards: Uint16Array; /** added to its card numbers */ from: number }[]) {
    const count = packs.reduce((n, p) => n + p.cards.length, 0);
    const made = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(SCAN), (c) => c.charCodeAt(0)))).exports as any;
    this.memory = made.memory; this.scan = made.scan;
    this.at = { query: count * DIM, out: (count + 2) * DIM };
    this.memory.grow(Math.ceil((this.at.out + count * 4) / PAGE));
    this.cards = new Uint32Array(count);
    let row = 0;
    for (const { vectors, cards, from } of packs) {
      new Int8Array(this.memory.buffer).set(vectors.subarray(0, cards.length * DIM), row * DIM);
      for (const c of cards) this.cards[row++] = c + from;
    }
  }

  search(query: Float32Array, top = 8): Match[] {
    let norm = 0;
    for (let i = 0; i < DIM; i++) norm += query[i] ** 2;
    const q = new Int16Array(this.memory.buffer, this.at.query, DIM), k = FINE / Math.sqrt(norm || 1), { cards } = this;
    for (let i = 0; i < DIM; i++) q[i] = Math.round(query[i] * k);
    this.scan(0, cards.length, this.at.query, this.at.out);
    const sims = new Int32Array(this.memory.buffer, this.at.out, cards.length);
    const best = new Map<number, number>();
    let floor = -Infinity;
    for (let r = 0; r < cards.length; r++) {
      const s = sims[r];
      if (s <= floor) continue;
      const card = cards[r], had = best.get(card);
      if (had !== undefined && had >= s) continue;
      best.set(card, s);
      if (best.size > top) {
        let low = Infinity, who = -1;
        for (const [c, v] of best) if (v < low) { low = v; who = c; }
        best.delete(who);
      }
      if (best.size === top) floor = Math.min(...best.values());
    }
    return [...best].map(([card, s]) => ({ card, sim: s / (FINE * SCALE) })).sort((a, b) => b.sim - a.sim);
  }
}

/** How close two prints must be before the rest of the page gets a say. */
const TIE = 0.05, PAGE_BONUS = 0.03, LANGUAGE_BONUS = 0.01;

/**
 * Reprints share a picture, so the matcher can't always tell which set a card
 * is from. A binder page is usually sorted: among near ties, lean to the set
 * the other cards on the page come from, and a little to their language.
 *
 * `lead` is for reprints that only add a stamp (see catalog.ts): in hundredths,
 * how far ahead one must be before it is believed over the ordinary card.
 * Unless the page as a whole leans that way: then it is a page of them.
 */
export function settle(tracks: Track[], setOf: ArrayLike<number>, languageOf: ArrayLike<number>, lead?: ArrayLike<number>): Map<Track, Match[]> {
  const leans = lead ? tracks.flatMap((t) => {
    const a = t.matches.find((m) => lead![m.card]), b = t.matches.find((m) => !lead![m.card]);
    return a && b && t.matches[0].sim > 0.6 ? [Math.max(-0.03, Math.min(0.03, a.sim - b.sim))] : [];
  }) : [];
  if (leans.length >= 4 && leans.reduce((a, b) => a + b) / leans.length > 0.003) lead = undefined;
  const fair = (m: Match) => m.sim - (lead?.[m.card] ?? 0) / 100;
  const votes = new Map<number, number>(), spoken = new Map<number, number>();
  const languages = (t: Track) => new Set(t.matches.filter((m) => t.matches[0].sim - m.sim < TIE).map((m) => languageOf[setOf[m.card]]));
  const known = tracks.filter((t) => t.matches.length && t.matches[0].sim > 0.6);
  for (const t of known) {
    // an unlikely reprint has no say, or a page of them from many sets would seem to agree
    const near = t.matches.filter((m) => t.matches[0].sim - m.sim < TIE), best = Math.max(...near.map(fair));
    const seen = new Set(near.filter((m) => !lead?.[m.card] || fair(m) >= best).map((m) => setOf[m.card]));
    for (const s of seen) votes.set(s, (votes.get(s) ?? 0) + 1 / seen.size);
  }
  for (const t of known) { const l = languages(t); for (const x of l) spoken.set(x, (spoken.get(x) ?? 0) + 1 / l.size); }
  const out = new Map<Track, Match[]>();
  for (const t of tracks) {
    const top = t.matches[0]?.sim ?? 0;
    const near = t.matches.filter((m) => top - m.sim < TIE);
    const best = Math.max(...near.map(fair)), mine = new Set(near.filter((m) => !lead?.[m.card] || fair(m) >= best).map((m) => setOf[m.card])), tongues = known.includes(t) ? languages(t).size : 1;
    const score = (m: Match) => {
      if (top - m.sim >= TIE) return m.sim - 1;
      const others = (votes.get(setOf[m.card]) ?? 0) - (mine.has(setOf[m.card]) ? 1 / mine.size : 0);
      const alike = (spoken.get(languageOf[setOf[m.card]]) ?? 0) - 1 / tongues;
      return fair(m) + PAGE_BONUS * Math.min(1, Math.max(0, others) / 2) + LANGUAGE_BONUS * Math.min(1, Math.max(0, alike) / 2);
    };
    out.set(t, known.includes(t) ? [...t.matches].sort((a, b) => score(b) - score(a)) : t.matches);
  }
  return out;
}
