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
  | { type: 'init'; base: string; sets: Uint16Array; languageOf: Uint8Array; /** see stampLead */ lead: Uint8Array; packs: { language: string; from: number }[]; tryGpu: boolean; /** the quicker one on this phone, if it was tried */ prefer?: Kind }
  /** times both kinds of model */
  | { type: 'trial' }
  /** `hold`: the live view stopped at this frame, so read it as closely as a photo, without losing what is known */
  | { type: 'frame'; bitmap: ImageBitmap; still: boolean; hold?: boolean }
  | { type: 'cut'; /** one card's id, or all */ only?: number }
  | { type: 'reset' };
export type FromWorker =
  | { type: 'loading'; done: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'failed'; message: string }
  | { type: 'cuts'; pictures: [id: number, picture: Blob][] }
  /** `part`: more of this picture is still to be read, and another follows */
  | { type: 'seen'; cards: Seen[]; width: number; height: number; ms: number; /** of which finding the cards */ find: number; /** cards read */ reads: number; spent: Spent; /** a photo or a held page */ close?: boolean; part?: boolean }
  | { type: 'trial'; lines: string[]; best: Kind };
/** ms spent getting the picture, cutting out cards, recognising them and looking them up. The last two overlap. */
export interface Spent { get: number; cut: number; think: number; look: number; /** each lot of four, in turn: a phone that gets hot slows down */ lots: number[] }
/** Which numbers the graphics chip works with: 16 bits or 32. */
export type Kind = 'half' | 'full';

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const CONF = 0.25;

let detector: ort.InferenceSession, matcher: ort.InferenceSession;
let index: Index, setOf: Uint16Array, languageOf: Uint8Array, lead: Uint8Array, heads: Float32Array, ghost: Float32Array;
let live = new Tracker();
let gpu = false;
/** How many cards to fingerprint per live frame; follows the phone's speed. */
let budget = 4;

/** What the phone's graphics chip can do, or nothing if it has to be the processor. Half-size numbers are much quicker on most phones. */
async function chip(tryGpu: boolean): Promise<Kind | null> {
  const adapter = tryGpu ? await (navigator as any).gpu?.requestAdapter().catch(() => null) : null;
  // a "fallback adapter" is the processor pretending to be a graphics chip
  if (!adapter || (adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter)) return null;
  return adapter.features.has('shader-f16') ? 'half' : 'full';
}

/** Downloads with progress, kept by the browser for the next visit. */
async function fetchAll(base: string, names: string[]): Promise<ArrayBuffer[]> {
  const sizes: Record<string, number> = await (await fetch(`${base}models/sizes.json`, { cache: 'no-cache' })).json();
  const total = names.reduce((s, n) => s + sizes[n], 0);
  let done = 0;
  const cache = await Promise.resolve().then(() => caches.open('bindr-models')).catch(() => undefined);
  // earlier versions of these files would only take up room
  cache?.keys().then((all) => all.forEach((r) => { const n = r.url.split('/').pop()!.split('?v=')[0]; if (`${sizes[n]}` !== r.url.split('?v=')[1]) cache.delete(r); })).catch(() => {});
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

async function init({ base, sets, languageOf: of, lead: ahead, packs, tryGpu, prefer }: Extract<ToWorker, { type: 'init' }>) {
  setOf = sets; languageOf = of; lead = ahead;
  // the glue has to be its own file: extra threads start by loading it again
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(glueUrl, self.location.href).href };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error';
  home = base;
  let can = await chip(tryGpu);
  if (can && prefer === 'full') can = 'full';
  const nets = () => NETS[can ?? 'full'];
  let [det, mat, head, check, paperWeights, ...pack] = await fetchAll(base,
    [...nets(), 'heads.bin', 'check.bin', 'ghost.bin',
      ...packs.flatMap((p) => [`vectors-${p.language}.bin`, `cards-${p.language}.bin`])]);
  index = new Index(packs.map((p, i) => ({ vectors: new Int8Array(pack[2 * i]), cards: new Uint16Array(pack[2 * i + 1]), from: p.from })));
  heads = new Float32Array(head); ghost = new Float32Array(paperWeights);
  const open = (b: ArrayBuffer) => ort.InferenceSession.create(new Uint8Array(b), {
    executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all',
  });
  const start = async () => {
    gpu = !!can;
    detector = await open(det); matcher = await open(mat);
    await selfCheck(new Float32Array(check)); // also compiles both, before the first frame
    if (!gpu) return;
    const t = performance.now(); // once compiled, a card should take a few dozen ms
    await fingerprint(new Float32Array(3 * EYE * EYE), 1);
    if (performance.now() - t > 400) throw new Error('This graphics chip is slower than the processor.');
  };
  for (;;) {
    try { await start(); break; }
    catch (e) {
      if (!can) throw e;
      const was = can; can = can === 'half' ? 'full' : null;
      if (was === 'half') [det, mat] = await fetchAll(base, nets());
    }
  }
  post({ type: 'ready', device: gpu ? 'webgpu' : 'wasm' });
}

const NETS: Record<Kind, string[]> = { half: ['detector16.onnx', 'matcher16.onnx'], full: ['detector.onnx', 'matcher.onnx'] };
let home = '';

/** How long both kinds of model take here. Which is quicker differs from chip to chip, and can't be told from its name. */
async function trial() {
  const can = gpu ? await chip(true) : null, lines: string[] = [], total = {} as Record<Kind, number>;
  for (const kind of (can === 'half' ? ['half', 'full'] : ['full']) as Kind[]) {
    const open = (b: ArrayBuffer) => ort.InferenceSession.create(new Uint8Array(b), { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' });
    const [d, m] = await fetchAll(home, NETS[kind]), find = await open(d), read = await open(m);
    const time = async (s: ort.InferenceSession, dims: number[]) => {
      const x = new Float32Array(dims.reduce((a, b) => a * b)).fill(0.5), all: number[] = [];
      for (let i = 0; i < 5; i++) { const t = performance.now(); const r = await s.run({ x: new ort.Tensor('float32', x, dims) }); await r[s.outputNames[0]].getData(); if (i) all.push(performance.now() - t); }
      return Math.round(all.sort((a, b) => a - b)[1]);
    };
    const a = await time(find, [1, 3, 800, 608]), b = await time(find, [1, 3, 1280, 960]), c = await time(read, [1, 3, EYE, EYE]), e = await time(read, [LOT, 3, EYE, EYE]);
    await find.release(); await read.release();
    total[kind] = b + 6 * e; // a page of 24
    lines.push(`${kind === 'half' ? '16' : '32'} bit: find ${a} and ${b} ms, read one ${c} ms, read four ${e} ms`);
  }
  post({ type: 'trial', lines, best: total.half < total.full ? 'half' : 'full' });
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

/** Cards recognised together. */
const LOT = 4;
const pipe = new MessageChannel(), waiting: (() => void)[] = [];
pipe.port1.onmessage = () => waiting.shift()?.();
const breath = () => new Promise<void>((r) => { waiting.push(r); pipe.port2.postMessage(0); });

let canvas: OffscreenCanvas | undefined, small: OffscreenCanvas | undefined;

async function detect(from: OffscreenCanvas, side: number) {
  const { width: w, height: h } = from;
  const gain = side / Math.max(w, h);
  const nw = Math.round(w * gain), nh = Math.round(h * gain);
  const cw = Math.ceil(nw / 32) * 32, ch = Math.ceil(nh / 32) * 32;
  if (!small || small.width !== cw || small.height !== ch) small = new OffscreenCanvas(cw, ch);
  const g = small.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = 'rgb(114,114,114)';
  g.fillRect(0, 0, cw, ch);
  g.drawImage(from, 0, 0, nw, nh);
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

/** Over 0 for a printed placeholder, whatever the light (ghosts.py). */
const ghostly = (v: Float32Array) => { let s = ghost[DIM]; for (let i = 0; i < DIM; i++) s += ghost[i] * v[i]; return s; };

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
  // fetched from the graphics chip once, and made smaller here
  if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  g.getImageData(0, 0, 1, 1);
  const spent: Spent = { get: performance.now() - t0, cut: 0, think: 0, look: 0, lots: [] };
  const { boxes, px, cw, ch, gain } = await detect(canvas, close ? 1280 : calm ? 640 : gpu ? 800 : 736);
  tracker.update(boxes);
  const paper = (t: Track) => isPaper(px, cw, ch, scaled(t.quad, gain), t.blank);
  for (const t of tracker.tracks) if (!t.missed) {
    tracker.paper(t, paper(t));
    t.view = glance(px, cw, ch, scaled(roll(t.quad, t.turn), gain));
  }
  last = tracker;

  const t1 = performance.now();
  const answer = (part: boolean) => {
    const shown = tracker.tracks.filter((t) => t.missed <= 1);
    const settled = settle(shown.filter((t) => !t.doubt), setOf, languageOf, lead);
    post({
      type: 'seen', width: w, height: h, ms: performance.now() - t0, find: t1 - t0, reads, spent, close, part,
      cards: shown.map((t) => ({ id: t.id, quad: roll(t.quad, 0), looks: t.doubt ? 0 : t.blank ? Math.max(1, t.looks) : t.looks, matches: settled.get(t) ?? [], blank: t.blank && !t.doubt })),
    });
  };
  let reads = 0;
  const due = tracker.due(close ? 60 : budget, t1, close);
  // read before, but never well: the page may have been moving
  if (hold) for (const t of tracker.tracks) if (!t.missed && !t.blank && !due.includes(t) && (t.matches[0]?.sim ?? 0) < 0.85) due.push(t);
  resting = !due.length;
  if (close && due.length) answer(true); // every outline at once, and the names as they come
  const size = 3 * EYE * EYE;
  // All of the picture, once, before the graphics chip is given work: asking for a piece while it is busy means waiting for it.
  const pixels = due.length ? g.getImageData(0, 0, w, h).data : undefined;
  spent.get += performance.now() - t1;
  const cutOut = (part: Quad[]) => {
    const t = performance.now(), x = new Float32Array(part.length * size);
    part.forEach((q, k) => cropCard(pixels!, w, h, q, x, k * size));
    spent.cut += performance.now() - t;
    return x;
  };
  /** Fingerprints a few cards at a time. While the graphics chip is on one lot, the processor looks up the last and cuts out the next. */
  const run = async (jobs: Quad[], each: (at: number, prints: Float32Array[]) => void) => {
    let x = jobs.length ? cutOut(jobs.slice(0, LOT)) : undefined, done: (() => void) | undefined;
    for (let i = 0; i < jobs.length; i += LOT) {
      const n = Math.min(LOT, jobs.length - i), t = performance.now();
      let end = 0;
      const going = fingerprint(x!, n).then((p) => { end = performance.now(); return p; });
      going.catch(() => {}); // it is awaited below
      await breath(); // lets it set off
      done?.();
      if (i + LOT < jobs.length) x = cutOut(jobs.slice(i + LOT, i + 2 * LOT));
      const prints = await going;
      spent.think += end - t; if (n === LOT) spent.lots.push(Math.round(end - t)); reads += n;
      done = () => each(i, prints);
    }
    done?.();
  };
  const took = (t: Track, print: Float32Array) => {
    const t2 = performance.now();
    tracker.look(t, print);
    t.matches = index.search(t.sum);
    if (hold && t.looks > 1) { // one clear look can say more than all the blurry ones before it
      const alone = index.search(print);
      if ((alone[0]?.sim ?? 0) > (t.matches[0]?.sim ?? 0)) { t.sum.set(print); t.looks = 1; t.matches = alone; }
    }
    // a real card this pale would still match its own picture closely
    const poor = (t.matches[0]?.sim ?? 0) < 0.85;
    t.ghost = poor && ghostly(print) > 1;
    t.blank = t.ghost || (poor && paper(t));
    if (t.blank) t.matches = [];
    spent.look += performance.now() - t2;
  };
  // a card wider than it is tall is lying on its side
  for (const t of due) if (!t.looks) t.turn = widthOf(t.quad) > heightOf(t.quad) * 1.1 ? 1 : 0;
  const odd: { t: Track; print: Float32Array; way: ReturnType<typeof upright> }[] = [];
  await run(due.map((t) => roll(t.quad, t.turn)), (at, prints) => {
    prints.forEach((print, k) => {
      const t = due[at + k], way = upright(print);
      // a placeholder has no way up
      if (way.p < 0.5 && t.looks < 2 && !t.blank) odd.push({ t, print, way }); else took(t, print);
    });
    if (close) answer(true);
  });
  await run(odd.map(({ t, way }) => roll(t.quad, (t.turn + way.turn) % 4)), (at, prints) => prints.forEach((print, k) => {
    const { t, print: first, way } = odd[at + k];
    if (upright(print).p <= way.p) return took(t, first);
    t.turn = (t.turn + way.turn) % 4;
    t.view = glance(px, cw, ch, scaled(roll(t.quad, t.turn), gain));
    took(t, print);
  }));
  if (!close && due.length) {
    const each = (performance.now() - t1) / due.length, find = t1 - t0;
    // about as long reading cards as finding them
    budget = Math.max(1, Math.min(9, Math.round(Math.max(250, find) / each)));
  }
  answer(false);
}

async function handle(data: ToWorker) {
  try {
    if (data.type === 'init') await init(data);
    else if (data.type === 'reset') live = new Tracker();
    else if (data.type === 'trial') await trial();
    else if (data.type === 'cut') await cut(data.only);
    else await frame(data.bitmap, data.still, data.hold);
  } catch (e) {
    post({ type: 'failed', message: e instanceof Error ? e.message : String(e) });
  }
}

// One thing at a time: a snapshot can come in while a live picture is still being read, and they share the canvas and the models.
let before: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToWorker>) => { before = before.then(() => handle(data)); };
