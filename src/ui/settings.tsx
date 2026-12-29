import { useState } from 'preact/hooks';
import { LANGUAGES } from '../catalog';
import { scanner } from '../scanner';
import { fromText, keepPhotos, readPhoto, toText } from '../photos';
import { PAGE, PAGE_LANGUAGES } from '../site';
import { ask } from './ask';
import { DexImage } from './bits';
import { parseState, photosUsed, state, update, type Source } from '../store';

export function Settings({ showTour }: { showTour: () => void }) {
  const [note, setNote] = useState('');
  const save = async () => {
    const filename = `bindr-${new Date().toLocaleDateString('en-CA')}.json`;
    const photos: Record<string, string> = {};
    for (const id of photosUsed(state)) { const b = await readPhoto(id); if (b) photos[id] = await toText(b); }
    const data = JSON.stringify({ ...state, photos });
    if (PAGE) {
      try {
        const downloads = await (window as any).claude?.use('downloads');
        if (!downloads) throw new Error();
        await downloads.save({ filename, data });
      } catch { setNote('The backup was not saved.'); }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text(), s = parseState(text);
      const photos = new Map(Object.entries((JSON.parse(text).photos ?? {}) as Record<string, string>).map(([id, t]) => [id, fromText(t)]));
      if (state.binders.length && !(await ask(`Replace your ${state.binders.length} binders with the ${s.binders.length} in this file?`, 'Replace'))) return;
      await keepPhotos(photos);
      update((d) => Object.assign(d, s));
      setNote(`Restored ${s.binders.length} binders.`);
    } catch (e) { setNote(e instanceof SyntaxError ? 'That file is not a Bindr backup.' : (e as Error).message); }
  };
  return (
    <main class="screen">
      <header class="top"><h1>Settings</h1></header>
      <div class="form">
        <label>Price source<select value={state.source} onChange={(e) => { const v = e.currentTarget.value as Source; update((s) => { s.source = v; }); }}>
          <option value="tcgplayer">TCGplayer market price</option><option value="cardmarket">Cardmarket trend</option></select></label>
        <label>Currency<select value={state.currency} onChange={(e) => { const v = e.currentTarget.value; update((s) => { s.currency = v; }); }}>
          {['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY'].map((c) => <option>{c}</option>)}</select></label>
        <p class="hint">eBay sold listings and PriceCharting open from a card's details. Neither lets a web app read its prices for free.{PAGE && ' This test page uses prices from 29 December 2026.'}</p>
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
        <p class="hint">Your binders are kept in this browser only. Save a copy now and then, or to move to another phone.</p>
        <div class="row"><button class="btn" onClick={save}>Save backup</button>
          <label class="btn quiet file">Restore backup<input type="file" accept="application/json,.json" onChange={(e) => { load(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label></div>
        {note && <p role="status">{note}</p>}
        <h2>Help</h2>
        <button class="btn quiet" onClick={showTour}>Show tutorial</button>
        <h2>About</h2>
        {scanner.status.state === 'ready' && <p class="hint">Scanner running on this phone's {scanner.status.device === 'webgpu' ? 'graphics chip' : 'processor (slower)'}{scanner.pace > 0 && `, ${Math.round(scanner.pace)} ms a frame`}.</p>}
        <p class="hint">Card data, prices and recognition models from <a href="https://cardcorpus.com" target="_blank" rel="noreferrer">CardCorpus</a>. Card data is CC BY 4.0. Built with DINOv3. Pokémon sprites, artwork and types from <a href="https://pokeapi.co" target="_blank" rel="noreferrer">PokéAPI</a>; the images belong to The Pokémon Company. {PAGE && 'Sample binder photos by CardCorpus, CC BY 4.0. '}Scanning happens on your phone; photos are never uploaded. Bindr is not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company.</p>
      </div>
    </main>
  );
}
