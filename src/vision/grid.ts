// Works out a binder page's pockets from where the cards are.
import { centre, heightOf, widthOf, type Quad } from './geometry';

export interface Grid { rows: number; cols: number; /** per quad, row * cols + col */ cells: number[] }

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** 1-D positions -> pocket numbers, leaving room for empty pockets between cards. */
function lanes(pos: number[], size: number): { count: number; lane: number[] } {
  const order = pos.map((_, i) => i).sort((a, b) => pos[a] - pos[b]);
  const groups: number[][] = [];
  let last = -Infinity;
  for (const i of order) {
    if (pos[i] - last > size * 0.5) groups.push([]);
    groups[groups.length - 1].push(i);
    last = pos[i];
  }
  const mid = groups.map((g) => g.reduce((s, i) => s + pos[i], 0) / g.length);
  const near = mid.slice(1).map((m, i) => m - mid[i]).filter((g) => g < size * 1.6);
  const pitch = near.length ? median(near) : size * 1.07;
  const lane = new Array<number>(pos.length);
  let n = 0;
  groups.forEach((g, k) => {
    if (k) n += Math.max(1, Math.round((mid[k] - mid[k - 1]) / pitch));
    for (const i of g) lane[i] = n;
  });
  return { count: n + 1, lane };
}

export function inferGrid(quads: Quad[]): Grid {
  if (!quads.length) return { rows: 0, cols: 0, cells: [] };
  // undo the tilt of the phone first
  const tilt = median(quads.map((q) => Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0])));
  const cos = Math.cos(-tilt), sin = Math.sin(-tilt);
  const mids = quads.map((q) => { const [x, y] = centre(q); return [x * cos - y * sin, x * sin + y * cos]; });
  const x = lanes(mids.map((m) => m[0]), median(quads.map(widthOf)));
  const y = lanes(mids.map((m) => m[1]), median(quads.map(heightOf)));
  return { rows: y.count, cols: x.count, cells: quads.map((_, i) => y.lane[i] * x.count + x.lane[i]) };
}

/** Binder pages sold in shops, as [cols, rows]. */
export const SIZES: [number, number][] = [[1, 1], [2, 2], [3, 3], [4, 3], [3, 4], [4, 4], [5, 4]];

/** The smallest real page that holds what was seen. */
export function snapSize(rows: number, cols: number): { rows: number; cols: number } {
  const fit = SIZES.filter(([c, r]) => c >= cols && r >= rows).sort((a, b) => a[0] * a[1] - b[0] * b[1])[0];
  return fit ? { rows: fit[1], cols: fit[0] } : { rows, cols };
}
