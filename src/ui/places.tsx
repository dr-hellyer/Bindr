import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { byKey, searchCards, type Card } from '../catalog';
import { copies, lookUp, places, whereIn, type Place } from '../places';
import { state } from '../store';
import { AddTo } from './binders';
import { CardImage, setName } from './bits';
import { CardPage, stepIn } from './card';
import { Said, type Note } from './stacks';

/** Opens a binder at a page, or a stack, pointing out one card in it if given. */
export type OpenPage = (id: string, page: number, at?: number) => void;

const Row = ({ p, go, children }: { p: Place; go: () => void; children?: ComponentChildren }) => (
  <li><button onClick={go}>{children}
    <span class="about"><b>{(p.binder ?? p.stack).name}</b><small class="spot">{whereIn(p)}</small></span>
    {p.binder ? <span class="map" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${p.binder.cols}, 6px)` }}>
      {Array.from({ length: p.binder.rows * p.binder.cols }, (_, i) => <i class={i === p.at ? 'on' : ''} />)}</span> : <span class="pile">×{p.count}</span>}</button></li>
);

/** Where the copies of one card are, folded away until asked for. Nothing if none are held. */
export function Places({ card, openPage, open }: { card: Card; openPage: OpenPage; open?: boolean }) {
  const list = useMemo(() => places(state, (s) => s.card === card.key), [state, card]), n = copies(list);
  if (!n) return null;
  return (
    <details class="places" open={open}><summary><b>Where it is</b><small>{n === 1 ? '1 copy' : `${n} copies`}</small></summary>
      <ul>{list.map((p) => { const v = card.variants.length > 1 && card.variants.find((x) => x.id === (p.slot.variant ?? card.variants[0].id)); return (
        <Row p={p} go={() => openPage((p.binder ?? p.stack).id, p.page, p.at)}>{v && <em>{v.label}</em>}</Row>); })}</ul></details>
  );
}

/** A card looked up anywhere but in its own pocket: which copies are held and where, and where to buy one that isn't. */
export function CardSheet({ card, photo, need, list, show, openPage, close }: { card: Card; photo?: string; /** a finish still to find */ need: string | null; /** the cards beside it, to swipe through */ list?: Card[]; show?: (c: Card) => void; openPage: OpenPage; close: () => void }) {
  const [variant, setVariant] = useState(need ?? card.variants[0].id), [adding, setAdding] = useState(false), [note, setNote] = useState<Note | null>(null);
  useEffect(() => { setVariant(need ?? card.variants[0].id); setNote(null); }, [card]);
  const mine = places(state, (s) => s.card === card.key).length > 0, slot = { card: card.key, variant };
  return (
    <CardPage title={card.name} card={card} slot={slot} photo={photo} change={setVariant} need={need} start={mine ? 'yours' : 'prices'} openPage={openPage} close={close}
      step={list && show ? stepIn(list, list.indexOf(card), show) : undefined}>
      {!mine && <p class="hint">You don’t have this card yet.</p>}
      <button class="btn wide" onClick={() => setAdding(true)}>Add to a binder or stack</button>
      {adding && <AddTo card={card} slot={slot} photo={Promise.resolve(undefined)} close={() => setAdding(false)} done={(text, id, page) => { setAdding(false); setNote({ text, go: () => openPage(id, page) }); }} />}
      <Said note={note} clear={() => setNote(null)} />
    </CardPage>
  );
}

const MOST = 60;
/** Search across every binder and stack; what it is given shows while nothing is typed. */
export function LookUp({ openPage, children, every }: { openPage: OpenPage; children: ComponentChildren; /** search the cards not held too */ every?: boolean }) {
  const [text, setText] = useState('');
  const list = useMemo(() => lookUp(state, text), [state, text]);
  const [card, setCard] = useState<Card | null>(null);
  const label = every ? 'Search every card' : 'Find any card you have';
  const others = useMemo(() => {
    if (!every || !text.trim()) return [];
    const mine = new Set(places(state, () => true).map((p) => p.slot.card));
    return searchCards(text, null, null).filter((c) => !mine.has(c.key));
  }, [every, text, state]);
  return (
    <>
      <input type="search" class="look-up" placeholder={label} aria-label={label} value={text} onInput={(e) => setText(e.currentTarget.value)} />
      {!text.trim() ? children : !list.length && !others.length ? <p class="count">{every ? 'No card matches that.' : 'None of your cards match that.'}</p> : <>
        {(list.length > 0 || !every) && <p class="count" role="status">{every && 'You have '}{copies(list)} {copies(list) === 1 ? 'card' : 'cards'}{list.length > MOST && `, showing the first ${MOST}. Type more to narrow it down.`}</p>}
        <section class="places found-cards"><ul>{list.slice(0, MOST).map((p) => { const c = byKey.get(p.slot.card ?? ''); return (
          <Row p={p} go={() => openPage((p.binder ?? p.stack).id, p.page, p.at)}>
            <span class="thumb"><CardImage card={c} photo={p.slot.photo} name={p.slot.manual?.name} /></span>
            <span class="who-is"><b>{c?.name ?? p.slot.manual?.name}</b><small>{c ? `${setName(c)} · ${c.number}${c.variants.length > 1 ? ` · ${c.variants.find((v) => v.id === p.slot.variant)?.label ?? c.variants[0].label}` : ''}` : p.slot.manual?.set}</small></span></Row>); })}</ul></section>
        {others.length > 0 && <><p class="count">{others.length.toLocaleString()} {others.length === 1 ? 'card' : 'cards'} you don’t have{others.length > MOST && `, showing the first ${MOST}`}</p>
          <div class="pick-grid">{others.slice(0, MOST).map((c) => <button key={c.key} onClick={() => setCard(c)} aria-label={`${c.name}, ${setName(c)}, missing`}><CardImage card={c} dim /><small>{setName(c)} · {c.number}</small></button>)}</div></>}</>}
      {card && <CardSheet card={card} list={others.slice(0, MOST)} show={setCard} need={card.variants[0].id} openPage={openPage} close={() => setCard(null)} />}
    </>
  );
}
