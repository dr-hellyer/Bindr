import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { byKey, languageName, languageTag, picture, pictures, sets, type Card } from '../catalog';
import { money, slotPrice } from '../prices';
import { usePhoto } from '../photos';
import type { Slot } from '../store';

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title} onClose={close}
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div class="sheet-in">
        <header><h2>{title}</h2><button class="x" aria-label="Close" onClick={() => ref.current?.close()}>✕</button></header>
        {children}
      </div>
    </dialog>
  );
}

/** The card's own picture, else the one cut from the person's scan. */
export function CardImage({ card, dim, photo, name }: { card?: Card; dim?: boolean; photo?: string; name?: string }) {
  const id = card?.picture ?? '', known = pictures.has(id) || !!(id && picture(id));
  const mine = usePhoto(known ? undefined : photo);
  return (
    <span class={`art${dim ? ' dim' : ''}`}>
      {!mine && <span class="art-name">{card?.name ?? name}<small>{card?.number}</small></span>}
      {pictures.has(id) && <i style={pictures.get(id)} />}
      {mine ? <img src={mine} alt="" /> : id && picture(id) && <img src={picture(id)} alt="" crossOrigin="anonymous" loading="lazy" decoding="async"
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
    </span>
  );
}

export function PriceTag({ slot }: { slot: Slot | null }) {
  const p = slotPrice(slot, (k) => byKey.get(k));
  return <span class={`price${p ? '' : ' none'}`}>{p ? money(p) : p === undefined ? '…' : 'No price'}</span>;
}

export const setName = (c: Card) => (c.language === 'english' ? '' : `${languageTag(c.language)} · `) + sets[c.set].name;

/** Normal / holo / reverse holo and any other copy this card was printed as. */
export function Finishes({ card, value, change }: { card: Card; value: string; change: (id: string) => void }) {
  return (
    <div class="finishes" role="radiogroup" aria-label="Finish">
      {card.variants.map((v) => (
        <button key={v.id} role="radio" aria-checked={v.id === value} class={v.id === value ? 'on' : ''} onClick={() => change(v.id)}>
          <span>{v.label}</span><PriceTag slot={{ card: card.key, variant: v.id }} />
        </button>
      ))}
    </div>
  );
}

/** Places whose prices can't be read by an app without a paid key: open them instead. */
export function PriceLinks({ card, variant }: { card: Card; variant: string }) {
  const v = card.variants.find((x) => x.id === variant)?.label ?? '';
  const q = encodeURIComponent(`${card.name} ${card.number} ${sets[card.set].name}${card.language === 'english' ? '' : ` ${languageName(card.language).replace(/ \(.*/, '')}`}${v === 'Normal' || v === 'Holo' ? '' : ` ${v}`}`);
  return (
    <div class="links">
      <a target="_blank" rel="noreferrer" href={`https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1`}>eBay sold</a>
      <a target="_blank" rel="noreferrer" href={`https://www.pricecharting.com/search-products?type=prices&q=${q}`}>PriceCharting</a>
    </div>
  );
}
