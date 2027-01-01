import { useEffect, useState } from 'preact/hooks';

export interface Manual { name: string; language: string; set: string; number: string; price: number | null; currency: string }
/** With only a photo: a card that was seen but not recognised. */
export interface Slot { card?: string; variant?: string; manual?: Manual; /** a picture from the scan (photos.ts) */ photo?: string; /** holds a placeholder: a card still to find */ missing?: true; /** which card it is kept for, if chosen */ want?: string;
  /** or which Pokémon, any card */ dex?: number; /** put there by the binder's goal */ auto?: true; note?: Remark }
/** What someone noted about a copy. */
export interface Remark { condition?: string; paid?: number; currency?: string; date?: string; text?: string }
/** What a binder is for, in the person's words, and what they changed about how it was read. */
export interface Goal { text: string; each?: 'card' | 'finish' | 'pokemon'; order?: 'dex' | 'date'; /** World Championships decks too */ decks?: boolean; /** exactly this set, whatever the words say */ set?: string; /** Pokémon left out */ skip?: string[] }
export interface Page { slots: (Slot | null)[] }
export interface Binder { id: string; name: string; rows: number; cols: number; pages: Page[]; goal?: Goal; cover?: Cover }
/** How a binder looks on the shelf. A photo is kept (photos.ts) even while something else is shown. */
export interface Cover { color?: string; show?: 'cards' | 'card' | 'photo' | 'plain'; card?: string; photo?: string }
/** A pile of cards without pockets, such as a box of bulk: each card and finish once, with how many. */
export interface Stack { id: string; name: string; items: { slot: Slot; count: number }[] }
/** Everything that holds cards. */
export type Holds = Pick<State, 'binders' | 'stacks'>;
export type Source = 'tcgplayer' | 'cardmarket';
/** A price someone looked up and set, for every copy of a card in one finish. */
export interface OwnPrice { amount: number; currency: string; /** YYYY-MM-DD */ day: string }
export interface State { version: 1; binders: Binder[]; stacks: Stack[]; /** by card and finish: "english/base-set/4 holo" */ own: Record<string, OwnPrice>; /** the binder or stack last added to */ target: string | null; /** binders and stacks opened last, newest first */ recent: string[]; /** which of the two the Binders tab shows */ shelf: 'binders' | 'stacks'; source: Source; currency: string; /** what the scanner looks for */ languages: string[];
  /** has been offered Simplified Chinese, which was not on by itself at first */ chinese?: true;
  /** how the Pokédex shows each Pokémon */ dexLook: 'name' | 'sprite' | 'picture'; dexView: 'list' | 'grid';
  /** or sets, or artists, in place of Pokémon */ dexBy: 'pokemon' | 'sets' | 'artists'; /** what makes a set complete */ setEach: 'card' | 'finish'; /** the site with a button of its own on card details */ check: 'both' | 'pricecharting' | 'ebay' | 'skwiz'; /** on the cards of a binder page */ tags: boolean }

const KEY = 'bindr';
const blank: State = { version: 1, binders: [], stacks: [], own: {}, target: null, recent: [], shelf: 'binders', source: 'tcgplayer', currency: 'USD', languages: ['english', 'japanese', 'zh-hans'], chinese: true, dexLook: 'sprite', dexView: 'list', dexBy: 'pokemon', setEach: 'card', check: 'both', tags: true };

export function parseState(text: string): State {
  const s = JSON.parse(text);
  if (s?.version !== 1 || !Array.isArray(s.binders)) throw new Error('That file is not a Bindr backup.');
  for (const b of s.binders)
    if (typeof b.name !== 'string' || !(b.rows > 0) || !(b.cols > 0) || !Array.isArray(b.pages))
      throw new Error('That backup is damaged.');
  for (const x of s.stacks ?? [])
    if (typeof x.name !== 'string' || !Array.isArray(x.items) || x.items.some((i: any) => !i?.slot || !(i.count > 0))) throw new Error('That backup is damaged.');
  if (s.own && Object.values(s.own as Record<string, any>).some((o) => typeof o?.amount !== 'number' || typeof o.currency !== 'string')) throw new Error('That backup is damaged.');
  delete s.photos; delete s.worth; // a backup's pictures and price history are read separately
  // still on the first default: Chinese joins it, once
  if (!s.chinese && s.languages?.join() === 'english,japanese') s.languages = [...blank.languages];
  return { ...blank, ...s, chinese: true };
}

function read(): State {
  try { const t = localStorage.getItem(KEY); return t ? parseState(t) : blank; } catch { return blank; }
}

export let state = read();
/** Nothing saved here yet: the test page then starts with the sample binders. */
export const isNew = state === blank;
export const adopt = (s: State) => update((d) => Object.assign(d, s));
const listeners = new Set<() => void>();

/** Storage is full or blocked: the last change is only on the screen. */
export let unsaved = false;
export function update(change: (draft: State) => void): void {
  const draft = structuredClone(state);
  change(draft);
  state = draft;
  try { localStorage.setItem(KEY, JSON.stringify(state)); unsaved = false; } catch { unsaved = true; /* kept until the page closes */ }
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
  const all = [...s.binders.flatMap((b) => b.pages.flatMap((p) => p.slots)), ...s.stacks.flatMap((x) => x.items.map((i) => i.slot))];
  const held = all.flatMap((x) => { const k = x?.card ?? x?.want; return k ? [k.split('/')[0]] : []; });
  return [...new Set([...s.languages, ...held])];
}

/** Every card there is, in binders and stacks. */
export const held = (s: Holds): { slot: Slot; count: number }[] => [
  ...s.binders.flatMap((b) => b.pages.flatMap((p) => p.slots)).flatMap((slot) => (slot && !slot.missing ? [{ slot, count: 1 }] : [])),
  ...s.stacks.flatMap((x) => x.items)];

export function addStack(name: string): string {
  const id = crypto.randomUUID();
  update((s) => { s.stacks.push({ id, name: name.trim() || `Stack ${s.stacks.length + 1}`, items: [] }); s.target = id; });
  return id;
}
/** Copies that can be counted together. One with a note of its own is kept apart. */
export const same = (a: Slot, b: Slot) => JSON.stringify(a.note) === JSON.stringify(b.note) && (a.card ? a.card === b.card && a.variant === b.variant : !b.card && JSON.stringify(a.manual) === JSON.stringify(b.manual));
/** Adds cards to a stack (or takes them out, with by = -1). New ones go on top. Cards that were not recognised can't be counted. */
export function pile(x: Stack, slots: Slot[], by = 1): void {
  for (const { card, variant, manual, note } of slots) {
    if (!card && !manual) continue;
    const slot: Slot = { ...(card ? { card, variant } : { manual }), ...(note && { note }) }, i = x.items.findIndex((y) => same(y.slot, slot));
    if (i >= 0) { if ((x.items[i].count += by) <= 0) x.items.splice(i, 1); } else if (by > 0) x.items.unshift({ slot, count: by });
  }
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

export const photosUsed = (s: State) => new Set(s.binders.flatMap((b) => [...(b.cover?.photo ? [b.cover.photo] : []), ...b.pages.flatMap((p) => p.slots.flatMap((x) => (x?.photo ? [x.photo] : [])))]));

/** A new scan of a page, without forgetting which cards its pockets are kept for. */
export const rescanned = (old: Page, now: Page): Page =>
  ({ slots: now.slots.map((s, i) => { const o = old.slots[i]; 
    if ((o?.want || o?.dex) && (!s || s.missing)) return o;
    if (s?.card && s.card === o?.card && o.note) s = { ...s, note: o.note };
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
export function samePage(a: Page | undefined, b: Page, /** the Pokémon on a card, to know a pocket kept for any card of one */ dex: (card: string) => number[] = () => []): boolean {
  if (!a) return false;
  // a pocket kept for a card counts too, once it has been chosen which card
  const was = (i: number) => a.slots[i]?.card ?? a.slots[i]?.want;
  const filled = b.slots.filter((s, i) => s?.card && (was(i) || a.slots[i]?.dex || !a.slots[i]?.missing)).length;
  const same = b.slots.filter((s, i) => { const o = a.slots[i]; return s?.card && (was(i) ? was(i) === s.card : !!o?.dex && dex(s.card).includes(o.dex)); }).length;
  return filled > 0 && same / filled >= 0.7;
}
