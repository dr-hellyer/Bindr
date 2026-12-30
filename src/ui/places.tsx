import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { byKey, searchCards, type Card } from '../catalog';
import { copies, lookUp, places, whereIn, type Place } from '../places';
import { state } from '../store';
import { BigPicture, CardImage, CheckPrice, FindCard, PriceLinks, PriceTag, setName, Sheet } from './bits';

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

/** Everything about one card: its finishes, which are held and where, and where to buy one that isn't. */
export function CardSheet({ card, photo, need, openPage, close }: { card: Card; photo?: string; /** a finish still to find */ need: string | null; openPage: OpenPage; close: () => void }) {
  const own = useMemo(() => new Set(places(state, (s) => s.card === card.key).map((p) => p.slot.variant ?? card.variants[0].id)), [state, card]);
  return (
    <Sheet title={card.name} close={close}>
      <div class="detail"><BigPicture card={card} photo={photo} />
        <dl><dt>Set</dt><dd>{setName(card)}</dd><dt>Number</dt><dd>{card.number}</dd>{card.rarity && <><dt>Rarity</dt><dd>{card.rarity}</dd></>}</dl></div>
      <CheckPrice card={card} variant={need ?? card.variants[0].id} />
      <Places card={card} openPage={openPage} />
      <ul class="copies">{card.variants.map((v) => <li class={own.has(v.id) ? 'mine' : ''}><span>{v.label}{own.has(v.id) && <small>You have it</small>}</span><PriceTag slot={{ card: card.key, variant: v.id }} /></li>)}</ul>
      <PriceLinks card={card} variant={card.variants[0].id} />
      {need && <FindCard card={card} variant={need} />}
    </Sheet>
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
      {card && <CardSheet key={card.key} card={card} need={card.variants[0].id} openPage={openPage} close={() => setCard(null)} />}
    </>
  );
}
