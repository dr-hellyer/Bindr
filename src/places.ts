// Where each card is: which binder, page and pocket.
import { byKey, plain, sets } from './catalog';
import type { Binder, Slot } from './store';

export interface Place { binder: Binder; page: number; at: number; slot: Slot }

/** Every pocket with a card in it that fits, in the order of the shelf. */
export function places(binders: Binder[], fits: (s: Slot) => boolean): Place[] {
  return binders.flatMap((binder) => binder.pages.flatMap((p, page) => p.slots.flatMap((slot, at) => (slot && !slot.missing && fits(slot) ? [{ binder, page, at, slot }] : []))));
}

/** Cards held whose name, number, set or finish has every word typed. */
export function lookUp(binders: Binder[], text: string): Place[] {
  const words = plain(text).split(/\s+/).filter(Boolean), known = new Map<string, boolean>();
  if (!words.length) return [];
  return places(binders, (s) => {
    const id = s.card ? `${s.card} ${s.variant ?? ''}` : JSON.stringify(s.manual ?? null);
    let yes = known.get(id);
    if (yes === undefined) {
      const c = byKey.get(s.card ?? ''), m = s.manual;
      const hay = plain(c ? `${c.name} ${c.printed ?? ''} ${c.number} ${sets[c.set].name} ${c.variants.find((v) => v.id === s.variant)?.label ?? ''}` : m ? `${m.name} ${m.number} ${m.set} ${m.language}` : '');
      known.set(id, yes = words.every((w) => hay.includes(w)));
    }
    return yes;
  });
}

/** Rows and columns count from 1, from the top left, as a person would. */
export const spotIn = (b: { cols: number }, at: number) => `row ${Math.floor(at / b.cols) + 1}, column ${(at % b.cols) + 1}`;
