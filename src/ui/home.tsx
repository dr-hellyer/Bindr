import { useMemo } from 'preact/hooks';
import { byKey, loaded, sets, species } from '../catalog';
import { origin, slotPrice, total } from '../prices';
import { held, state, type Binder, type Stack } from '../store';
import { BackupReminder } from './backup';
import { Shelf } from './binders';
import { DexImage } from './bits';
import { InstallCard, Unsaved } from './install';
import { LookUp, type OpenPage } from './places';
import { holdings, setCounts } from './sets';
import { StackList } from './stacks';
import { Value } from './value';

/** Where things stand, and the way to everything else. */
export function Home({ openPage, openSet, go }: { openPage: OpenPage; openSet: (id: string) => void; go: (tab: 'scan' | 'binders' | 'pokedex' | 'settings') => void }) {
  const all = held(state), n = all.reduce((m, x) => m + x.count, 0);
  const sum = total(all.flatMap(({ slot, count }) => Array(count).fill(slotPrice(slot, (k) => byKey.get(k)))));
  const from = origin(all.map(({ slot }) => byKey.get(slot.card ?? '')));
  const dex = useMemo(() => new Set(held(state).flatMap(({ slot }) => byKey.get(slot.card ?? '')?.dex ?? [])), [state, loaded]);
  // two just found and one still to find, so the picture says what the number means
  const faces = useMemo(() => { const have = [...dex].slice(-2), next = species.find((s) => !dex.has(s.dex)); return [...have, ...(next ? [next.dex] : [])]; }, [dex]);
  const close = useMemo(() => setCounts(holdings().own, state.setEach).map((c, i) => ({ s: sets[i], ...c })).filter((x) => x.have > 0 && x.have < x.all)
    .sort((a, b) => b.have / b.all - a.have / a.all).slice(0, 3), [state, loaded]);
  const recent = [...new Set([...state.recent, state.target ?? '', ...state.binders.map((b) => b.id), ...state.stacks.map((x) => x.id)])]
    .flatMap((id): (Binder | Stack)[] => { const x = state.binders.find((b) => b.id === id) ?? state.stacks.find((y) => y.id === id); return x ? [x] : []; }).slice(0, 3);
  return (
    <main class="screen home">
      <header class="top"><h1>Bindr</h1><button class="gear" aria-label="Settings" onClick={() => go('settings')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><path d="M10.3 3h3.4l.5 2.5 1.7.9 2.4-.9 1.7 3-1.9 1.7v1.6l1.9 1.7-1.7 3-2.4-.9-1.7.9-.5 2.5h-3.4l-.5-2.5-1.7-.9-2.4.9-1.7-3 1.9-1.7v-1.6L4 8.5l1.7-3 2.4.9 1.7-.9z" /></svg></button></header>
      <LookUp openPage={openPage} every>
        <Unsaved /><BackupReminder />
        {n > 0 ? <Value><b>{sum.text}</b> across {n.toLocaleString()} card{n === 1 ? '' : 's'}{sum.missing > 0 && `, ${sum.missing.toLocaleString()} without a price`}{from && <small class="from">{from}</small>}</Value>
          : <div class="empty"><p>No cards yet. Hold your phone over a binder page and Bindr names and prices everything on it.</p><button class="btn big" onClick={() => go('scan')}>Start scanning</button></div>}
        <button class="tile dex-tile" onClick={() => go('pokedex')}>
          <span class="about"><b>Pokédex</b><small><strong>{dex.size}</strong> of {species.length.toLocaleString()}</small></span>
          <span class="faces">{faces.map((d) => <DexImage key={d} dex={d} kind={state.dexLook === 'picture' ? 'picture' : 'sprite'} missing={!dex.has(d)} />)}</span>
          <span class="bar"><i style={{ width: `${(dex.size / species.length) * 100}%` }} /></span></button>
        {close.length > 0 && <><h2>Closest to finishing</h2>
          <ul class="sets">{close.map(({ s, all, have }) => <li key={s.id}><button onClick={() => openSet(s.id)}><span class="about"><b>{s.name}</b><small>{s.date.slice(0, 4)}{state.setEach === 'finish' && ' · Master set'}</small></span>
            <small class="got"><b>{have}</b> of {all}</small><span class="bar"><i style={{ width: `${(have / all) * 100}%` }} /></span></button></li>)}</ul></>}
        <InstallCard />
        {recent.length > 0 && <><div class="head"><h2>Recent</h2><button class="text-btn" onClick={() => go('binders')}>See all</button></div>
          <div class="recent">{recent.map((x) => 'pages' in x ? <Shelf key={x.id} rows list={[x]} open={(id) => openPage(id, 0)} /> : <StackList key={x.id} list={[x]} open={(id) => openPage(id, 0)} />)}</div></>}
      </LookUp>
    </main>
  );
}
