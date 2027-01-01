import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { history, over } from '../history';
import { convert, money, NATIVE } from '../prices';
import { state } from '../store';
import { Paid } from './note';

const PERIODS = [['Month', 30, 'in the last month'], ['Year', 365, 'in the last year'], ['All', null, '']] as const;
const date = (day: string, year = false) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
let left = false;

/** The total, which opens to how it has changed. */
export function Value({ children }: { /** the total and what it covers */ children: ComponentChildren }) {
  const [open, setOpen] = useState(left);
  const [period, setPeriod] = useState(0);
  const { days } = history, source = state.source === 'tcgplayer' ? 0 : 1;
  if (!days.length) return <p class="worth">{children}</p>;
  const say = (n: number) => money(convert(n, NATIVE[state.source]));
  const what = (n: number) => (Math.abs(n) < 0.005 ? 'No change' : `${n > 0 ? 'Up' : 'Down'} ${say(Math.abs(n))}`);
  const [, length, name] = PERIODS[period], o = over(days, source, length), when = o.short ? `since ${date(o.some[0].day, o.some[0].day.slice(0, 4) !== days[days.length - 1].day.slice(0, 4))}` : name;
  const month = over(days, source, 30);
  const mixed = state.stacks.some((x) => x.items.length) && state.binders.some((b) => b.pages.some((p) => p.slots.some((s) => s && !s.missing)));
  return (
    <details class="options value" open={open} onToggle={(e) => { left = e.currentTarget.open; setOpen(left); }}>
      <summary><span class="worth">{children}{!open && days.length > 1 && Math.abs(month.change) >= 0.005 && <small><Arrow up={month.change > 0} /> {what(month.change)} {month.short ? `since ${date(month.some[0].day)}` : 'in the last month'}</small>}</span></summary>
      {open && <div class="inside">
        {days.length < 2 ? <p class="hint">Bindr started noting what your cards are worth on {date(days[0].day)}. Open it on another day and the change shows here.</p> : <>
          <div class="either three" role="radiogroup" aria-label="Period">{PERIODS.map(([text], i) => <button role="radio" aria-checked={i === period} class={i === period ? 'on' : ''} onClick={() => setPeriod(i)}>{text}</button>)}</div>
          <p class="change"><b>{what(o.change)}</b> {when}{mixed && ', binders and stacks together'}</p>
          <Chart key={period} days={o.some.map((d) => ({ day: d.day, value: d.value[source], more: `${d.cards.toLocaleString()} card${d.cards === 1 ? '' : 's'}` }))} say={say} />
          <dl class="why"><dt>Prices going up or down</dt><dd>{signed(o.prices, say)}</dd><dt>Cards added or removed{Object.keys(state.own).length > 0 && ', and prices you set'}</dt><dd>{signed(o.added, say)}</dd></dl></>}
        <Paid />
      </div>}
    </details>
  );
}
const signed = (n: number, say: (n: number) => string) => (Math.abs(n) < 0.005 ? say(0) : `${n > 0 ? '+' : '−'}${say(Math.abs(n))}`);
export const Arrow = ({ up }: { up: boolean }) => <i class={`arrow ${up ? 'up' : 'down'}`} aria-hidden="true">{up ? '▲' : '▼'}</i>;

const W = 320, H = 120;
export interface Point { day: string; value: number; /** said beside the day's value */ more?: string }
/** One line over real dates, so a week away takes up a week. Touch it to read a day. */
export function Chart({ days, say }: { days: Point[]; say: (n: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const v = days.map((d) => d.value), t = days.map((d) => Date.parse(d.day));
  const low = Math.min(...v), high = Math.max(...v), flat = high - low < 0.005;
  const x = (i: number) => ((t[i] - t[0]) / (t[t.length - 1] - t[0] || 1)) * W, y = (n: number) => (flat ? H / 2 : H - ((n - low) / (high - low)) * H);
  const years = days[0].day.slice(0, 4) !== days[days.length - 1].day.slice(0, 4), i = at ?? days.length - 1, pct = (x(i) / W) * 100;
  const point = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), to = ((e.clientX - r.left) / r.width) * W;
    setAt(t.reduce((best, _, j) => (Math.abs(x(j) - to) < Math.abs(x(best) - to) ? j : best), 0));
  };
  const key = (e: KeyboardEvent) => { const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (by) { e.preventDefault(); setAt(Math.max(0, Math.min(days.length - 1, i + by))); } };
  return (
    <figure class="chart">
      <p class="reading" aria-live="polite"><b>{say(v[i])}</b> {date(days[i].day, true)}{days[i].more && ` · ${days[i].more}`}</p>
      <div class="plot" tabIndex={0} role="slider" aria-label="Day" aria-valuemin={0} aria-valuemax={days.length - 1} aria-valuenow={i} aria-valuetext={`${date(days[i].day, true)}, ${say(v[i])}`}
        onPointerDown={point} onPointerMove={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {!flat && <><line class="grid" x1="0" x2={W} y1="0" y2="0" /><line class="grid" x1="0" x2={W} y1={H} y2={H} /></>}
          <polyline points={v.map((n, j) => `${x(j)},${y(n)}`).join(' ')} /></svg>
        {!flat && <><small class="high">{say(high)}</small><small class="low">{say(low)}</small></>}
        {at !== null && <i class="cross" style={{ left: `${pct}%` }} />}
        <i class="dot" style={{ left: `${pct}%`, top: `${(y(v[i]) / H) * 100}%` }} />
      </div>
      <figcaption><span>{date(days[0].day, years)}</span><span>{date(days[days.length - 1].day, years)}</span></figcaption>
    </figure>
  );
}
