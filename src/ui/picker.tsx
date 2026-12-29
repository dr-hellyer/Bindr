import { useMemo, useState } from 'preact/hooks';
import { cards, searchCards, sets, species, type Card } from '../catalog';
import { state, type Slot } from '../store';
import { CardImage, setName, Sheet } from './bits';

/** Choose any card, or type one in by hand. */
export function Picker({ close, pick, suggestions = [], start = '' }: {
  close: () => void; pick: (slot: Slot) => void; suggestions?: Card[]; start?: string;
}) {
  const [text, setText] = useState(start);
  const [set, setSet] = useState<number | null>(null);
  const [dex, setDex] = useState<number | null>(null);
  const [show, setShow] = useState(60);
  const [byHand, setByHand] = useState(false);
  const idle = !text && set === null && dex === null;
  const found = useMemo(() => (idle ? [] : searchCards(text, set, dex)), [text, set, dex]);
  const list = idle ? suggestions : found;
  const byDate = useMemo(() => sets.map((s, i) => ({ ...s, i })).sort((a, b) => b.date.localeCompare(a.date)), []);

  if (byHand) return <ByHand close={close} pick={pick} />;
  return (
    <Sheet title="Choose a card" close={close}>
      <div class="filters">
        <input type="search" placeholder="Name, number or set" value={text} aria-label="Search cards"
          onInput={(e) => { setText(e.currentTarget.value); setShow(60); }} />
        <select aria-label="Set" value={set ?? ''} onChange={(e) => { const v = e.currentTarget.value; setSet(v === '' ? null : +v); setShow(60); }}>
          <option value="">Every set</option>
          {byDate.map((s) => <option key={s.i} value={s.i}>{s.name}</option>)}
        </select>
        <select aria-label="Pokémon" value={dex ?? ''} onChange={(e) => { const v = e.currentTarget.value; setDex(v === '' ? null : +v); setShow(60); }}>
          <option value="">Every Pokémon</option>
          {species.map((s) => <option key={s.dex} value={s.dex}>{s.dex}. {s.name}</option>)}
        </select>
      </div>
      <button class="text-btn" onClick={() => setByHand(true)}>Not in English, or not listed? Type it in</button>
      <p class="count">{idle ? (list.length ? 'Closest matches' : `Search ${cards.length.toLocaleString()} English cards`)
        : found.length ? `${found.length.toLocaleString()} cards` : 'No card matches. Try fewer words, or clear a filter.'}</p>
      <div class="pick-grid">
        {list.slice(0, show).map((c) => (
          <button key={c.key} onClick={() => pick({ card: c.key, variant: c.variants[0].id })}>
            <CardImage card={c} /><b>{c.name}</b><small>{setName(c)} · {c.number}</small>
          </button>
        ))}
      </div>
      {list.length > show && <button class="btn quiet wide" onClick={() => setShow(show + 60)}>Show more</button>}
    </Sheet>
  );
}

const LANGUAGES = ['Japanese', 'Korean', 'Chinese (Simplified)', 'Chinese (Traditional)', 'French', 'German', 'Italian', 'Spanish', 'Portuguese', 'Thai', 'Indonesian', 'Dutch', 'Polish', 'Russian', 'English'];

function ByHand({ close, pick }: { close: () => void; pick: (slot: Slot) => void }) {
  return (
    <Sheet title="Type in a card" close={close}>
      <form class="form" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget), s = (k: string) => String(f.get(k) ?? '').trim();
        const price = s('price') === '' ? null : Number(s('price'));
        pick({ manual: { name: s('name'), language: s('language'), set: s('set'), number: s('number'), price, currency: state.currency } });
      }}>
        <label>Name<input name="name" required /></label>
        <label>Language<select name="language">{LANGUAGES.map((l) => <option>{l}</option>)}</select></label>
        <label>Set<input name="set" /></label>
        <label>Number<input name="number" /></label>
        <label>Price ({state.currency})<input name="price" type="number" min="0" step="0.01" inputMode="decimal" /></label>
        <button class="btn">Add card</button>
      </form>
    </Sheet>
  );
}
