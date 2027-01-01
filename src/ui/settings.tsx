import { useEffect, useState } from 'preact/hooks';
import { LANGUAGES } from '../catalog';
import { scanner } from '../scanner';
import { PAGE, PAGE_LANGUAGES } from '../site';
import { openBackup, saveBackup } from '../backup';
import { ask } from './ask';
import { lastBackup, SAVED } from './backup';
import { DexImage } from './bits';
import { InstallHelp, Safe } from './install';
import { Report, VERSION } from './report';
import { state, update, type Source, type Holds } from '../store';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const what = (h: Holds) => count(h.binders.length, 'binder') + (h.stacks.length ? ` and ${count(h.stacks.length, 'stack')}` : '');

export function Settings({ showTour, back }: { showTour: () => void; back: () => void }) {
  const [note, setNote] = useState(''), [reporting, setReporting] = useState(false);
  const save = async () => { const r = await saveBackup(); setNote(r === 'saved' ? SAVED : r === 'failed' ? 'The backup was not saved.' : ''); };
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const { state: s, use } = await openBackup(file);
      if ((state.binders.length || state.stacks.length) && !(await ask(`Replace your ${what(state)} with the ${what(s)} in this file?`, 'Replace'))) return;
      await use();
      setNote(`Restored ${what(s)}.`);
    } catch (e) { setNote(e instanceof SyntaxError ? 'That file is not a Bindr backup.' : (e as Error).message); }
  };
  return (
    <main class="screen">
      <header class="top"><button class="back" onClick={back} aria-label="Home">‹</button><h1>Settings</h1></header>
      <div class="form">
        <label>Price source<select value={state.source} onChange={(e) => { const v = e.currentTarget.value as Source; update((s) => { s.source = v; }); }}>
          <option value="tcgplayer">TCGplayer market price</option><option value="cardmarket">Cardmarket trend</option></select></label>
        <p class="hint">TCGplayer has no prices for Chinese or European cards, so those always come from Cardmarket.</p>
        <label>Currency<select value={state.currency} onChange={(e) => { const v = e.currentTarget.value; update((s) => { s.currency = v; }); }}>
          {['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY'].map((c) => <option>{c}</option>)}</select></label>
        <label class="switch"><span>Prices on binder pages</span><input type="checkbox" role="switch" checked={state.tags} onChange={(e) => { const on = e.currentTarget.checked; update((s) => { s.tags = on; }); }} /></label>
        <label>Check prices on<select value={state.check} onChange={(e) => { const v = e.currentTarget.value as typeof state.check; update((s) => { s.check = v; }); }}>
          <option value="both">Small links to each</option><option value="pricecharting">PriceCharting</option><option value="ebay">eBay sold</option><option value="skwiz">SKWIZ (Australian sales)</option></select></label>
        <p class="hint">Puts a button for that site on a card's details. It opens the site with the card already searched; prices shown in Bindr still come from the price source.{PAGE && ' This test page uses prices from 29 December 2026.'}</p>
        <fieldset><legend>Languages to scan</legend>
          <details class="options pick-langs"><summary><span>{languagesOn()}</span></summary><div class="langs">{LANGUAGES.filter((l) => !PAGE || PAGE_LANGUAGES.includes(l[0])).map(([id, name, , mb]) => { const on = state.languages.includes(id); return (
            <label class={on ? 'on' : ''}><input type="checkbox" checked={on} disabled={on && state.languages.length === 1} onChange={() => {
              update((s) => { s.languages = on ? s.languages.filter((l) => l !== id) : LANGUAGES.map((l) => l[0]).filter((l) => l === id || s.languages.includes(l)); });
              scanner.stop();
            }} /><span>{name}</span><small>{mb} MB</small></label>); })}</div></details></fieldset>
        <p class="hint">Turn on only the ones you collect. The same card in two languages looks nearly alike, so every extra language makes mix-ups more likely.</p>
        <fieldset><legend>Pokédex layout</legend>
          <div class="looks">{([['name', 'Name only'], ['sprite', 'Name and sprite'], ['picture', 'Name and picture']] as const).map(([id, text]) => (
            <label class={state.dexLook === id ? 'on' : ''}><input type="radio" name="look" checked={state.dexLook === id} onChange={() => update((s) => { s.dexLook = id; })} />
              <span class="look">{id === 'name' ? <b>Aa</b> : <><DexImage dex={6} kind={id} /><DexImage dex={9} kind={id} missing /></>}</span>{text}</label>))}</div></fieldset>
        <p class="hint">Pokémon you don't have yet show as silhouettes. On the Pokédex page you can switch between list and grid, or track sets instead.</p>
        <h2>Backup</h2>
        <p class="hint">Your cards are kept in this browser only. Save a copy now and then, or to move to another phone. {lastBackup() && <b>{lastBackup()}</b>}</p>
        <div class="row"><button class="btn" onClick={save}>Save backup</button>
          <label class="btn quiet file">Restore backup<input type="file" accept="application/json,.json" onChange={(e) => { load(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label></div>
        {note && <p role="status">{note}</p>}
        <Safe />
        <InstallHelp />
        <h2>Help</h2>
        <button class="btn quiet" onClick={showTour}>Show tutorial</button>
        <button class="btn quiet" onClick={() => setReporting(true)}>Report a problem</button>
        <h2>About</h2>
        <p>Bindr is a free, unofficial fan project for sorting Pokémon cards. There are no accounts and no ads.</p>
        <p><b>Your collection stays on this phone.</b> Scanning happens here too, and your photos are never uploaded. Bindr only goes online to fetch card details, pictures and prices.</p>
        <p class="hint">Bindr is not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company. Card pictures belong to The Pokémon Company.</p>
        <details class="options"><summary><span>Credits and version</span></summary>
          <p class="hint">Card data, prices and recognition models from <a href="https://cardcorpus.com" target="_blank" rel="noreferrer">CardCorpus</a>. Card data is CC BY 4.0. Built with DINOv3. Pokémon sprites, artwork and types from <a href="https://pokeapi.co" target="_blank" rel="noreferrer">PokéAPI</a>.{PAGE && ' Sample binder photos by CardCorpus, CC BY 4.0.'}</p>
          {scanner.status.state === 'ready' && <p class="hint">Scanner running on this phone's {scanner.status.device === 'webgpu' ? 'graphics chip' : 'processor (slower)'}{scanner.speed && `. ${scanner.speed[0].toUpperCase()}${scanner.speed.slice(1)}`}.</p>}
          <SpeedTest />
          <p class="hint">Version {VERSION}.</p></details>
      </div>
      {reporting && <Report close={() => setReporting(false)} />}
    </main>
  );
}

/** Which of the two models is quicker differs from phone to phone: try both, and keep to the better. */
function SpeedTest() {
  const [said, setSaid] = useState<string[] | null>(null), [busy, setBusy] = useState(false), [, bump] = useState(0);
  useEffect(() => { const before = scanner.onStatus; scanner.onStatus = () => { before(); bump((n) => n + 1); }; return () => { scanner.onStatus = before; }; }, []);
  const s = scanner.status;
  useEffect(() => { if (busy && !said && s.state === 'ready') scanner.trial().then((l) => { setSaid(l); setBusy(false); }); if (s.state === 'failed') setBusy(false); }, [busy, s.state]);
  return <><button class="btn quiet" disabled={busy} onClick={() => { setSaid(null); setBusy(true); scanner.start(); }}>{busy ? 'Testing, up to a minute…' : 'Test scanner speed'}</button>
    {said ? <p class="hint" role="status">{said.map((l) => <>{l}<br /></>)}</p> : <p class="hint">Tries two versions of the scanner and keeps the faster one. Downloads about 30 MB the first time.</p>}
    {!busy && s.state === 'failed' && <p class="error" role="alert">{s.message}</p>}</>;
}

const languagesOn = () => {
  const on = LANGUAGES.filter((l) => state.languages.includes(l[0]) && (!PAGE || PAGE_LANGUAGES.includes(l[0]))).map((l) => l[1]);
  return on.length > 3 ? `${on.slice(0, 2).join(', ')} and ${on.length - 2} more` : on.join(', ');
};
