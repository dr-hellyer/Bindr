import { DIM, type Match, type Track } from './tracker';

/** How build-models.py scaled the stored numbers. */
export const SCALE = 508;

/** Every reference picture's fingerprint, 8 bits a number, and the card it shows. */
export class Index {
  constructor(readonly packs: { vectors: Int8Array; cards: Uint16Array; /** added to its card numbers */ from: number }[]) {}

  search(query: Float32Array, top = 8): Match[] {
    let norm = 0;
    for (let i = 0; i < DIM; i++) norm += query[i] ** 2;
    const q = new Float32Array(DIM), k = 1 / (Math.sqrt(norm || 1) * SCALE);
    for (let i = 0; i < DIM; i++) q[i] = query[i] * k;
    const best = new Map<number, number>();
    let floor = -1;
    for (const { vectors, cards, from } of this.packs) for (let r = 0, o = 0; r < cards.length; r++, o += DIM) {
      let s = 0;
      for (let i = 0; i < DIM; i += 4)
        s += q[i] * vectors[o + i] + q[i + 1] * vectors[o + i + 1] + q[i + 2] * vectors[o + i + 2] + q[i + 3] * vectors[o + i + 3];
      if (s <= floor) continue;
      const card = cards[r] + from, had = best.get(card);
      if (had !== undefined && had >= s) continue;
      best.set(card, s);
      if (best.size > top) {
        let low = Infinity, who = -1;
        for (const [c, v] of best) if (v < low) { low = v; who = c; }
        best.delete(who);
        floor = Math.min(...best.values());
      }
    }
    return [...best].map(([card, sim]) => ({ card, sim })).sort((a, b) => b.sim - a.sim);
  }
}

/** How close two prints must be before the rest of the page gets a say. */
const TIE = 0.05, PAGE_BONUS = 0.03, LANGUAGE_BONUS = 0.01;

/**
 * Reprints share a picture, so the matcher can't always tell which set a card
 * is from. A binder page is usually sorted: among near ties, lean to the set
 * the other cards on the page come from, and a little to their language.
 */
export function settle(tracks: Track[], setOf: ArrayLike<number>, languageOf: ArrayLike<number>): Map<Track, Match[]> {
  const votes = new Map<number, number>(), spoken = new Map<number, number>();
  const languages = (t: Track) => new Set(t.matches.filter((m) => t.matches[0].sim - m.sim < TIE).map((m) => languageOf[setOf[m.card]]));
  const known = tracks.filter((t) => t.matches.length && t.matches[0].sim > 0.6);
  for (const t of known) {
    const seen = new Set(t.matches.filter((m) => t.matches[0].sim - m.sim < TIE).map((m) => setOf[m.card]));
    for (const s of seen) votes.set(s, (votes.get(s) ?? 0) + 1 / seen.size);
  }
  for (const t of known) { const l = languages(t); for (const x of l) spoken.set(x, (spoken.get(x) ?? 0) + 1 / l.size); }
  const out = new Map<Track, Match[]>();
  for (const t of tracks) {
    const top = t.matches[0]?.sim ?? 0;
    const near = t.matches.filter((m) => top - m.sim < TIE);
    const mine = new Set(near.map((m) => setOf[m.card])), tongues = known.includes(t) ? languages(t).size : 1;
    const score = (m: Match) => {
      if (top - m.sim >= TIE) return m.sim - 1;
      const others = (votes.get(setOf[m.card]) ?? 0) - 1 / mine.size;
      const alike = (spoken.get(languageOf[setOf[m.card]]) ?? 0) - 1 / tongues;
      return m.sim + PAGE_BONUS * Math.min(1, Math.max(0, others) / 2) + LANGUAGE_BONUS * Math.min(1, Math.max(0, alike) / 2);
    };
    out.set(t, known.includes(t) ? [...t.matches].sort((a, b) => score(b) - score(a)) : t.matches);
  }
  return out;
}
