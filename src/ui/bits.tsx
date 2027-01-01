import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey, languageTag, picture, pictures, sets, species, type Card } from '../catalog';
import { money, slotPrice, ownPrice } from '../prices';
import { usePhoto } from '../photos';
import { shops, shopsFor, sold, type Shop } from '../shops';
import { file } from '../site';
import { state, type Slot } from '../store';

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

/** A Pokémon's game sprite or artwork, from its generation's sheet (scripts/build-dex.py). */
export function DexImage({ dex, kind, missing }: { dex: number; kind: 'sprite' | 'picture'; missing?: boolean }) {
  const s = species[dex - 1];
  if (!s) return null;
  const first = species.findIndex((x) => x.gen === s.gen), n = dex - 1 - first, cols = 12;
  const rows = Math.ceil(species.filter((x) => x.gen === s.gen).length / cols);
  return <i aria-hidden="true" class={`mon ${kind}${missing ? ' shadow' : ''}`} style={{
    backgroundImage: `url("${new URL(file(`dex/${kind}-${s.gen}.webp`), location.href).href}")`, backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${(n % cols) / (cols - 1) * 100}% ${rows > 1 ? Math.floor(n / cols) / (rows - 1) * 100 : 0}%`,
  }} />;
}

/** The card's own picture, else the one cut from the person's scan. */
/** Which size to load for the space there is. The widths are given as less than they are, so that a phone's fine screen gets the next one up. */
const sharp = (id: string) => ([[240, 180], [480, 420], [960, 840]] as const).map(([w, as]) => `${picture(id, w)} ${as}w`).join(', ');

export function CardImage({ card, dim, photo, name, dex = card?.dex[0] }: { card?: Card; dim?: boolean; photo?: string; name?: string; /** drawn when there is no picture of the card */ dex?: number | null }) {
  const id = card?.picture ?? '', known = pictures.has(id) || !!(id && picture(id));
  const mine = usePhoto(known ? undefined : photo);
  return (
    <span class={`art${dim ? ' dim' : ''}`}>
      {!mine && !known && dex && <DexImage dex={dex} kind="picture" missing={dim} />}
      {!mine && <span class="art-name">{card?.name ?? name}<small>{card?.number}</small></span>}
      {pictures.has(id) && <i style={pictures.get(id)} />}
      {mine ? <img src={mine} alt="" /> : id && picture(id) && <img key={id} src={picture(id)} srcSet={sharp(id)} sizes="auto, 34vw" alt="" crossOrigin="anonymous" loading="lazy" decoding="async"
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
    </span>
  );
}

/** The shine over the picture of a card that is foil in this finish. */
export function Foil({ card, variant }: { card?: Card; variant?: string }) {
  const foil = card?.variants.find((v) => v.id === variant)?.foil;
  return foil ? <span class={`foil ${foil}`} aria-hidden="true" /> : null;
}

/** A card's picture that fills the screen when tapped. Tap again to close it. */
export function BigPicture({ card, photo }: { card: Card; photo?: string }) {
  const [open, setOpen] = useState(false);
  if (!pictures.has(card.picture) && !picture(card.picture) && !photo) return <CardImage card={card} />;
  return (
    <><button class="enlarge" aria-label={`${card.name}, full screen`} onClick={() => setOpen(true)}><CardImage card={card} photo={photo} />
      {!pictures.has(card.picture) && picture(card.picture) && <img class="best" key={card.picture} src={picture(card.picture, 960)} alt="" crossOrigin="anonymous" decoding="async" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}</button>
      {open && <FullScreen card={card} photo={photo} close={() => setOpen(false)} />}</>
  );
}

function FullScreen({ card, photo, close }: { card: Card; photo?: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), [sharp, setSharp] = useState(false);
  useEffect(() => { ref.current!.showModal(); }, []);
  const large = card.picture && picture(card.picture, 960);
  return (
    <dialog ref={ref} class="zoomed" aria-label={card.name} onClose={close} onClick={() => ref.current?.close()}>
      <div class="zoom-card"><CardImage card={card} photo={photo} />
        {/* the small one shows until this has loaded */}
        {large && <img class={sharp ? 'ready' : ''} src={large} alt="" crossOrigin="anonymous" onLoad={() => setSharp(true)} />}</div>
      <button class="round" aria-label="Close picture">✕</button>
    </dialog>
  );
}

export function PriceTag({ slot }: { slot: Slot | null }) {
  const p = slotPrice(slot, (k) => byKey.get(k));
  const card = byKey.get(slot?.card ?? ''), own = !!card && !!ownPrice(card, slot!.variant ?? card.variants[0].id);
  return <span class={`price${p ? '' : ' none'}${own ? ' own' : ''}`} title={own ? 'Your price' : undefined}>{p ? money(p) : p === undefined ? '…' : 'No price'}</span>;
}

export const setName = (c: Card) => (c.language === 'english' ? '' : `${languageTag(c.language)} · `) + sets[c.set].name;

/** Normal / holo / reverse holo and any other copy this card was printed as. */
export function Finishes({ card, value, change, bare }: { card: Card; value: string; change: (id: string) => void; /** names only, side by side */ bare?: boolean }) {
  return (
    <div class={`finishes${bare ? ' chips' : ''}`} role="radiogroup" aria-label="Finish">
      {card.variants.map((v) => (
        <button key={v.id} role="radio" aria-checked={v.id === value} class={v.id === value ? 'on' : ''} onClick={() => change(v.id)}>
          <span>{v.label}</span>{!bare && <PriceTag slot={{ card: card.key, variant: v.id }} />}
        </button>
      ))}
    </div>
  );
}

/** The site chosen in Settings, as a button by the card's picture. */
export function CheckPrice({ card, variant }: { card: Card; variant: string }) {
  const x = sold(card, variant).find((y) => y.id === state.check);
  return x ? <a class="btn wide check" target="_blank" rel="noreferrer" href={x.url}>{x.id === 'ebay' ? 'Check sold prices on eBay' : `Check price on ${x.name}`}</a> : null;
}

/** Places whose prices can't be read by an app without a paid key: open them instead. */
export function PriceLinks({ card, variant }: { card: Card; variant: string }) {
  return (
    <div class="links">
      {sold(card, variant).filter((x) => x.id !== state.check).map((x) => <a target="_blank" rel="noreferrer" href={x.url}>{x.name}</a>)}
    </div>
  );
}

/** Where to buy a card still to find. */
export function FindCard({ card, variant }: { card: Card; variant: string }) {
  const [list, setList] = useState<Shop[]>(() => shops(card, variant));
  useEffect(() => {
    let off = false;
    setList(shops(card, variant));
    shopsFor(card, variant).then((l) => { if (!off) setList(l); });
    return () => { off = true; };
  }, [card, variant]);
  const finish = card.variants.length > 1 ? card.variants.find((v) => v.id === variant)?.label : undefined;
  return (
    <div class="find"><p><b>Find this card</b>{finish && <small> {finish}</small>}</p>
      <div>{list.map((x) => <a class="btn quiet" target="_blank" rel="noreferrer" href={x.url}>{x.name}</a>)}</div></div>
  );
}

/** which drop-downs were left open */
const opened = new Set<string>();
/** Choices for a list, folded into one row that says what is chosen. */
export function Options({ id, now, children }: { id: string; now: (string | false | undefined)[]; children: ComponentChildren }) {
  const [open, setOpen] = useState(opened.has(id));
  return (
    <details class="options" open={open} onToggle={(e) => { const on = e.currentTarget.open; opened[on ? 'add' : 'delete'](id); setOpen(on); }}>
      <summary aria-label="View and filters"><span>{now.filter(Boolean).join(' · ')}</span></summary>
      <div class="inside">{children}</div>
    </details>
  );
}
