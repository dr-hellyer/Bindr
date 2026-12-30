import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { byKey, cards, languageName, languageTag, loaded, plain, sets, type Card, type CardSet } from '../catalog';
import { find, follow, read, setGoal, type Item } from '../goal';
import { slotPrice, total } from '../prices';
import { held, state, update, type Goal } from '../store';
import { NewBinder } from './binders';
import { CardImage, Options, setName } from './bits';
import { CardSheet, type OpenPage } from './places';

/** Every card held, as "key" and "key finish", and a scan's picture of it. */
export function holdings() {
  const own = new Set<string>(), photos = new Map<string, string>();
  for (const { slot: s } of held(state)) if (s.card) {
    own.add(s.card); own.add(`${s.card} ${s.variant ?? byKey.get(s.card)?.variants[0].id}`);
    if (s.photo) photos.set(s.card, s.photo);
  }
  return { own, photos };
}
const has = (own: Set<string>, i: Item) => own.has(i.variant ? `${i.card!.key} ${i.variant}` : i.card!.key);
/** Pictures drawn at once: some artists have two thousand cards. */
const MOST = 240;
export const isDeck = (s: CardSet) => /World Championships Deck/.test(s.name);

const Each = () => (
  <div class="either" role="radiogroup" aria-label="What makes a set complete">
    {([['card', 'Every card'], ['finish', 'Master set']] as const).map(([v, text]) => <button role="radio" aria-checked={state.setEach === v} class={state.setEach === v ? 'on' : ''}
      onClick={() => update((s) => { s.setEach = v; })}>{text}</button>)}</div>
);

/** How many pockets each set takes and how many are filled, by its place in `sets`. */
export function setCounts(own: Set<string>, each: 'card' | 'finish') {
  const m = sets.map(() => ({ all: 0, have: 0 }));
  for (const c of cards) for (const v of each === 'card' ? [undefined] : inMaster(c)) {
    const n = m[c.set]; n.all++; if (own.has(v ? `${c.key} ${v}` : c.key)) n.have++;
  }
  return m;
}

/** Where the list was left, for coming back to from a set. */
const left = { text: '', language: '', y: 0 };

/** Every set, those with cards in a binder first. */
export function Sets({ by, open }: { /** the switch to Pokémon */ by: ComponentChildren; open: (set: string) => void }) {
  const { own } = useMemo(holdings, [state, loaded]);
  const [text, setText] = useState(left.text);
  const [language, setLanguage] = useState(left.language);
  useLayoutEffect(() => { scrollTo(0, left.y); left.y = 0; }, []);
  const each = state.setEach;
  const counts = useMemo(() => setCounts(own, each), [own, each, loaded]);
  const list = sets.map((s, n) => ({ s, ...counts[n] })).filter(({ s, all, have }) => all > 0 && (!language || s.language === language)
    && (text ? plain(`${s.name} ${s.date.slice(0, 4)}`).includes(plain(text.trim())) : have > 0 || !isDeck(s)))
    .sort((a, b) => b.s.date.localeCompare(a.s.date));
  const started = list.filter((x) => x.have).sort((a, b) => b.have / b.all - a.have / a.all), rest = list.filter((x) => !x.have);
  const rows = (some: typeof list) => <ul class="sets">{some.map(({ s, all, have }) => (
    <li key={s.id} class={have === all ? 'done' : ''}><button onClick={() => { Object.assign(left, { text, language, y: scrollY }); open(s.id); }}>
      <span class="about"><b>{s.name}</b><small>{loaded.length > 1 && `${languageTag(s.language)} · `}{s.date.slice(0, 4)}</small></span>
      <small class="got">{have === all ? 'Complete' : <><b>{have}</b> of {all}</>}</small>
      {have > 0 && <span class="bar"><i style={{ width: `${(have / all) * 100}%` }} /></span>}</button></li>))}</ul>;
  return (
    <>
      {by}
      <Options id="dex" now={[text ? `“${text}”` : 'Search and filters', each === 'finish' && 'Master set', language && languageName(language)]}>
      <Each />
      {each === 'finish' && <p class="hint set-note">A master set has every finish of every card, such as normal and reverse holo. Stamped copies are not counted.</p>}
      <div class="filters">
        <input type="search" class="full" placeholder="Set name or year" aria-label="Search sets" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        {loaded.length > 1 && <select class="full" aria-label="Language" value={language} onChange={(e) => setLanguage(e.currentTarget.value)}>
          <option value="">Every language</option>{loaded.map((l) => <option value={l.language}>{languageName(l.language)}</option>)}</select>}
      </div>
      </Options>
      {!list.length && <p class="count">No set matches.</p>}
      {started.length > 0 && <><h2 class="set-head">Sets you’ve started</h2>{rows(started)}</>}
      {rest.length > 0 && <><h2 class="set-head">{started.length ? 'Other sets' : 'All sets'}</h2>{rows(rest)}</>}
      {!text && <p class="count">Looking for a World Championships deck? Search for it by name.</p>}
    </>
  );
}
/** What a master set asks of a card; the same as setGoal's. */
export const inMaster = (c: Card) => { const v = c.variants.filter((x) => !/stamp/i.test(x.label)); return (v.length ? v : c.variants.slice(0, 1)).map((x) => x.id); };

/** One set. */
export function SetView({ id, back, openPage }: { id: string; back: () => void; openPage: OpenPage }) {
  const set = sets.find((s) => s.id === id)!;
  return <Checklist title={set.name} goal={setGoal(set, state.setEach)} mine={(g) => g.set === id} kind="set" back={back} openPage={openPage} options={<Each />} now={[state.setEach === 'card' ? 'Every card' : 'Master set']} />;
}

/** Everything a goal asks for: which cards are held, and what the rest would cost. */
export function Checklist({ title, goal, mine, kind, back, openPage, options, now }: {
  title: string; goal: Goal; /** is this the goal of a binder made for it? */ mine: (g: Goal) => boolean; kind: 'set' | 'artist'; back: () => void; openPage: OpenPage; options?: ComponentChildren; now: string[];
}) {
  const { own, photos } = useMemo(holdings, [state, loaded]);
  const items = useMemo(() => find(read(goal), goal).items, [goal.text, goal.each, loaded]);
  const [most, setMost] = useState(MOST);
  useEffect(() => setMost(MOST), [goal.text]);
  const [only, setOnly] = useState<'all' | 'have' | 'missing'>('all');
  const [card, setCard] = useState<Card | null>(null);
  const [making, setMaking] = useState(false);
  const tiles = useMemo(() => {
    const m = new Map<Card, { all: number; have: number }>();
    for (const i of items) { const t = m.get(i.card!) ?? { all: 0, have: 0 }; t.all++; if (has(own, i)) t.have++; m.set(i.card!, t); }
    return [...m];
  }, [items, own]);
  const absent = items.filter((i) => !has(own, i)), have = items.length - absent.length;
  const cost = total(absent.map((i) => slotPrice({ card: i.card!.key, variant: i.variant ?? i.card!.variants[0].id }, (k) => byKey.get(k))));
  const shown = tiles.filter(([, t]) => only === 'all' || (only === 'have' ? t.have > 0 : t.have < t.all));
  const binder = state.binders.find((b) => b.goal && mine(b.goal));
  /** the first finish of the open card that is still to find */
  const lacks = card && absent.find((i) => i.card === card), need = lacks ? lacks.variant ?? card.variants[0].id : null;
  return (
    <main class="screen">
      <header class="top"><button class="back" onClick={back} aria-label={kind === 'set' ? 'All sets' : 'All artists'}>‹</button><h1>{title}</h1><span class="tally"><b>{have}</b> of {items.length}</span></header>
      <div class="bar"><i style={{ width: `${(have / (items.length || 1)) * 100}%` }} /></div>
      <p class="count">{!items.length ? 'No cards in this language.' : absent.length ? <>{absent.length.toLocaleString()} to find{cost.missing < absent.length && <>, about <b>{cost.text}</b> today{cost.missing > 0 && ` (${cost.missing} without a price)`}</>}</> : 'Complete!'}</p>
      <Options id={kind} now={[...now, only === 'all' ? 'All' : only === 'have' ? 'Have' : 'Missing']}>
      {options}
      <div class="either three" role="radiogroup" aria-label="Show">
        {([['all', 'All'], ['have', 'Have'], ['missing', 'Missing']] as const).map(([v, text]) => <button role="radio" aria-checked={only === v} class={only === v ? 'on' : ''} onClick={() => setOnly(v)}>{text}</button>)}</div>
      </Options>
      {binder ? <button class="btn quiet wide" onClick={() => openPage(binder.id, 0)}>Open {binder.name}</button>
        : items.length > 0 && <button class="btn wide" onClick={() => setMaking(true)}>{kind === 'set' ? 'Make a binder for this set' : 'Make a binder for this artist'}</button>}
      {!shown.length && <p class="count">{only === 'have' ? 'None yet. Cards appear here as you save them to a binder.' : 'Nothing is missing.'}</p>}
      <div class="pick-grid set-grid">
        {shown.slice(0, most).map(([c, t]) => <button key={c.key} onClick={() => setCard(c)} aria-label={`${c.name} ${c.number}, ${t.have ? `have ${t.all > 1 ? `${t.have} of ${t.all}` : 'it'}` : 'missing'}`}>
          <CardImage card={c} dim={!t.have} photo={photos.get(c.key)} />
          {t.all > 1 && <em class={`times${t.have === t.all ? '' : ' part'}`}>{t.have}/{t.all}</em>}
          <b>{c.name}</b><small>{kind === 'set' ? c.number : `${setName(c)} · ${c.number}`}</small></button>)}
      </div>
      {shown.length > most && <button class="btn quiet wide" onClick={() => setMost(most + MOST)}>Show more ({(shown.length - most).toLocaleString()} left)</button>}
      {card && <CardSheet card={card} list={shown.map(([c]) => c)} show={setCard} photo={photos.get(card.key)} need={need} openPage={openPage} close={() => setCard(null)} />}
      {making && <NewBinder name={title} note={`Adds a grey placeholder for each of the ${items.length.toLocaleString()} ${goal.each === 'finish' ? 'copies in the master set' : 'cards'}. Cards in your other binders stay where they are.`}
        close={() => setMaking(false)} done={(b) => {
          update((s) => { const x = s.binders.find((y) => y.id === b)!; x.goal = goal; follow(x, items); });
          setMaking(false); openPage(b, 0);
        }} />}
    </main>
  );
}
