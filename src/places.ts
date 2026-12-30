// Where each card is: which binder, page and pocket.
import { byKey, plain, sets } from './catalog';
import type { Binder, Holds, Slot, Stack } from './store';

/** A pocket, or a place in a stack. */
export type Place = { slot: Slot; at: number; page: number; count: number } & ({ binder: Binder; stack?: undefined } | { stack: Stack; binder?: undefined });

/** Everywhere there is a card that fits: pockets in the order of the shelf, then stacks. */
export function places({ binders, stacks }: Holds, fits: (s: Slot) => boolean): Place[] {
  return [
    ...binders.flatMap((binder) => binder.pages.flatMap((p, page) => p.slots.flatMap((slot, at) => (slot && !slot.missing && fits(slot) ? [{ binder, page, at, slot, count: 1 }] : [])))),
    ...stacks.flatMap((stack) => stack.items.flatMap(({ slot, count }, at) => (fits(slot) ? [{ stack, page: 0, at, slot, count }] : []))),
  ];
}
export const copies = (list: Place[]) => list.reduce((n, p) => n + p.count, 0);

/** Cards held whose name, number, set or finish has every word typed. */
export function lookUp(holds: Holds, text: string): Place[] {
  const words = plain(text).split(/\s+/).filter(Boolean), known = new Map<string, boolean>();
  if (!words.length) return [];
  return places(holds, (s) => {
    const id = s.card ? `${s.card} ${s.variant ?? ''} ${s.note?.condition ?? ''} ${s.note?.text ?? ''}` : JSON.stringify([s.manual, s.note]);
    let yes = known.get(id);
    if (yes === undefined) {
      const c = byKey.get(s.card ?? ''), m = s.manual;
      const hay = plain(`${s.note?.condition ?? ''} ${s.note?.text ?? ''} `) + plain(c ? `${c.name} ${c.printed ?? ''} ${c.number} ${sets[c.set].name} ${c.variants.find((v) => v.id === s.variant)?.label ?? ''}` : m ? `${m.name} ${m.number} ${m.set} ${m.language}` : '');
      known.set(id, yes = words.every((w) => hay.includes(w)));
    }
    return yes;
  });
}

/** Rows and columns count from 1, from the top left, as a person would. */
export const spotIn = (b: { cols: number }, at: number) => `row ${Math.floor(at / b.cols) + 1}, column ${(at % b.cols) + 1}`;
/** In words, after the name of the binder or stack. */
export const whereIn = (p: Place) => (p.binder ? `page ${p.page + 1}, ${spotIn(p.binder, p.at)}` : p.count > 1 ? `stack, ${p.count} copies` : 'stack');
