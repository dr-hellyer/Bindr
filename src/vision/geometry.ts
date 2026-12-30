export type Point = [number, number];
/** Four corners, clockwise on screen, starting at the top left. */
export type Quad = [Point, Point, Point, Point];

export const centre = (q: Quad): Point => [
  (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
  (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
];

export function area(poly: Point[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const widthOf = (q: Quad) => (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
export const heightOf = (q: Quad) => (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;

/** Corners in any order -> clockwise from the top left. */
export function orderCorners(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p[0], 0) / 4;
  const cy = points.reduce((s, p) => s + p[1], 0) / 4;
  return [...points].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx),
  ) as Quad;
}

/** The same card, read as if its top left were corner `by`. */
export const roll = (q: Quad, by: number): Quad =>
  [0, 1, 2, 3].map((i) => q[(i + by) % 4]) as Quad;

/** Overlap of two convex quads (Sutherland-Hodgman). */
export function intersection(a: Quad, b: Quad): number {
  let poly: Point[] = [...a];
  for (let i = 0; i < 4 && poly.length; i++) {
    const p = b[i], q = b[(i + 1) % 4];
    const side = (r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const next: Point[] = [];
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j], d = poly[(j + 1) % poly.length];
      const sc = side(c), sd = side(d);
      if (sc >= 0) next.push(c);
      if (sc >= 0 !== sd >= 0) {
        const t = sc / (sc - sd);
        next.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]);
      }
    }
    poly = next;
  }
  return poly.length > 2 ? area(poly) : 0;
}

export function iou(a: Quad, b: Quad): number {
  const i = intersection(a, b);
  return i / (area(a) + area(b) - i || 1);
}

export function contains(q: Quad, [x, y]: Point): boolean {
  for (let i = 0; i < 4; i++) {
    const p = q[i], n = q[(i + 1) % 4];
    if ((n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]) < 0) return false;
  }
  return true;
}

/** Projective map from the unit square to the quad: [a b c d e f g h]. */
export function squareToQuad(q: Quad): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/** One card, straightened, as a picture `cw` x `ch`. */
export function cutCard(rgba: Uint8ClampedArray, w: number, h: number, quad: Quad, cw: number, ch: number): Uint8ClampedArray<ArrayBuffer> {
  const [a, b, c, d, e, f, g, i] = squareToQuad(quad), out = new Uint8ClampedArray(cw * ch * 4);
  const n = Math.max(1, Math.min(3, Math.round(widthOf(quad) / cw)));
  for (let v = 0; v < ch; v++) for (let u = 0; u < cw; u++) {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
      const X = (u + (sx + 0.5) / n) / cw, Y = (v + (sy + 0.5) / n) / ch, z = g * X + i * Y + 1;
      const px = Math.min(w - 1.001, Math.max(0, (a * X + b * Y + c) / z - 0.5)), py = Math.min(h - 1.001, Math.max(0, (d * X + e * Y + f) / z - 0.5));
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, o = (y0 * w + x0) * 4, p = o + w * 4;
      for (let k = 0; k < 3; k++)
        sum[k] += (rgba[o + k] * (1 - fx) + rgba[o + 4 + k] * fx) * (1 - fy) + (rgba[p + k] * (1 - fx) + rgba[p + 4 + k] * fx) * fy;
    }
    const o = (v * cw + u) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = sum[k] / (n * n);
    out[o + 3] = 255;
  }
  return out;
}

/**
 * Is this a printed stand-in (a silhouette or a name on white paper) and not a
 * card? Measured against the paper's own colour, so warm light doesn't matter,
 * it has next to no colour and is mostly bare paper. In 1,697 reference
 * pictures the few real cards this colourless were at most 0.56 bare.
 */
export function isPaper(rgba: Uint8ClampedArray, w: number, h: number, quad: Quad, /** it was a moment ago: don't flicker */ was = false): boolean {
  const W = 32, H = 45, small = cutCard(rgba, w, h, quad, W, H), px: number[][] = [];
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { const o = (y * W + x) * 4; px.push([small[o], small[o + 1], small[o + 2]]); }
  const light = (p: number[]) => p[0] + p[1] + p[2];
  const bright = [...px].sort((a, b) => light(b) - light(a)).slice(0, Math.ceil(px.length * 0.3));
  const paper = [0, 1, 2].map((k) => Math.max(1, bright.map((p) => p[k]).sort((a, b) => a - b)[bright.length >> 1]));
  const rel = px.map((p) => p.map((v, k) => v / paper[k]));
  const colour = rel.map((p) => Math.max(...p) - Math.min(...p)).sort((a, b) => a - b)[Math.floor(rel.length * 0.9)];
  return colour < (was ? 0.13 : 0.1) && rel.filter((p) => light(p) / 3 > 0.85).length / rel.length > (was ? 0.5 : 0.58);
}

/** A thumbnail of one card, evened out for brightness: enough to tell whether another card is there now. */
export function glance(rgba: Uint8ClampedArray, w: number, h: number, quad: Quad): Float32Array {
  const W = 10, H = 14, small = cutCard(rgba, w, h, quad, W, H), out = new Float32Array(W * H * 3);
  let mean = 0, size = 0;
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) mean += out[i * 3 + k] = small[i * 4 + k];
  mean /= out.length;
  for (let i = 0; i < out.length; i++) { out[i] -= mean; size += out[i] ** 2; }
  size = Math.sqrt(size) || 1;
  return out.map((v) => v / size);
}
/** 1 for the same thumbnail, around 0 for unrelated ones. */
export const alike = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
export const EYE = 224;

/**
 * Straightens one card into the matcher's input: the card at 224 x 312, its
 * middle 224 rows, normalised, channels first. Averages several samples per
 * output pixel when the card is bigger than that, so it doesn't alias.
 */
export function cropCard(
  rgba: Uint8ClampedArray, w: number, h: number, quad: Quad, out: Float32Array, at: number,
): void {
  const [a, b, c, d, e, f, g, i] = squareToQuad(quad);
  const n = Math.max(1, Math.min(3, Math.round(widthOf(quad) / EYE)));
  const plane = EYE * EYE;
  for (let v = 0; v < EYE; v++) {
    for (let u = 0; u < EYE; u++) {
      let r = 0, gr = 0, bl = 0;
      for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
        const X = (u + (sx + 0.5) / n) / EYE, Y = (44 + v + (sy + 0.5) / n) / 312;
        const z = g * X + i * Y + 1;
        const px = Math.min(w - 1.001, Math.max(0, (a * X + b * Y + c) / z - 0.5));
        const py = Math.min(h - 1.001, Math.max(0, (d * X + e * Y + f) / z - 0.5));
        const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
        const o = (y0 * w + x0) * 4, p = o + w * 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        r += rgba[o] * w00 + rgba[o + 4] * w10 + rgba[p] * w01 + rgba[p + 4] * w11;
        gr += rgba[o + 1] * w00 + rgba[o + 5] * w10 + rgba[p + 1] * w01 + rgba[p + 5] * w11;
        bl += rgba[o + 2] * w00 + rgba[o + 6] * w10 + rgba[p + 2] * w01 + rgba[p + 6] * w11;
      }
      const k = 255 * n * n, j = at + v * EYE + u;
      out[j] = (r / k - MEAN[0]) / STD[0];
      out[j + plane] = (gr / k - MEAN[1]) / STD[1];
      out[j + 2 * plane] = (bl / k - MEAN[2]) / STD[2];
    }
  }
}
