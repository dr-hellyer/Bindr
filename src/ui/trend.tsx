import { useEffect, useState } from 'preact/hooks';
import { byKey, type Card } from '../catalog';
import { convert, money, NATIVE, origin, ownPrice, priceOf, slotPrice, total, trendOf, trendOfAll, type Trend } from '../prices';
import { PAGE } from '../site';
import { state, type Slot } from '../store';
import { Arrow, Chart } from './value';

const PERIODS = [['Month', 30, 'in the last month'], ['6 months', 182, 'in 6 months'], ['Year', 365, 'in the last year'], ['All', null, '']] as const;
let chosen = 1;

/** How one copy's price has moved. */
export function PriceTrend({ card, variant }: { card: Card; variant: string }) {
  const [trend, setTrend] = useState<Trend | null | 'wait' | 'failed'>('wait'), [again, setAgain] = useState(0);
  useEffect(() => {
    if (PAGE) return;
    let off = false; setTrend('wait');
    trendOf(card, variant).then((t) => { if (!off) setTrend(t); }, () => { if (!off) setTrend('failed'); });
    return () => { off = true; };
  }, [card, variant, state.source, again]);
  if (PAGE) return <p class="hint trend">Price graphs show on the live site. This test page can’t fetch them.</p>;
  if (trend === 'wait') return <p class="trend wait">Loading price history…</p>;
  if (trend === 'failed') return <p class="hint trend">The price history did not load. <button class="text-btn" onClick={() => setAgain(again + 1)}>Try again</button></p>;
  if (!trend) return <p class="hint trend">No price history for this finish yet.</p>;
  return (
    <section class="trend" aria-label="Price history">
      <Periods points={trend.points} say={(n) => money(convert(n, NATIVE[trend.source]))} />
      {ownPrice(card, variant) && <p class="hint">The graph shows the market’s price, not yours.</p>}
      {trend.source !== state.source && <p class="hint">From {trend.source === 'cardmarket' ? 'Cardmarket' : 'TCGplayer'}.</p>}
    </section>
  );
}

/** A graph over a time that can be chosen, and how much it changed. */
function Periods({ points, say }: { points: { day: string; value: number }[]; say: (n: number) => string }) {
  const [period, setPeriod] = useState(chosen), [, length, name] = PERIODS[period], end = points[points.length - 1];
  const from = length === null ? '' : new Date(Date.parse(end.day) - length * 86_400_000).toISOString().slice(0, 10);
  const inside = points.filter((p) => p.day >= from), some = inside.length > 1 ? inside : points.slice(-2);
  const change = end.value - some[0].value, percent = some[0].value ? Math.round((change / some[0].value) * 100) : 0;
  // younger than the period, or with a gap at its start
  const short = length === null || Date.parse(some[0].day) - Date.parse(from) > 7 * 86_400_000;
  const when = short ? `since ${new Date(`${some[0].day}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : name;
  return (
    <>
      <div class="either four" role="radiogroup" aria-label="Period">{PERIODS.map(([text], i) => <button role="radio" aria-checked={i === period} class={i === period ? 'on' : ''} onClick={() => { chosen = i; setPeriod(i); }}>{text}</button>)}</div>
      <p class="change">{Math.abs(change) < 0.005 ? <b>No change</b> : <><Arrow up={change > 0} /> <b>{change > 0 ? 'Up' : 'Down'} {say(Math.abs(change))}</b>{percent !== 0 && ` (${Math.abs(percent)}%)`}</>} {when}</p>
      <Chart key={`${period} ${points.length} ${points[0].value}`} days={some} say={say} />
    </>
  );
}

/** What the cards in a binder or stack are worth, which opens to how that has changed. */
export function HeldValue({ slots, where }: { slots: Slot[]; where: 'binder' | 'stack' }) {
  const [open, setOpen] = useState(false);
  const sum = total(slots.map((s) => slotPrice(s, (k) => byKey.get(k))));
  if (!slots.length) return null;
  return (
    <details class="options value binder-value" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><span class="worth"><b>{sum.text}</b> across {slots.length.toLocaleString()} card{slots.length === 1 ? '' : 's'}{sum.missing > 0 && `, ${sum.missing.toLocaleString()} without a price`}</span></summary>
      {open && <div class="inside"><HeldTrend slots={slots} where={where} /></div>}
    </details>
  );
}

function HeldTrend({ slots, where }: { slots: Slot[]; where: string }) {
  const [points, setPoints] = useState<{ day: string; value: number }[] | null | 'failed'>(null), [done, setDone] = useState(0), [again, setAgain] = useState(0);
  const count = new Map<string, number>(); let fixed = 0, mine = 0;
  for (const s of slots) {
    const card = byKey.get(s.card ?? '');
    const v = s.variant ?? card?.variants[0].id ?? '';
    if (card && ownPrice(card, v)) { const p = priceOf(card, v); mine++; if (p?.currency === state.currency) fixed += p.amount; }
    else if (card) { const k = `${card.key} ${s.variant ?? card.variants[0].id}`; count.set(k, (count.get(k) ?? 0) + 1); } else if (s.manual) { const p = slotPrice(s, () => undefined); if (p?.currency === state.currency) fixed += p.amount; }
  }
  const copies = [...count].map(([k, n]) => { const at = k.lastIndexOf(' '); return { card: byKey.get(k.slice(0, at))!, variant: k.slice(at + 1), count: n }; });
  const from = origin(copies.map((c) => c.card));
  const sorts = new Set(copies.map((c) => c.card)).size;
  useEffect(() => {
    if (PAGE) return;
    let off = false; setPoints(null); setDone(0);
    trendOfAll(copies, fixed, (n) => { if (!off) setDone(n); }).then((p) => { if (!off) setPoints(p); }, () => { if (!off) setPoints('failed'); });
    return () => { off = true; };
  }, [[...count].join(), fixed, state.source, state.currency, again]);
  if (PAGE) return <p class="hint trend">Price graphs show on the live site. This test page can’t fetch them.</p>;
  if (points === 'failed') return <p class="hint trend">The price history did not load. <button class="text-btn" onClick={() => setAgain(again + 1)}>Try again</button></p>;
  if (!points) return <p class="trend wait">Loading price history… {sorts > 8 && `${done} of ${sorts}`}</p>;
  if (points.length < 2) return <p class="hint trend">No price history for these cards yet.</p>;
  return (
    <section class="trend" aria-label="Price history">
      <Periods points={points} say={(n) => money({ amount: n, currency: state.currency })} />
      <p class="hint">What the cards in this {where} now were worth on each day{from && `: ${from}`}.{mine > 0 && ` ${mine === 1 ? 'One has a price you set, which counts' : `${mine.toLocaleString()} have a price you set, which counts`} the same on every day.`}</p>
    </section>
  );
}
