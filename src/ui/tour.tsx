import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey } from '../catalog';
import { CardImage, DexImage, PriceTag } from './bits';
import { Swipe } from './swipe';

const KEY = 'bindr-tour';
/** Whether the tutorial has been seen on this device. Not in the backup: a new phone shows it again. */
export const toured = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

const base = (n: number) => byKey.get(`english/base-set/${n}`);
const Pic = ({ n, dim }: { n: number; dim?: boolean }) => <CardImage card={base(n)} dim={dim} />;
const Price = ({ n }: { n: number }) => { const c = base(n); return c ? <PriceTag slot={{ card: c.key, variant: c.variants[0].id }} /> : null; };

const STEPS: { title: string; text: string; art: () => ComponentChildren }[] = [
  { title: 'Scan a page or a single card', text: 'Point the camera at either one. Bindr works out which it is, then names and prices what it sees.', art: () => (
    <div class="tour-scan">
      <div class="tour-page">{[4, 2, 15, 10, 16, 7, 8, 3, 14].map((n) => <span class="found"><Pic n={n} /></span>)}</div>
      <div class="found one-card"><Pic n={4} /><Price n={4} /></div>
    </div>) },
  { title: 'Tap or hold a card', text: 'On a scanned page, tap a card to change its finish, such as holo or reverse holo. Hold it for details, or to add just that card to a binder.', art: () => (
    <div class="tour-hold"><div class="found"><Pic n={15} /><i class="touch" /></div>
      <div class="tour-menu"><small>Tap</small><b>Change finish</b><small>Hold</small><b>See details</b><b class="yes">Add to binder</b></div></div>) },
  { title: 'Flip through your binders', text: 'Swipe to turn the page. Tap a pocket to see its card, or tap an empty one to fill it.', art: () => (
    <div class="tour-binder"><div class="sleeve"><div class="pockets">
      {[1, 6, 12, 9, 11].map((n) => <Pic n={n} />)}<span class="art hole">+</span></div></div>
      <div class="dots"><i /><i class="on" /><i /></div></div>) },
  { title: 'Set a goal', text: 'In a binder, type what you’re collecting. Bindr fills the pages with grey placeholders, and each one turns to color when you add the card.', art: () => (
    <div class="tour-goal"><p>Charmander, Charmeleon and Charizard in English</p>
      <div class="pockets"><Pic n={46} /><Pic n={24} dim /><Pic n={4} dim /></div></div>) },
  { title: 'Watch your Pokédex grow', text: 'It fills itself in as you save cards. Completing a set instead? Switch to Sets to see what you’re missing.', art: () => (
    <div class="tour-dex">{[1, 4, 7, 25, 39, 94, 133, 143, 150].map((d) => <span><DexImage dex={d} kind="sprite" missing={![4, 25, 94, 133].includes(d)} /></span>)}</div>) },
];

/** The features, five cards to swipe through. Shown on the first visit and from Settings. */
export function Tour({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  useEffect(() => { ref.current!.showModal(); ref.current!.focus(); /* not on Skip */ }, []);
  const done = () => { try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked: it shows again next time */ } close(); };
  return (
    <dialog ref={ref} class="tour" tabIndex={-1} aria-label="How Bindr works" onClose={done}
      onKeyDown={(e) => { const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (by) setStep(Math.max(0, Math.min(STEPS.length - 1, step + by))); }}>
      <div class="tour-in">
        <header><small>{step + 1} of {STEPS.length}</small><button class="text-btn" onClick={() => ref.current!.close()}>{last ? 'Close' : 'Skip'}</button></header>
        <Swipe page={step} count={STEPS.length} go={setStep} panel={(n) => { const s = STEPS[n]; return (
          <div class="tour-step"><div class="tour-art" aria-hidden="true">{s.art()}</div><h2>{s.title}</h2><p>{s.text}</p></div>); }} />
        <div class="dots" aria-hidden="true">{STEPS.map((_, i) => <i class={i === step ? 'on' : ''} />)}</div>
        <div class="tour-foot">
          {step > 0 && <button class="btn quiet" onClick={() => setStep(step - 1)}>Back</button>}
          <button class="btn" onClick={() => (last ? ref.current!.close() : setStep(step + 1))}>{last ? 'Start using Bindr' : 'Next'}</button></div>
      </div>
    </dialog>
  );
}
