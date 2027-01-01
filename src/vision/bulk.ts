// Adding cards to a stack as fast as they are shown: which of the cards in view
// have not been counted yet. A card the scanner loses for a moment comes back
// under a new number, and must not count twice.
import type { Seen } from './worker';

/** An answer this close counts after two looks, a fair one after a few more. */
const sureEnough = (c: Seen) => { const sim = c.matches[0]?.sim ?? 0; return !c.blank && ((c.looks >= 2 && sim >= 0.8) || (c.looks >= 4 && sim >= 0.65)); };
/** Out of sight for this many pictures and this long (ms), a card has been put away: the next one like it is another copy. */
const GONE = 3, GONE_MS = 900;

interface Counted { id: number; /** its card, and those it could be confused with */ like: Set<number>; missed: number; at: number }

export class Bulk {
  private counted: Counted[] = [];
  has(id: number): boolean { return this.counted.some((x) => x.id === id); }
  /** The cards to add now. */
  next(cards: Seen[], now: number): Seen[] {
    for (const x of this.counted) if (cards.some((c) => c.id === x.id)) { x.missed = 0; x.at = now; } else x.missed++;
    this.counted = this.counted.filter((x) => x.missed < GONE || now - x.at < GONE_MS);
    return cards.filter((c) => {
      if (this.has(c.id) || !sureEnough(c)) return false;
      const like = new Set(c.matches.filter((m) => c.matches[0].sim - m.sim < 0.05).map((m) => m.card));
      const back = this.counted.find((x) => x.missed && [...like].some((k) => x.like.has(k)));
      if (back) { back.id = c.id; back.missed = 0; back.at = now; return false; }
      this.counted.push({ id: c.id, like, missed: 0, at: now });
      return true;
    });
  }
  /** One the person named. */
  name(c: Seen, now: number): void { this.counted.push({ id: c.id, like: new Set(c.matches.map((m) => m.card)), missed: 0, at: now }); }
}
