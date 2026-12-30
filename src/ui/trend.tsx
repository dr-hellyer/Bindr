import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../catalog';
import { convert, money, NATIVE, trendOf, type Trend } from '../prices';
import { PAGE } from '../site';
import { state } from '../store';
import { Arrow, Chart } from './value';

const PERIODS = [['Month', 30, 'in the last month'], ['6 months', 182, 'in 6 months'], ['Year', 365, 'in the last year'], ['All', null, '']] as const;
let chosen = 1;

/** How one copy's price has moved. */
export function PriceTrend({ card, variant }: { card: Card; variant: string }) {
  const [trend, setTrend] = useState<Trend | null | 'wait' | 'failed'>('wait'), [period, setPeriod] = useState(chosen), [again, setAgain] = useState(0);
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
  const { points, source } = trend, [, length, name] = PERIODS[period], end = points[points.length - 1];
  const from = length === null ? '' : new Date(Date.parse(end.day) - length * 86_400_000).toISOString().slice(0, 10);
  const inside = points.filter((p) => p.day >= from), some = inside.length > 1 ? inside : points.slice(-2);
  const say = (n: number) => money(convert(n, NATIVE[source])), change = end.value - some[0].value, percent = some[0].value ? Math.round((change / some[0].value) * 100) : 0;
  // younger than the period, or with a gap at its start
  const short = length === null || Date.parse(some[0].day) - Date.parse(from) > 7 * 86_400_000;
  const when = short ? `since ${new Date(`${some[0].day}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : name;
  return (
    <section class="trend" aria-label="Price history">
      <div class="either four" role="radiogroup" aria-label="Period">{PERIODS.map(([text], i) => <button role="radio" aria-checked={i === period} class={i === period ? 'on' : ''} onClick={() => { chosen = i; setPeriod(i); }}>{text}</button>)}</div>
      <p class="change">{Math.abs(change) < 0.005 ? <b>No change</b> : <><Arrow up={change > 0} /> <b>{change > 0 ? 'Up' : 'Down'} {say(Math.abs(change))}</b>{percent !== 0 && ` (${Math.abs(percent)}%)`}</>} {when}</p>
      <Chart key={`${period} ${variant} ${card.key}`} days={some} say={say} />
      {source !== (state.source) && <p class="hint">From {source === 'cardmarket' ? 'Cardmarket' : 'TCGplayer'}.</p>}
    </section>
  );
}
