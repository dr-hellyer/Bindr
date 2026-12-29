// Follows each card from frame to frame and pools what every look at it said.
// One blurry frame can be wrong; the average of several rarely is.
import { area, intersection, iou, type Quad } from './geometry';
import type { Box } from './detect';

export const DIM = 512;
export interface Match { card: number; sim: number }
export interface Track {
  id: number; quad: Quad; missed: number;
  /** running sum of fingerprints */ sum: Float32Array;
  looks: number; lastLook: number; turn: number;
  /** the page turned since this was last looked at: don't show it until it is checked */ doubt: boolean;
  matches: Match[];
  /** a printed stand-in for a card still to find */ blank: boolean;
}

const SAME_PLACE = 0.35, FORGET = 4, POOL = 6;
/** Two looks at one card score well over this; two different cards well under. */
const SAME_CARD = 0.55;

export class Tracker {
  tracks: Track[] = [];
  private next = 1;
  private tick = 0;

  update(boxes: Box[]): void {
    this.tick++;
    const pairs: [number, Track, Box][] = [];
    for (const t of this.tracks) for (const b of boxes) {
      const o = iou(t.quad, b.quad);
      if (o > SAME_PLACE) pairs.push([o, t, b]);
    }
    pairs.sort((a, b) => b[0] - a[0]);
    const seen = new Set<Track>(), used = new Set<Box>();
    for (const [, t, b] of pairs) {
      if (seen.has(t) || used.has(b)) continue;
      seen.add(t); used.add(b);
      t.quad = b.quad; t.missed = 0;
    }
    for (const t of this.tracks) if (!seen.has(t)) t.missed++;
    // a lost card with another now lying over its place is gone, not hidden
    this.tracks = this.tracks.filter((t) => t.missed <= FORGET
      && !(t.missed && boxes.some((b) => intersection(t.quad, b.quad) > 0.3 * area(t.quad))));
    const added = boxes.filter((b) => !used.has(b));
    // several cards at once out of nowhere: a page with another layout was turned to
    if (added.length >= 3) for (const t of this.tracks) if (t.looks) t.doubt = true;
    for (const b of added) this.tracks.push(this.fresh(b.quad));
  }

  private fresh(quad: Quad): Track {
    return { id: this.next++, quad, missed: 0, sum: new Float32Array(DIM), looks: 0, lastLook: -1, turn: 0, doubt: false, matches: [], blank: false };
  }

  /**
   * The cards worth fingerprinting now: any in doubt, then the least known.
   * One place in each round goes to the card unchecked the longest, so a page
   * turn is noticed even while other cards are still being read.
   */
  due(limit: number): Track[] {
    const here = this.tracks.filter((t) => !t.missed);
    const byNeed = [...here].sort((a, b) => Number(b.doubt) - Number(a.doubt)
      || Math.min(a.looks, 3) - Math.min(b.looks, 3) || a.lastLook - b.lastLook);
    const known = here.filter((t) => t.looks).sort((a, b) => a.lastLook - b.lastLook)[0];
    const spot = known && !byNeed[0].doubt && (limit > 1 || this.tick % 3 === 0) ? [known] : [];
    return [...new Set([...spot, ...byNeed])].slice(0, limit);
  }

  /** Adds one look (a unit vector). A page turn puts a new card in the same place: start over. */
  look(t: Track, v: Float32Array): void {
    if (t.looks) {
      let dot = 0, norm = 0;
      for (let i = 0; i < DIM; i++) { dot += t.sum[i] * v[i]; norm += t.sum[i] ** 2; }
      if (dot / Math.sqrt(norm) < SAME_CARD) {
        t.id = this.next++; t.sum.fill(0); t.looks = 0; t.matches = [];
        // if one card changed, the rest probably did too (one already in doubt is the same turn)
        if (!t.doubt) for (const o of this.tracks) if (o !== t && o.looks && o.lastLook < this.tick) o.doubt = true;
      }
    }
    const keep = t.looks >= POOL ? 1 - 1 / POOL : 1;
    for (let i = 0; i < DIM; i++) t.sum[i] = t.sum[i] * keep + v[i];
    t.looks++; t.lastLook = this.tick; t.doubt = false;
  }
}
