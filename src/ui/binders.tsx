import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey, nameOf, type Card } from '../catalog';
import { dexOf, spotFor } from '../order';
import { slotPrice, total } from '../prices';
import { addBinder, emptyPage, held, pile, plan, resized, state, update, type Binder, type Slot } from '../store';
import { SIZES } from '../vision/grid';
import { GoalBox } from './goal';
import { Swipe } from './swipe';
import { CardImage, PriceTag, Sheet } from './bits';
import { CardPage, stepIn } from './card';
import { ChooseCover, CoverArt } from './cover';
import { NoteBox } from './note';
import { HeldValue } from './trend';
import { keepPhotos } from '../photos';
import { spotIn } from '../places';
import { LookUp, type OpenPage } from './places';
import { NewStack, PickStack, Said, size, StackList, type Note, StackView, stackWorth } from './stacks';
import { ask } from './ask';
import { Picker } from './picker';

type Open = { binder: string; page: number; /** a pocket to point out */ at?: number } | null;
const slotsOf = (b: Binder) => b.pages.flatMap((p) => p.slots).filter((s): s is Slot => !!s && !s.missing);
const toFind = (b: Binder) => b.pages.reduce((n, p) => n + p.slots.filter((s) => s?.missing).length, 0);
export const worth = (slots: (Slot | null)[]) => total(slots.filter((s) => s && !s.missing).map((s) => slotPrice(s, (k) => byKey.get(k))));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

type Size = { rows: number; cols: number };
const isStandard = (s: Size) => SIZES.some(([c, r]) => c === s.cols && r === s.rows);

function Shapes({ size, change }: { size: Size; change: (s: Size) => void }) {
  const [custom, setCustom] = useState(!isStandard(size));
  const number = (label: string, key: 'cols' | 'rows') => (
    <label>{label}<input type="number" min="1" max="10" inputMode="numeric" value={size[key]}
      onChange={(e) => change({ ...size, [key]: Math.max(1, Math.min(10, Math.round(+e.currentTarget.value) || 1)) })} /></label>);
  return (
    <>
      <div class="shapes">{SIZES.map(([c, r]) => { const on = !custom && size.cols === c && size.rows === r; return (
        <label class={on ? 'on' : ''}><input type="radio" name="shape" checked={on} onChange={() => { setCustom(false); change({ rows: r, cols: c }); }} />
          <span class="mini" style={{ gridTemplateColumns: `repeat(${c}, 7px)` }}>{Array.from({ length: c * r }, () => <i />)}</span>{c} × {r}</label>); })}
        <label class={custom ? 'on' : ''}><input type="radio" name="shape" checked={custom} onChange={() => setCustom(true)} />Other</label>
      </div>
      {custom && <div class="filters">{number('Across', 'cols')}{number('Down', 'rows')}</div>}
    </>
  );
}

export function NewBinder({ close, done, size, name, note }: { close: () => void; done: (id: string) => void; size?: Size; name?: string; note?: string }) {
  const [shape, setShape] = useState<Size>(size ?? { rows: 3, cols: 3 });
  return (
    <Sheet title="New binder" close={close}>
      <form class="form" onSubmit={(e) => {
        e.preventDefault();
        done(addBinder(String(new FormData(e.currentTarget).get('name') ?? ''), shape.rows, shape.cols));
      }}>
        <label>Name<input name="name" defaultValue={name} placeholder={`Binder ${state.binders.length + 1}`} autocomplete="off" /></label>
        <fieldset><legend>Pockets on a page{size ? ' (detected from your scan)' : ''}</legend><Shapes size={shape} change={setShape} /></fieldset>
        {note && <p class="hint">{note}</p>}
        <button class="btn">Create binder</button>
      </form>
    </Sheet>
  );
}

function Resize({ binder, done }: { binder: Binder; done: () => void }) {
  const [shape, setShape] = useState<Size>({ rows: binder.rows, cols: binder.cols });
  const same = shape.rows === binder.rows && shape.cols === binder.cols;
  return (
    <fieldset class="resize"><legend>Pockets on a page</legend><Shapes size={shape} change={setShape} />
      {!same && <button class="btn wide" onClick={async () => {
        const { lost } = resized(binder, shape.rows, shape.cols);
        if (lost && !(await ask(`${plural(lost, 'card')} will not fit and will be removed.`, 'Change size'))) return;
        update((s) => { const i = s.binders.findIndex((b) => b.id === binder.id); s.binders[i] = resized(s.binders[i], shape.rows, shape.cols).binder; });
        done();
      }}>Change to {shape.cols} × {shape.rows}</button>}
    </fieldset>
  );
}

/** Asked when a scanned page has more pockets than the binder it was headed for. */
export function WrongSize({ binder, size, close, use, make }: { binder: Binder; size: Size; close: () => void; use: (id: string) => void; make: () => void }) {
  const fits = state.binders.filter((b) => b.id !== binder.id && b.rows >= size.rows && b.cols >= size.cols);
  return (
    <Sheet title={`This page is ${size.cols} × ${size.rows}`} close={close}>
      <p class="hint">{binder.name} has {binder.cols} × {binder.rows} pages, so some cards would not fit.</p>
      <div class="choices">
        <button class="btn" onClick={make}>New {size.cols} × {size.rows} binder</button>
        {fits.map((b) => <button class="btn quiet" onClick={() => use(b.id)}>Save to {b.name} ({b.cols} × {b.rows})</button>)}
        <button class="btn quiet" onClick={() => {
          const rows = Math.max(size.rows, binder.rows), cols = Math.max(size.cols, binder.cols);
          update((s) => { const i = s.binders.findIndex((b) => b.id === binder.id); s.binders[i] = resized(s.binders[i], rows, cols).binder; });
          use(binder.id);
        }}>Change {binder.name} to {Math.max(size.cols, binder.cols)} × {Math.max(size.rows, binder.rows)}</button>
      </div>
    </Sheet>
  );
}

type Spot = { page: number; at: number };
/** Puts one card in the pocket chosen, or else where it belongs in the binder (see spotFor). */
export async function placeCard(id: string, card: Card | null, slot: Slot, photo: Promise<Blob | undefined>, to?: Spot): Promise<{ text: string; page: number }> {
  const blob = await photo, own = blob ? crypto.randomUUID() : undefined;
  if (blob) await keepPhotos(new Map([[own!, blob]]));
  let page = 0, text = '';
  update((s) => {
    const b = s.binders.find((x) => x.id === id)!, spot = to ?? spotFor(b, card, slot.variant);
    while (spot.page >= b.pages.length) b.pages.push(emptyPage(b));
    const kept = b.pages[spot.page].slots[spot.at]?.missing;
    b.pages[spot.page].slots[spot.at] = { ...slot, ...(own ? { photo: own } : {}) };
    page = spot.page;
    const name = card?.name ?? slot.manual!.name;
    text = kept ? `${name} replaced its placeholder on page ${page + 1} of ${b.name}.` : `Added ${name} to page ${page + 1} of ${b.name}, pocket ${spot.at + 1}.`;
  });
  return { text, page };
}

/** The binder's pages, to tap the pocket a card goes in. Opens at the one it would get by itself. */
function PocketPicker({ binder, card, slot, close, put }: { binder: Binder; card: Card | null; slot: Slot; close: () => void; put: (to: Spot) => Promise<void> }) {
  const [best] = useState(() => spotFor(binder, card, slot.variant));
  const [page, setPage] = useState(best.page);
  const busy = useRef(false);
  const count = binder.pages.length, fresh = emptyPage(binder), name = card?.name ?? slot.manual!.name;
  const choose = async (to: Spot) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const there = binder.pages[to.page]?.slots[to.at], old = there?.card ? byKey.get(there.card)?.name : there?.manual?.name;
      if (there && !there.missing && !(await ask(`This pocket holds ${old ?? 'a card that was not recognised'}. Put ${name} there instead?`, 'Replace it'))) return;
      await put(to);
    } finally { busy.current = false; }
  };
  return (
    <Sheet title={`Where does ${name} go?`} close={close}>
      <button class="btn to wide" onClick={() => choose(best)}>{best.why === 'kept' ? 'Replace its placeholder' : best.why === 'free' ? 'Use the first empty pocket' : 'Start a new page'}
        <small>{binder.name}, page {best.page + 1}, pocket {best.at + 1}</small></button>
      <p class="hint pocket-hint">Or tap any pocket. Swipe for other pages.</p>
      <div class="pager"><label class="jump"><b>{page < count ? `Page ${page + 1}` : 'New page'}</b>{page < count && ` of ${count}`}
        <select aria-label="Go to page" value={page} onChange={(e) => setPage(+e.currentTarget.value)}>
          {binder.pages.map((_, n) => <option value={n}>Page {n + 1}</option>)}<option value={count}>New page</option></select></label></div>
      <Swipe page={page} count={count + 1} go={setPage} panel={(n) => { const dex = dexOf(binder, n); return (
        <div class="sleeve"><div class="pockets choose" style={{ gridTemplateColumns: `repeat(${binder.cols}, 1fr)` }}>
          {(binder.pages[n] ?? fresh).slots.map((s, i) => {
            const c = byKey.get(s?.card ?? s?.want ?? ''), who = c?.name ?? s?.manual?.name ?? (s?.missing ? nameOf(s.dex ?? dex(i)) : undefined), mine = n === best.page && i === best.at;
            return <button class={`pocket${s?.missing ? ' kept' : ''}${mine ? ' best' : ''}`} onClick={() => choose({ page: n, at: i })}
              aria-label={`Pocket ${i + 1}: ${!s ? 'empty' : s.missing ? `kept for ${who ?? 'a card to find'}` : who ?? 'not recognised'}${mine ? ', suggested' : ''}`}>
              {s ? <CardImage card={c} photo={s.photo} name={who} dex={c ? undefined : s.missing ? s.dex ?? dex(i) : null} dim={s.missing} /> : <span class="art hole">{i + 1}</span>}</button>; })}
        </div></div>); }} />
    </Sheet>
  );
}

/** Puts one scanned card into a binder, whatever else is on the page it was seen on. */
export function AddTo({ card, slot, photo, start, not, close, done }: {
  /** a stack it is being taken out of */ not?: string;
  /** the binder, when it is already chosen */ start?: string;
  card: Card | null; slot: Slot; photo: Promise<Blob | undefined>; close: () => void; done: (text: string, binder: string, page: number) => void;
}) {
  const [making, setMaking] = useState(false);
  const [stacking, setStacking] = useState(false);
  const [into, setInto] = useState(start ?? '');
  const binder = state.binders.find((b) => b.id === into);
  if (making) return <NewBinder close={() => setMaking(false)} done={(id) => { setMaking(false); setInto(id); }} />;
  if (binder) return <PocketPicker key={into} binder={binder} card={card} slot={slot} close={close} put={async (to) => {
    const at = await placeCard(into, card, slot, photo, to);
    done(at.text, into, at.page);
  }} />;
  const list = state.binders.map((b) => ({ b, spot: spotFor(b, card, slot.variant), have: card ? slotsOf(b).filter((s) => s.card === card.key).length : 0 }));
  list.sort((x, y) => Number(y.spot.why === 'kept') - Number(x.spot.why === 'kept'));
  const stacks = state.stacks.filter((x) => x.id !== not), stackIt = (id: string) => done(toStack(id, [slot]), id, 0);
  if (stacking) return <NewStack close={() => setStacking(false)} done={stackIt} />;
  return (
    <Sheet title={`Add ${card?.name ?? slot.manual!.name}`} close={close}>
      <div class="choices">
        {list.map(({ b, spot, have }) => <button class="btn quiet to" onClick={() => setInto(b.id)}><b>{b.name}</b>
          <small>{spot.why === 'kept' ? `Replaces its placeholder, page ${spot.page + 1}` : spot.why === 'free' ? `First empty pocket, page ${spot.page + 1}` : 'Starts a new page'}{have > 0 && ` · you have ${have}`}</small></button>)}
        <button class={list.length ? 'btn quiet' : 'btn'} onClick={() => setMaking(true)}>New binder</button>
      </div>
      <h3 class="or-stack">Or a stack</h3><div class="choices">
        {stacks.map((x) => <button class="btn quiet to" onClick={() => stackIt(x.id)}><b>{x.name}</b><small>{plural(size(x), 'card')}</small></button>)}
        <button class="btn quiet" onClick={() => setStacking(true)}>New stack</button></div>
    </Sheet>
  );
}

/** Adds cards to a stack and says so. */
export function toStack(id: string, slots: Slot[]): string {
  let text = '';
  update((s) => { const x = s.stacks.find((y) => y.id === id)!; pile(x, slots); s.target = id;
    text = `Added ${slots.length === 1 ? byKey.get(slots[0].card ?? '')?.name ?? slots[0].manual?.name : plural(slots.length, 'card')} to ${x.name}.`; });
  return text;
}

/** What the cards still to find would cost, where it is known which cards they are. */
const toBuy = (b: Binder) => {
  const prices = b.pages.flatMap((p) => p.slots).filter((s) => s?.missing && s.want).map((s) => slotPrice({ card: s!.want, variant: s!.variant }, (k) => byKey.get(k)));
  return prices.some(Boolean) ? total(prices).text : '';
};

/** Binders as things to tap: covers side by side, or in rows. */
export function Shelf({ list, open, rows }: { list: Binder[]; open: (id: string) => void; rows?: boolean }) {
  return (
      <ul class={`shelf${rows ? '' : ' tiles'}`}>
        {list.map((b) => { const s = slotsOf(b), find = toFind(b), buy = toBuy(b); return (
          <li key={b.id}><button onClick={() => open(b.id)}>
            <CoverArt binder={b} />
            <span class="about"><b>{b.name}</b><small>{plural(s.length, 'card')} · {plural(b.pages.length, 'page')}</small>
              {find > 0 && <><span class="bar"><i style={{ width: `${(s.length / (s.length + find)) * 100}%` }} /></span><small>{find.toLocaleString()} to find{buy && `, ${buy}`}</small></>}</span>
            <span class="price">{s.length ? worth(s).text : ''}</span>
          </button></li>); })}
      </ul>
  );
}

export function Binders({ open, setOpen, scan }: { open: Open; setOpen: (o: Open) => void; scan: () => void }) {
  const [adding, setAdding] = useState(false);
  const openPage: OpenPage = (id, page, at) => setOpen({ binder: id, page, at });
  const binder = open && state.binders.find((b) => b.id === open.binder);
  if (binder) return <BinderView key={binder.id} binder={binder} page={Math.min(open!.page, binder.pages.length)} spot={open!.at}
    go={(page) => setOpen({ binder: binder.id, page })} back={() => setOpen(null)} openPage={openPage} />;
  const stack = open && state.stacks.find((x) => x.id === open.binder);
  if (stack) return <StackView key={stack.id} stack={stack} spot={open!.at} back={() => { setOpen(null); update((s) => { s.shelf = 'stacks'; }); }} scan={scan} openPage={openPage} />;
  const stacks = state.shelf === 'stacks', any = held(state).length > 0;
  const all = state.binders.flatMap(slotsOf), sum = stacks ? stackWorth(state.stacks) : worth(all), n = stacks ? state.stacks.reduce((m, x) => m + size(x), 0) : all.length;
  const add = stacks ? 'New stack' : 'New binder';
  const shelf = stacks ? <StackList open={(id) => openPage(id, 0)} /> : <Shelf list={state.binders} open={(id) => setOpen({ binder: id, page: 0 })} />;
  return (
    <main class="screen">
      <header class="top"><h1>{stacks ? 'Stacks' : 'Binders'}</h1><button class="btn small" onClick={() => setAdding(true)}>{add}</button></header>
      <div class="either by" role="radiogroup" aria-label="Show">{([['binders', 'Binders'], ['stacks', 'Stacks']] as const).map(([v, text]) =>
        <button role="radio" aria-checked={state.shelf === v} class={state.shelf === v ? 'on' : ''} onClick={() => update((s) => { s.shelf = v; })}>{text}</button>)}</div>
      {n > 0 && <p class="worth"><b>{sum.text}</b> across {plural(n, 'card')}{sum.missing > 0 && `, ${sum.missing} without a price`}</p>}
      {stacks && !state.stacks.length && <div class="empty"><p>Stacks are for cards that aren’t in a binder: bulk boxes, doubles, trades. Scan cards in, and Bindr counts and prices the pile.</p>
        <button class="btn" onClick={() => setAdding(true)}>New stack</button></div>}
      {!stacks && !state.binders.length && <div class="empty"><p>No binders yet. Scan a page to start one, or create an empty binder and fill its pockets yourself.</p>
        <button class="btn" onClick={() => setAdding(true)}>New binder</button></div>}
      {any ? <LookUp openPage={openPage}>{shelf}</LookUp> : shelf}
      {adding && stacks && <NewStack close={() => setAdding(false)} done={(id) => { setAdding(false); openPage(id, 0); }} />}
      {adding && !stacks && <NewBinder close={() => setAdding(false)} done={(id) => {
        update((s) => { const b = s.binders.find((x) => x.id === id)!; b.pages.push(emptyPage(b)); });
        setAdding(false); setOpen({ binder: id, page: 0 });
      }} />}
    </main>
  );
}

function BinderView({ binder, page, spot, go, back, openPage }: { openPage: OpenPage; binder: Binder; page: number; spot?: number; go: (p: number) => void; back: () => void }) {
  useEffect(() => { if (spot !== undefined) document.querySelector('.pocket.here')?.scrollIntoView({ block: 'center' }); }, [spot, page]);
  const [slotAt, setSlotAt] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const [moving, setMoving] = useState<{ page: number; at: number } | null>(null);
  const [stacking, setStacking] = useState<{ at: number; slot: Slot; /** where scans go: moving a card doesn't change that */ aim: string | null } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [covering, setCovering] = useState(false);
  // one past the last page is the place to add another
  const count = binder.pages.length, onPage = page < count;
  const slots = binder.pages[page]?.slots ?? [];
  const edit = (f: (b: Binder) => void) => update((s) => f(s.binders.find((b) => b.id === binder.id)!));
  const put = (at: number, slot: Slot | null) => edit((b) => { b.pages[page].slots[at] = slot; });
  const tap = (i: number) => {
    if (moving) {
      edit((b) => {
        const from = b.pages[moving.page].slots, to = b.pages[page].slots, held = from[moving.at];
        from[moving.at] = to[i]; to[i] = held;
      });
      setMoving(null);
    } else if (slots[i]?.card || slots[i]?.manual || slots[i]?.want) setSlotAt(i); else setPicking(i);
  };
  /** every pocket that opens as a card, in order */
  const filled = binder.pages.flatMap((p, n) => p.slots.flatMap((s, i): [number, number][] => (s?.card || s?.manual || s?.want ? [[n, i]] : [])));
  const missing = binder.pages.map((p) => p.slots.filter((s) => s?.missing).length);
  const open = slotAt === null ? null : slots[slotAt];
  const card = byKey.get(open?.card ?? open?.want ?? '');
  /** Keeps pockets for these cards, from this one on, and turns to where they start. */
  const keep = (at: number, keys: string[]) => { edit((b) => {
    if (picking !== null && b.pages[page].slots[at]?.missing) b.pages[page].slots[at] = null; // choosing again for this pocket
    plan(b, page, at, keys);
  }); setPicking(null); setPlanning(false); };
  /** Out of its pocket and into a stack, with a way back. */
  const stackIt = (id: string) => {
    const { at, slot, aim } = stacking!, name = byKey.get(slot.card ?? '')?.name ?? slot.manual!.name;
    const pocket = (s: typeof state) => s.binders.find((b) => b.id === binder.id)?.pages[page]?.slots;
    update((s) => { pile(s.stacks.find((x) => x.id === id)!, [slot]); pocket(s)![at] = null; s.target = aim; });
    setStacking(null);
    setNote({ text: `Moved ${name} to ${state.stacks.find((x) => x.id === id)!.name}.`, go: () => openPage(id, 0), undo: () => update((s) => {
      const slots = pocket(s), x = s.stacks.find((y) => y.id === id);
      if (!slots || slots[at] || !x) return; // the pocket has been filled since
      slots[at] = slot; pile(x, [slot], -1);
    }) });
  };
  return (
    <main class="screen">
      <header class="top"><button class="back" onClick={back} aria-label="All binders">‹</button><h1>{binder.name}</h1>
        <button class="btn quiet small" onClick={() => setEditing(true)}>Edit</button></header>
      <GoalBox binder={binder} />
      <HeldValue slots={slotsOf(binder)} where="binder" />
      <div class="pager">
        {onPage ? <label class="jump"><b>Page {page + 1}</b> of {count}
          <select aria-label="Go to page" value={page} onChange={(e) => go(+e.currentTarget.value)}>
            {binder.pages.map((_, n) => <option value={n}>Page {n + 1}</option>)}</select></label> : <b>New page</b>}
        {onPage && <em>{worth(slots).text}</em>}
        {onPage && missing[page] > 0 && <span class="to-find">{missing[page]} to find</span>}
      </div>
      {count > 0 && count <= 15 && <div class="dots" aria-hidden="true">{binder.pages.map((_, n) => <i class={n === page ? 'on' : ''} />)}<i class={`plus${onPage ? '' : ' on'}`}>+</i></div>}
      {moving && <p class="moving">Tap the pocket to move it to, on this page or another. <button class="text-btn" onClick={() => setMoving(null)}>Cancel</button></p>}
      <Swipe page={page} count={count + 1} go={go} panel={(n) => { const order = dexOf(binder, n), dex = (i: number) => binder.pages[n].slots[i]?.dex ?? order(i); return n === count
        ? <button class="sleeve add-page" onClick={() => edit((b) => { b.pages.push(emptyPage(b)); })}><span>+</span>Add a page</button>
        : <div class="sleeve"><div class="pockets" style={{ gridTemplateColumns: `repeat(${binder.cols}, 1fr)` }}>
          {binder.pages[n].slots.map((s, i) => { const c = s?.card ? byKey.get(s.card) : undefined, want = s?.want ? byKey.get(s.want) : undefined; const v = c?.variants.find((x) => x.id === s!.variant); return (
            <button class={`pocket${n === page && i === spot ? ' here' : ''}${moving?.page === n && moving.at === i ? ' held' : ''}${s?.missing ? ' kept' : ''}`} onClick={() => tap(i)}
              aria-label={c ? `${c.name}, ${v?.label}` : s?.manual ? s.manual.name : s?.missing ? `Still to find${want || nameOf(dex(i)) ? `: ${want?.name ?? nameOf(dex(i))}${want && s.variant ? `, ${want.variants.find((x) => x.id === s.variant)?.label}` : ''}` : ''}` : s ? 'Not recognised' : `Empty pocket ${i + 1}`}>
              {s ? <CardImage card={c ?? want} photo={s.photo} name={s.manual?.name ?? (s.missing ? nameOf(dex(i)) : undefined)} dex={c || want ? undefined : s.missing ? dex(i) : null} dim={s.missing} /> : <span class="art hole">+</span>}
              {v?.foil && <span class={`foil ${v.foil}`} aria-hidden="true" />}
              {/* the picture says which card it is: its finish and set are a tap away */}
              {s && <span class="under">{c || s.manual ? state.tags && <PriceTag slot={s} /> : want ? state.tags && <span class="need"><PriceTag slot={{ card: want.key, variant: s.variant }} /></span> : !s.missing && <small>Tap to choose</small>}</span>}
            </button>); })}
        </div></div>; }} />
      <button class="btn quiet wide" onClick={() => setPlanning(true)}>Add placeholders</button>
      {planning && <Picker planning close={() => setPlanning(false)} plan={(keys) => keep(0, keys)} pick={() => {}} />}
      {open && slotAt !== null && (
        <CardPage title={card?.name ?? open.manual?.name ?? 'Still to find'} sub={open.manual?.set} card={card ?? null} slot={open} photo={open.photo} change={(variant) => put(slotAt, { ...open, variant })}
          need={open.missing && card ? open.variant ?? card.variants[0].id : null} openPage={openPage} close={() => setSlotAt(null)}
          step={stepIn(filled, filled.findIndex(([n, i]) => n === page && i === slotAt), ([n, i]) => { if (n !== page) go(n); setSlotAt(i); })}>
          <p class="in-pocket">{binder.name}, page {page + 1}, {spotIn(binder, slotAt)}</p>
          {!open.missing && (open.card || open.manual) && <NoteBox key={`${page} ${slotAt} ${open.card}`} slot={open} save={(was, note) => edit((b) => {
            const s = b.pages[page]?.slots[slotAt]; if (!s || s.missing || s.card !== was.card || s.manual?.name !== was.manual?.name) return;
            if (note) s.note = note; else delete s.note;
          })} />}
          {open.missing && <p class="hint">This pocket is kept for a card you are still looking for.</p>}
          {open.want && <button class="btn wide gap" onClick={() => { put(slotAt, { card: open.want, variant: open.variant ?? card?.variants[0].id }); setSlotAt(null); }}>I have it now</button>}
          <div class="row">
            <button class="btn quiet" onClick={() => { setPicking(slotAt); setSlotAt(null); }}>Change card</button>
            <button class="btn quiet" onClick={() => { setMoving({ page, at: slotAt }); setSlotAt(null); }}>Move</button>
            {!open.missing && (open.card || open.manual) && <button class="btn quiet" onClick={() => { setStacking({ at: slotAt, slot: open, aim: state.target }); setSlotAt(null); }}>Move to a stack</button>}
            <button class="btn quiet danger" onClick={() => { put(slotAt, null); setSlotAt(null); }}>Remove</button>
          </div>
        </CardPage>)}
      {stacking && <PickStack name={byKey.get(stacking.slot.card ?? '')?.name ?? stacking.slot.manual!.name} close={() => setStacking(null)} done={stackIt} />}
      <Said note={note} clear={() => setNote(null)} />
      {picking !== null && <Picker planning={!!slots[picking]?.want} plan={(keys) => keep(picking, keys)} dex={(() => { const s = slots[picking], d = s?.missing ? s.dex ?? dexOf(binder, page)(picking) : null; return nameOf(d) ? d : null; })()} close={() => setPicking(null)} pick={(s) => { const photo = slots[picking]?.missing ? undefined : slots[picking]?.photo; const note = slots[picking]?.note; put(picking, { ...s, ...(photo && { photo }), ...(note && { note }) }); setPicking(null); }}
        remove={slots[picking] && !slots[picking]!.card && !slots[picking]!.manual ? () => { put(picking, null); setPicking(null); } : undefined} />}
      {editing && <Sheet title="Edit binder" close={() => setEditing(false)}>
        <form class="form" onSubmit={(e) => { e.preventDefault(); const n = String(new FormData(e.currentTarget).get('name')).trim(); if (n) edit((b) => { b.name = n; }); setEditing(false); }}>
          <label>Name<input name="name" value={binder.name} required /></label><button class="btn">Save name</button></form>
        <button class="cover-row" onClick={() => { setEditing(false); setCovering(true); }}><CoverArt binder={binder} /><b>Change cover</b><span aria-hidden="true">›</span></button>
        <Resize binder={binder} done={() => setEditing(false)} />
        <div class="row">
          {onPage && <button class="btn quiet danger" onClick={async () => { if (await ask(`Delete page ${page + 1} and its cards?`, 'Delete page')) { edit((b) => { b.pages.splice(page, 1); }); go(Math.max(0, page - 1)); setEditing(false); } }}>Delete page {page + 1}</button>}
          <button class="btn quiet danger" onClick={async () => { if (await ask(`Delete ${binder.name} and all its pages?`, 'Delete binder')) { back(); update((s) => { s.binders = s.binders.filter((b) => b.id !== binder.id); if (s.target === binder.id) s.target = null; }); } }}>Delete binder</button>
        </div></Sheet>}
      {covering && <ChooseCover binder={binder} close={() => setCovering(false)} />}
    </main>
  );
}
