import { describe, expect, it } from 'vitest';
import { over, record, type History } from './history';

const none: History = { days: [], last: {} };
const c = (n: number, t: number | null, m: number | null = 1) => ({ n, p: [t, m] as [number | null, number | null] });

describe('value over time', () => {
  it('tells price changes from cards added and removed', () => {
    let h = record(none, { a: c(2, 10), b: c(1, 5) }, '2027-01-01');
    h = record(h, { a: c(2, 12), b: c(1, 5), d: c(1, 7) }, '2027-01-02'); // a up 2 each, d new
    expect(over(h.days, 0, null)).toMatchObject({ change: 11, added: 7, prices: 4 });
    h = record(h, { a: c(1, 12), d: c(1, 6) }, '2027-01-03'); // one a and b gone, d down 1
    expect(over(h.days, 0, null)).toMatchObject({ change: -7, added: -10, prices: 3 });
    expect(h.days[2].cards).toBe(2);
  });
  it('keeps one entry a day, however often it is written', () => {
    let h = record(none, { a: c(1, 10) }, '2027-01-01');
    h = record(h, { a: c(1, 11) }, '2027-01-02');
    h = record(h, { a: c(1, 11), b: c(1, 4) }, '2027-01-02');
    h = record(h, { a: c(1, 11), b: c(1, 4) }, '2027-01-02');
    expect(h.days.length).toBe(2);
    expect(over(h.days, 0, null)).toMatchObject({ change: 5, added: 4, prices: 1 });
    expect(record(h, { a: c(1, 11) }, '2026-12-31').days.length).toBe(2); // a clock put back
  });
  it('does not take a missing price for a loss', () => {
    let h = record(none, { a: c(1, 10) }, '2027-01-01');
    h = record(h, { a: c(1, null) }, '2027-01-02');
    expect(h.days[1].value[0]).toBe(10);
    h = record(h, { a: c(1, 9) }, '2027-01-03');
    expect(over(h.days, 0, null).prices).toBe(-1);
  });
  it('measures a period from the last day before it began', () => {
    let h = none;
    for (const [d, v] of [['2027-01-01', 10], ['2027-01-20', 20], ['2027-02-25', 30], ['2027-03-01', 45]] as const) h = record(h, { a: c(1, v) }, d);
    expect(over(h.days, 0, 30)).toMatchObject({ change: 25, short: false });
    expect(over(h.days, 0, 365)).toMatchObject({ change: 35, short: true });
  });
});
