import { describe, expect, it } from 'vitest';
import { isDue, savedNow, unsaved, type Saved } from './backup';
import type { Binder, Slot } from './store';

const DAY = 86_400_000, card = (n: number): Slot => ({ card: `english/base-set/${n}`, variant: 'x' });
const binder = (slots: (Slot | null)[]): Binder[] => [{ id: 'a', name: 'A', rows: 3, cols: 3, pages: [{ slots }] }];
const some = (n: number, from = 1) => Array.from({ length: n }, (_, i) => card(from + i));

describe('backup reminder', () => {
  it('counts the cards a backup lacks, two of a kind included', () => {
    const saved = savedNow(binder(some(3)), 0);
    expect(unsaved(binder(some(3)), saved)).toEqual({ changed: false, fresh: 0 });
    expect(unsaved(binder([...some(3), card(1), card(9)]), saved)).toEqual({ changed: true, fresh: 2 });
    expect(unsaved(binder([card(3), card(1), card(2)]), saved)).toEqual({ changed: true, fresh: 0 }); // only moved
    expect(unsaved(binder([...some(3), { missing: true, want: 'english/base-set/7' }]), saved).fresh).toBe(0); // a placeholder
    expect(unsaved([], null).changed).toBe(false);
  });
  it('speaks up for a page of cards at once, for less after a few days', () => {
    const saved: Saved = { ...savedNow([], 0), since: 0 };
    expect(isDue({ changed: true, fresh: 9 }, null, 5)).toBe(true);
    expect(isDue({ changed: true, fresh: 8 }, saved, DAY)).toBe(false);
    expect(isDue({ changed: true, fresh: 1 }, saved, 3 * DAY)).toBe(true);
    expect(isDue({ changed: false, fresh: 0 }, saved, 9 * DAY)).toBe(false);
  });
  it('keeps quiet for a day after "Later", unless many more cards come', () => {
    const saved: Saved = { ...savedNow([], 0), since: 0, quiet: { until: DAY, fresh: 9 } };
    expect(isDue({ changed: true, fresh: 18 }, saved, 5)).toBe(false);
    expect(isDue({ changed: true, fresh: 36 }, saved, 5)).toBe(true);
    expect(isDue({ changed: true, fresh: 9 }, saved, DAY)).toBe(true);
  });
});
