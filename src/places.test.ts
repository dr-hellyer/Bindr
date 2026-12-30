// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { loadCatalog } from './catalog';
import { copies, lookUp, places, whereIn } from './places';
import { pile, type Binder, type Holds, type Slot, type Stack } from './store';

beforeAll(async () => {
  globalThis.fetch = (async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(`public/${String(u).replace(/^\//, '')}`, 'utf8')) })) as any;
  await loadCatalog(['english']);
});
const empty = (n: number): (Slot | null)[] => Array(n).fill(null);
const at = (n: number, i: number, s: Slot) => { const p = empty(n); p[i] = s; return { slots: p }; };
const zard: Slot = { card: 'english/base-set/4', variant: 'unlimited-holo' };
const binders: Binder[] = [
  { id: 'a', name: 'A', rows: 3, cols: 3, pages: [{ slots: empty(9) }, at(9, 3, zard)] },
  { id: 'b', name: 'B', rows: 5, cols: 5, pages: [at(25, 24, { ...zard, variant: 'first-edition-holo' }), at(25, 0, { missing: true, want: 'english/base-set/4' }), at(25, 1, { manual: { name: 'Glurak', language: 'German', set: 'Basis', number: '4', price: null, currency: 'EUR' } })] },
];
const shelf: Holds = { binders, stacks: [] };
const said = (l: ReturnType<typeof places>) => l.map((p) => `${(p.binder ?? p.stack).name} ${whereIn(p)}`);

it('finds every copy, not placeholders', () => {
  expect(said(places(shelf, (s) => s.card === zard.card))).toEqual(['A page 2, row 2, column 1', 'B page 1, row 5, column 5']);
});
it('looks cards up by name, number, set, finish or what was typed in', () => {
  expect(lookUp(shelf, 'charizard').length).toBe(2);
  expect(lookUp(shelf, ' Base CHAR 4/102 ').length).toBe(2);
  expect(said(lookUp(shelf, 'charizard 1st'))).toEqual(['B page 1, row 5, column 5']);
  expect(said(lookUp(shelf, 'glurak'))).toEqual(['B page 3, row 1, column 2']);
  expect(lookUp(shelf, 'pikachu')).toEqual([]);
  expect(lookUp(shelf, '  ')).toEqual([]);
});
it('counts cards in stacks', () => {
  const bulk: Stack = { id: 's', name: 'Bulk', items: [] }, rat: Slot = { card: 'english/base-set/61', variant: 'x', photo: 'p' };
  pile(bulk, [rat, zard, rat, { photo: 'unknown' }]);
  expect(bulk.items).toEqual([{ slot: zard, count: 1 }, { slot: { card: rat.card, variant: 'x' }, count: 2 }]);
  const all = { binders, stacks: [bulk] }, found = places(all, (s) => s.card === zard.card);
  expect(said(found)).toEqual(['A page 2, row 2, column 1', 'B page 1, row 5, column 5', 'Bulk stack']); expect(copies(found)).toBe(3);
  pile(bulk, [rat], -1); expect(bulk.items[1].count).toBe(1); pile(bulk, [rat, zard], -1); expect(bulk.items).toEqual([]);
});
