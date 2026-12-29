// Works out a binder page's pockets from where the cards are.
import { area, centre, type Quad } from './geometry';

export interface Grid { rows: number; cols: number; /** per quad, row * cols + col */ cells: number[] }

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/**
 * Walks from card to card. Steps are measured in the size and slant of the two
 * cards themselves, so a page seen at an angle (rows that converge, columns
 * that lean) still counts right. Links go nearest first, because one step to a
 * neighbour is sure where a long one across the page is not.
 */
export function inferGrid(quads: Quad[]): Grid {
  if (!quads.length) return { rows: 0, cols: 0, cells: [] };
  const mids = quads.map(centre);
  const across = quads.map((q) => [(q[1][0] - q[0][0] + q[2][0] - q[3][0]) / 2, (q[1][1] - q[0][1] + q[2][1] - q[3][1]) / 2]);
  const down = quads.map((q) => [(q[3][0] - q[0][0] + q[2][0] - q[1][0]) / 2, (q[3][1] - q[0][1] + q[2][1] - q[1][1]) / 2]);
  const links: { i: number; j: number; x: number; y: number; far: number }[] = [];
  for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
    const ux = (across[i][0] + across[j][0]) / 2, uy = (across[i][1] + across[j][1]) / 2;
    const vx = (down[i][0] + down[j][0]) / 2, vy = (down[i][1] + down[j][1]) / 2;
    const dx = mids[j][0] - mids[i][0], dy = mids[j][1] - mids[i][1], det = ux * vy - uy * vx || 1e-9;
    const x = (dx * vy - dy * vx) / det, y = (ux * dy - uy * dx) / det;
    links.push({ i, j, x, y, far: Math.hypot(x, y) });
  }
  // how far apart the pockets are, in card widths and heights
  const pitch = (along: 'x' | 'y', other: 'x' | 'y') => {
    const near = links.filter((l) => Math.abs(l[other]) < 0.4 && Math.abs(l[along]) > 0.85 && Math.abs(l[along]) < 1.45).map((l) => Math.abs(l[along]));
    return near.length ? median(near) : 1.08;
  };
  const px = pitch('x', 'y'), py = pitch('y', 'x');
  links.sort((a, b) => a.far - b.far);
  // Kruskal: join groups of cards, shifting one group onto the other's numbering
  const group = quads.map((_, i) => i), at = quads.map(() => [0, 0]);
  for (const { i, j, x, y } of links) {
    if (group[i] === group[j]) continue;
    const sx = at[i][0] + Math.round(x / px) - at[j][0], sy = at[i][1] + Math.round(y / py) - at[j][1], old = group[j];
    group.forEach((g, k) => { if (g === old) { group[k] = group[i]; at[k] = [at[k][0] + sx, at[k][1] + sy]; } });
  }
  const left = Math.min(...at.map((p) => p[0])), top = Math.min(...at.map((p) => p[1]));
  const cols = Math.max(...at.map((p) => p[0])) - left + 1, rows = Math.max(...at.map((p) => p[1])) - top + 1;
  return { rows, cols, cells: at.map(([x, y]) => (y - top) * cols + x - left) };
}

/** Binder pages sold in shops, as [cols, rows]. */
export const SIZES: [number, number][] = [[1, 1], [2, 2], [3, 3], [4, 3], [3, 4], [4, 4], [5, 4], [4, 5], [5, 5]];

/** The smallest real page that holds what was seen. */
export function snapSize(rows: number, cols: number): { rows: number; cols: number } {
  const fit = SIZES.filter(([c, r]) => c >= cols && r >= rows).sort((a, b) => a[0] * a[1] - b[0] * b[1])[0];
  return fit ? { rows: fit[1], cols: fit[0] } : { rows, cols };
}

/** A pocket of a 3 x 3 page fills at most 9% of a picture of that page. */
const CLOSE = 0.12;

/**
 * Which card is being shown by itself: one that fills a good part of the
 * picture, with nothing like it beside it. Neighbours running out of the
 * picture don't count, so leaning in on one pocket of a page works too.
 * -1 for a page.
 */
export function soloCard(quads: Quad[], width: number, height: number): number {
  const m = 0.01 * Math.max(width, height), sizes = quads.map(area);
  const whole = quads.map((q) => !q.some(([x, y]) => x < m || y < m || x > width - m || y > height - m));
  let big = -1;
  quads.forEach((_, i) => { if (big < 0 || (whole[i] === whole[big] ? sizes[i] > sizes[big] : whole[i])) big = i; });
  if (big < 0 || sizes[big] < CLOSE * width * height) return -1;
  const alike = quads.some((_, i) => i !== big && sizes[i] > 0.35 * sizes[big] && (whole[i] || !whole[big]));
  return alike ? -1 : big;
}
