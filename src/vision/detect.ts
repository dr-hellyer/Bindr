// Reads the card detector's output grid. Port of cardcorpus_scanner/detector.py
// (Apache-2.0, The CardCorpus Authors).
import { area, intersection, orderCorners, type Point, type Quad } from './geometry';

export interface Box { score: number; quad: Quad }
const STRIDE = 4, SNAP = 0.08, CORNER = 0.1, CONTAIN = 0.75;

/** `out` is 15 channels x gh x gw; `gain` is detector pixels per photo pixel. */
export function decode(out: Float32Array, gw: number, gh: number, gain: number, conf: number): Box[] {
  const n = gw * gh;
  const at = (ch: number, i: number) => out[ch * n + i];
  const peaks: [number, number, number][] = [];
  const cells: number[] = [];
  for (let i = 0; i < n; i++) {
    if (at(12, i) > CORNER)
      peaks.push([((i % gw) + 0.5 + at(13, i)) * STRIDE, (((i / gw) | 0) + 0.5 + at(14, i)) * STRIDE, at(12, i)]);
    if (out[i] > conf) cells.push(i);
  }
  cells.sort((a, b) => out[b] - out[a]);
  const kept: Box[] = [];
  for (const i of cells.slice(0, 80)) {
    const cx = ((i % gw) + 0.5 + at(1, i)) * STRIDE, cy = (((i / gw) | 0) + 0.5 + at(2, i)) * STRIDE;
    const size = Math.exp(Math.min(8, Math.max(-4, at(3, i)))) * STRIDE;
    const corners: Point[] = [];
    for (let k = 0; k < 4; k++) {
      let p: Point = [cx + at(4 + 2 * k, i) * size, cy + at(5 + 2 * k, i) * size], best = 0;
      const from = p;
      for (const [x, y, s] of peaks)
        if (s > best && Math.hypot(x - from[0], y - from[1]) <= SNAP * size) { best = s; p = [x, y]; }
      corners.push([p[0] / gain, p[1] / gain]);
    }
    const quad = orderCorners(corners), a = area(quad);
    // an art window can look like a card: drop a box that sits inside a surer one
    if (a && !kept.some((b) => intersection(quad, b.quad) / a >= CONTAIN)) kept.push({ score: out[i], quad });
  }
  return kept;
}

/** Drops slivers of cards that are mostly out of frame. */
export function dropCutOff(boxes: Box[], w: number, h: number): Box[] {
  const m = 0.005 * Math.max(w, h);
  const edge = (q: Quad) => q.some(([x, y]) => x < m || y < m || x > w - m || y > h - m);
  const clear = boxes.filter((b) => !edge(b.quad));
  const sizes = (clear.length ? clear : boxes).map((b) => area(b.quad)).sort((a, b) => a - b);
  const median = sizes[sizes.length >> 1] ?? 0;
  return boxes.filter((b) => !(edge(b.quad) && area(b.quad) < 0.6 * median));
}
