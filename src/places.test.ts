// @ts-ignore: only the tests run in Node
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { loadCatalog } from './catalog';
import { addUp } from './prices';
import { amount } from './ui/note';
import { copies, lookUp, places, whereIn } from './places';
import { foilOf } from './catalog';
import { parseState, pile, rescanned, type Binder, type Holds, type Slot, type Stack } from './store';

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

it('keeps a copy with a note apart, and finds it by the note', () => {
  const x: Stack = { id: 's', name: 'S', items: [] }, noted: Slot = { ...zard, note: { condition: 'Near mint', paid: 40, currency: 'USD', text: 'Signed' } };
  pile(x, [zard, zard, noted]);
  expect(x.items.map((i) => i.count).sort()).toEqual([1, 2]);
  expect(lookUp({ binders: [], stacks: [x] }, 'signed charizard').length).toBe(1);
  pile(x, [noted], -1);
  expect(x.items).toEqual([{ slot: zard, count: 2 }]);
});
it('keeps the note when a page is scanned again', () => {
  const note = { text: 'Gift' };
  expect(rescanned({ slots: [{ ...zard, note }, { ...zard, note }] }, { slots: [zard, { card: 'english/base-set/5' }] }).slots.map((s) => s?.note)).toEqual([note, undefined]);
});
it('reads amounts as people write them', () => {
  expect(['12', '$1,200.50', '12,50', '1,200', '', 'abc'].map(amount)).toEqual([12, 1200.5, 12.5, 1200, undefined, undefined]);
});

it('adds Chinese once for those on the first default, and leaves other choices alone', () => {
  const langs = (more: object) => parseState(JSON.stringify({ version: 1, binders: [], ...more })).languages;
  expect(langs({ languages: ['english', 'japanese'] })).toEqual(['english', 'japanese', 'zh-hans']);
  expect(langs({ languages: ['english', 'japanese'], chinese: true })).toEqual(['english', 'japanese']);
  expect(langs({ languages: ['english'] })).toEqual(['english']);
});

it('adds up daily prices, filling the days without one', () => {
  expect(addUp([{ days: ['2026-01-01', '2026-01-02', '2026-01-03'], prices: [1, null, 3], times: 2 }, { days: ['2026-01-02', '2026-01-03'], prices: [null, 10], times: 1 }, { days: ['2026-01-03'], prices: [null], times: 1 }], 5))
    .toEqual([{ day: '2026-01-01', value: 17 }, { day: '2026-01-02', value: 17 }, { day: '2026-01-03', value: 21 }]);
});

it('keeps a price set by hand, for one card in one finish, and refuses a broken one', () => {
  const own = { 'english/base-set/4 holo': { amount: 1.6, currency: 'AUD', day: '2027-01-01' } };
  expect(parseState(JSON.stringify({ version: 1, binders: [], own })).own).toEqual(own);
  expect(parseState(JSON.stringify({ version: 1, binders: [] })).own).toEqual({});
  expect(() => parseState(JSON.stringify({ version: 1, binders: [], own: { x: { amount: '1' } } }))).toThrow();
});

it('knows which finishes shine, and where', () => {
  expect(['', 'non_holo', 'glossy'].map(foilOf)).toEqual([undefined, undefined, undefined]);
  expect(['holo', 'cosmos_holo', 'cracked_ice_holo'].map(foilOf)).toEqual(['holo', 'holo', 'holo']);
  expect(['reverse_holo', 'poke_ball', 'energy_symbol', 'mirror_holo', 'vertical_line_reverse_holo'].map(foilOf)).toEqual(Array(5).fill('reverse'));
});
