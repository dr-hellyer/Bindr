// The scanner. Runs off the main thread: a camera frame goes in, the cards on
// the page come out. Nothing leaves the phone.
import * as ort from 'onnxruntime-web/webgpu';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import glueUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { decode, dropCutOff } from './detect';
import { cropCard, cutCard, EYE, glance, heightOf, isPaper, roll, widthOf, type Quad } from './geometry';
import { Index, settle } from './match';
import { DIM, Tracker, type Match, type Track } from './tracker';

export interface Seen { id: number; quad: Quad; looks: number; matches: Match[]; /** a printed stand-in, not a card */ blank?: boolean }
export type ToWorker =
  | { type: 'init'; base: string; sets: Uint16Array; languageOf: Uint8Array; packs: { language: string; from: number }[]; tryGpu: boolean }
  /** `hold`: the live view stopped at this frame, so read it as closely as a photo, without losing what is known */
  | { type: 'frame'; bitmap: ImageBitmap; still: boolean; hold?: boolean }
  | { type: 'cut'; /** one card's id, or all */ only?: number }
  | { type: 'reset' };
export type FromWorker =
  | { type: 'loading'; done: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'failed'; message: string }
  | { type: 'cuts'; pictures: [id: number, picture: Blob][] }
  | { type: 'seen'; cards: Seen[]; width: number; height: number; ms: number; /** of which finding the cards */ find: number; /** cards read */ reads: number };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const CONF = 0.25;

let detector: ort.InferenceSession, matcher: ort.InferenceSession;
let index: Index, setOf: Uint16Array, languageOf: Uint8Array, heads: Float32Array;
let live = new Tracker();
let gpu = false;
/** How many cards to fingerprint per live frame; follows the phone's speed. */
let budget = 4;

/** Downloads with progress, kept by the browser for the next visit. */
async function fetchAll(base: string, names: string[]): Promise<ArrayBuffer[]> {
  const sizes: Record<string, number> = await (await fetch(`${base}models/sizes.json`, { cache: 'no-cache' })).json();
  const total = names.reduce((s, n) => s + sizes[n], 0);
  let done = 0;
  const cache = await Promise.resolve().then(() => caches.open('bindr-models')).catch(() => undefined);
  return Promise.all(names.map(async (n) => {
    const url = new URL(`${base}models/${n}`, self.location.href).href, key = `${url}?v=${sizes[n]}`;
    let res = await cache?.match(key);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(`Could not download ${n} (${res.status})`);
      cache?.put(key, res.clone()).catch(() => {});
    }
    const reader = res.body!.getReader(), parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value); size += value.length; done += value.length;
      post({ type: 'loading', done, total });
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all.buffer;
  }));
}

async function init({ base, sets, languageOf: of, packs, tryGpu }: Extract<ToWorker, { type: 'init' }>) {
  setOf = sets; languageOf = of;
  // the glue has to be its own file: extra threads start by loading it again
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(glueUrl, self.location.href).href };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error';
  const [det, mat, head, check, ...pack] = await fetchAll(base,
    ['detector.onnx', 'matcher.onnx', 'heads.bin', 'check.bin',
      ...packs.flatMap((p) => [`vectors-${p.language}.bin`, `cards-${p.language}.bin`])]);
  index = new Index(packs.map((p, i) => ({ vectors: new Int8Array(pack[2 * i]), cards: new Uint16Array(pack[2 * i + 1]), from: p.from })));
  heads = new Float32Array(head);
  const adapter = tryGpu ? await (navigator as any).gpu?.requestAdapter().catch(() => null) : null;
  // a "fallback adapter" is the processor pretending to be a graphics chip
  gpu = !!adapter && !(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter);
  const open = (b: ArrayBuffer) => ort.InferenceSession.create(new Uint8Array(b), {
    executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all',
  });
  const start = async () => {
    detector = await open(det); matcher = await open(mat);
    await selfCheck(new Float32Array(check)); // also compiles both, before the first frame
    if (!gpu) return;
    const t = performance.now(); // once compiled, a card should take a few dozen ms
    await fingerprint(new Float32Array(3 * EYE * EYE), 1);
    if (performance.now() - t > 400) throw new Error('This graphics chip is slower than the processor.');
  };
  try { await start(); }
  catch (e) { if (!gpu) throw e; gpu = false; await start(); }
  post({ type: 'ready', device: gpu ? 'webgpu' : 'wasm' });
}

/** Some graphics drivers compute wrong answers without an error. Compare with known ones (build-models.py). */
async function selfCheck(want: Float32Array) {
  const wave = (n: number, scale: number, add: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) * scale + add);
  const m = await matcher.run({ x: new ort.Tensor('float32', wave(3 * EYE * EYE, 1, 0), [1, 3, EYE, EYE]) });
  const d = await detector.run({ x: new ort.Tensor('float32', wave(3 * 96 * 96, 0.5, 0.5), [1, 3, 96, 96]) });
  let at = 0;
  for (const out of [m[matcher.outputNames[0]], d[detector.outputNames[0]]]) {
    const got = (await out.getData()) as Float32Array;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < got.length; i++) { const w = want[at + i]; ab += got[i] * w; aa += got[i] ** 2; bb += w * w; }
    at += got.length;
    if (!(ab / Math.sqrt(aa * bb) > 0.99)) throw new Error('This device gave wrong answers in the scanner’s self-check.');
  }
}

let canvas: OffscreenCanvas | undefined, small: OffscreenCanvas | undefined;

async function detect(bitmap: ImageBitmap, side: number) {
  const { width: w, height: h } = bitmap;
  const gain = side / Math.max(w, h);
  const nw = Math.round(w * gain), nh = Math.round(h * gain);
  const cw = Math.ceil(nw / 32) * 32, ch = Math.ceil(nh / 32) * 32;
  if (!small || small.width !== cw || small.height !== ch) small = new OffscreenCanvas(cw, ch);
  const g = small.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = 'rgb(114,114,114)';
  g.fillRect(0, 0, cw, ch);
  g.drawImage(bitmap, 0, 0, nw, nh);
  const px = g.getImageData(0, 0, cw, ch).data, n = cw * ch, x = new Float32Array(3 * n);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    x[i] = px[o] / 255; x[i + n] = px[o + 1] / 255; x[i + 2 * n] = px[o + 2] / 255;
  }
  const res = await detector.run({ x: new ort.Tensor('float32', x, [1, 3, ch, cw]) });
  const out = res[detector.outputNames[0]];
  const data = (await out.getData()) as Float32Array;
  return { boxes: dropCutOff(decode(data, cw / 4, ch / 4, gain, CONF), w, h), px, cw, ch, gain };
}

/** Unit fingerprints of n straightened cards. */
async function fingerprint(x: Float32Array, n: number): Promise<Float32Array[]> {
  const res = await matcher.run({ x: new ort.Tensor('float32', x, [n, 3, EYE, EYE]) });
  const data = (await res[matcher.outputNames[0]].getData()) as Float32Array;
  return Array.from({ length: n }, (_, i) => {
    const v = data.slice(i * DIM, (i + 1) * DIM);
    let s = 0;
    for (const f of v) s += f * f;
    s = Math.sqrt(s) || 1;
    return v.map((f) => f / s);
  });
}

/** Chance that a card was read the right way up, and the quarter turns that would put it right. heads = 256 x 513, then 4 x 257. */
function upright(v: Float32Array): { p: number; turn: number } {
  const hidden = new Float32Array(256);
  for (let r = 0; r < 256; r++) {
    let s = heads[r * 513 + 512];
    for (let i = 0; i < DIM; i++) s += heads[r * 513 + i] * v[i];
    hidden[r] = Math.max(0, s);
  }
  const at = 256 * 513, logits = [0, 1, 2, 3].map((k) => {
    let s = heads[at + k * 257 + 256];
    for (let i = 0; i < 256; i++) s += heads[at + k * 257 + i] * hidden[i];
    return s;
  });
  const top = Math.max(...logits), e = logits.map((l) => Math.exp(l - top));
  return { p: e[0] / (e[0] + e[1] + e[2] + e[3]), turn: logits.indexOf(top) };
}

let last: Tracker | undefined;
/** Pictures of the cards in the last frame, to keep with a saved page. */
async function cut(only?: number) {
  const g = canvas?.getContext('2d', { willReadFrequently: true }), pictures: [number, Blob][] = [];
  if (g && last) {
    const { width: w, height: h } = canvas!, rgba = g.getImageData(0, 0, w, h).data;
    const cards = last.tracks.filter((t) => t.missed <= 1 && (only === undefined || t.id === only)).map((t) => [t.id, roll(t.quad, t.turn)] as const);
    const c = new OffscreenCanvas(270, 377), to = c.getContext('2d')!;
    for (const [id, quad] of cards) {
      to.putImageData(new ImageData(cutCard(rgba, w, h, quad, 270, 377), 270, 377), 0, 0);
      pictures.push([id, await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 })]);
    }
  }
  post({ type: 'cuts', pictures });
}

const scaled = (q: Quad, by: number) => q.map(([x, y]) => [x * by, y * by]) as Quad;
/** The last frame had nothing left to read. */
let resting = false;

async function frame(bitmap: ImageBitmap, still: boolean, hold = false) {
  const t0 = performance.now();
  const { width: w, height: h } = bitmap;
  const tracker = still ? new Tracker() : live;
  // following a page already read needs less detail than reading one
  const close = still || hold, calm = !close && tracker.tracks.length > 0 && tracker.tracks.length <= 12 && resting;
  const { boxes, px, cw, ch, gain } = await detect(bitmap, close ? 1280 : calm ? 640 : gpu ? 800 : 736);
  tracker.update(boxes);
  const paper = (t: Track) => isPaper(px, cw, ch, scaled(t.quad, gain), t.blank);
  for (const t of tracker.tracks) if (!t.missed) {
    tracker.paper(t, paper(t));
    t.view = glance(px, cw, ch, scaled(roll(t.quad, t.turn), gain));
  }

  if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  last = tracker;

  const t1 = performance.now();
  const due = tracker.due(close ? 60 : budget, t1, close);
  // read before, but never well: the page may have been moving
  if (hold) for (const t of tracker.tracks) if (!t.missed && !due.includes(t) && (t.matches[0]?.sim ?? 0) < 0.85) due.push(t);
  resting = !due.length;
  let reads = 0;
  const size = 3 * EYE * EYE;
  const run = async (jobs: Quad[]) => {
    const all: Float32Array[] = [];
    for (let i = 0; i < jobs.length; i += 4) {
      const part = jobs.slice(i, i + 4), x = new Float32Array(part.length * size);
      part.forEach((q, k) => {
        // fetching pixels is slow on a phone: only those of this card
        const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
        const l = Math.max(0, Math.floor(Math.min(...xs)) - 2), u = Math.max(0, Math.floor(Math.min(...ys)) - 2);
        const cw = Math.max(2, Math.min(w, Math.ceil(Math.max(...xs)) + 2) - l), ch = Math.max(2, Math.min(h, Math.ceil(Math.max(...ys)) + 2) - u);
        cropCard(g.getImageData(l, u, cw, ch).data, cw, ch, q.map(([a, b]) => [a - l, b - u]) as Quad, x, k * size);
      });
      reads += part.length;
      all.push(...(await fingerprint(x, part.length)));
    }
    return all;
  };
  // a card wider than it is tall is lying on its side
  for (const t of due) if (!t.looks) t.turn = widthOf(t.quad) > heightOf(t.quad) * 1.1 ? 1 : 0;
  const prints = await run(due.map((t) => roll(t.quad, t.turn)));
  const ways = prints.map(upright);
  // a placeholder has no way up
  const odd = due.map((_, i) => i).filter((i) => ways[i].p < 0.5 && due[i].looks < 2 && !due[i].blank);
  if (odd.length) {
    const got = await run(odd.map((i) => roll(due[i].quad, (due[i].turn + ways[i].turn) % 4)));
    odd.forEach((i, k) => {
      if (upright(got[k]).p <= ways[i].p) return;
      const t = due[i];
      t.turn = (t.turn + ways[i].turn) % 4; prints[i] = got[k];
      t.view = glance(px, cw, ch, scaled(roll(t.quad, t.turn), gain));
    });
  }
  due.forEach((t, i) => {
    tracker.look(t, prints[i]);
    t.matches = index.search(t.sum);
    if (hold && t.looks > 1) { // one clear look can say more than all the blurry ones before it
      const alone = index.search(prints[i]);
      if ((alone[0]?.sim ?? 0) > (t.matches[0]?.sim ?? 0)) { t.sum.set(prints[i]); t.looks = 1; t.matches = alone; }
    }
    // a real card this pale would still match its own picture closely
    t.blank = (t.matches[0]?.sim ?? 0) < 0.85 && paper(t);
    if (t.blank) t.matches = [];
  });
  if (!close && due.length) {
    const each = (performance.now() - t1) / due.length;
    // spend about as long reading cards as finding them
    budget = Math.max(1, Math.min(9, Math.round(Math.max(250, t1 - t0) / each)));
  }

  const shown = tracker.tracks.filter((t) => t.missed <= 1);
  const settled = settle(shown.filter((t) => !t.doubt), setOf, languageOf);
  post({
    type: 'seen', width: w, height: h, ms: performance.now() - t0, find: t1 - t0, reads,
    cards: shown.map((t) => ({ id: t.id, quad: roll(t.quad, 0), looks: t.doubt ? 0 : t.blank ? Math.max(1, t.looks) : t.looks, matches: settled.get(t) ?? [], blank: t.blank && !t.doubt })),
  });
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') await init(data);
    else if (data.type === 'reset') live = new Tracker();
    else if (data.type === 'cut') await cut(data.only);
    else await frame(data.bitmap, data.still, data.hold);
  } catch (e) {
    post({ type: 'failed', message: e instanceof Error ? e.message : String(e) });
  }
};
