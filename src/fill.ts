// A scanned page whose cards have placeholders waiting, wherever those are.
import { byKey, type Card } from './catalog';
import { spotFor } from './order';
import { emptyPage, fitPage, samePage, type Binder, type Page, type Slot } from './store';

export interface Seat { /** which of the scanned cards */ i: number; binder: string; page: number; at: number }
export interface Scanned { slot: Slot | null; card: Card | null }

/** A placeholder for each scanned card that has one, no two the same. The first binder is asked first. */
export function seats(binders: Binder[], seen: Scanned[]): Seat[] {
  const out: Seat[] = [], placed = new Set<number>();
  for (const real of binders) {
    if (!real.pages.some((p) => p.slots.some((s) => s?.missing))) continue;
    const b = structuredClone(real);
    seen.forEach(({ slot, card }, i) => {
      if (placed.has(i) || !card || !slot?.card) return;
      const spot = spotFor(b, card, slot.variant);
      if (spot.why !== 'kept') return;
      b.pages[spot.page].slots[spot.at] = { card: slot.card };
      placed.add(i); out.push({ i, binder: b.id, page: spot.page, at: spot.at });
    });
  }
  return out;
}

/** Puts cards after everything else in a binder, so that nothing before them changes. */
export function append(b: Binder, slots: Slot[]): { page: number; at: number }[] {
  const size = b.rows * b.cols;
  let n = b.pages.flatMap((p) => p.slots).findLastIndex((s) => s !== null) + 1;
  return slots.map((slot) => {
    const page = Math.floor(n / size), at = n++ % size;
    if (page >= b.pages.length) b.pages.push(emptyPage(b));
    b.pages[page].slots[at] = slot;
    return { page, at };
  });
}

const dexOfKey = (key: string) => byKey.get(key)?.dex ?? [];
export interface Shape { rows: number; cols: number; cells: number[] }
/** The scanned cards as pages of this binder: two when it shows an open spread. */
export function asPages(b: Binder, shape: Shape, slots: (Slot | null)[]): Page[] {
  const spread = shape.cols === b.cols * 2, cols = spread ? b.cols : shape.cols;
  return (spread ? [0, 1] : [0]).map((side) => {
    const cells: (Slot | null)[] = Array(shape.rows * cols).fill(null);
    slots.forEach((slot, i) => {
      const r = Math.floor(shape.cells[i] / shape.cols), c = (shape.cells[i] % shape.cols) - side * cols;
      if (c >= 0 && c < cols) cells[r * cols + c] = slot;
    });
    return fitPage(b, shape.rows, cols, cells).page;
  });
}
/** Which page of the binder this is a scan of, or -1. */
export const pageOf = (b: Binder, page: Page) => b.pages.findLastIndex((p) => samePage(p, page, dexOfKey));
