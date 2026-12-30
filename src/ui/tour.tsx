import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey } from '../catalog';
import type { Binder } from '../store';
import { worth } from './binders';
import { CardImage, DexImage, PriceTag, setName } from './bits';
import { CoverArt } from './cover';
import { Swipe } from './swipe';

// one higher when there is enough new in it to show it again to those who have seen it
const KEY = 'bindr-tour', EDITION = '2';
/** Whether the tutorial has been seen on this device. Not in the backup: a new phone shows it again. */
export const toured = () => { try { return localStorage.getItem(KEY) === EDITION; } catch { return false; } };

const base = (n: number) => byKey.get(`english/base-set/${n}`);
const Pic = ({ n, dim }: { n: number; dim?: boolean }) => <CardImage card={base(n)} dim={dim} />;
const Price = ({ n }: { n: number }) => { const c = base(n); return c ? <PriceTag slot={{ card: c.key, variant: c.variants[0].id }} /> : null; };

/**
 * Plays a little scene: a count that goes up after each wait in `waits`. It
 * plays three times and rests on its last picture, which is all that shows to
 * people who have asked their device for less motion.
 */
function useScene(on: boolean, waits: number[]) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!on) { setAt(0); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setAt(waits.length); return; }
    let n = 0, plays = 1, t = 0;
    const wait = () => {
      if (n === waits.length && plays === 3) return;
      t = setTimeout(() => {
        if (n === waits.length) { n = 0; plays++; } else n++;
        setAt(n); wait();
      }, n === waits.length ? 3000 : waits[n]) as unknown as number;
    };
    setAt(0); wait();
    return () => clearTimeout(t);
  }, [on]);
  return at;
}
const times = (n: number, ms: number): number[] => Array(n).fill(ms);

const Finger = ({ how }: { how: string }) => (
  <span class={`finger ${how}`}><i />
    <svg viewBox="0 0 24 24"><path d="M6 14V4a2 2 0 0 1 4 0v5a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8z" /></svg></span>
);

const PAGE_CARDS = [4, 2, 15, 10, 16, 7, 8, 3, 14];
// 1 to 9: the cards of the page, one by one; 10: its total; 11: over to the single card; 12: found
const SCAN = [900, ...times(9, 190), 1100, 1000];
function ScanScene({ on }: { on: boolean }) {
  const at = useScene(on, SCAN);
  const total = worth(PAGE_CARDS.flatMap((n) => { const c = base(n); return c ? [{ card: c.key, variant: c.variants[0].id }] : []; })).text;
  return (
    <div class="tour-scan">
      <div class="tour-page">{PAGE_CARDS.map((n, i) => <span class={`found${at > i ? ' hit' : ' off'}`}><Pic n={n} /></span>)}
        {at > 0 && at < 10 && <i class="beam" style={{ animationDuration: '1.7s' }} />}
        {at >= 10 && <b class="price total">{total}</b>}</div>
      <div class={`found one-card${at >= 12 ? ' hit' : ' off'}`}><Pic n={4} /><Price n={4} />{at === 11 && <i class="beam" style={{ animationDuration: '1s' }} />}</div>
    </div>
  );
}

// 1: the page goes down; 2: it is in the binder; 3, 5, 7: a card goes down; 4, 6, 8: it is on the stack
const KEEP = [1000, 650, 900, 550, 350, 550, 350, 550], LOOSE = [4, 2, 15];
function KeepScene({ on }: { on: boolean }) {
  const at = useScene(on, KEEP), kept = Math.max(0, Math.floor((at - 2) / 2)), next = LOOSE[Math.min(kept, 2)];
  const binder = { id: '', name: '', pages: [{ slots: at >= 2 ? PAGE_CARDS.map((n) => ({ card: base(n)?.key })) : [] }], cover: { color: 'gold' } } as unknown as Binder;
  const page = <div class="tour-page">{PAGE_CARDS.map((n) => <Pic n={n} />)}</div>;
  return (
    <div class="tour-keep">
      <div class="from">{page}{at < 2 && <div class={`fly${at === 1 ? ' gone' : ''}`}>{page}</div>}</div>
      <div class="from loose"><Pic n={next} />{at > 2 && at % 2 === 1 && <div key={at} class="fly gone"><Pic n={next} /></div>}</div>
      <div class="into"><CoverArt binder={binder} /><b>Binder</b><small key={`${at >= 2}`} class={at >= 2 ? 'pop' : ''}>{at >= 2 ? '9 cards' : 'Empty'}</small></div>
      <div class="into"><span class="tour-heap">{LOOSE.map((n, i) => (kept > i ? <span class="pop"><Pic n={n} /></span> : <i />))}</span><b>Stack</b><small key={kept} class={kept ? 'pop' : ''}>{kept ? `${kept} card${kept === 1 ? '' : 's'}` : 'Empty'}</small></div>
    </div>
  );
}

// 1: a finger; 2: taps; 3: the finish has changed; 4: holds; 5: the details
const TOUCH = [800, 700, 260, 1900, 1100];
function TouchScene({ on }: { on: boolean }) {
  const at = useScene(on, TOUCH);
  const card = byKey.get('english/prismatic-evolutions/029') ?? base(15), other = card?.variants.find((v) => v.label === 'Reverse holo') ?? card?.variants.at(-1), shown = at >= 3 ? other : card?.variants[0];
  return (
    <div class="tour-hold">
      <div class="found"><CardImage card={card} />
        {card && <div class="tour-label"><b>{card.name}</b><span key={shown!.id} class={at === 3 ? 'changed' : ''}><PriceTag slot={{ card: card.key, variant: shown!.id }} /><em>{shown!.label}</em></span></div>}
        {at === 3 && <i class="shine" />}
        {at >= 5 && card && <div class="tour-sheet"><b>{card.name}</b><small>{setName(card)}<br />{card.number}</small><span>Add to binder</span></div>}
        <Finger how={['away', '', 'tap', '', 'hold', 'away'][at]} /></div>
      <div class="tour-menu"><small>Tap</small><b class={at === 2 || at === 3 ? 'on' : ''}>Change finish</b>
        <small>Hold</small><b class={at >= 4 ? 'on' : ''}>See details</b><b class={at >= 5 ? 'on' : ''}>Add to binder</b></div>
    </div>
  );
}

// 1: a finger; 2: swipes; 3: goes to the empty pocket; 4: taps; 5: it is filled
const FLIP = [900, 500, 1100, 700, 300];
function FlipScene({ on }: { on: boolean }) {
  const at = useScene(on, FLIP);
  return (
    <div class="tour-binder"><div class="sleeve"><div class="turn"><div class={at >= 2 ? 'turned' : ''}>
      <div class="pockets">{[4, 2, 15, 10, 16, 7].map((n) => <Pic n={n} />)}</div>
      <div class="pockets">{[1, 6, 12, 9, 11].map((n) => <Pic n={n} />)}{at >= 5 ? <span class="pop"><Pic n={3} /></span> : <span class="art hole">+</span>}</div>
    </div></div><Finger how={['away right', 'right', 'left', 'corner', 'corner tap', 'corner away'][at]} /></div>
      <div class="dots"><i class={at < 2 ? 'on' : ''} /><i class={at >= 2 ? 'on' : ''} /><i /></div></div>
  );
}

const WANT = 'Charmander, Charmeleon and Charizard in English';
// a letter at a time, then the three placeholders, then the first card is added
const GOAL = [800, ...times(WANT.length - 1, 50), 600, 300, 300, 1300];
function GoalScene({ on }: { on: boolean }) {
  const at = useScene(on, GOAL), kept = at - WANT.length;
  return (
    <div class="tour-goal"><p>{WANT.slice(0, at)}{kept < 1 && <i class="caret" />}<span>{WANT.slice(at)}</span></p>
      <div class="pockets">{[46, 24, 4].map((n, i) => (kept > i
        ? <span key={`${n}${i === 0 && kept > 3}`} class="pop"><Pic n={n} dim={i > 0 || kept < 4} /></span> : <span key={n} class="art hole" />))}</div></div>
  );
}

const DEX = [1, 4, 7, 25, 39, 94, 133, 143, 150], CAUGHT = [25, 4, 133, 94];
const GROW = [900, 600, 600, 600];
function DexScene({ on }: { on: boolean }) {
  const at = useScene(on, GROW);
  return <div class="tour-dex">{DEX.map((d) => { const got = CAUGHT.slice(0, at).includes(d); return <span class={got ? 'pop got' : ''}><DexImage dex={d} kind="sprite" missing={!got} /></span>; })}</div>;
}

const STEPS: { title: string; text: string; Art: (p: { on: boolean }) => ComponentChildren }[] = [
  { title: 'Scan a page or a single card', text: 'Point the camera at either one. Bindr works out which it is, then names and prices what it sees. Nothing is saved until you add it.', Art: ScanScene },
  { title: 'Fill binders and stacks', text: 'Add a whole page to a binder, just as it’s laid out. Put loose cards and bulk in a stack, which keeps count.', Art: KeepScene },
  { title: 'Tap or hold a card', text: 'On a scanned page, tap a card to change its finish, such as holo or reverse holo. Hold it for details, or to add just that card to a binder.', Art: TouchScene },
  { title: 'Flip through your binders', text: 'Swipe to turn the page. Tap a pocket to see its card, or tap an empty one to fill it.', Art: FlipScene },
  { title: 'Set a goal', text: 'In a binder, type what you’re collecting. Bindr fills the pages with grey placeholders, and each one turns to color when you add the card.', Art: GoalScene },
  { title: 'Watch your Pokédex grow', text: 'It fills itself in as you save cards. Completing a set instead? Switch to Sets to see what you’re missing.', Art: DexScene },
];

/** The features, a few cards to swipe through. Shown on the first visit and from Settings. */
export function Tour({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  useEffect(() => { ref.current!.showModal(); ref.current!.focus(); /* not on Skip */ }, []);
  // noted at the tap, as the dialog tells of its closing only a moment later
  const seen = () => { try { localStorage.setItem(KEY, EDITION); } catch { /* storage blocked: it shows again next time */ } };
  const done = () => { seen(); close(); }, shut = () => { seen(); ref.current!.close(); };
  return (
    <dialog ref={ref} class="tour" tabIndex={-1} aria-label="How Bindr works" onClose={done}
      onKeyDown={(e) => { const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (by) setStep(Math.max(0, Math.min(STEPS.length - 1, step + by))); }}>
      <div class="tour-in">
        <header><small>{step + 1} of {STEPS.length}</small><button class="text-btn" onClick={shut}>{last ? 'Close' : 'Skip'}</button></header>
        <Swipe page={step} count={STEPS.length} go={setStep} panel={(n) => { const s = STEPS[n]; return (
          <div class="tour-step"><div class="tour-art" aria-hidden="true"><s.Art on={n === step} /></div><h2>{s.title}</h2><p>{s.text}</p></div>); }} />
        <div class="dots" aria-hidden="true">{STEPS.map((_, i) => <i class={i === step ? 'on' : ''} />)}</div>
        <div class="tour-foot">
          {step > 0 && <button class="btn quiet" onClick={() => setStep(step - 1)}>Back</button>}
          <button class="btn" onClick={() => (last ? shut() : setStep(step + 1))}>{last ? 'Start using Bindr' : 'Next'}</button></div>
      </div>
    </dialog>
  );
}
