import { useMemo, useState } from 'preact/hooks';
import { byDex, byKey, languageName, loaded, nameOf, plain, sets, species, type Card } from '../catalog';
import { held, state, update } from '../store';
import { CardSheet, type OpenPage } from './places';
import { SetView, Sets } from './sets';
import { Artists, ArtistView } from './artists';
import { CardImage, DexImage, Options, setName, Sheet } from './bits';

export function ownedCards(): Map<string, number> {
  const n = new Map<string, number>();
  for (const { slot: { card }, count } of held(state)) if (card) n.set(card, (n.get(card) ?? 0) + count);
  return n;
}

const photosOf = () => new Map(state.binders.flatMap((b) => b.pages.flatMap((p) => p.slots)).flatMap((s) => (s?.card && s.photo ? [[s.card, s.photo] as const] : [])));

export const BY = 'by:';
export function Pokedex({ openPage, set, setSet }: { openPage: OpenPage; /** the set being looked at, or "by:" and an artist */ set: string | null; setSet: (id: string | null) => void }) {
  if (set?.startsWith(BY)) return <ArtistView key={set} name={set.slice(BY.length)} back={() => setSet(null)} openPage={openPage} />;
  if (set && sets.some((s) => s.id === set)) return <SetView id={set} back={() => setSet(null)} openPage={openPage} />;
  const open = (id: string) => { setSet(id); requestAnimationFrame(() => scrollTo(0, 0)); };
  if (state.dexBy === 'artists') return <main class="screen"><header class="top"><h1>Pokédex</h1></header><Artists by={<By />} open={(name) => open(BY + name)} /></main>;
  return state.dexBy === 'sets' ? <main class="screen"><header class="top"><h1>Pokédex</h1></header><Sets by={<By />} open={open} /></main> : <ByPokemon openPage={openPage} />;
}

const By = () => (
  <div class="either three by" role="radiogroup" aria-label="Track">
    {([['pokemon', 'Pokémon'], ['sets', 'Sets'], ['artists', 'Artists']] as const).map(([v, text]) => <button role="radio" aria-checked={state.dexBy === v} class={state.dexBy === v ? 'on' : ''}
      onClick={() => update((s) => { s.dexBy = v; })}>{text}</button>)}</div>
);

function ByPokemon({ openPage }: { openPage: OpenPage }) {
  const owned = useMemo(ownedCards, [state]);
  const [language, setLanguage] = useState('');
  const have = useMemo(() => {
    const m = new Map<number, number>();
    for (const key of owned.keys()) for (const d of (!language || byKey.get(key)?.language === language ? byKey.get(key)?.dex : null) ?? []) m.set(d, (m.get(d) ?? 0) + 1);
    return m;
  }, [owned, language, loaded]);
  const [text, setText] = useState('');
  const [gen, setGen] = useState(0);
  const [only, setOnly] = useState<'all' | 'have' | 'missing'>('all');
  const cardsOf = (dex: number) => (byDex.get(dex) ?? []).filter((c) => !language || c.language === language);
  const [open, setOpen] = useState<number | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const look = state.dexLook;
  const list = species.filter((s) => (!gen || s.gen === gen) && (only === 'all' || (only === 'have') === have.has(s.dex))
    && (!text || plain(s.name).includes(plain(text)) || String(s.dex) === text));
  return (
    <main class="screen">
      <header class="top"><h1>Pokédex</h1><span class="tally"><b>{have.size}</b> of {species.length}</span></header>
      <By />
      <div class="bar dex-bar"><i style={{ width: `${(have.size / species.length) * 100}%` }} /></div>
      <Options id="dex" now={[text ? `“${text}”` : 'Search and filters', state.dexView === 'grid' && 'Grid', gen > 0 && `Generation ${gen}`, only === 'have' ? 'Have' : only === 'missing' && 'Missing', language && languageName(language)]}>
      <div class="either view" role="radiogroup" aria-label="View">
        {([['list', 'List'], ['grid', 'Grid']] as const).map(([v, text]) => <button role="radio" aria-checked={state.dexView === v} class={state.dexView === v ? 'on' : ''}
          onClick={() => { setOpen(null); update((s) => { s.dexView = v; }); }}>{text}</button>)}</div>
      <div class="filters">
        <input type="search" placeholder="Name or number" aria-label="Search Pokémon" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <select aria-label="Generation" value={gen} onChange={(e) => setGen(+e.currentTarget.value)}>
          <option value={0}>Every generation</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => <option value={g}>Generation {g}</option>)}</select>
        <select aria-label="Show" value={only} onChange={(e) => setOnly(e.currentTarget.value as 'all')}>
          <option value="all">Have and missing</option><option value="have">Have</option><option value="missing">Missing</option></select>
        {loaded.length > 1 && <select class="full" aria-label="Language" value={language} onChange={(e) => setLanguage(e.currentTarget.value)}>
          <option value="">Every language</option>{loaded.map((l) => <option value={l.language}>{languageName(l.language)}</option>)}</select>}
      </div>
      </Options>
      {!list.length && <p class="count">{only === 'have' && !have.size ? 'Nothing yet. Pokémon appear here as you save pages.' : 'No Pokémon matches.'}</p>}
      {state.dexView === 'list' ? <ul class={`dex ${look}`}>
        {list.map((s) => { const n = have.get(s.dex) ?? 0, all = cardsOf(s.dex).length; return (
          <li key={s.dex} class={n ? 'have' : ''}>
            <button aria-expanded={open === s.dex} onClick={() => setOpen(open === s.dex ? null : s.dex)}>
              {look !== 'name' && <DexImage dex={s.dex} kind={look} missing={!n} />}
              <span class="no">{String(s.dex).padStart(4, '0')}</span><b>{s.name}</b><small>{n} / {all} cards</small><span class="caret">›</span></button>
            {open === s.dex && <EveryCard cards={cardsOf(s.dex)} owned={owned} show={setCard} />}
          </li>); })}
      </ul> : <ul class={`dex-grid ${look}`}>
        {list.map((s) => { const n = have.get(s.dex) ?? 0; return (
          <li key={s.dex} class={n ? 'have' : ''}>
            <button onClick={() => setOpen(s.dex)} aria-label={`${s.name}, ${n ? `${n} card${n === 1 ? '' : 's'}` : 'missing'}`}>
              {look !== 'name' && <DexImage dex={s.dex} kind={look} missing={!n} />}
              <span class="no">{String(s.dex).padStart(4, '0')}</span><b>{s.name}</b></button></li>); })}
      </ul>}
      {state.dexView === 'grid' && open !== null && <Sheet key={open} title={nameOf(open)!} close={() => setOpen(null)}>
        <p class="count">{have.get(open) ?? 0} of {cardsOf(open).length} cards</p>
        <EveryCard cards={cardsOf(open)} owned={owned} show={setCard} /></Sheet>}
      {card && <CardSheet card={card} list={open === null ? undefined : cardsOf(open)} show={setCard} photo={photosOf().get(card.key)} need={owned.has(card.key) ? null : card.variants[0].id} openPage={openPage} close={() => setCard(null)} />}
    </main>
  );
}

function EveryCard({ cards, owned, show }: { cards: Card[]; owned: Map<string, number>; show: (c: Card) => void }) {
  const photos = useMemo(photosOf, [state]);
  if (!cards.length) return <p class="count">No card shows this Pokémon.</p>;
  return (
    <div class="pick-grid tight">
      {cards.map((c) => { const n = owned.get(c.key) ?? 0; return (
        <button key={c.key} onClick={() => show(c)} aria-label={`${c.name}, ${setName(c)}, ${n ? 'have it' : 'missing'}`}><CardImage card={c} dim={!n} photo={photos.get(c.key)} />{n > 1 && <em class="times">×{n}</em>}<small>{setName(c)} · {c.number}</small></button>); })}
    </div>
  );
}
