import { useEffect, useState } from 'preact/hooks';
import { byKey, plain } from '../catalog';
import { slotPrice, total } from '../prices';
import { addStack, pile, state, update, type Slot, type Stack, same } from '../store';
import { ask } from './ask';
import { AddTo } from './binders';
import { CardImage, Foil, PriceTag, setName, Sheet } from './bits';
import { CardPage, stepIn } from './card';
import { NoteBox } from './note';
import { HeldValue } from './trend';
import { Picker } from './picker';
import type { OpenPage } from './places';
import { scanMany } from './scan';

const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
export const size = (x: Stack) => x.items.reduce((n, i) => n + i.count, 0);
/** Worth of every copy. */
export const stackWorth = (xs: Stack[]) => total(xs.flatMap((x) => x.items).flatMap(({ slot, count }) => Array(count).fill(slotPrice(slot, (k) => byKey.get(k)))));
const nameOfSlot = (s: Slot) => byKey.get(s.card ?? '')?.name ?? s.manual?.name ?? 'Unknown card';

export function NewStack({ close, done }: { close: () => void; done: (id: string) => void }) {
  return (
    <Sheet title="New stack" close={close}>
      <form class="form" onSubmit={(e) => { e.preventDefault(); done(addStack(String(new FormData(e.currentTarget).get('name') ?? ''))); }}>
        <label>Name<input name="name" placeholder="Bulk box, trades, doubles…" autocomplete="off" /></label>
        <p class="hint">A stack counts cards that aren’t in a binder. It has no pages or pockets.</p>
        <button class="btn">Create stack</button>
      </form>
    </Sheet>
  );
}

/** Which stack a card should go to. */
export function PickStack({ name, title = `Move ${name} to a stack`, close, done }: { name?: string; title?: string; close: () => void; done: (id: string) => void }) {
  const [making, setMaking] = useState(false);
  if (making) return <NewStack close={() => setMaking(false)} done={done} />;
  return (
    <Sheet title={title} close={close}>
      <div class="choices">{state.stacks.map((x) => <button class="btn quiet to" onClick={() => done(x.id)}><b>{x.name}</b><small>{plural(size(x), 'card')}</small></button>)}
        <button class={state.stacks.length ? 'btn quiet' : 'btn'} onClick={() => setMaking(true)}>New stack</button></div>
    </Sheet>
  );
}

export interface Note { text: string; go?: () => void; undo?: () => void }
/** Says what was just done, for a few seconds. */
export function Said({ note, clear }: { note: Note | null; clear: () => void }) {
  useEffect(() => { if (!note) return; const t = setTimeout(clear, 7000); return () => clearTimeout(t); }, [note]);
  return note && <div class="toast moved" role="status"><span>{note.text}</span>
    {note.undo && <button class="text-btn" onClick={() => { note.undo!(); clear(); }}>Undo</button>}{note.go && <button class="text-btn" onClick={note.go}>View</button>}</div>;
}

export function StackList({ open, list = state.stacks }: { open: (id: string) => void; list?: Stack[] }) {
  return (
    <ul class="shelf">{list.map((x) => { const n = size(x); return (
      <li><button onClick={() => open(x.id)}>
        <span class="heap">{x.items.slice(0, 3).reverse().map(({ slot }) => <i><CardImage card={byKey.get(slot.card ?? '')} name={slot.manual?.name} /></i>)}</span>
        <span class="about"><b>{x.name}</b><small>{plural(n, 'card')}{x.items.length !== n && ` · ${x.items.length.toLocaleString()} different`}</small></span>
        <span class="price">{n ? stackWorth([x]).text : ''}</span></button></li>); })}</ul>
  );
}

/** Counts rows as one again once their notes are the same. */
const together = (x: Stack) => { x.items = x.items.filter((i, n) => { const first = x.items.findIndex((y) => same(y.slot, i.slot)); if (first === n) return true; x.items[first].count += i.count; return false; }); };

const SORTS = [['new', 'Newest first'], ['name', 'Name'], ['price', 'Price'], ['count', 'Most copies']] as const;

export function StackView({ stack, spot, back, scan, openPage }: { stack: Stack; /** a card to point out */ spot?: number; back: () => void; scan: () => void; openPage: OpenPage }) {
  const [text, setText] = useState('');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('new');
  const [show, setShow] = useState(Math.max(100, (spot ?? 0) + 20));
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<Slot | null>(null);
  const [moving, setMoving] = useState<{ slot: Slot; /** where scans go: moving a card doesn't change that */ aim: string | null } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => { if (spot !== undefined) document.querySelector('.stack li.here')?.scrollIntoView({ block: 'center' }); }, [spot]);
  const edit = (f: (x: Stack) => void) => update((s) => f(s.stacks.find((x) => x.id === stack.id)!));
  const n = size(stack);
  const price = (s: Slot) => slotPrice(s, (k) => byKey.get(k))?.amount ?? -1;
  const words = plain(text).split(/\s+/).filter(Boolean);
  const list = stack.items.map((i, at) => ({ ...i, at })).filter(({ slot }) => {
    const c = byKey.get(slot.card ?? ''), hay = plain(c ? `${c.name} ${c.number} ${setName(c)}` : `${slot.manual?.name} ${slot.manual?.set}`);
    return words.every((w) => hay.includes(w));
  });
  if (sort === 'name') list.sort((a, b) => nameOfSlot(a.slot).localeCompare(nameOfSlot(b.slot)));
  if (sort === 'price') list.sort((a, b) => price(b.slot) - price(a.slot));
  if (sort === 'count') list.sort((a, b) => b.count - a.count);
  const less = async (slot: Slot, count: number) => {
    if (count === 1 && !(await ask(`Take ${nameOfSlot(slot)} out of ${stack.name}?`, 'Take out'))) return;
    edit((x) => pile(x, [slot], -1)); if (count === 1) setOpen(null);
  };
  const card = byKey.get(open?.card ?? ''), where = open ? stack.items.findIndex((i) => same(i.slot, open)) : -1, count = stack.items[where]?.count ?? 0;
  const Counter = ({ slot, count }: { slot: Slot; count: number }) => (
    <span class="counter"><button aria-label={`One less ${nameOfSlot(slot)}`} onClick={() => less(slot, count)}>−</button><b>{count}</b>
      <button aria-label={`One more ${nameOfSlot(slot)}`} onClick={() => edit((x) => pile(x, [slot]))}>+</button></span>);
  return (
    <main class="screen">
      <header class="top"><button class="back" onClick={back} aria-label="All stacks">‹</button><h1>{stack.name}</h1>
        <button class="btn quiet small" onClick={() => setEditing(true)}>Edit</button></header>
      <HeldValue where="stack" slots={stack.items.flatMap(({ slot, count }) => Array<Slot>(count).fill(slot))} />
      <div class="row stack-add"><button class="btn" onClick={() => { update((s) => { s.target = stack.id; }); scan(); }}>Scan cards in</button>
        <button class="btn quiet" onClick={() => { scanMany(stack.id); update((s) => { s.target = stack.id; }); scan(); }}>Multi add</button>
        <button class="btn quiet" onClick={() => setAdding(true)}>Pick a card</button></div>
      {!n && <p class="hint">Nothing here yet. Lay cards out side by side and scan them all at once, or use Multi add and show them one after another.</p>}
      {stack.items.length > 5 && <div class="filters">
        <input type="search" placeholder="Name, number or set" aria-label="Search this stack" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <select class="full" aria-label="Order" value={sort} onChange={(e) => setSort(e.currentTarget.value as typeof sort)}>{SORTS.map(([v, t]) => <option value={v}>{t}</option>)}</select></div>}
      {words.length > 0 && !list.length && <p class="count">No card in this stack matches.</p>}
      <ul class="stack">{list.slice(0, show).map(({ slot, count, at }) => { const c = byKey.get(slot.card ?? ''), v = c && c.variants.length > 1 && c.variants.find((x) => x.id === slot.variant); return (
        <li key={`${slot.card ?? slot.manual?.name} ${slot.variant} ${JSON.stringify(slot.note)}`} class={at === spot ? 'here' : ''}>
          <button class="who" onClick={() => setOpen(slot)}><span class="thumb"><CardImage card={c} name={slot.manual?.name} /><Foil card={c} variant={slot.variant} /></span>
            <span><b>{nameOfSlot(slot)}</b><small>{c ? `${setName(c)} · ${c.number}` : slot.manual?.set}{v && ` · ${v.label}`}{slot.note?.condition && ` · ${slot.note.condition}`}</small><PriceTag slot={slot} /></span></button>
          <Counter slot={slot} count={count} /></li>); })}</ul>
      {list.length > show && <button class="btn quiet wide" onClick={() => setShow(show + 100)}>Show more</button>}
      {adding && <Picker close={() => setAdding(false)} pick={(slot) => { edit((x) => pile(x, [slot])); setAdding(false); }} />}
      {open && count > 0 && !moving && <CardPage title={nameOfSlot(open)} sub={open.manual?.set} card={card ?? null} slot={open} openPage={openPage} close={() => { setOpen(null); edit(together); }}
        step={stepIn(list, list.findIndex((i) => i.at === where), (i) => setOpen(i.slot))}
        change={(variant) => {
          const to = { ...open, variant }; if (variant === open.variant) return;
          edit((x) => { pile(x, [open], -count); pile(x, [to], count); }); setOpen(to);
        }}>
        <div class="copies-row"><b>In this stack</b><Counter slot={open} count={count} /></div>
        <NoteBox key={where} slot={open} many={count > 1} save={(was, note) => {
          const { note: _, ...bare } = was, to: Slot = note ? { ...bare, note } : bare;
          edit((x) => { const i = x.items.find((y) => same(y.slot, was)); if (i) i.slot = to; }); setOpen((o) => (o === was ? to : o));
        }} />
        <button class="btn quiet wide" onClick={() => setMoving({ slot: open, aim: state.target })}>Move one to a binder or stack</button>
      </CardPage>}
      {moving && <AddTo card={byKey.get(moving.slot.card ?? '') ?? null} slot={moving.slot} photo={Promise.resolve(undefined)} not={stack.id} close={() => setMoving(null)}
        done={(text, id, page) => {
          update((s) => { pile(s.stacks.find((x) => x.id === stack.id)!, [moving.slot], -1); s.target = moving.aim; });
          setMoving(null); setOpen(null); setNote({ text, go: () => openPage(id, page) });
        }} />}
      <Said note={note} clear={() => setNote(null)} />
      {editing && <Sheet title="Edit stack" close={() => setEditing(false)}>
        <form class="form" onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')).trim(); if (name) edit((x) => { x.name = name; }); setEditing(false); }}>
          <label>Name<input name="name" defaultValue={stack.name} required /></label><button class="btn">Save name</button></form>
        <div class="row"><button class="btn quiet danger" onClick={async () => { if (await ask(`Delete ${stack.name}${n ? ` and its ${plural(n, 'card')}` : ''}?`, 'Delete stack')) { back(); update((s) => { s.stacks = s.stacks.filter((x) => x.id !== stack.id); if (s.target === stack.id) s.target = null; }); } }}>Delete stack</button></div></Sheet>}
    </main>
  );
}
