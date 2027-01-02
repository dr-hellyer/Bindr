import { expect, it } from 'vitest';
import { settle } from './match';
import type { Track } from './tracker';

// card 0 is the ordinary one in set 0, 1 its stamped reprint in set 1; 2 and 3, 4 and 5 likewise, from other sets
const setOf = [0, 1, 2, 1, 3, 1], languageOf = [0, 0, 0, 0], lead = [0, 2, 0, 2, 0, 2];
const t = (...m: [number, number][]) => ({ matches: m.map(([card, sim]) => ({ card, sim })) }) as Track;
const top = (tracks: Track[]) => [...settle(tracks, setOf, languageOf, lead).values()].map((m) => m[0].card);

it('takes a card for the ordinary one unless its stamped reprint is clearly closer', () => {
  expect(top([t([1, 0.95], [0, 0.94])])).toEqual([0]);
  expect(top([t([1, 0.95], [0, 0.92])])).toEqual([1]);
  expect(top([t([1, 0.95])])).toEqual([1]);
});
it('does not let doubtful reprints on a page vouch for each other', () => {
  expect(top([t([1, 0.95], [0, 0.94]), t([3, 0.95], [2, 0.94]), t([5, 0.95], [4, 0.94])])).toEqual([0, 2, 4]);
});
it('believes a page of clear ones, and then a close call too', () => {
  expect(top([t([1, 0.95], [0, 0.9]), t([3, 0.95], [2, 0.9]), t([5, 0.95], [4, 0.94])])).toEqual([1, 3, 5]);
});
it('believes a whole page that leans towards stamped ones, close as each is', () => {
  expect(top([t([1, 0.95], [0, 0.94]), t([3, 0.95], [2, 0.94]), t([5, 0.95], [4, 0.94]), t([1, 0.95], [0, 0.94])])).toEqual([1, 3, 5, 1]);
  expect(top([t([1, 0.95], [0, 0.94]), t([2, 0.95], [3, 0.94]), t([4, 0.95], [5, 0.94]), t([0, 0.95], [1, 0.94])])).toEqual([0, 2, 4, 0]);
});
