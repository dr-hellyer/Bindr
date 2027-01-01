import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey, languageName, nameOf, sets, type Card } from '../catalog';
import { places } from '../places';
import { NATIVE, ownPrice, sourceOf } from '../prices';
import { state, type Slot } from '../store';
import { BigPicture, CardImage, CheckPrice, FindCard, Finishes, PriceLinks, PriceTag, setName } from './bits';
import { OwnPriceBox } from './own';
import { PriceTrend } from './trend';
import { showArtist } from './artists';
import { Places, type OpenPage } from './places';

type Tab = 'yours' | 'prices' | 'info';
export interface Step { prev?: () => void; next?: () => void }

/** One card over the whole screen: its picture, its finishes, and three pages about it. */
export function CardPage({ title, sub, card, slot, photo, change, need, start = 'yours', step = {}, openPage, close, children }: {
  title: string; /** under the name, when there is no card to say it */ sub?: string; card: Card | null; /** the copy looked at */ slot: Slot; photo?: string;
  change?: (variant: string) => void; /** a finish still to find, to be bought */ need?: string | null; /** the page to open on */ start?: Tab;
  /** the cards before and after it */ step?: Step; openPage: OpenPage; close: () => void; /** what can be done with it here */ children?: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null), from = useRef<{ x: number; y: number } | null>(null);
  const [tab, setTab] = useState<Tab>(start);
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => { ref.current?.scrollTo(0, 0); }, [card?.key, slot]);
  const variant = card ? slot.variant ?? card.variants[0].id : '', m = slot.manual;
  const own = card ? new Set(places(state, (s) => s.card === card.key).map((p) => p.slot.variant ?? card.variants[0].id)) : new Set<string>();
  const info: [string, ComponentChildren][] = card ? [['Set', setName(card)], ['Number', card.number], ['Rarity', card.rarity], ['Artist', card.artists.length > 0 && card.artists.map((a) => <button class="text-btn artist" onClick={() => showArtist(a)}>{a}</button>)], ['Printed name', card.printed],
    ['Pokémon', card.dex.map((d) => `${nameOf(d)} (${String(d).padStart(4, '0')})`).join(', ')], ['Language', languageName(card.language)],
    ['Released', sets[card.set].date && new Date(`${sets[card.set].date.padEnd(10, '-01')}T12:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })]]
    : m ? [['Language', m.language], ['Set', m.set || 'Not given'], ['Number', m.number || 'Not given']] : [];
  return (
    <dialog ref={ref} class="sheet card-page" aria-label={title} onClose={(e) => { if (e.target === ref.current) close(); }}
      onKeyDown={(e) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as Element).closest?.('[role=radiogroup]')) return; if (e.key === 'ArrowLeft') step.prev?.(); if (e.key === 'ArrowRight') step.next?.(); }}>
      <header class="top"><button class="back" aria-label="Close" onClick={() => ref.current?.close()}>‹</button>
        <div><h2>{title}</h2><small>{card ? `${setName(card)} · ${card.number}` : sub}</small></div></header>
      <div class="hero" onTouchStart={(e) => { const t = e.touches; from.current = t.length === 1 ? { x: t[0].clientX, y: t[0].clientY } : null; }}
        onTouchEnd={(e) => {
          const a = from.current, t = e.changedTouches[0]; from.current = null;
          if (!a) return;
          const x = t.clientX - a.x, y = t.clientY - a.y;
          if (Math.abs(x) > 45 && Math.abs(x) > 1.5 * Math.abs(y)) (x < 0 ? step.next : step.prev)?.();
        }}>
        {(step.prev || step.next) && <button class="round" aria-label="Card before" disabled={!step.prev} onClick={step.prev}>‹</button>}
        <div class="hero-card">{card ? <BigPicture key={`${card.key} ${photo}`} card={card} photo={photo} /> : <CardImage photo={photo} name={title} />}</div>
        {(step.prev || step.next) && <button class="round" aria-label="Card after" disabled={!step.next} onClick={step.next}>›</button>}
        <PriceTag slot={card ? { card: card.key, variant } : slot} />
      </div>
      <div class="sheet-in">
        {card && <Finishes card={card} value={variant} change={change ?? (() => {})} bare />}
        <div class="either three tabs-in" role="tablist">{([['yours', 'Yours'], ['prices', 'Prices'], ['info', 'Info']] as const).map(([v, text]) =>
          <button role="tab" aria-selected={tab === v} class={tab === v ? 'on' : ''} onClick={() => setTab(v)}>{text}</button>)}</div>
        {tab === 'yours' && <>{card && <Places key={card.key} card={card} openPage={openPage} />}{children}</>}
        {tab === 'prices' && (card ? <>
          <PriceTrend card={card} variant={variant} />
          <CheckPrice card={card} variant={variant} />
          <OwnPriceBox card={card} variant={variant} />
          <ul class="copies">{card.variants.map((v) => <li class={own.has(v.id) ? 'mine' : ''}><span>{v.label}{own.has(v.id) && <small>You have it</small>}</span><PriceTag slot={{ card: card.key, variant: v.id }} /></li>)}</ul>
          <p class="hint">{sourceOf(card) === 'tcgplayer' ? 'TCGplayer market price, from US sales' : 'Cardmarket trend, from European sales'}{NATIVE[sourceOf(card)] === state.currency ? '' : `, converted to ${state.currency}`}.{card.variants.some((v) => ownPrice(card, v.id)) && ' A white tag is a price you set.'}</p>
          <PriceLinks card={card} variant={variant} />
          {need && <FindCard card={card} variant={change ? variant : need} />}</> : <dl class="solo"><dt>Price</dt><dd><PriceTag slot={slot} /></dd></dl>)}
        {tab === 'info' && <dl class="solo">{info.filter(([, v]) => v).map(([k, v]) => <><dt>{k}</dt><dd>{v}</dd></>)}</dl>}
      </div>
    </dialog>
  );
}

/** Steps through a list from where it is now. */
export function stepIn<T>(list: T[], at: number, go: (x: T) => void): Step {
  return { prev: at > 0 ? () => go(list[at - 1]) : undefined, next: at >= 0 && at < list.length - 1 ? () => go(list[at + 1]) : undefined };
}
export const cardOf = (s?: Slot | null) => byKey.get(s?.card ?? s?.want ?? '') ?? null;
