import { useEffect, useState } from 'preact/hooks';
import { loadCatalog, pictures } from '../catalog';
import { track } from '../history';
import { onPrices } from '../prices';
import { scanner } from '../scanner';
import { dropUnused } from '../photos';
import { markSaved } from '../backup';
import { file, PAGE } from '../site';
import { adopt, isNew, languagesInUse, parseState, photosUsed, state, useStore } from '../store';
import { Binders } from './binders';
import { Pokedex } from './pokedex';
import { Scan } from './scan';
import { Settings } from './settings';
import { Tour, toured } from './tour';

type Tab = 'scan' | 'binders' | 'pokedex' | 'settings';
const TABS: [Tab, string, string][] = [
  ['scan', 'Scan', 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 8h6v8H9z'],
  ['binders', 'Binders', 'M7 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7zM7 3H5v18h2M3 7h4M3 12h4M3 17h4M11 8h5v7h-5z'],
  ['pokedex', 'Pokédex', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h6M15 12h6M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  ['settings', 'Settings', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
];

/** The test page's pictures, and on a first visit its sample binders. */
let extras: Promise<void> | undefined;
const loadExtras = () => (extras ??= !PAGE ? Promise.resolve() : (async () => {
  const { cols, rows, ids } = await (await fetch(file('pics/list.json'))).json();
  const sheet = new URL(file('pics/sheet.webp'), location.href).href;
  (ids as string[]).forEach((id, i) => pictures.set(id,
    `background:url("${sheet}") ${(i % cols) / (cols - 1) * 100}% ${Math.floor(i / cols) / (rows - 1) * 100}% / ${cols * 100}% ${rows * 100}%`));
  if (isNew) { adopt(parseState(await (await fetch(file('samples/binders.json'))).text())); markSaved(null); /* samples need no backup */ }
})().catch(() => {}));

export function App() {
  const languages = languagesInUse(useStore()).join();
  const [, bump] = useState(0);
  const [ready, setReady] = useState<true | false | string>(false);
  const [tab, setTab] = useState<Tab>('scan');
  const [tour, setTour] = useState(() => !toured());
  const [open, setOpen] = useState<{ binder: string; page: number; at?: number } | null>(null);
  useEffect(() => { if (!isNew) dropUnused(photosUsed(state)); }, []);
  useEffect(() => onPrices(() => bump((n) => n + 1)), []);
  useEffect(() => {
    let off = false;
    loadExtras().then(() => loadCatalog(languages.split(','))).then(() => { if (!off) { scanner.stop(); /* card numbers have moved */ setReady(true); bump((n) => n + 1); } }, (e) => { if (!off) setReady(e.message); });
    return () => { off = true; };
  }, [languages]);

  // the day's value, once prices are in and the collection has settled
  const now = useStore();
  useEffect(() => {
    if (ready !== true) return;
    let t = setTimeout(track, 1500);
    const off = onPrices(() => { clearTimeout(t); t = setTimeout(track, 1500); });
    return () => { clearTimeout(t); off(); };
  }, [ready, now]);

  const openPage = (binder: string, page: number, at?: number) => { setOpen({ binder, page, at }); setTab('binders'); };
  if (ready !== true) return (
    <main class="wait">{ready
      ? <><p>{ready}</p><button class="btn" onClick={() => location.reload()}>Try again</button></>
      : <p>Opening the card list…</p>}</main>
  );
  return (
    <>
      {tab === 'scan' && <Scan openPage={openPage} />}
      {tab === 'binders' && <Binders open={open} setOpen={setOpen} scan={() => setTab('scan')} />}
      {tab === 'pokedex' && <Pokedex openPage={openPage} />}
      {tab === 'settings' && <Settings showTour={() => setTour(true)} />}
      {tour && <Tour close={() => setTour(false)} />}
      <nav class="tabs">
        {TABS.map(([id, label, d]) => (
          <button key={id} class={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined}
            onClick={() => { if (id === 'binders' && tab === 'binders') setOpen(null); setTab(id); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{label}
          </button>
        ))}
      </nav>
    </>
  );
}
