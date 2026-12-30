import { useEffect, useState } from 'preact/hooks';
import { loadCatalog, pictures } from '../catalog';
import { track } from '../history';
import { onPrices } from '../prices';
import { scanner } from '../scanner';
import { dropUnused } from '../photos';
import { markSaved } from '../backup';
import { file, PAGE } from '../site';
import { adopt, isNew, languagesInUse, parseState, photosUsed, state, update, useStore } from '../store';
import { Binders } from './binders';
import { leaveHello } from './hello';
import { Home } from './home';
import { BY, Pokedex } from './pokedex';
import { Scan } from './scan';
import { Settings } from './settings';
import { Tour, toured } from './tour';

type Tab = 'home' | 'scan' | 'binders' | 'pokedex' | 'settings';
const TABS: [Tab, string, string][] = [
  ['home', 'Home', 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z'],
  ['binders', 'Binders', 'M7 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7zM7 3H5v18h2M3 7h4M3 12h4M3 17h4M11 8h5v7h-5z'],
  ['scan', 'Scan', 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 8h6v8H9z'],
  ['pokedex', 'Pokédex', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h6M15 12h6M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
];

/** The test page's pictures, and on a first visit its sample binders. */
let extras: Promise<void> | undefined;
const loadExtras = () => (extras ??= !PAGE ? Promise.resolve() : (async () => {
  const { cols, rows, ids } = await (await fetch(file('pics/list.json'))).json();
  (ids as string[]).forEach((id, n) => { const i = n % (cols * rows); pictures.set(id,
    `background:url("${new URL(file(`pics/sheet-${Math.floor(n / (cols * rows))}.webp`), location.href).href}") ${(i % cols) / (cols - 1) * 100}% ${Math.floor(i / cols) / (rows - 1) * 100}% / ${cols * 100}% ${rows * 100}%`); });
  if (isNew) { adopt(parseState(await (await fetch(file('samples/binders.json'))).text())); markSaved(null); /* samples need no backup */ }
})().catch(() => {}));

export function App() {
  const languages = languagesInUse(useStore()).join();
  const [, bump] = useState(0);
  const [ready, setReady] = useState<true | false | string>(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [set, setSet] = useState<string | null>(null);
  useEffect(() => {
    const show = (e: Event) => { setSet(BY + (e as CustomEvent<string>).detail); setTab('pokedex'); scrollTo(0, 0); };
    addEventListener('artist', show); return () => removeEventListener('artist', show);
  }, []);
  const [tour, setTour] = useState(() => !toured());
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (ready !== false) leaveHello(ready === true).then(() => setSeen(true)); }, [ready]);
  const [open, setOpen] = useState<{ binder: string; page: number; at?: number } | null>(null);
  const shown = open?.binder;
  useEffect(() => { if (shown && state.recent[0] !== shown) update((s) => { s.recent = [shown, ...s.recent.filter((x) => x !== shown)].slice(0, 8); }); }, [shown]);
  useEffect(() => { if (tab === 'home' || tab === 'settings') scrollTo(0, 0); }, [tab]);
  useEffect(() => { if (!isNew) dropUnused(photosUsed(state)); }, []);
  useEffect(() => onPrices(() => bump((n) => n + 1)), []);
  useEffect(() => {
    let off = false;
    loadExtras().then(() => loadCatalog(languages.split(','))).then(() => { if (!off) { scanner.stop(); /* card numbers have moved */ setReady(true); setTab((t) => t ?? (state.binders.length || state.stacks.length ? 'home' : 'scan')); bump((n) => n + 1); } }, (e) => { if (!off) setReady(e.message); });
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
  const at = tab === 'settings' ? 'home' : tab;
  return (
    <>
      {tab === 'home' && <Home openPage={openPage} openSet={(id) => { setSet(id); setTab('pokedex'); scrollTo(0, 0); }} go={setTab} />}
      {tab === 'scan' && <Scan openPage={openPage} />}
      {tab === 'binders' && <Binders open={open} setOpen={setOpen} scan={() => setTab('scan')} />}
      {tab === 'pokedex' && <Pokedex openPage={openPage} set={set} setSet={setSet} />}
      {tab === 'settings' && <Settings showTour={() => setTour(true)} back={() => setTab('home')} />}
      {tour && seen && <Tour close={() => setTour(false)} />}
      <nav class="tabs">
        {TABS.map(([id, label, d]) => (
          <button key={id} class={at === id ? 'on' : ''} aria-current={at === id ? 'page' : undefined}
            onClick={() => { if (id === 'binders' && tab === 'binders') setOpen(null); if (id === 'pokedex' && tab === 'pokedex') setSet(null); setTab(id); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{label}
          </button>
        ))}
      </nav>
    </>
  );
}
