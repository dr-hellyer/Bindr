import { useState } from 'preact/hooks';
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
          <div class="langs">{LANGUAGES.filter((l) => !PAGE || PAGE_LANGUAGES.includes(l[0])).map(([id, name, , mb]) => { const on = state.languages.includes(id); return (
            <label class={on ? 'on' : ''}><input type="checkbox" checked={on} disabled={on && state.languages.length === 1} onChange={() => {
              update((s) => { s.languages = on ? s.languages.filter((l) => l !== id) : LANGUAGES.map((l) => l[0]).filter((l) => l === id || s.languages.includes(l)); });
              scanner.stop();
            }} /><span>{name}</span><small>{mb} MB</small></label>); })}</div></fieldset>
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
          {scanner.status.state === 'ready' && <p class="hint">Scanner running on this phone's {scanner.status.device === 'webgpu' ? 'graphics chip' : 'processor (slower)'}{scanner.pace.find > 0 && `: ${Math.round(scanner.pace.find)} ms to find the cards, ${Math.round(scanner.pace.read)} ms to read each one (${scanner.pace.of.map(Math.round).join(' + ')})`}.</p>}
          <p class="hint">Version {VERSION}.</p></details>
      </div>
      {reporting && <Report close={() => setReporting(false)} />}
    </main>
  );
}
