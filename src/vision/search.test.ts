// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Index, SCALE } from './match';
import { DIM } from './tracker';

it('finds the same cards as comparing them one number at a time', () => {
  const read = (f: string) => { const b = readFileSync(`public/models/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const packs = ['english', 'japanese'].map((l, i) => ({ vectors: new Int8Array(read(`vectors-${l}.bin`) as ArrayBuffer), cards: new Uint16Array(read(`cards-${l}.bin`) as ArrayBuffer), from: i * 100000 }));
  const index = new Index(packs);
  for (const [pack, row] of [[0, 5], [0, 20000], [1, 77], [1, 30000]]) {
    // a stored card with some noise, as a camera would add
    const q = Float32Array.from({ length: DIM }, (_, i) => packs[pack].vectors[row * DIM + i] / SCALE + 0.02 * Math.sin(i * 7.3 + row));
    const size = Math.sqrt(q.reduce((s, v) => s + v * v, 0)), best = new Map<number, number>();
    for (const p of packs) p.cards.forEach((c, r) => {
      let s = 0;
      for (let i = 0; i < DIM; i++) s += q[i] * p.vectors[r * DIM + i];
      best.set(c + p.from, Math.max(best.get(c + p.from) ?? -1, s / size / SCALE));
    });
    const want = [...best].sort((a, b) => b[1] - a[1]).slice(0, 8), got = index.search(q);
    // reprints share a picture, so the card itself may tie for first
    expect(best.get(packs[pack].cards[row] + packs[pack].from)).toBeGreaterThan(want[0][1] - 0.001);
    got.forEach((g, i) => expect(g.sim).toBeCloseTo(want[i][1], 3));
    // closely tied places may swap
    expect(got.filter((g) => best.get(g.card)! >= want[7][1] - 0.001)).toHaveLength(8);
  }
}, 30_000);
