// Follows each card from frame to frame and pools what every look at it said.
// One blurry frame can be wrong; the average of several rarely is.
import { alike, area, intersection, iou, type Quad } from './geometry';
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
  /** reading it said so, which holds in any light */ ghost: boolean;
  /** thumbnails (see glance): now, and when last read */ view?: Float32Array; read?: Float32Array;
}

const SAME_PLACE = 0.35, FORGET = 4, POOL = 6;
/** Two looks at one card score well over this; two different cards well under. */
const SAME_CARD = 0.55;
/** Thumbnails of one card from frame to frame score over this; only 1 in 100 pairs of different cards do. */
const SAME_VIEW = 0.85;
/** Even so, read one known card again this often (ms), in case two pages look alike. */
const RECHECK = 1500;

const changed = (t: Track, under = SAME_VIEW) => !!t.view && !!t.read && alike(t.view, t.read) < under;
/** Read often enough to be sure of, as sure as it is going to get. */
const enough = (t: Track) => {
  const sim = t.matches[0]?.sim ?? 0;
  return t.looks >= (t.blank ? 1 : sim > 0.8 ? 2 : sim > 0.6 ? 3 : POOL);
};

export class Tracker {
  tracks: Track[] = [];
  private next = 1;
  private tick = 0;
  private checked = 0;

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
    return { id: this.next++, quad, missed: 0, sum: new Float32Array(DIM), looks: 0, lastLook: -1, turn: 0, doubt: false, matches: [], blank: false, ghost: false };
  }

  /** Whether each card is a placeholder can be seen without reading it. */
  paper(t: Track, is: boolean): void {
    if (is && (t.doubt || !t.looks)) {
      if (!t.blank && t.looks) t.id = this.next++;
      if (!t.blank) this.forget(t);
      t.blank = true; t.doubt = false;
    } else if (!is && t.blank && !(t.ghost && !t.doubt && !changed(t, 0.6))) { this.forget(t); t.blank = t.ghost = false; }
  }
  private forget(t: Track) { t.sum.fill(0); t.looks = 0; t.matches = []; t.read = undefined; }

  /**
   * The cards worth reading now: any in doubt, then the least known. None once
   * all are known. A placeholder, in case it is a very pale card, waits for an
   * idle moment (or is read last, when there is only one picture). One place goes to a card that
   * looks different from before, so a page turn is noticed even while other
   * cards are still being read.
   */
  due(limit: number, now = 0, only = false): Track[] {
    const here = this.tracks.filter((t) => !t.missed);
    const byNeed = here.filter((t) => t.doubt || (!enough(t) && (only || !t.blank))).sort((a, b) => Number(b.doubt) - Number(a.doubt)
      || Number(a.blank) - Number(b.blank) || Math.min(a.looks, 3) - Math.min(b.looks, 3) || a.lastLook - b.lastLook);
    const known = here.filter((t) => t.looks && !t.blank).sort((a, b) => a.lastLook - b.lastLook);
    let check = byNeed[0]?.doubt || (limit < 2 && byNeed.length && this.tick % 3) ? undefined
      // a shaking hand changes the view a little: don't let that take up every frame
      : known.find((t) => changed(t, now - this.checked > RECHECK / 3 ? SAME_VIEW : 0.6));
    if (!check && !byNeed.length && now - this.checked > RECHECK) check = here.find((t) => t.blank && !enough(t)) ?? known[0];
    if (check) this.checked = now;
    const spot = check ? [check] : [];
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
        if (!t.doubt) for (const o of this.tracks) if (o !== t && o.looks && o.lastLook < this.tick && (!o.view || !o.read || changed(o, 0.9))) o.doubt = true;
      }
    }
    const keep = t.looks >= POOL ? 1 - 1 / POOL : 1;
    for (let i = 0; i < DIM; i++) t.sum[i] = t.sum[i] * keep + v[i];
    t.looks++; t.lastLook = this.tick; t.doubt = false; t.read = t.view;
  }
}
