// Binders live in this browser only, so Bindr keeps track of what the last
// backup file holds and says when there is something worth saving again.
import { fromText, keepPhotos, readPhoto, toText } from './photos';
import { PAGE } from './site';
import { history, restore } from './history';
import { held, parseState, photosUsed, state, update, type Holds, type State } from './store';

/** What the last backup held. Kept beside the binders, not in the backup itself. */
export interface Saved { /** when, or null if there never was one */ at: number | null; /** the binders and stacks then */ mark: string; /** every card then */ cards: string[];
  /** when the first change after it was noticed */ since?: number; /** "Later" was tapped: quiet until then, or until many more cards */ quiet?: { until: number; fresh: number } }
export interface Unsaved { changed: boolean; /** cards added since */ fresh: number }

const KEY = 'bindr-backup', DAY = 86_400_000;
/** About a page of cards is worth a reminder; less than that, only once it has waited a few days. */
const MANY = 9, WAIT = 3 * DAY, MORE = 27;

const cardsIn = (h: Holds) => held(h).flatMap(({ slot: s, count }) => Array<string>(count).fill(s.card ? `${s.card} ${s.variant ?? ''}` : `? ${s.manual?.name ?? s.photo ?? ''}`));
function markOf({ binders, stacks }: Holds): string {
  // without stacks, the same mark as before there were any
  let a = 5381, b = 52711; const t = JSON.stringify(stacks.length ? [binders, stacks] : binders);
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return `${t.length}.${a >>> 0}.${b >>> 0}`;
}
export const savedNow = (h: Holds, at: number | null): Saved => ({ at, mark: markOf(h), cards: cardsIn(h) });

export function unsaved(h: Holds, saved: Saved | null): Unsaved {
  if (saved ? saved.mark === markOf(h) : !h.binders.length && !h.stacks.length) return { changed: false, fresh: 0 };
  const left = new Map<string, number>();
  for (const c of saved?.cards ?? []) left.set(c, (left.get(c) ?? 0) + 1);
  const fresh = cardsIn(h).filter((c) => { const n = left.get(c) ?? 0; if (n) left.set(c, n - 1); return !n; }).length;
  return { changed: true, fresh };
}
export function isDue(u: Unsaved, saved: Saved | null, now: number): boolean {
  if (!u.changed) return false;
  if (saved?.quiet && now < saved.quiet.until && u.fresh < saved.quiet.fresh + MORE) return false;
  return u.fresh >= MANY || now - (saved?.since ?? now) >= WAIT;
}

export const readSaved = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
const write = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked: it asks again next time */ } };
export const markSaved = (at: number | null = Date.now()) => write(savedNow(state, at));
const none = (): Saved => ({ at: null, mark: '', cards: [] });

export function status(now = Date.now()): Unsaved & { due: boolean; at: number | null } {
  let saved = readSaved();
  const u = unsaved(state, saved);
  if (u.changed && !saved?.since) write(saved = { ...(saved ?? none()), since: now });
  return { ...u, due: isDue(u, saved, now), at: saved?.at ?? null };
}
export const later = (now = Date.now()) => write({ ...(readSaved() ?? none()), quiet: { until: now + DAY, fresh: unsaved(state, readSaved()).fresh } });

const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Hands the person a file with every binder, stack and picture. */
export async function saveBackup(): Promise<'saved' | 'cancelled' | 'failed'> {
  const holds = state, filename = `bindr-${new Date().toLocaleDateString('en-CA')}.json`;
  try {
    const photos: Record<string, string> = {};
    for (const id of photosUsed(holds)) { const b = await readPhoto(id); if (b) photos[id] = await toText(b); }
    const data = JSON.stringify({ ...holds, photos, worth: history });
    if (PAGE) {
      const downloads = await (window as any).claude?.use('downloads');
      if (!downloads) return 'failed';
      await downloads.save({ filename, data });
    } else if (!(await share(new File([data], filename, { type: 'application/json' })))) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    }
  } catch (e) { return (e as Error)?.name === 'AbortError' ? 'cancelled' : 'failed'; }
  write(savedNow(holds, Date.now()));
  return 'saved';
}
/** On an iPhone or iPad the share sheet, which can save to Files: an app on the home screen can't always download. */
async function share(file: File): Promise<boolean> {
  if (!apple() || !navigator.canShare?.({ files: [file] })) return false;
  try { await navigator.share({ files: [file] }); return true; }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; return false; }
}

/** Reads a backup file; `use` puts it in place of what is here. */
export async function openBackup(file: File): Promise<{ state: State; use: () => Promise<void> }> {
  const text = await file.text(), s = parseState(text), raw = JSON.parse(text);
  const photos = new Map(Object.entries((raw.photos ?? {}) as Record<string, string>).map(([id, t]) => [id, fromText(t)]));
  return { state: s, use: async () => { await keepPhotos(photos); update((d) => Object.assign(d, s)); restore(raw.worth); markSaved(); } };
}
