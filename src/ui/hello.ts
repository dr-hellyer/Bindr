// The welcome screen in index.html: it covers the app while the card list
// loads and, for someone who has scanned before, while the scanner starts.
import { scanner } from '../scanner';

/** Long enough to read, and to be more than a flash. */
const LEAST = 1500;
/** The scanner carries on behind the app after this. */
const MOST = 4000;

/** Starts the scanner early if its files are on the phone already. A first download, tens of megabytes, waits for a first scan. */
async function warmUp(): Promise<void> {
  try { if (!(await caches.has('bindr-models')) || (await (await caches.open('bindr-models')).keys()).length < 4) return; } catch { return; }
  scanner.start();
  while (scanner.status.state === 'loading') await new Promise((r) => setTimeout(r, 100));
}

let gone: Promise<void> | undefined;
/** Call once the card list is in, or failed to load. Settles when the app can be seen. */
export function leaveHello(ok = true): Promise<void> {
  return (gone ??= (async () => {
    const el = document.getElementById('hello');
    if (!el) return;
    if (ok) {
      const left = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms - performance.now())));
      const tapped = new Promise<void>((r) => el.addEventListener('click', () => r(), { once: true }));
      await Promise.race([tapped, left(MOST), Promise.all([left(LEAST), warmUp()])]);
    }
    el.classList.add('bye');
    setTimeout(() => el.remove(), 350);
  })());
}
