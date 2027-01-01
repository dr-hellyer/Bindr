// What the phone Bindr is on allows: keeping the cards safe, and a place on the home screen.
import { PAGE } from './site';
import { state } from './store';

const listeners = new Set<() => void>();
export const onPhone = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const tell = () => listeners.forEach((f) => f());

/** Whether the browser promised not to clear the cards when space runs short. null: it doesn't say. */
export let safe: boolean | null = null;
export async function protect(): Promise<void> {
  try {
    const s = navigator.storage;
    if (!s?.persisted) return;
    safe = (await s.persisted()) || (state.binders.length + state.stacks.length > 0 && (await s.persist()));
  } catch { safe = null; }
  tell();
}

interface InstallEvent extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: string }> }
let offer: InstallEvent | null = null;
/** iPads call themselves Macs, but no Mac has a touch screen. */
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** button: the browser can do it from here. apple: by hand, and the app starts empty. menu: by hand. */
export const howToInstall = (): 'button' | 'apple' | 'menu' | null => (PAGE || installed() ? null : offer ? 'button' : apple ? 'apple' : 'menu');
export async function install(): Promise<void> {
  const o = offer;
  if (!o) return;
  offer = null; // it works once
  await o.prompt().catch(() => {});
  tell();
}

const LATER = 'bindr-install';
export const putOff = () => { try { return !!localStorage.getItem(LATER); } catch { return true; } };
export const notNow = () => { try { localStorage.setItem(LATER, '1'); } catch { /* asks again next time */ } tell(); };

/** The last few things that went wrong, for a report. */
export const errors: string[] = [];
const note = (e: unknown) => { const t = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200); if (errors[errors.length - 1] !== t) errors.push(t); if (errors.length > 3) errors.shift(); };

export function watchPhone(): void {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallEvent; tell(); });
  addEventListener('appinstalled', () => { offer = null; protect(); });
  addEventListener('error', (e) => note(e.error ?? e.message));
  addEventListener('unhandledrejection', (e) => note(e.reason));
  protect();
}
