import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { cards, languageName, loaded, plain, sets } from '../catalog';
import { artistGoal } from '../goal';
import { state } from '../store';
import { Options } from './bits';
import type { OpenPage } from './places';
import { Checklist, holdings, isDeck } from './sets';

/** Where the list was left, and the language chosen, which an artist's page shares. */
const left = { text: '', language: null as string | null, y: 0 };
const spoken = () => { const has = (l: string) => loaded.some((x) => x.language === l); return left.language === '' || (left.language && has(left.language)) ? left.language : has('english') ? 'english' : loaded[0]?.language ?? ''; };

const Language = ({ value, change }: { value: string; change: (l: string) => void }) => loaded.length > 1 ? (
  <select class="full" aria-label="Language" value={value} onChange={(e) => { left.language = e.currentTarget.value; change(e.currentTarget.value); }}>
    <option value="">Every language</option>{loaded.map((l) => <option value={l.language}>{languageName(l.language)}</option>)}</select>) : null;

/** Everyone who drew cards, those whose cards are held first. */
export function Artists({ by, open }: { /** the switch to Pokémon and sets */ by: ComponentChildren; open: (name: string) => void }) {
  const { own } = useMemo(holdings, [state, loaded]);
  const [text, setText] = useState(left.text);
  const [language, setLanguage] = useState(spoken);
  useLayoutEffect(() => { scrollTo(0, left.y); left.y = 0; }, []);
  const list = useMemo(() => {
    const m = new Map<string, { name: string; all: number; have: number }>();
    for (const c of cards) if ((!language || c.language === language) && !isDeck(sets[c.set])) for (const name of c.artists) {
      const n = m.get(name) ?? { name, all: 0, have: 0 }; n.all++; if (own.has(c.key)) n.have++; m.set(name, n);
    }
    return [...m.values()].sort((a, b) => b.have - a.have || b.all - a.all || a.name.localeCompare(b.name));
  }, [own, language, loaded]);
  const found = list.filter((x) => plain(x.name).includes(plain(text.trim())));
  const mine = found.filter((x) => x.have), rest = found.filter((x) => !x.have);
  const rows = (some: typeof list) => <ul class="sets">{some.map(({ name, all, have }) => (
    <li key={name} class={have === all ? 'done' : ''}><button onClick={() => { Object.assign(left, { text, y: scrollY }); open(name); }}>
      <span class="about"><b>{name}</b></span><small class="got">{have === all ? 'Complete' : have ? <><b>{have}</b> of {all.toLocaleString()}</> : `${all.toLocaleString()} card${all === 1 ? '' : 's'}`}</small>
      {have > 0 && <span class="bar"><i style={{ width: `${(have / all) * 100}%` }} /></span>}</button></li>))}</ul>;
  return (
    <>
      {by}
      <Options id="dex" now={[text ? `“${text}”` : 'Search and filters', loaded.length > 1 && (language ? languageName(language) : 'Every language')]}>
        <div class="filters"><input type="search" class="full" placeholder="Artist’s name" aria-label="Search artists" value={text} onInput={(e) => setText(e.currentTarget.value)} />
          <Language value={language} change={setLanguage} /></div>
      </Options>
      {!found.length && <p class="count">No artist matches.</p>}
      {mine.length > 0 && <><h2 class="set-head">Artists in your collection</h2>{rows(mine)}</>}
      {rest.length > 0 && <><h2 class="set-head">{mine.length ? 'Other artists' : 'All artists'}</h2>{rows(rest)}</>}
    </>
  );
}

/** Every card one person drew. */
export function ArtistView({ name, back, openPage }: { name: string; back: () => void; openPage: OpenPage }) {
  const [language, setLanguage] = useState(spoken), goal = artistGoal(name, language);
  return <Checklist title={name} goal={goal} mine={(g) => g.text === goal.text} kind="artist" back={back} openPage={openPage}
    options={<div class="filters"><Language value={language} change={setLanguage} /></div>} now={loaded.length > 1 ? [language ? languageName(language) : 'Every language'] : []} />;
}

/** Opens an artist's page from anywhere (App listens). */
export const showArtist = (name: string) => dispatchEvent(new CustomEvent('artist', { detail: name }));
