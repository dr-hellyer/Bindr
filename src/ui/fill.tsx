import { useState } from 'preact/hooks';
import { byKey } from '../catalog';
import type { Scanned, Seat } from '../fill';
import { spotIn } from '../places';
import { same, state, type Binder, type Slot } from '../store';
import { CardImage, setName, Sheet } from './bits';
import type { OpenPage } from './places';

const cards = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const names = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
const nameIn = ({ slot, card }: Scanned) => card?.name ?? slot?.manual?.name ?? '';
/** The binder that has this card in this finish: this one, or else any. */
export const holder = (slot: Slot, first: Binder | null) => [...(first ? [first] : []), ...state.binders].find((b) => b.pages.some((p) => p.slots.some((s) => s && !s.missing && same({ ...s, note: undefined }, { ...slot, note: undefined }))));

/** Asked when a scanned page has cards that placeholders are waiting for, or that are there already. */
export function FillSheet({ seen, order, seats, home, target, close, fill, page }: {
  seen: Scanned[]; /** as they lie on the page */ order: number[]; seats: Seat[]; /** where the other cards go */ home: Binder; target: Binder | null; close: () => void; fill: (rest: number[]) => void; /** save it as a page of its own */ page: () => void;
}) {
  const seated = new Set(seats.map((s) => s.i)), known = order.filter((i) => seen[i].slot && !seen[i].slot!.missing);
  const rest = known.filter((i) => !seated.has(i)), held = new Map(rest.flatMap((i) => { const b = holder(seen[i].slot!, home); return b ? [[i, b]] : []; }));
  // with nothing to fill this is a page scanned before; otherwise a copy in another binder is likely a second one
  const [on, setOn] = useState(() => new Set(rest.filter((i) => !(seats.length ? held.get(i)?.id === home.id : held.has(i)))));
  const unread = seen.filter((x) => !x.slot).length;
  const per = state.binders.map((b) => ({ b, mine: seats.filter((s) => s.binder === b.id) })).filter((x) => x.mine.length);
  return (
    <Sheet title={seats.length ? `${seats.length} of these ${cards(known.length)} ${seats.length === 1 ? 'has a placeholder' : 'have placeholders'}` : `${held.size} of these ${cards(known.length)} ${held.size === 1 ? 'is' : 'are'} already in ${[...held.values()].every((b) => b.id === home.id) ? home.name : 'your binders'}`} close={close}>
      <div class="fill">
        {per.length > 0 && <ul class="fill-in">{per.map(({ b, mine }) => <li><b>{mine.length} in {b.name}</b><small>{names(mine.map((s) => nameIn(seen[s.i])))}</small></li>)}</ul>}
        {rest.length > 0 && <fieldset><legend>{seats.length ? `Also add to the end of ${home.name}` : `Add to the end of ${home.name}`}</legend>
          {rest.map((i) => <label class="tick"><input type="checkbox" checked={on.has(i)} onChange={() => setOn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; })} />
            <span>{nameIn(seen[i])}<small>{seen[i].card ? `${setName(seen[i].card!)} · ${seen[i].card!.number}` : seen[i].slot!.manual!.set}{held.has(i) && ` · already in ${held.get(i)!.name}`}</small></span></label>)}</fieldset>}
        {unread > 0 && <p class="hint">{unread === 1 ? 'One card was not recognised, so it is' : `${unread} cards were not recognised, so they are`} left out. Close this to choose {unread === 1 ? 'it' : 'them'} first.</p>}
        {(seats.length > 0 || on.size > 0) && <button class="btn wide" onClick={() => fill([...on])}>{!seats.length ? `Add ${cards(on.size)}` : `Fill ${seats.length === 1 ? 'the placeholder' : `${seats.length} placeholders`}${on.size ? ` and add ${on.size}` : ''}`}</button>}
        <button class="btn quiet wide" onClick={page}>{target ? `Save as a new page in ${target.name}` : 'Save as a page in a new binder'}</button>
        {!seats.length && <button class="btn quiet wide" onClick={close}>Don’t save</button>}
      </div>
    </Sheet>
  );
}

/** After filling: which pocket each card went to, to sort the real binder by. */
export function WentTo({ went, close, openPage }: { went: { slot: Slot; binder: string; page: number; at: number }[]; close: () => void; openPage: OpenPage }) {
  return (
    <Sheet title="Where they go" close={close}>
      <ul class="went">{went.map(({ slot, binder, page, at }) => { const b = state.binders.find((x) => x.id === binder), card = byKey.get(slot.card ?? ''); return b && (
        <li><button onClick={() => openPage(binder, page, at)}><span class="thumb"><CardImage card={card} /></span><span><b>{card?.name ?? slot.manual?.name}</b><small>{b.name}, page {page + 1}, {spotIn(b, at)}</small></span></button></li>); })}</ul>
    </Sheet>
  );
}
