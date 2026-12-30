// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { byKey, loadCatalog } from './catalog';
import { append, asPages, pageOf, seats } from './fill';
import type { Binder, Slot } from './store';

beforeAll(async () => {
  globalThis.fetch = (async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(`public/${String(u).replace(/^\//, '')}`, 'utf8')) })) as any;
  await loadCatalog(['english']);
});
const key = (n: number) => `english/base-set/${n}`, seen = (n: number) => ({ slot: { card: key(n), variant: byKey.get(key(n))!.variants[0].id }, card: byKey.get(key(n))! });
const want = (n: number): Slot => ({ missing: true, want: key(n) }), any = (dex: number): Slot => ({ missing: true, dex });
const binder = (id: string, ...slots: (Slot | null)[]): Binder => ({ id, name: id, rows: 1, cols: 3, pages: Array.from({ length: Math.ceil(slots.length / 3) }, (_, i) => ({ slots: [0, 1, 2].map((n) => slots[i * 3 + n] ?? null) })) });

it('seats jumbled cards across pages and binders, one to a placeholder', () => {
  const a = binder('a', want(4), want(2), want(15), want(58)), b = binder('b', any(6), any(150)), copy = JSON.stringify([a, b]);
  // Charizard twice: the second takes the one for any Charizard; Alakazam has none
  expect(seats([a, b], [seen(58), seen(4), seen(4), seen(1), seen(10), { slot: null, card: null }])).toEqual([
    { i: 0, binder: 'a', page: 1, at: 0 }, { i: 1, binder: 'a', page: 0, at: 0 }, { i: 2, binder: 'b', page: 0, at: 0 }, { i: 4, binder: 'b', page: 0, at: 1 }]);
  expect(JSON.stringify([a, b])).toBe(copy);
});
it('adds the rest after everything else', () => {
  const b = binder('b', want(4), null, want(2), want(15), null);
  expect(append(b, [seen(1), seen(10), seen(58)].map((s) => s.slot))).toEqual([{ page: 1, at: 1 }, { page: 1, at: 2 }, { page: 2, at: 0 }]);
  expect(b.pages[0].slots[1]).toBe(null);
});
it('knows a page kept for any card of each Pokémon, and both sides of a spread', () => {
  const b = binder('b', any(6), any(9), any(3), any(150), any(65), any(25));
  const slots = [4, 2, 15, 10, 1, 58].map((n) => seen(n).slot), [left, right] = asPages(b, { rows: 1, cols: 6, cells: [0, 1, 2, 3, 4, 5] }, slots);
  expect([pageOf(b, left), pageOf(b, right)]).toEqual([0, 1]);
  expect(pageOf(b, { slots: [slots[3], slots[0], slots[1]] })).toBe(-1);
});
