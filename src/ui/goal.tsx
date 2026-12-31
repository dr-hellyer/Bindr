import { useMemo, useState } from 'preact/hooks';
import { byKey, loaded } from '../catalog';
import { find, follow, inPlace, progress, read, type Each, type Order } from '../goal';
import { slotPrice, total } from '../prices';
import { state, update, type Binder, type Goal } from '../store';
import { Sheet } from './bits';

const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
/** More pockets than anyone has: the goal needs narrowing. */
const MOST = 3000;
const EXAMPLES = ['Every ghost type from generations I and II', 'One of each Pokémon from gen 1', 'Master set of Jungle', 'All Eeveelutions, no promos'];

/** What the binder is for, and how far along it is. */
export function GoalBox({ binder }: { binder: Binder }) {
  const [open, setOpen] = useState(false);
  const goal = binder.goal;
  const at = useMemo(() => {
    if (!goal) return null;
    const { items } = find(read(goal), goal);
    return { all: items.length, ...progress(binder, items) };
  }, [binder, goal, loaded]);
  return (
    <>
      {!at ? <button class="goal ask-goal" onClick={() => setOpen(true)}>What are you collecting? Type a goal and Bindr fills in the placeholders.</button>
        : <button class="goal" aria-label={`Goal: ${goal!.text}. Change`} onClick={() => setOpen(true)}>
          <span class="goal-text">{goal!.text}</span>
          <span class="bar"><i style={{ width: `${at.all ? (at.have / at.all) * 100 : 0}%` }} /></span>
          <small><b>{at.have.toLocaleString()}</b> of {at.all.toLocaleString()} found{at.absent.length > 0 && ` · ${at.absent.length.toLocaleString()} without a pocket`}</small>
        </button>}
      {open && <GoalSheet binder={binder} close={() => setOpen(false)} />}
    </>
  );
}

function Choice<T extends string>({ label, value, options, change }: { label: string; value: T; options: [T, string][]; change: (v: T) => void }) {
  return (
    <div class="either" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, text]) => <button type="button" role="radio" aria-checked={v === value} class={v === value ? 'on' : ''} onClick={() => change(v)}>{text}</button>)}
    </div>
  );
}

function GoalSheet({ binder, close }: { binder: Binder; close: () => void }) {
  const [goal, setGoal] = useState<Goal>(binder.goal ?? { text: '' });
  const set = (g: Partial<Goal>) => setGoal((old) => ({ ...old, ...g }));
  const reading = useMemo(() => read(goal), [goal, loaded]);
  const found = useMemo(() => find(reading, goal), [reading]);
  const starts = useMemo(() => inPlace(binder, found.items), [binder, found]), at = useMemo(() => progress(binder, found.items, starts), [binder, found]);
  const room = starts && at.absent.length > 0, jumbled = !starts && at.have >= 3 && at.absent.length > 0;
  const all = found.items.length, pockets = binder.rows * binder.cols;
  const cost = total(at.have < all && reading.each !== 'pokemon' && all <= MOST
    ? found.items.map((i) => (i.card ? slotPrice({ card: i.card.key, variant: i.variant }, (k) => byKey.get(k)) : null)) : []);
  const skip = new Set(goal.skip ?? []);
  const typed = goal.text.trim() !== '', good = typed && all > 0 && all <= MOST;
  const save = () => {
    update((s) => { const b = s.binders.find((x) => x.id === binder.id)!; b.goal = { ...goal, text: goal.text.trim() }; follow(b, found.items); });
    close();
  };
  return (
    <Sheet title="Binder goal" close={close}>
      <label class="goal-in">What do you want to collect?
        <textarea rows={3} value={goal.text} placeholder="Every English ghost type from generations I and II"
          onInput={(e) => setGoal({ text: e.currentTarget.value, decks: goal.decks })} /></label>
      {!typed && <div class="tries"><p class="hint">For example</p>{EXAMPLES.map((t) => <button class="btn quiet" onClick={() => setGoal({ text: t })}>{t}</button>)}</div>}
      {typed && <>
        {reading.unknown.length > 0 && <p class="notice">Not understood, so ignored: <b>{reading.unknown.join(', ')}</b></p>}
        {reading.empty ? <p class="hint">Name some Pokémon, a type, a generation, a set or a rarity.</p>
          : <p class="said">{reading.said.map((w) => <span>{w}</span>)}</p>}
        {!reading.empty && <>
          <Choice<Each> label="What fills a pocket" value={reading.each} change={(each) => set({ each })}
            options={[['card', 'Every card'], ['finish', 'Every finish'], ['pokemon', 'One per Pokémon']]} />
          <Choice<Order> label="Order" value={reading.order} change={(order) => set({ order })} options={[['dex', 'Pokédex order'], ['date', 'Release order']]} />
          {found.decks > 0 && <label class="tick"><input type="checkbox" checked={!!goal.decks} onChange={(e) => set({ decks: e.currentTarget.checked })} />
            Include {count(found.decks, 'World Championships deck copy').replace('copys', 'copies')}</label>}
          {found.pokemon.length > 1 && found.pokemon.length <= 60 && <>
            <p class="hint">Tap a Pokémon to leave it out.</p>
            <div class="who">{found.pokemon.map(([name, n]) => <button type="button" aria-pressed={!skip.has(name)} class={skip.has(name) ? 'off' : ''}
              onClick={() => { const next = new Set(skip); if (!next.delete(name)) next.add(name); set({ skip: [...next] }); }}>{name}{reading.each !== 'pokemon' && <small>{n}</small>}</button>)}</div></>}
          <div class="tot">
            {all === 0 ? <p>No cards fit that. Try fewer conditions.</p>
              : all > MOST ? <p><b>{all.toLocaleString()}</b> is too many for one binder. Narrow it down with a set, a type or a generation.</p>
              : <p><b>{all.toLocaleString()}</b> {all === 1 ? 'pocket' : 'pockets'}, {count(Math.ceil(all / pockets), 'page')} of {binder.cols} × {binder.rows}{at.have > 0 && `. You have ${at.have.toLocaleString()}`}
                {cost.missing < all && reading.each !== 'pokemon' && <small>All of them come to about {cost.text} today{cost.missing > 0 && `, not counting ${cost.missing.toLocaleString()} without a price`}.</small>}</p>}
            {good && room && <p><small>Your cards are in this order, so each placeholder goes where its card belongs. Pages you haven’t scanned are added in their place.</small></p>}
            {good && jumbled && <p><small>Your cards aren’t in this order, so the placeholders take the empty pockets, then new pages.</small></p>}
            {at.stale > 0 && good && <p><small>{count(at.stale, 'placeholder')} from the old goal will go. Your cards stay where they are.</small></p>}
          </div></>}
      </>}
      <div class="sheet-foot">
        {binder.goal && <button class="btn quiet" onClick={() => { update((s) => { delete s.binders.find((x) => x.id === binder.id)!.goal; }); close(); }}>Remove goal</button>}
        <button class="btn" disabled={!good} onClick={save}>{!good ? 'Add placeholders' : at.absent.length ? `Add ${count(at.absent.length, 'placeholder')}` : 'Save goal'}</button>
      </div>
    </Sheet>
  );
}

/** Cards some binder keeps a pocket for: worth pointing out while scanning. */
export function wanted(): (key: string, variant: string | undefined, dex: number[]) => boolean {
  const keys = new Map<string, Set<string>>(), kinds = new Set<number>();
  for (const b of state.binders) for (const p of b.pages) for (const s of p.slots) if (s?.missing) {
    if (s.want) keys.set(s.want, (keys.get(s.want) ?? new Set()).add(s.variant ?? '')); else if (s.dex) kinds.add(s.dex);
  }
  return (key, variant, dex) => { const v = keys.get(key); return !!v && (v.has('') || v.has(variant ?? '')) || dex.some((d) => kinds.has(d)); };
}
