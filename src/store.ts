import { useEffect, useState } from 'preact/hooks';

export interface Manual { name: string; language: string; set: string; number: string; price: number | null; currency: string }
/** With only a photo: a card that was seen but not recognised. */
export interface Slot { card?: string; variant?: string; manual?: Manual; /** a picture from the scan (photos.ts) */ photo?: string; /** holds a placeholder: a card still to find */ missing?: true; /** which card it is kept for, if chosen */ want?: string;
  /** or which Pokémon, any card */ dex?: number; /** put there by the binder's goal */ auto?: true }
/** What a binder is for, in the person's words, and what they changed about how it was read. */
export interface Goal { text: string; each?: 'card' | 'finish' | 'pokemon'; order?: 'dex' | 'date'; /** World Championships decks too */ decks?: boolean; /** exactly this set, whatever the words say */ set?: string; /** Pokémon left out */ skip?: string[] }
export interface Page { slots: (Slot | null)[] }
export interface Binder { id: string; name: string; rows: number; cols: number; pages: Page[]; goal?: Goal }
export type Source = 'tcgplayer' | 'cardmarket';
export interface State { version: 1; binders: Binder[]; target: string | null; source: Source; currency: string; /** what the scanner looks for */ languages: string[];
  /** how the Pokédex shows each Pokémon */ dexLook: 'name' | 'sprite' | 'picture'; dexView: 'list' | 'grid';
  /** or sets in place of Pokémon */ dexBy: 'pokemon' | 'sets'; /** what makes a set complete */ setEach: 'card' | 'finish' }

const KEY = 'bindr';
const blank: State = { version: 1, binders: [], target: null, source: 'tcgplayer', currency: 'USD', languages: ['english', 'japanese'], dexLook: 'sprite', dexView: 'list', dexBy: 'pokemon', setEach: 'card' };

export function parseState(text: string): State {
  const s = JSON.parse(text);
  if (s?.version !== 1 || !Array.isArray(s.binders)) throw new Error('That file is not a Bindr backup.');
  for (const b of s.binders)
    if (typeof b.name !== 'string' || !(b.rows > 0) || !(b.cols > 0) || !Array.isArray(b.pages))
      throw new Error('That backup is damaged.');
  delete s.photos; // a backup's pictures are read separately
  return { ...blank, ...s };
}

function read(): State {
  try { const t = localStorage.getItem(KEY); return t ? parseState(t) : blank; } catch { return blank; }
}

export let state = read();
/** Nothing saved here yet: the test page then starts with the sample binders. */
export const isNew = state === blank;
export const adopt = (s: State) => update((d) => Object.assign(d, s));
const listeners = new Set<() => void>();

export function update(change: (draft: State) => void): void {
  const draft = structuredClone(state);
  change(draft);
  state = draft;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage blocked: kept until the page closes */ }
  // without this the browser may clear a collection when the phone is short on space
  navigator.storage?.persist?.()?.catch(() => {});
  listeners.forEach((f) => f());
}

export function useStore(): State {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return state;
}

/** Languages to load cards for: those being scanned, and any already in a binder. */
export function languagesInUse(s: State): string[] {
  const held = s.binders.flatMap((b) => b.pages.flatMap((p) => p.slots)).flatMap((x) => { const k = x?.card ?? x?.want; return k ? [k.split('/')[0]] : []; });
  return [...new Set([...s.languages, ...held])];
}

export const emptyPage = (b: { rows: number; cols: number }): Page => ({ slots: Array(b.rows * b.cols).fill(null) });

export function addBinder(name: string, rows: number, cols: number): string {
  const id = crypto.randomUUID();
  update((s) => { s.binders.push({ id, name: name.trim() || `Binder ${s.binders.length + 1}`, rows, cols, pages: [] }); s.target = id; });
  return id;
}

/** Puts a seen page (rows x cols) into a binder's page shape. */
export function fitPage(b: Binder, rows: number, cols: number, cells: (Slot | null)[]): { page: Page; dropped: number } {
  const page = emptyPage(b);
  let dropped = 0;
  cells.forEach((slot, i) => {
    if (!slot) return;
    const r = Math.floor(i / cols), c = i % cols;
    if (r < b.rows && c < b.cols) page.slots[r * b.cols + c] = slot; else dropped++;
  });
  return { page, dropped };
}

/** Changes how many pockets a binder's pages have. Says how many cards would be lost. */
export function resized(b: Binder, rows: number, cols: number): { binder: Binder; lost: number } {
  let lost = 0;
  const next = { ...b, rows, cols };
  const pages = b.pages.map((p) => { const f = fitPage(next, b.rows, b.cols, p.slots); lost += f.dropped; return f.page; });
  return { binder: { ...next, pages }, lost };
}

export const photosUsed = (s: State) => new Set(s.binders.flatMap((b) => b.pages.flatMap((p) => p.slots.flatMap((x) => (x?.photo ? [x.photo] : [])))));

/** A new scan of a page, without forgetting which cards its pockets are kept for. */
export const rescanned = (old: Page, now: Page): Page =>
  ({ slots: now.slots.map((s, i) => { const o = old.slots[i]; 
    if ((o?.want || o?.dex) && (!s || s.missing)) return o;
    // the plan says which finish this copy was to be
    return s?.card && o?.missing && o.want === s.card && o.variant ? { ...s, variant: o.variant } : s; }) });

/** Keeps pockets for cards still to find: from this one on, in order, passing over any in use. Returns the last page used. */
export function plan(b: Binder, page: number, at: number, wants: (string | Slot)[]): number {
  for (const want of wants) {
    while (page < b.pages.length && b.pages[page].slots[at] !== null) if (++at >= b.rows * b.cols) { at = 0; page++; }
    if (page >= b.pages.length) { page = b.pages.length; at = 0; b.pages.push(emptyPage(b)); }
    b.pages[page].slots[at] = typeof want === 'string' ? { missing: true, want } : want;
  }
  return Math.min(page, b.pages.length - 1);
}

/** The same page scanned twice in a row, or again after a fix or after a placeholder was replaced. */
export function samePage(a: Page | undefined, b: Page): boolean {
  if (!a) return false;
  // a pocket kept for a card counts too, once it has been chosen which card
  const was = (i: number) => a.slots[i]?.card ?? a.slots[i]?.want;
  const filled = b.slots.filter((s, i) => s?.card && (was(i) || !a.slots[i]?.missing)).length;
  const same = b.slots.filter((s, i) => s?.card && was(i) === s.card).length;
  return filled > 0 && same / filled >= 0.7;
}
