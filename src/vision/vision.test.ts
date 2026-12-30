import { describe, expect, it } from 'vitest';
import { cropCard, EYE, iou, isPaper, orderCorners, squareToQuad, type Quad } from './geometry';
import { inferGrid, snapSize, soloCard } from './grid';
import { settle } from './match';
import { DIM, Tracker } from './tracker';
import { plan, rescanned, fitPage, resized, samePage, type Binder } from '../store';
import { inOrder, spotFor } from '../order';
import { variantLabel } from '../catalog';

const box = (x: number, y: number, w = 63, h = 88): Quad => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const page = (rows: number, cols: number, skip: number[] = []) =>
  Array.from({ length: rows * cols }, (_, i) => i).filter((i) => !skip.includes(i)).map((i) => ({ i, q: box((i % cols) * 70, Math.floor(i / cols) * 96) }));
const tilt = (q: Quad, a: number): Quad => q.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]) as Quad;
const unit = (k: number) => { const v = new Float32Array(DIM); v[k] = 1; return v; };

describe('geometry', () => {
  it('orders corners from any start', () => {
    const q = box(10, 20);
    expect(orderCorners([q[2], q[0], q[3], q[1]])).toEqual(q);
  });
  it('maps the unit square onto a perspective quad', () => {
    const q: Quad = [[10, 12], [90, 5], [100, 130], [2, 120]], [a, b, c, d, e, f, g, h] = squareToQuad(q);
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([x, y], i) => {
      const z = g * x + h * y + 1;
      expect((a * x + b * y + c) / z).toBeCloseTo(q[i][0]); expect((d * x + e * y + f) / z).toBeCloseTo(q[i][1]);
    });
  });
  it('measures overlap', () => {
    expect(iou(box(0, 0), box(0, 0))).toBeCloseTo(1);
    expect(iou(box(0, 0, 10, 10), box(5, 0, 10, 10))).toBeCloseTo(1 / 3);
    expect(iou(box(0, 0), box(500, 0))).toBe(0);
  });
  it('crops the right pixels', () => {
    const w = 400, h = 500, px = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < 200; x++) px[(y * w + x) * 4] = 0; // left half has no red
    const out = new Float32Array(3 * EYE * EYE);
    cropCard(px, w, h, box(88, 50, 224, 312), out, 0);
    expect(out[10]).toBeCloseTo(-0.485 / 0.229, 3);
    expect(out[EYE - 10]).toBeCloseTo((1 - 0.485) / 0.229, 3);
  });
});

describe('binder page', () => {
  for (const [r, c] of [[3, 3], [2, 2], [3, 4], [4, 3], [5, 5], [5, 4], [1, 1]]) it(`finds a ${c} x ${r} page, tilted`, () => {
    const g = inferGrid(page(r, c).map((p) => tilt(p.q, 0.15)));
    expect([g.rows, g.cols]).toEqual([r, c]);
    expect(g.cells).toEqual(page(r, c).map((p) => p.i));
  });
  it('leaves empty pockets empty, even a whole column', () => {
    const cards = page(3, 3, [1, 4, 7]);
    const g = inferGrid(cards.map((p) => p.q));
    expect(g.cols).toBe(3); expect(g.cells).toEqual(cards.map((p) => p.i));
  });
  it('reads a 5 x 5 page photographed at a steep angle, with gaps', () => {
    const [a, b, c, d, e, f, g, h] = squareToQuad([[430, 260], [1880, 330], [2200, 2780], [60, 2700]]);
    const see = (q: Quad) => q.map(([x, y]) => { const X = x / 350, Y = y / 480, z = g * X + h * Y + 1; return [(a * X + b * Y + c) / z, (d * X + e * Y + f) / z]; }) as Quad;
    const cards = page(5, 5, [7, 8, 18]), got = inferGrid(cards.map((p) => see(p.q)));
    expect([got.rows, got.cols]).toEqual([5, 5]); expect(got.cells).toEqual(cards.map((p) => p.i));
  });
  it('resizes a binder without moving cards, and counts what is lost', () => {
    const b: Binder = { id: 'b', name: 'b', rows: 2, cols: 2, pages: [{ slots: [null, { card: 'x' }, null, { card: 'y' }] }] };
    const big = resized(b, 3, 3); expect(big.lost).toBe(0); expect(big.binder.pages[0].slots[4]?.card).toBe('y');
    expect(resized(b, 1, 2).lost).toBe(1);
  });
  it('rounds up to a page that exists', () => expect(snapSize(3, 2)).toEqual({ rows: 3, cols: 3 }));
  it('fits a scan into the binder and knows a rescan', () => {
    const b: Binder = { id: 'b', name: 'b', rows: 3, cols: 3, pages: [] };
    const { page: p, dropped } = fitPage(b, 1, 4, [{ card: 'a' }, null, { card: 'c' }, { card: 'd' }]);
    expect(dropped).toBe(1); expect(p.slots[2]?.card).toBe('c');
    expect(samePage(p, p)).toBe(true); expect(samePage(undefined, p)).toBe(false);
  });
});

describe('one card or a page', () => {
  const box = (x: number, y: number, w: number): Quad => [[x, y], [x + w, y], [x + w, y + w * 1.4], [x, y + w * 1.4]];
  const solo = (...q: Quad[]) => soloCard(q, 1200, 1600);
  it('tells them apart', () => {
    expect(solo(box(200, 200, 800))).toBe(0);
    expect(solo(box(350, 450, 500))).toBe(0); // held further away
    expect(solo()).toBe(-1);
    expect(solo(box(100, 100, 330))).toBe(-1); // one card on a 3 x 3 page
    expect(solo(box(50, 50, 520), box(620, 50, 520), box(50, 820, 520), box(620, 820, 520))).toBe(-1); // 2 x 2
    expect(solo(box(100, 100, 600), box(720, 300, 150))).toBe(0); // something small beside it
  });
  it('allows leaning in on one pocket, with its neighbours cut off', () => {
    expect(solo(box(-380, 300, 620), box(290, 300, 620), box(960, 300, 620))).toBe(1);
  });
});

describe('placeholders', () => {
  /** A 64 x 90 picture under warm light. */
  const paint = (f: (x: number, y: number) => number[]) => {
    const px = new Uint8ClampedArray(64 * 90 * 4);
    for (let y = 0; y < 90; y++) for (let x = 0; x < 64; x++) px.set([...f(x, y).map((v, k) => v * [0.8, 0.72, 0.7][k]), 255], (y * 64 + x) * 4);
    return isPaper(px, 64, 90, [[0, 0], [64, 0], [64, 90], [0, 90]]);
  };
  const inside = (x: number, y: number) => Math.hypot(x - 32, y - 45) < 20;
  it('knows a silhouette on paper from a card', () => {
    expect(paint((x, y) => (inside(x, y) ? [140, 140, 140] : [250, 250, 250]))).toBe(true);
    expect(paint((x, y) => (inside(x, y) ? [220, 90, 60] : [250, 250, 250]))).toBe(false); // colour art
    expect(paint((_, y) => (y > 40 ? [130, 130, 130] : [250, 250, 250]))).toBe(false); // a grey Steel card
  });
  it('names pockets only when the cards are in Pokédex order', () => {
    expect(inOrder([{ at: 0, dex: [1] }, { at: 3, dex: [4] }, { at: 6, dex: [7] }])).toBe(1);
    expect(inOrder([{ at: 0, dex: [1] }, { at: 3, dex: [4] }])).toBe(null);
    expect(inOrder([{ at: 0, dex: [25] }, { at: 1, dex: [4] }, { at: 2, dex: [90] }, { at: 3, dex: [7] }])).toBe(null);
  });
  it('knows a page again after a placeholder became a card', () => {
    const was = { slots: [{ card: 'a' }, { missing: true as const }, { missing: true as const }] };
    expect(samePage(was, { slots: [{ card: 'a' }, { card: 'b' }, { missing: true }] })).toBe(true);
    expect(samePage(was, { slots: [{ card: 'c' }, { card: 'b' }, { missing: true }] })).toBe(false);
  });
});

describe('cards still to find', () => {
  const binder = (...pages: Binder['pages']): Binder => ({ id: 'b', name: 'b', rows: 1, cols: 3, pages });
  it('keeps pockets in order, passing over cards and adding pages', () => {
    const b = binder({ slots: [null, { card: 'x' }, null] });
    expect(plan(b, 0, 0, ['p', 'q', 'r'])).toBe(1);
    expect(b.pages.map((p) => p.slots.map((s) => s?.card ?? s?.want))).toEqual([['p', 'x', 'q'], ['r', undefined, undefined]]);
    plan(b, 0, 0, ['z']); expect(b.pages[0].slots[0]?.want).toBe('p'); expect(b.pages[1].slots[1]?.want).toBe('z'); // nothing is overwritten
    const full = binder({ slots: [{ card: 'x' }, { card: 'y' }, { card: 'z' }] });
    plan(full, 0, 0, ['p']); expect(full.pages[1].slots[0]?.want).toBe('p');
  });
  it('puts a bought card in the pocket kept for it, else the first empty one', () => {
    const b = binder({ slots: [{ card: 'x' }, null, { missing: true, want: 'p' }] }), card = (key: string) => ({ key, dex: [] }) as any;
    expect(spotFor(b, card('p'))).toEqual({ page: 0, at: 2, why: 'kept' });
    expect(spotFor(b, card('q'))).toEqual({ page: 0, at: 1, why: 'free' });
    expect(spotFor(binder(), card('q'))).toEqual({ page: 0, at: 0, why: 'new' });
  });
  it('recognises a planned page when scanned, and keeps the rest of the plan', () => {
    const old = { slots: [{ missing: true as const, want: 'p' }, { missing: true as const, want: 'q' }, null] }, now = { slots: [{ card: 'p' }, null, null] };
    expect(samePage(old, now)).toBe(true);
    expect(rescanned(old, now).slots).toEqual([{ card: 'p' }, { missing: true, want: 'q' }, null]);
    expect(samePage(old, { slots: [{ card: 'z' }, null, null] })).toBe(false);
  });
});

describe('tracking', () => {
  it('keeps a card while the phone drifts and forgets it when it leaves', () => {
    const t = new Tracker();
    t.update([{ score: 1, quad: box(0, 0) }]); const id = t.tracks[0].id;
    t.update([{ score: 1, quad: box(8, 5) }]); expect(t.tracks[0].id).toBe(id);
    for (let i = 0; i < 6; i++) t.update([]);
    expect(t.tracks).toHaveLength(0);
  });
  it('starts over when the page turns under it', () => {
    const t = new Tracker(); t.update([{ score: 1, quad: box(0, 0) }]);
    const c = t.tracks[0]; t.look(c, unit(0)); t.look(c, unit(0)); const id = c.id;
    t.look(c, unit(1)); expect(c.id).not.toBe(id); expect(c.looks).toBe(1);
  });
  it('doubts every other card once one has changed, and checks those first', () => {
    const t = new Tracker(), two = [0, 1, 2].map((i) => ({ score: 1, quad: box(i * 100, 0) }));
    t.update(two); t.tracks.forEach((c, i) => t.look(c, unit(i)));
    t.update(two); t.look(t.tracks[0], unit(9));
    expect(t.tracks.map((c) => c.doubt)).toEqual([false, true, true]);
    expect(t.due(2).map((c) => c.doubt)).toEqual([true, true]);
  });
  it('stops reading once every card is known, until one looks different', () => {
    const t = new Tracker(), two = [0, 1].map((i) => ({ score: 1, quad: box(i * 100, 0) })), a = Float32Array.of(1, 0), b = Float32Array.of(0, 1);
    t.update(two);
    for (const c of t.tracks) { c.view = a; for (let i = 0; i < 2; i++) t.look(c, unit(0)); c.matches = [{ card: 0, sim: 0.9 }]; }
    expect(t.due(9, 100)).toEqual([]);
    t.tracks[1].view = b; expect(t.due(9, 200)).toEqual([t.tracks[1]]);
    t.tracks[1].view = a; expect(t.due(9, 5000)).toHaveLength(1); // now and then, to be safe
  });
  it('reads placeholders last, and only once', () => {
    const t = new Tracker(); t.update([0, 1].map((i) => ({ score: 1, quad: box(i * 100, 0) })));
    const [p, c] = t.tracks; t.paper(p, true); expect(p.blank).toBe(true);
    expect(t.due(2)).toEqual([c]); expect(t.due(2, 0, true)).toEqual([c, p]);
    for (let i = 0; i < 6; i++) t.look(c, unit(0));
    expect(t.due(2, 5000)).toEqual([p]); t.look(p, unit(3)); expect(t.due(2, 5100)).toEqual([]);
    t.paper(p, false); expect(p.blank).toBe(false); expect(t.due(2)).toContain(p); // a card was put in
  });
  it('doubts the old cards when a page with another layout appears', () => {
    const t = new Tracker(); t.update([{ score: 1, quad: box(0, 0) }]); t.look(t.tracks[0], unit(0));
    t.update([0, 1, 2, 3].map((i) => ({ score: 1, quad: box(i * 100, 0) })));
    expect(t.tracks[0].doubt).toBe(true);
  });
  it('drops a lost card once another lies over its place', () => {
    const t = new Tracker(); t.update([{ score: 1, quad: box(0, 0) }]);
    t.update([{ score: 1, quad: box(35, 0) }]); expect(t.tracks).toHaveLength(1);
  });
  it('lets the page break a tie between reprints, but not overrule a clear match', () => {
    const t = new Tracker(); t.update([0, 1, 2, 3].map((i) => ({ score: 1, quad: box(i * 100, 0) })));
    const [a, b, c, d] = t.tracks;
    a.matches = [{ card: 0, sim: 0.9 }]; b.matches = [{ card: 1, sim: 0.9 }];
    c.matches = [{ card: 3, sim: 0.91 }, { card: 2, sim: 0.9 }]; d.matches = [{ card: 3, sim: 0.95 }, { card: 2, sim: 0.7 }];
    const s = settle(t.tracks, [7, 7, 7, 8], new Uint8Array(9));
    expect(s.get(c)![0].card).toBe(2); expect(s.get(d)![0].card).toBe(3);
  });
});

it('names finishes the way collectors do', () => {
  expect(variantLabel('non-holo', 'Standard', 'non_holo')).toBe('Normal');
  expect(variantLabel('reverse-holo', 'Reverse holo', 'reverse_holo')).toBe('Reverse holo');
  expect(variantLabel('first-edition-holo', '1st Edition', 'holo')).toBe('1st Edition holo');
  expect(variantLabel('non-holo-play-pokemon-stamp', 'Standard', 'non_holo')).toBe('Normal, play pokemon stamp');
});
