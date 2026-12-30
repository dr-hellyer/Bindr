// A binder's cover: its colour, and what is on the front.
import { useState } from 'preact/hooks';
import { byKey } from '../catalog';
import { keepPhotos, usePhoto } from '../photos';
import { update, type Binder, type Cover, type Slot } from '../store';
import { CardImage, Sheet } from './bits';

const COLORS: Record<string, [name: string, value: string]> = {
  blue: ['Blue', '#1d3a8c'], red: ['Red', '#d8232f'], gold: ['Gold', '#f2b400'], green: ['Green', '#1c7a4c'], purple: ['Purple', '#6a3aa8'], pink: ['Pink', '#e0679b'], sky: ['Light blue', '#4a9fdc'], black: ['Black', '#22252e'],
};
const SHOWS: [NonNullable<Cover['show']>, string][] = [['cards', 'Its cards'], ['card', 'One card'], ['photo', 'My photo'], ['plain', 'Plain']];

const seen = (b: Binder) => b.pages.flatMap((p) => p.slots).filter((s): s is Slot => !!s && !!(s.card || s.want));
/** The first few cards that are there, or else that are to come. */
const front = (b: Binder) => { const all = seen(b), have = all.filter((s) => s.card); return (have.length ? have : all).slice(0, 3); };

export function CoverArt({ binder }: { binder: Binder }) {
  const c = binder.cover ?? {}, photo = usePhoto(c.show === 'photo' ? c.photo : undefined), one = c.show === 'card' ? byKey.get(c.card ?? '') : undefined;
  const fan = c.show === 'plain' || photo || one ? [] : front(binder);
  return (
    <span class="cover" style={{ background: (COLORS[c.color ?? ''] ?? COLORS.blue)[1] }}>
      {photo && <img src={photo} alt="" />}
      {one && <span class="one"><CardImage card={one} /></span>}
      {fan.length > 0 && <span class={`fan of-${fan.length}`}>{fan.map((s) => <span><CardImage card={byKey.get(s.card ?? s.want!)} photo={s.photo} dim={s.missing} /></span>)}</span>}
    </span>
  );
}

/** Cuts a photo to the shape of a cover, small enough to keep. */
async function cut(file: File): Promise<Blob> {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), W = 720, H = 960, k = Math.max(W / b.width, H / b.height);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d')!.drawImage(b, (W - b.width * k) / 2, (H - b.height * k) / 2, b.width * k, b.height * k); b.close();
  return new Promise((done, fail) => c.toBlob((x) => (x ? done(x) : fail(new Error())), 'image/jpeg', 0.86));
}

export function ChooseCover({ binder, close }: { binder: Binder; close: () => void }) {
  const [wrong, setWrong] = useState(false);
  const c = binder.cover ?? {}, show = c.show ?? 'cards', color = c.color ?? 'blue';
  const set = (next: Cover) => update((s) => { const b = s.binders.find((x) => x.id === binder.id)!; b.cover = { ...b.cover, ...next }; });
  const cards = [...new Set(seen(binder).filter((s) => s.card).map((s) => s.card!))].filter((k) => byKey.has(k));
  const upload = async (file?: File) => {
    if (!file) return;
    try { const id = crypto.randomUUID(); await keepPhotos(new Map([[id, await cut(file)]])); setWrong(false); set({ show: 'photo', photo: id }); } catch { setWrong(true); }
  };
  return (
    <Sheet title="Cover" close={close}>
      <div class="cover-now"><CoverArt binder={binder} /></div>
      <div class="swatches" role="radiogroup" aria-label="Colour">{Object.entries(COLORS).map(([id, [name, value]]) =>
        <button role="radio" aria-checked={color === id} aria-label={name} class={color === id ? 'on' : ''} style={{ background: value }} onClick={() => set({ color: id })} />)}</div>
      <h3>On the front</h3>
      <div class="finishes chips" role="radiogroup" aria-label="On the front">{SHOWS.map(([v, text]) => v === 'photo' && !c.photo
        ? <label class="chip-file">{text}<input type="file" accept="image/*" onChange={(e) => { upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
        : <button role="radio" aria-checked={show === v} class={show === v ? 'on' : ''} disabled={v === 'card' && !cards.length} onClick={() => set(v === 'card' ? { show: v, card: c.card ?? cards[0] } : { show: v })}>{text}</button>)}</div>
      {wrong && <p class="error" role="alert">That file is not a photo this browser can open.</p>}
      {show === 'photo' && c.photo && <label class="btn quiet file wide">Choose another photo<input type="file" accept="image/*" onChange={(e) => { upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>}
      {show === 'card' && <div class="cover-cards" role="radiogroup" aria-label="Card">{cards.map((k) => { const card = byKey.get(k)!; return (
        <button key={k} role="radio" aria-checked={c.card === k} aria-label={card.name} class={c.card === k ? 'on' : ''} onClick={() => set({ card: k })}><CardImage card={card} /></button>); })}</div>}
      <button class="btn wide" onClick={close}>Done</button>
    </Sheet>
  );
}
