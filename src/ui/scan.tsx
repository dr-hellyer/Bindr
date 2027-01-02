import type { ComponentChildren, ComponentProps } from 'preact';
import { InstallCard } from './install';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { byKey, cards, nameOf, LANGUAGES, languageTag, sets, type Card } from '../catalog';
import { money, origin, ownPrice, priceOf, slotPrice, total } from '../prices';
import { inOrder, spotFor } from '../order';
import { keepPhotos } from '../photos';
import { file, PAGE } from '../site';
import { scanner } from '../scanner';
import { append, asPages, pageOf, seats, type Scanned, type Seat } from '../fill';
import { pile, rescanned, state, update, type Binder, type Slot } from '../store';
import { centre, contains, heightOf, widthOf, type Quad } from '../vision/geometry';
import { Bulk } from '../vision/bulk';
import { inferGrid, snapSize, soloCard } from '../vision/grid';
import type { Seen } from '../vision/worker';
import { AddTo, NewBinder, placeCard, toStack, WrongSize } from './binders';
import { CardImage, PriceTag, setName, Sheet } from './bits';
import { CardPage } from './card';
import { FillSheet, holder, WentTo } from './fill';
import { wanted } from './goal';
import { Picker } from './picker';
import { copies, places, whereIn } from '../places';
import { NewStack, PickStack } from './stacks';
import { Places, type OpenPage } from './places';

/** Below this the picture isn't a card we know (a foreign print, a card back, glare). */
const SURE = 0.7;
interface View { cards: Seen[]; width: number; height: number }
/** What the person corrected by tapping, by tracked card. */
interface Fix { slot?: Slot; variant?: string }
const DEMO = ['4', '2', '15', '10', '16', '7', '8', '3', '14'].map((n) => `english/base-set/${n}`);
const NOTHING: View = { cards: [], width: 1, height: 1 };

/** A page scanned earlier, with what the scanner said then. */
interface Sample { name: string; photo: string; width: number; height: number; cards: (Omit<Seen, 'matches'> & { matches: { key: string; sim: number }[] })[] }

type Mode = 'off' | 'live' | 'photo';
/**
 * What was being scanned when another tab was opened, to come back to it. The
 * camera itself is off meanwhile. `cards`: the card list then, as a view refers to cards by place.
 */
let left: { mode: Mode; photo: ImageBitmap | null; sample: Sample | null; view: View; fixes: Map<number, Fix>; cards: Card[]; piled: number[]; held: ImageBitmap | null; many: Many | null } | null = null;

/** Every card shown goes into this stack by itself. */
interface Many { stack: string; /** what was added, newest last */ log: Slot[]; seen: Bulk }
let wish: string | null = null;
/** The next time the scanner opens, it adds cards to this stack. */
export const scanMany = (stack: string) => { wish = stack; };

export function Scan({ openPage }: { openPage: OpenPage }) {
  const [, bump] = useState(0);
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [back] = useState(left);
  /** a photo's cards are still good, and a held page's, unless the languages changed */
  const same = (back?.mode === 'photo' || !!back?.held) && back.view.cards.length > 0 && back.cards === cards;
  const [many, setMany] = useState<Many | null>(() => { const w = wish; wish = null; return w ? { stack: w, log: [], seen: new Bulk() } : back?.many ?? null; });
  const [mode, setMode] = useState<Mode>(many ? 'live' : back?.sample && !same ? 'off' : back?.mode ?? 'off');
  const [photo, setPhoto] = useState<ImageBitmap | null>(back?.photo ?? null);
  const seenPhoto = useRef(same ? back!.photo : null);
  /** The live view stopped at this picture, to go over the page without holding the phone still. */
  const [page, setPage] = useState<ImageBitmap | null>(same && !many ? back!.held : null), [reading, setReading] = useState(false);
  /** how sharp the last few live frames were */ const crisp = useRef<number[]>([]);
  const stopped = useRef(!!page), stillPage = useRef<HTMLCanvasElement>(null);
  const [camError, setCamError] = useState('');
  const [view, setView] = useState<View>(same ? back!.view : NOTHING);
  const [fixes, setFixes] = useState<Map<number, Fix>>(same ? back!.fixes : new Map());
  const [open, setOpen] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  /** listing where each copy is; kept when the camera moves on */ const [copies, setCopies] = useState<Card | null>(null);
  /** The single card being shown, if it isn't a page. It stays after the card leaves the picture. */
  const [one, setOne] = useState<Seen | null>(null);
  /** The person said this lone card is a page. */ const [asPage, setAsPage] = useState(false);
  const [added, setAdded] = useState<{ id: number; text: string; go: () => void } | null>(null);
  const streak = useRef(0), oneShot = useRef<Promise<Blob | undefined>>(Promise.resolve(undefined));
  const [adding, setAdding] = useState<{ slot: Slot; card: Card | null; photo: Promise<Blob | undefined>; id: number; start?: string } | null>(null);
  /** The card held down: kept, with its picture, when the camera moves on. */
  const held = useRef<Seen | null>(null), shot = useRef<Promise<Blob | undefined>>(Promise.resolve(undefined));
  const [wrong, setWrong] = useState<Binder | null>(null);
  const saving = useRef(false);
  const [making, setMaking] = useState(false);
  const [filling, setFilling] = useState<{ seen: Scanned[]; order: number[]; seats: Seat[]; home: Binder } | null>(null), [went, setWent] = useState<ComponentProps<typeof WentTo>['went'] | null>(null);
  const [toast, setToast] = useState<{ text: string; go?: () => void; undo?: () => void } | null>(null);
  /** cards in view that are in the stack already */ const [piled, setPiled] = useState<number[]>(same ? back!.piled : []);
  const fresh = useRef(false);
  // another photo, or another go with the camera, numbers its cards from 1 again
  useEffect(() => { if (fresh.current) setPiled([]); fresh.current = true; }, [mode, photo]);
  const [stacking, setStacking] = useState<boolean | 'many'>(false), [choosing, setChoosing] = useState<'many' | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [sample, setSample] = useState<Sample | null>(many ? null : back?.sample ?? null);
  left = { mode, photo, sample, view, fixes, cards, piled, held: page, many };
  useEffect(() => { if (PAGE) fetch(file('samples/scans.json')).then((r) => r.json()).then(setSamples, () => {}); }, []);
  const status = scanner.status;

  useEffect(() => { scanner.onStatus = () => bump((n) => n + 1); return () => { scanner.onStatus = () => {}; }; }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 6000); return () => clearTimeout(t); }, [toast]);

  // a change of languages stops the scanner: start it again if it is needed
  useEffect(() => { if (status.state === 'idle' && (mode === 'live' || (mode === 'photo' && !sample))) scanner.start(); }, [mode, sample, status.state]);

  // the camera
  useEffect(() => {
    if (mode !== 'live') return;
    let stream: MediaStream | undefined, off = false;
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('insecure');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
        if (off) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
        if (stopped.current) video.current!.pause();
        const caps = stream.getVideoTracks()[0].getCapabilities?.() as { torch?: boolean } | undefined;
        setTorch(caps?.torch ? false : null);
      } catch (e) {
        if (off) return;
        const name = (e as Error).name;
        setCamError(name === 'NotAllowedError' ? PAGE ? 'The camera is off for this page. In the Claude app it is not available: open this page in your phone’s browser, or scan a photo.' : 'Bindr needs the camera. Allow it in your browser’s site settings, then try again.'
          : name === 'NotFoundError' ? 'No camera found. You can scan a photo instead.'
          : 'The camera did not open. It only works over https. You can scan a photo instead.');
        setMode('off');
      }
    })();
    return () => { off = true; stream?.getTracks().forEach((t) => t.stop()); setTorch(null); };
  }, [mode]);

  // look, answer, look again: as fast as the phone manages
  useEffect(() => {
    if (mode !== 'live' || status.state !== 'ready') return;
    let off = false;
    if (!stopped.current) { scanner.reset(); setFixes(new Map()); }
    (async () => {
      while (!off) {
        const v = video.current;
        if (!v || v.readyState < 2 || document.hidden || stopped.current) { await new Promise((r) => setTimeout(r, 100)); continue; }
        try {
          const now = await createImageBitmap(v);
          crisp.current = [...crisp.current.slice(-7), sharpness(now)];
          const seen = await scanner.scan(now, false);
          if (!off && !stopped.current) setView(seen);
          // all known: look less often, or the phone gets hot and slows down
          if (!seen.reads && seen.cards.length) await new Promise((r) => setTimeout(r, 200));
        } catch { return; }
      }
    })();
    return () => { off = true; };
  }, [mode, status.state]);

  /** Stops at the first frame as sharp as the live view has been, as the tap itself shakes the phone, or else the sharpest; and reads it closely. */
  const holdPage = async () => {
    const v = video.current;
    if (!v || v.readyState < 2 || stopped.current) return;
    stopped.current = true; setReading(true);
    let best: ImageBitmap | undefined, top = -1; const usual = Math.max(0, ...crisp.current);
    try {
      for (let i = 0, end = performance.now() + 2000; i < 3 || (top < usual * 0.75 && performance.now() < end); i++) {
        if (i) await nextFrame(v);
        const b = await createImageBitmap(v), sharp = sharpness(b);
        if (sharp > top) { best?.close(); best = b; top = sharp; } else b.close();
        if (usual && top >= usual * 0.75) break;
      }
      navigator.vibrate?.(20); setPage(best!);
      const seen = await scanner.scan(await createImageBitmap(best!), false, true, (s) => { if (stopped.current) setView(s); });
      if (!stopped.current) return;
      setView(seen);
      if (!seen.cards.length) { letGo(); setToast({ text: 'No cards found. Fill the frame with the page and try again.' }); }
      else if (top < usual * 0.4) setToast({ text: 'That one came out blurry. If cards are wrong, go back to live view and try again.' });
    } catch { letGo(); setToast({ text: 'The scanner got stuck and was restarted. Take the snapshot again.' }); } finally { setReading(false); }
  };
  const letGo = () => { stopped.current = false; setPage(null); };
  // behind a held page the camera's picture need not be drawn: that takes the graphics chip from the scanner
  useEffect(() => {
    const v = video.current; if (!v || mode !== 'live' || v.readyState < 2) return;
    if (page) v.pause(); else if (v.paused) v.play().catch(() => {});
  }, [page, mode]);
  useEffect(() => {
    const c = stillPage.current; if (!page || !c) return;
    c.width = page.width; c.height = page.height; c.getContext('2d')!.drawImage(page, 0, 0);
  }, [page]);

  useEffect(() => {
    if (mode !== 'photo' || !photo || sample || status.state !== 'ready') return;
    const known = seenPhoto.current === photo; seenPhoto.current = null;
    if (known) return;
    let off = false;
    setView(NOTHING); setFixes(new Map()); setReading(true);
    createImageBitmap(photo).then((b) => scanner.scan(b, true, false, (s) => { if (!off) setView(s); })).then((s) => {
      if (off) return;
      setView(s); setReading(false);
      if (!s.cards.length) setToast({ text: 'No cards found. Fill the frame with the page and avoid glare.' });
    }).catch(() => { if (!off) setReading(false); });
    return () => { off = true; setReading(false); };
  }, [mode, photo, status.state]);

  useEffect(() => { if (mode !== 'live') { letGo(); setMany(null); } }, [mode]);
  const addMany = (slots: Slot[]) => {
    toStack(many!.stack, slots); navigator.vibrate?.(30);
    setMany((m) => m && { ...m, log: [...m.log, ...slots] });
  };
  useEffect(() => {
    if (!many || mode !== 'live' || picking !== null) return;
    if (!state.stacks.some((x) => x.id === many.stack)) return setMany(null);
    const slots = many.seen.next(view.cards, performance.now()).map(slotFor).filter((s): s is Slot => !!s && !s.missing);
    if (slots.length) addMany(slots);
  }, [view]);
  useEffect(() => { setOne(null); setAsPage(false); setAdded(null); streak.current = 0; }, [mode, photo]);
  // one card or a page? a live view has to say the same thing three times, so sweeping over a page doesn't flicker
  useEffect(() => {
    if (sample || !view.cards.length) return;
    const n = soloCard(view.cards.map((c) => c.quad), view.width, view.height), c = n >= 0 && !view.cards[n].blank ? view.cards[n] : null;
    if (c) {
      streak.current = Math.max(1, streak.current + 1);
      if (mode === 'photo' || one || streak.current >= 3) setOne(c);
    } else if (view.cards.length > 1) {
      streak.current = Math.min(-1, streak.current - 1);
      if (mode === 'photo' || view.cards.length >= 4 || streak.current <= -3) { setOne(null); setAsPage(false); }
    }
  }, [view]);
  // its picture is taken while it is in view: by the time it is added it may be gone
  const steady = !!one && one.looks >= 3;
  useEffect(() => {
    if (!one?.looks || asPage) return;
    const { id } = one, before = oneShot.current;
    const now = scanner.cut(id).then((m) => m.get(id));
    oneShot.current = steady ? now.then((b) => b ?? before) : now;
  }, [one?.id, !!one?.looks, steady, asPage]);

  const slotFor = (c: Seen): Slot | null => {
    const fix = fixes.get(c.id);
    if (fix?.slot) return { ...fix.slot, ...(fix.variant ? { variant: fix.variant } : {}) };
    if (c.blank) return { missing: true };
    const m = c.matches[0];
    if (!m || m.sim < SURE) return null;
    const card = cards[m.card];
    return { card: card.key, variant: fix?.variant && card.variants.some((v) => v.id === fix.variant) ? fix.variant : card.variants[0].id };
  };
  const cardFor = (c: Seen): Card | null => {
    const fix = fixes.get(c.id)?.slot;
    if (fix?.manual) return null;
    if (fix?.card) return byKey.get(fix.card) ?? null;
    return c.matches[0]?.sim >= SURE ? cards[c.matches[0].card] : null;
  };
  const fix = (id: number, f: Fix) => setFixes((m) => new Map(m).set(id, { ...m.get(id), ...f }));

  const items = view.cards.map((c) => ({ c, slot: slotFor(c), card: cardFor(c) }));
  const known = items.filter((i) => i.slot && !i.slot.missing), blanks = items.filter((i) => i.slot?.missing).length;
  const sum = total(known.map((i) => slotPrice(i.slot, (k) => byKey.get(k))));
  const from = origin(known.map((i) => i.card));
  const grid = useMemo(() => inferGrid(view.cards.map((c) => c.quad)), [view]);
  // pockets counted page by page: an open spread is two pages side by side
  const pocketNo = (cell: number) => {
    const spread = grid.cols >= 6 && grid.cols % 2 === 0, half = spread ? grid.cols / 2 : grid.cols;
    const r = Math.floor(cell / grid.cols), c = cell % grid.cols;
    return Math.floor(c / half) * grid.rows * half + r * half + (c % half);
  };
  const shift = inOrder(items.flatMap((it, i) => (it.card ? [{ at: pocketNo(grid.cells[i]), dex: it.card.dex }] : [])));
  const needs = items.map((it, i) => (it.slot?.missing && shift !== null && nameOf(pocketNo(grid.cells[i]) + shift) ? pocketNo(grid.cells[i]) + shift : null));
  const counted = items.map((i) => !!many?.seen.has(i.c.id));
  const isWanted = useMemo(wanted, [state]);
  const hunt = items.map((i) => !!i.card && isWanted(i.card.key, i.slot?.variant, i.card.dex)), hunted = hunt.filter(Boolean).length;
  const target = state.binders.find((b) => b.id === state.target) ?? null, stack = state.stacks.find((x) => x.id === state.target) ?? null;

  // the overlay: drawn every frame, easing between answers so outlines glide
  const shine = many ? counted : hunt;
  const latest = useRef({ items, needs, hunt: shine, view, solo: false, many: false }); latest.current = { items, needs, hunt: shine, view, solo: !many && !!one && !asPage, many: !!many };
  useEffect(() => {
    if (mode === 'off') return;
    const eased = new Map<number, number[]>();
    let raf = 0, drawn = 0, drew: unknown, moving = false;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      // the scanner needs the graphics chip more than the outlines do
      if (performance.now() - drawn < 30) return;
      const cv = canvas.current; if (!cv) return;
      const r = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
      // nothing new to show, and no outline on its way: leave the screen as it is
      if (drew === latest.current && !moving && cv.width === Math.round(W * r) && cv.height === Math.round(H * r)) return;
      drawn = performance.now(); drew = latest.current; moving = false;
      const { items, needs, hunt, view, solo, many } = latest.current;
      if (cv.width !== Math.round(W * r)) cv.width = Math.round(W * r);
      if (cv.height !== Math.round(H * r)) cv.height = Math.round(H * r);
      const g = cv.getContext('2d')!;
      g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
      const put = place(view, W, H);
      const ids = new Set(items.map((i) => i.c.id));
      for (const id of eased.keys()) if (!ids.has(id)) eased.delete(id);
      for (const [n, { c, slot, card }] of items.entries()) {
        const goal = c.quad.flat(), now = eased.get(c.id) ?? goal;
        const next = now.map((v, i) => v + (goal[i] - v) * 0.5);
        if (next.some((v, i) => Math.abs(goal[i] - v) > 0.5)) moving = true;
        eased.set(c.id, next);
        const q = [0, 2, 4, 6].map((i) => put(next[i], next[i + 1])) as Quad;
        label(g, q, slot, card, c.looks > 0, nameOf(needs[n]), hunt[n], solo, many ? 'Added' : 'Wanted');
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  // tap: next finish. hold: everything about the card.
  const press = useRef<{ id: number; timer: number; held: boolean } | null>(null);
  const hit = (e: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    const put = place(view, box.width, box.height);
    return items.find(({ c }) => contains(c.quad.map(([x, y]) => put(x, y)) as Quad, [e.clientX - box.left, e.clientY - box.top]));
  };
  const look = (c: Seen) => {
    held.current = c;
    shot.current = sample ? Promise.resolve(undefined) : scanner.cut(c.id).then((m) => m.get(c.id));
    setOpen(c.id);
  };
  const down = (e: PointerEvent) => {
    const it = hit(e); if (!it) return;
    const p = { id: it.c.id, held: false, timer: 0 };
    p.timer = setTimeout(() => { p.held = true; navigator.vibrate?.(15); look(it.c); }, 420) as unknown as number;
    press.current = p;
  };
  const up = (e: PointerEvent) => {
    const p = press.current; press.current = null;
    if (!p) return; clearTimeout(p.timer);
    const it = hit(e);
    if (p.held || !it || it.c.id !== p.id) return;
    if (!it.c.looks) return;
    if (!it.slot || it.slot.missing) setPicking(it.c.id);
    else if (!it.card) look(it.c);
    else {
      const at = it.card.variants.findIndex((v) => v.id === it.slot!.variant);
      const next = it.card.variants[(at + 1) % it.card.variants.length];
      fix(it.c.id, { variant: next.id });
      if (it.card.variants.length === 1) setToast({ text: `${it.card.name} was only printed as ${next.label.toLowerCase()}.` });
    }
  };

  const size = snapSize(grid.rows, grid.cols >= 6 ? Math.ceil(grid.cols / 2) : grid.cols);
  /** The page as it is now. The live view moves on while there is something to answer. */
  const grab = () => ({ items, grid, cuts: sample ? Promise.resolve(new Map<number, Blob>()) : scanner.cut() });
  const frozen = useRef<ReturnType<typeof grab> | null>(null);
  /** Saves, unless the page has more pockets than the binder: then asks. */
  const trySave = (b: Binder) => {
    const { grid } = frozen.current ??= grab();
    const spread = grid.cols === b.cols * 2;
    if (grid.rows > b.rows || (grid.cols > b.cols && !spread)) setWrong(b); else savePage(b.id);
  };
  /** The button: cards that placeholders wait for can go there, unless this is a page of the binder already. */
  const save = () => {
    const now = frozen.current = grab(), slots = now.items.map((i) => i.slot);
    if (target && asPages(target, now.grid, slots).every((p) => !p.slots.some((s) => s?.card) || pageOf(target, p) >= 0)) return trySave(target);
    const found = seats([...(target ? [target] : []), ...state.binders.filter((b) => b !== target)], now.items);
    const sure = slots.filter((s) => s && !s.missing), there = sure.filter((s) => holder(s!, target)).length;
    const order = now.items.map((_, i) => i).sort((a, b) => now.grid.cells[a] - now.grid.cells[b]);
    found.sort((a, b) => order.indexOf(a.i) - order.indexOf(b.i));
    if (found.length || (target && there > 1 && there / sure.length >= 0.7)) {
      const count = (b: Binder) => found.filter((s) => s.binder === b.id).length;
      setFilling({ seen: now.items, order, seats: found, home: target ?? state.binders.reduce((a, b) => (count(b) > count(a) ? b : a)) });
    } else if (target) trySave(target); else setMaking(true);
  };
  /** The scanned slots, each with its own picture. */
  const withPhotos = async (now: ReturnType<typeof grab>) => {
    const cuts = await now.cuts, photos = new Map<string, Blob>();
    const slots = now.items.map(({ c, slot }): Slot | null => {
      const cut = cuts.get(c.id);
      if (!cut || !c.looks || (c.blank && !slot?.missing)) return slot;
      const photo = crypto.randomUUID();
      photos.set(photo, cut);
      return { ...slot, photo };
    });
    await keepPhotos(photos);
    return slots;
  };
  const fillIn = async (found: Seat[], rest: number[], home: string) => {
    if (saving.current) return;
    saving.current = true;
    try {
      const slots = await withPhotos(frozen.current!), before = new Map(state.binders.map((b) => [b.id, b]));
      const went: { slot: Slot; binder: string; page: number; at: number }[] = [];
      update((s) => {
        for (const { i, binder, page, at } of found) { s.binders.find((b) => b.id === binder)!.pages[page].slots[at] = slots[i]; went.push({ slot: slots[i]!, binder, page, at }); }
        const more = rest.map((i) => slots[i]!);
        append(s.binders.find((b) => b.id === home)!, more).forEach((spot, n) => went.push({ slot: more[n], binder: home, ...spot }));
        const at = (slot: Slot) => frozen.current!.grid.cells[slots.indexOf(slot)];
        went.sort((a, b) => at(a.slot) - at(b.slot));
      });
      navigator.vibrate?.(30);
      const said = [found.length && `filled ${found.length} placeholder${found.length === 1 ? '' : 's'}`, rest.length && `added ${rest.length} card${rest.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
      setToast({ text: `${said[0].toUpperCase()}${said.slice(1)}.`, go: () => { setToast(null); setWent(went); }, undo: () => {
        setToast(null);
        update((s) => {
          for (const { slot, binder, page, at } of went) {
            const p = s.binders.find((b) => b.id === binder)?.pages[page];
            if (p && JSON.stringify(p.slots[at]) === JSON.stringify(slot)) p.slots[at] = before.get(binder)!.pages[page]?.slots[at] ?? null;
          }
          for (const b of s.binders) while (b.pages.length > (before.get(b.id)?.pages.length ?? Infinity) && b.pages.at(-1)!.slots.every((x) => !x)) b.pages.pop();
        });
      } });
      letGo();
    } finally { saving.current = false; }
  };
  const savePage = async (binderId: string) => {
    if (saving.current) return;
    saving.current = true;
    try {
      const now = frozen.current ?? grab(), slots = await withPhotos(now);
      const b = state.binders.find((x) => x.id === binderId)!;
      let at = 0; const said: string[] = [];
      update((s) => {
        const draft = s.binders.find((x) => x.id === binderId)!;
        for (const page of asPages(b, now.grid, slots)) {
          const again = pageOf(draft, page);
          const blank = draft.pages.findIndex((p) => p.slots.every((x) => !x));
          at = again >= 0 ? again : blank >= 0 ? blank : draft.pages.length;
          draft.pages[at] = again >= 0 ? rescanned(draft.pages[at], page) : page;
          said.push(`page ${at + 1}${again >= 0 ? ' again' : ''}`);
        }
        s.target = binderId;
      });
      navigator.vibrate?.(30);
      setToast({ text: `Saved ${said.join(' and ')} of ${b.name}.`, go: () => openPage(binderId, at) });
      letGo();
    } finally { saving.current = false; frozen.current = null; }
  };

  const start = (m: 'live') => { setSample(null); setCamError(''); setView(NOTHING); scanner.start(); setMode(m); };
  const goMany = (id: string) => { setMany({ stack: id, log: [], seen: new Bulk() }); setToast(null); setOne(null); update((s) => { s.target = id; }); if (mode !== 'live') start('live'); };
  const openSample = async (s: Sample) => {
    try {
      const bitmap = await createImageBitmap(await (await fetch(file(s.photo))).blob());
      setFixes(new Map()); setSample(s); setPhoto(bitmap); setMode('photo');
      setView({ width: s.width, height: s.height, cards: s.cards.map((c) => ({ ...c, matches: c.matches.flatMap((m) => { const card = byKey.get(m.key); return card ? [{ card: card.i, sim: m.sim }] : []; }) })) });
    } catch { setCamError('That sample did not open. Try again.'); }
  };
  const usePhoto = async (chosen?: File) => {
    if (!chosen) return;
    setSample(null); scanner.start();
    try {
      const full = await createImageBitmap(chosen, { imageOrientation: 'from-image' });
      const k = Math.min(1, 3000 / Math.max(full.width, full.height));
      setPhoto(k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full);
      setMode('photo');
    } catch { setCamError('That file is not a photo this browser can open.'); }
  };
  const still = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (mode !== 'photo' || !photo || !still.current) return;
    still.current.width = photo.width; still.current.height = photo.height;
    still.current.getContext('2d')!.drawImage(photo, 0, 0);
  }, [mode, photo]);

  const PhotoButton = ({ text }: { text: string }) => (
    <label class="btn quiet file">{text}<input type="file" accept="image/*" onChange={(e) => { usePhoto(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
  );

  if (mode === 'off') return (
    <main class="screen start">
      {!PAGE && <div class="demo" aria-hidden="true">{DEMO.map((k) => { const c = byKey.get(k); return c && (
        <span key={k}><CardImage card={c} /><span class="tag"><b>{c.name}</b><PriceTag slot={{ card: k, variant: c.variants[0].id }} /></span></span>); })}</div>}
      <div class="intro">
        <h1>Point at a page.<br />See every card.</h1>
        <p>Bindr names and prices the whole binder page while you hold the phone over it. Show it one card to scan just that card.</p>
        {camError && <p class="error" role="alert">{camError}</p>}
        <button class="btn big" onClick={() => start('live')}>{PAGE ? 'Scan with the camera' : 'Start scanning'}</button>
        <PhotoButton text="Scan a photo" />
        <button class="btn quiet" onClick={() => (state.stacks.length ? setChoosing : setStacking)('many')}>Multi add to a stack</button>
        {samples.length > 0 && <details class="options samples"><summary><span>Already scanned pages</span></summary><div>{samples.map((s) => (
          <button key={s.name} onClick={() => openSample(s)}><img src={file(s.photo)} alt="" loading="lazy" /><span>{s.name}</span></button>))}</div></details>}
        <p class="hint">The first scan downloads the card scanner, about {40 + LANGUAGES.filter((l) => state.languages.includes(l[0])).reduce((s, l) => s + l[3], 0)} MB. After that it is stored on your phone. Choose the languages it knows in Settings.</p>
        {!state.binders.length && !state.stacks.length && <InstallCard />}
      </div>
      {choosing && <PickStack title="Multi add to a stack" close={() => setChoosing(null)} done={(id) => { setChoosing(null); goMany(id); }} />}
      {stacking && <NewStack close={() => setStacking(false)} done={(id) => { setStacking(false); goMany(id); }} />}
    </main>
  );

  const loose = known.filter((i) => !piled.includes(i.c.id) && (i.slot!.card || i.slot!.manual));
  /** Counts the cards in view into a stack. The same ones aren't counted again while they stay in view. */
  const stackPage = (id: string) => {
    const slots = loose.map((i) => i.slot!), ids = loose.map((i) => i.c.id);
    if (!slots.length) return;
    const text = toStack(id, slots);
    setPiled((l) => [...l, ...ids]); navigator.vibrate?.(30); letGo();
    setToast({ text, go: () => openPage(id, 0), undo: () => {
      update((s) => { const x = s.stacks.find((y) => y.id === id); if (x) pile(x, slots, -1); });
      setPiled((l) => l.filter((i) => !ids.includes(i))); setToast(null);
    } });
  };
  const single = one && !asPage && !many ? { c: one, slot: slotFor(one), card: cardFor(one) } : null;
  const put = async (id: string) => {
    const { c, slot, card } = single!;
    if (saving.current) return;
    saving.current = true;
    try {
      const to = await placeCard(id, card, slot!, oneShot.current);
      navigator.vibrate?.(30); setAdded({ id: c.id, text: to.text, go: () => openPage(id, to.page) });
    } finally { saving.current = false; }
  };
  const kept = open !== null && held.current?.id === open ? held.current : null;
  const openItem = items.find((i) => i.c.id === open) ?? (kept && { c: kept, slot: slotFor(kept), card: cardFor(kept) }), pickItem = items.find((i) => i.c.id === picking) ?? (single?.c.id === picking ? single : many && one?.id === picking ? { c: one, slot: null, card: null } : undefined);
  const replaces = openItem?.card ? state.binders.map((b) => ({ b, spot: spotFor(b, openItem.card, openItem.slot?.variant) })).filter((x) => x.spot.why === 'kept') : [];
  return (
    <main class="scan">
      {mode === 'live' ? <><video ref={video} playsInline muted />{page && <canvas ref={stillPage} class="still" />}</> : <canvas ref={still} class="still" />}
      <canvas ref={canvas} class="overlay" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { clearTimeout(press.current?.timer); press.current = null; }} onContextMenu={(e) => e.preventDefault()} />
      <div class="scan-top">
        <button class="round" aria-label="Stop scanning" onClick={() => { setMode('off'); setView(NOTHING); }}>✕</button>
        {many ? <div class="sum"><b>Multi add</b><small>{view.cards.length ? 'Keep them coming' : 'Show a card'}</small></div> : single ? <div class="sum"><b>Single card</b><small>{added?.id === single.c.id ? 'Show the next one' : single.card ? 'Add it below' : 'Hold it steady'}</small></div> : <div class="sum" aria-live="off"><b>{known.length || blanks ? sum.text : 'Looking…'}</b>
          <small>{view.cards.length ? `${known.length} of ${view.cards.length - blanks} cards${hunted ? ` · ${hunted} wanted` : ''}${blanks ? ` · ${blanks} to find` : ''}${grid.cols ? ` · ${grid.cols} × ${grid.rows}` : ''}` : 'Show a page, or one card up close'}</small>{known.length > 0 && from && <small>{from}</small>}</div>}
        {page && <span class="held">Snapshot</span>}
        {torch !== null && !page && <button class={`round${torch ? ' on' : ''}`} aria-label="Light" aria-pressed={torch} onClick={() => {
          const track = (video.current?.srcObject as MediaStream)?.getVideoTracks()[0];
          track?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }).then(() => setTorch(!torch)).catch(() => {});
        }}>☀</button>}
      </div>
      {!sample && status.state === 'loading' && <div class="load"><p>{status.share < 1 ? 'Downloading the card scanner' : 'Starting the card scanner'}</p><div class="bar"><i style={{ width: `${status.share * 100}%` }} /></div></div>}
      {!sample && status.state === 'failed' && <div class="load" role="alert"><p>The scanner did not start.</p><small>{status.message}</small><button class="btn" onClick={() => scanner.retry()}>Try again</button></div>}
      {toast && <div class="toast" role="status"><span>{toast.text}</span>{toast.undo && <button class="text-btn" onClick={toast.undo}>Undo</button>}{toast.go && <button class="text-btn" onClick={toast.go}>View</button>}</div>}
      {many ? <ManyCards many={many} name={state.stacks.find((x) => x.id === many.stack)?.name ?? ''} odd={one && one.looks >= 6 && !many.seen.has(one.id) ? one : null}
        choose={setPicking} more={() => addMany(many.log.slice(-1))}
        undo={() => { update((s) => { const x = s.stacks.find((y) => y.id === many.stack); if (x) pile(x, many.log.slice(-1), -1); }); setMany({ ...many, log: many.log.slice(0, -1) }); }}
        finish={(variant) => { const was = many.log[many.log.length - 1], to = { ...was, variant }; update((s) => { const x = s.stacks.find((y) => y.id === many.stack); if (x) { pile(x, [was], -1); pile(x, [to]); } }); setMany({ ...many, log: [...many.log.slice(0, -1), to] }); }}
        done={() => { const id = many.stack; setMany(null); left!.many = null; openPage(id, 0); }} />
      : single ? <SingleCard {...single} hunted={!!single.card && isWanted(single.card.key, single.slot?.variant, single.card.dex)} target={target ?? stack}
        added={added?.id === single.c.id ? added : null} again={() => setAdded(null)}
        finish={(variant) => { fix(single.c.id, { variant }); setAdded(null); }} choose={() => setPicking(single.c.id)}
        many={stack && mode === 'live' ? () => goMany(stack.id) : undefined} put={put} pocket={(start) => stack ? setAdded({ id: single.c.id, text: toStack(start, [single.slot!]), go: () => openPage(start, 0) }) : setAdding({ slot: single.slot!, card: single.card, photo: oneShot.current, id: single.c.id, start })} other={() => setAdding({ slot: single.slot!, card: single.card, photo: oneShot.current, id: single.c.id })}
        openPage={openPage} all={() => setCopies(single.card)} page={() => setAsPage(true)} next={mode === 'photo' ? <PhotoButton text="Next photo" /> : null} />
      : <div class="scan-foot">
        {known.length > 0 && !toast && !reading && <p class="hint">{page ? 'You can move the phone now. ' : ''}Tap a card to change its finish. Hold it for details or to add just that card.</p>}
        {mode === 'live' && status.state === 'ready' && (page || reading
          ? <button class="btn quiet shutter" disabled={reading} onClick={letGo}>{reading ? 'Reading the page…' : 'Back to live view'}</button>
          : <button class="btn quiet shutter" disabled={!view.cards.length} onClick={holdPage}><i />Take snapshot</button>)}
        <div class="row">
          <select aria-label="Save to" value={state.target ?? ''} onChange={(e) => { const v = e.currentTarget.value; if (v === 'new' || v === 'pile') { frozen.current = null; (v === 'new' ? setMaking : setStacking)(true); e.currentTarget.value = state.target ?? ''; } else update((s) => { s.target = v || null; }); }}>
            {!target && !stack && <option value="">No binder yet</option>}
            <optgroup label="Binders">{state.binders.map((b) => <option value={b.id}>{b.name}</option>)}<option value="new">New binder…</option></optgroup>
            <optgroup label="Stacks">{state.stacks.map((x) => <option value={x.id}>{x.name}</option>)}<option value="pile">New stack…</option></optgroup>
          </select>
          {stack ? <button class="btn" disabled={!loose.length || reading} onClick={() => stackPage(stack.id)}>{loose.length ? `Add ${loose.length} ${loose.length === 1 ? 'card' : 'cards'}` : known.length ? 'Added' : 'Add cards'}</button>
          : <button class="btn" disabled={reading || (!known.length && !blanks)} onClick={save}>Save page</button>}
          {mode === 'photo' && !sample && <PhotoButton text="Next photo" />}
        </div>
        {stack && mode === 'live' && !page && !reading && <button class="text-btn many-on" onClick={() => goMany(stack.id)}>Multi add: count every card I show</button>}
      </div>}
      {wrong && <WrongSize binder={wrong} size={size} close={() => setWrong(null)} use={(id) => { setWrong(null); savePage(id); }} make={() => { setWrong(null); setMaking(true); }} />}
      {making && <NewBinder size={grid.rows ? size : undefined} close={() => setMaking(false)} done={(id) => { setMaking(false); const b = state.binders.find((x) => x.id === id); if ((frozen.current || known.length || blanks) && b) trySave(b); }} />}
      {filling && <FillSheet {...filling} target={target} close={() => setFilling(null)} fill={(ticked) => { const rest = filling.order.filter((i) => ticked.includes(i)); setFilling(null); fillIn(filling.seats, rest, filling.home.id); }}
        page={() => { setFilling(null); if (target) trySave(target); else setMaking(true); }} />}
      {went && <WentTo went={went} close={() => setWent(null)} openPage={openPage} />}
      {stacking && <NewStack close={() => setStacking(false)} done={() => setStacking(false)} />}
      {copies && <Sheet title={copies.name} close={() => setCopies(null)}><Places card={copies} openPage={openPage} open /></Sheet>}
      {openItem && <CardPage key={open} title={openItem.card?.name ?? openItem.slot?.manual?.name ?? (openItem.slot?.missing ? 'Placeholder' : 'Not recognised')} sub={openItem.slot?.manual?.set} card={openItem.card} slot={openItem.slot ?? {}}
        change={(variant) => fix(openItem.c.id, { variant })} openPage={openPage} close={() => setOpen(null)}>
        {replaces.map(({ b, spot }) => <button class="btn wide" onClick={async () => {
          const { slot, card } = openItem; setOpen(null);
          const to = await placeCard(b.id, card, slot!, shot.current);
          navigator.vibrate?.(30); setToast({ text: to.text, go: () => openPage(b.id, to.page) });
        }}>Replace placeholder in {b.name}, page {spot.page + 1}</button>)}
        {openItem.slot && !openItem.slot.missing && <button class={`btn wide${replaces.length ? ' quiet' : ''}`} onClick={() => { setAdding({ slot: openItem.slot!, card: openItem.card, photo: shot.current, id: openItem.c.id }); setOpen(null); }}>Add to a binder or stack</button>}
        <button class="btn quiet wide" onClick={() => { setPicking(openItem.c.id); setOpen(null); }}>{openItem.slot && !openItem.slot.missing ? 'Wrong card? Choose another' : 'Choose a card'}</button>
      </CardPage>}
      {adding && <AddTo {...adding} close={() => setAdding(null)} done={(text, binder, page) => {
        const go = () => openPage(binder, page);
        if (single?.c.id === adding.id) { setAdded({ id: adding.id, text, go }); update((s) => { s.target = binder; }); } else setToast({ text, go });
        setAdding(null); navigator.vibrate?.(30);
      }} />}
      {pickItem && <Picker dex={needs[items.indexOf(pickItem)]} suggestions={pickItem.c.matches.map((m) => cards[m.card])} close={() => setPicking(null)}
        pick={(slot) => { if (many) { many.seen.name(pickItem.c, performance.now()); addMany([slot]); return setPicking(null); } fix(pickItem.c.id, { slot, variant: slot.variant }); setPicking(null); }} />}
    </main>
  );
}

/** Cards going into a stack one after another, with a way to put the last one right. */
function ManyCards({ many, name, odd, choose, more, undo, finish, done }: {
  many: Many; name: string; /** a card it can't name */ odd: Seen | null; choose: (id: number) => void; more: () => void; undo: () => void; finish: (variant: string) => void; done: () => void;
}) {
  const last = many.log[many.log.length - 1], card = byKey.get(last?.card ?? ''), n = many.log.length;
  return (
    <section class="scan-foot one" aria-label="Multi add">
      <div class="many-sum"><span>{name}</span><b key={n}>{n} added</b><span>{n > 0 && total(many.log.map((s) => slotPrice(s, (k) => byKey.get(k)))).text}</span></div>
      {last ? <div class="one-top" role="status"><div><b>{card?.name ?? last.manual?.name}</b><small>{card ? `${setName(card)} · ${card.number}` : last.manual?.set}</small></div><div class="one-price"><PriceTag slot={last} /></div></div>
        : <p class="hint">Show cards one after another, or lay a few out side by side. Each one is added by itself.</p>}
      {card && card.variants.length > 1 && <div class="one-finish" role="radiogroup" aria-label="Finish">{card.variants.map((v) =>
        <button key={v.id} role="radio" aria-checked={v.id === last.variant} class={v.id === last.variant ? 'on' : ''} onClick={() => finish(v.id)}>{v.label}</button>)}</div>}
      <div class="row">{last && <><button class="btn quiet" onClick={undo}>Undo</button><button class="btn quiet" onClick={more}>One more</button></>}<button class="btn" onClick={done}>Done</button></div>
      {odd && <div class="one-more"><span>Can’t name this one.</span><button class="text-btn" onClick={() => choose(odd.id)}>Choose the card</button></div>}
    </section>
  );
}

/** What the scanner shows for one card at a time: everything about it, and one tap to file it. */
function SingleCard({ c, card, slot, hunted, target, added, again, finish, choose, many, put, pocket, other, page, next, openPage, all }: {
  c: Seen; card: Card | null; slot: Slot | null; hunted: boolean; target: { id: string; name: string } | null; added: { text: string; go: () => void } | null; again: () => void;
  finish: (variant: string) => void; choose: () => void; /** add every card shown */ many?: () => void; put: (binder: string) => void; /** choose the pocket */ pocket: (binder: string) => void; other: () => void; page: () => void; next: ComponentChildren;
  openPage: OpenPage; /** list every copy held */ all: () => void;
}) {
  const spots = slot ? state.binders.map((b) => ({ b, spot: spotFor(b, card, slot.variant) })) : [];
  const kept = spots.filter((x) => x.spot.why === 'kept');
  // copies held, this finish first
  const have = card ? places(state, (x) => x.card === card.key) : [], n = copies(have), near = have.find((p) => p.slot.variant === slot?.variant) ?? have[0];
  return (
    <section class="scan-foot one" aria-label="Single card">
      {!slot ? <div class="one-top"><b>{c.looks ? 'Not recognised' : 'Reading…'}</b></div> : <>
        <div class="one-top"><div><b>{card?.name ?? slot.manual!.name}</b>{hunted && <em>Wanted</em>}
          <small>{card ? `${setName(card)} · ${card.number}${card.rarity ? ` · ${card.rarity}` : ''}` : slot.manual!.set}</small></div><div class="one-price"><PriceTag slot={slot} />{card && !ownPrice(card, slot.variant!) && <small>{origin([card], true)}</small>}</div></div>
        {near && !added && <div class="one-where"><button onClick={() => openPage((near.binder ?? near.stack).id, near.page, near.at)}><b>You have {n > 1 ? n : 'it'}</b> {(near.binder ?? near.stack).name}, {whereIn(near)}</button>
          {have.length > 1 && <button class="text-btn" onClick={all}>See all</button>}</div>}
        {card && card.variants.length > 1 && <div class="one-finish" role="radiogroup" aria-label="Finish">{card.variants.map((v) =>
          <button key={v.id} role="radio" aria-checked={v.id === slot.variant} class={v.id === slot.variant ? 'on' : ''} onClick={() => finish(v.id)}>{v.label}</button>)}</div>}</>}
      {added ? <div class="one-done" role="status"><span>{added.text}</span><button class="text-btn" onClick={added.go}>View</button><button class="text-btn" onClick={again}>Add another</button></div>
        : slot ? <div class="row">
          {kept.map(({ b, spot }) => <button class="btn to" onClick={() => put(b.id)}>Replace placeholder<small>{b.name}, page {spot.page + 1}</small></button>)}
          {!kept.length && target && <button class="btn" onClick={() => pocket(target.id)}>Add to {target.name}</button>}
          <button class={`btn${kept.length || target ? ' quiet' : ''}`} onClick={other}>{kept.length || target ? 'Somewhere else' : 'Add to binder'}</button></div>
        : c.looks > 0 && <button class="btn wide" onClick={choose}>Choose the card</button>}
      <div class="one-more">{slot && !added && <button class="text-btn" onClick={choose}>Wrong card?</button>}
        {!added && <button class="text-btn" onClick={page}>It’s a binder page</button>}{many && <button class="text-btn" onClick={many}>Multi add</button>}{next}</div>
    </section>
  );
}

/** Waits for the camera's next picture, and a little more, so that a few of them cover the shake of a tap. */
const nextFrame = (v: HTMLVideoElement) => new Promise<unknown>((r) => { setTimeout(r, 350); setTimeout(() => ('requestVideoFrameCallback' in v ? v.requestVideoFrameCallback(r) : setTimeout(r, 40)), 60); });

/** How crisp the middle of a picture is: the difference between neighbouring pixels. Only for comparing frames of one scene. */
function sharpness(b: ImageBitmap): number {
  const n = Math.min(480, b.width, b.height), c = new OffscreenCanvas(n, n), g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, n, n);
  const px = g.getImageData(0, 0, n, n).data; let sum = 0;
  for (let y = 0; y < n - 2; y += 2) for (let x = 0; x < n - 2; x++) { const i = (y * n + x) * 4 + 1; sum += (px[i] - px[i + 8]) ** 2 + (px[i] - px[i + 8 * n]) ** 2; }
  return sum;
}

/** Photo pixels -> screen pixels. The whole picture shows: what you see is what is scanned. */
function place(v: View, W: number, H: number) {
  const k = Math.min(W / v.width, H / v.height);
  const ox = (W - v.width * k) / 2, oy = (H - v.height * k) / 2;
  return (x: number, y: number): [number, number] => [x * k + ox, y * k + oy];
}

function clip(g: CanvasRenderingContext2D, s: string, max: number) {
  if (g.measureText(s).width <= max) return s;
  while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

function label(g: CanvasRenderingContext2D, q: Quad, slot: Slot | null, card: Card | null, read: boolean, need?: string, hunted?: boolean, bare?: boolean, tag = 'Wanted') {
  const w = widthOf(q), h = heightOf(q), [cx, cy] = centre(q);
  g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
  g.lineJoin = 'round'; const has = slot && !slot.missing;
  g.lineWidth = has ? 2.5 : 1.5;
  g.strokeStyle = hunted ? '#8be8d4' : has ? '#ffcb1f' : 'rgba(255,255,255,.65)';
  g.setLineDash(has ? [] : [6, 5]); g.stroke(); g.setLineDash([]);
  if (bare) return; // one card: the panel below says it all
  g.save(); g.translate(cx, cy); g.rotate(Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]));
  g.textBaseline = 'alphabetic';
  const s = Math.max(0.85, Math.min(1.5, w / 112)), pad = 6 * s, room = w - pad * 2;
  if (!slot) {
    if (w > 60) { g.font = `600 ${13 * s}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; /* an edge: a soft shadow is slow to draw */ g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 4; const say = read ? 'Tap to choose' : 'Reading…'; g.strokeText(say, 0, 4); g.fillStyle = '#fff'; g.fillText(say, 0, 4); }
    g.restore(); return;
  }
  if (slot.missing) {
    // a quiet strip: the page is about the cards that are there
    const bh = 24 * s;
    g.fillStyle = 'rgba(15,28,69,.8)'; g.fillRect(-w / 2 + 1, h / 2 - bh, w - 2, bh - 1);
    g.font = `600 ${13 * s}px "Barlow Condensed", sans-serif`; g.textAlign = 'left'; g.fillStyle = '#c3d0f5';
    g.fillText(clip(g, need ? `Need ${need}` : 'To find', room), -w / 2 + pad, h / 2 - 7.5 * s);
    g.restore(); return;
  }
  if (hunted) {
    g.font = `600 ${12.5 * s}px "Barlow Condensed", sans-serif`; g.textAlign = 'left';
    const tw = g.measureText(tag).width + 10 * s;
    g.fillStyle = '#8be8d4'; g.fillRect(-w / 2 + 1, -h / 2 + 1, tw, 18 * s);
    g.fillStyle = '#14234f'; g.fillText(tag, -w / 2 + 1 + 5 * s, -h / 2 + 14 * s);
  }
  const variant = card?.variants.find((v) => v.id === slot.variant)?.label ?? slot.manual?.language ?? '';
  const p = card ? priceOf(card, slot.variant!) : slotPrice(slot, () => undefined);
  const bh = 51 * s, top = h / 2 - bh;
  g.fillStyle = 'rgba(15,28,69,.86)'; g.fillRect(-w / 2 + 1, top, w - 2, bh - 1);
  g.textAlign = 'left';
  g.fillStyle = '#fff'; g.font = `600 ${14 * s}px "Barlow Condensed", sans-serif`;
  g.fillText(clip(g, card?.name ?? slot.manual!.name, room), -w / 2 + pad, top + 14.5 * s);
  g.fillStyle = '#c3d0f5'; g.font = `500 ${11.5 * s}px "Barlow Condensed", sans-serif`;
  g.fillText(clip(g, card ? card.language === 'english' ? `${card.number} ${setName(card)}` : `${languageTag(card.language)} ${card.number} ${sets[card.set].name}` : slot.manual!.number, room), -w / 2 + pad, top + 27.5 * s);
  g.fillStyle = p ? card && ownPrice(card, slot.variant!) ? '#fff' : '#ffcb1f' : '#c3d0f5'; g.font = `600 ${16 * s}px "Barlow Condensed", sans-serif`;
  const price = p ? money(p) : p === undefined ? '…' : 'No price';
  g.fillText(price, -w / 2 + pad, top + 44 * s);
  const used = g.measureText(price).width + 6 * s;
  if (variant && variant !== 'Normal') {
    g.font = `500 ${11.5 * s}px "Barlow Condensed", sans-serif`; g.fillStyle = '#8be8d4'; g.textAlign = 'right';
    g.fillText(clip(g, variant, room - used), w / 2 - pad, top + 44 * s);
  }
  g.restore();
}
