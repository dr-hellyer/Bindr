// A price of one's own for a card, such as what it sells for where one lives.
import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../catalog';
import { marketPrice, money, ownPrice, setOwnPrice } from '../prices';
import { state } from '../store';
import { amount } from './note';

const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function OwnPriceBox({ card, variant }: { card: Card; variant: string }) {
  const own = ownPrice(card, variant), market = marketPrice(card, variant), finish = card.variants.length > 1 ? card.variants.find((v) => v.id === variant)?.label : undefined;
  const [text, setText] = useState(''), [open, setOpen] = useState(false), typed = amount(text);
  useEffect(() => { setOpen(false); setText(''); }, [card, variant]);
  if (own && !open) return (
    <div class="own-price"><p><b>Your price: {money(own)}</b><small>{finish && `${finish} · `}Set {day(own.day)}{market && ` · Market ${money(market)}`}</small></p>
      <div class="row"><button class="btn quiet" onClick={() => { setText(String(own.amount)); setOpen(true); }}>Change</button><button class="btn quiet" onClick={() => setOwnPrice(card, variant, null)}>Use market price</button></div></div>
  );
  return (
    <form class="own-price" onSubmit={(e) => { e.preventDefault(); if (typed === undefined) return; setOwnPrice(card, variant, typed); setOpen(false); setText(''); }}>
      <label>Set your own price ({state.currency})<span class="row"><input inputMode="decimal" autocomplete="off" placeholder="Price for one" value={text} onInput={(e) => setText(e.currentTarget.value)} /><button class="btn" disabled={typed === undefined}>Save</button></span></label>
      <p class="hint">Used for every {finish ? `${finish.toLowerCase()} copy` : 'copy'} of this card, and in your totals.</p>
    </form>
  );
}
