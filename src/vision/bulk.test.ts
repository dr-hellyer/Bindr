import { expect, it } from 'vitest';
import { Bulk } from './bulk';
import type { Seen } from './worker';

const c = (id: number, card: number, looks = 2, sim = 0.9, more: number[] = []): Seen => ({ id, looks, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], matches: [card, ...more].map((x, i) => ({ card: x, sim: sim - i * 0.01 })) });
const ids = (x: Seen[]) => x.map((s) => s.id);

it('counts each card once, when it is sure of it', () => {
  const b = new Bulk();
  expect(ids(b.next([c(1, 7, 1)], 0))).toEqual([]);
  expect(ids(b.next([c(1, 7)], 300))).toEqual([1]);
  expect(ids(b.next([c(1, 7, 3)], 600))).toEqual([]);
  expect(ids(b.next([c(2, 8)], 900))).toEqual([2]);
});
it('does not count a card again when it was lost for a moment, or read as its reprint', () => {
  const b = new Bulk();
  b.next([c(1, 7, 2, 0.9, [9])], 0); b.next([], 300);
  expect(ids(b.next([c(2, 7)], 600))).toEqual([]);
  b.next([], 900);
  expect(ids(b.next([c(3, 9, 2, 0.9, [7])], 1200))).toEqual([]);
});
it('counts another copy once the first was put away, or beside it', () => {
  const b = new Bulk();
  b.next([c(1, 7)], 0);
  for (const t of [300, 600, 900, 1200]) b.next([], t);
  expect(ids(b.next([c(2, 7)], 1500))).toEqual([2]);
  expect(ids(b.next([c(2, 7), c(3, 7)], 1800))).toEqual([3]);
});
it('leaves placeholders and doubtful cards alone', () => {
  const b = new Bulk();
  expect(b.next([{ ...c(1, 7), blank: true }, c(2, 8, 6, 0.55)], 0)).toEqual([]);
  expect(ids(b.next([c(2, 8, 4, 0.7)], 300))).toEqual([2]);
});
