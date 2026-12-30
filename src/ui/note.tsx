// What someone wants to remember about a copy: its condition, what it cost, when, and anything else.
import { useEffect, useRef, useState } from 'preact/hooks';
import { byKey } from '../catalog';
import { convert, money, slotPrice, total } from '../prices';
import { held, state, type Remark, type Slot } from '../store';

const CONDITIONS = ['Mint', 'Near mint', 'Lightly played', 'Moderately played', 'Heavily played', 'Damaged'];
const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** Without the empty parts, always in the same order, so two notes can be compared. */
const tidy = ({ condition, paid, currency, date, text }: Remark): Remark | undefined => {
  const n: Remark = { ...(condition && { condition }), ...(paid !== undefined && { paid, currency: currency ?? state.currency }), ...(date && { date }), ...(text?.trim() && { text: text.trim() }) };
  return Object.keys(n).length ? n : undefined;
};
/** "12", "12.50" and "$1,200.50", and "12,50" where that is how it is written. */
export const amount = (t: string): number | undefined => {
  const s = t.replace(/[^\d.,]/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '').replace(',', '.'), n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
};

/** Kept as it is typed. */
export function NoteBox({ slot, many, save }: { slot: Slot; /** it stands for several copies */ many?: boolean; save: (slot: Slot, note: Remark | undefined) => void }) {
  const [note, setNote] = useState<Remark>(slot.note ?? {}), [paid, setPaid] = useState(slot.note?.paid === undefined ? '' : String(slot.note.paid)), [open, setOpen] = useState(false);
  const wait = useRef<Remark | null>(null), timer = useRef(0), now = useRef({ slot, save });
  now.current = { slot, save };
  const flush = () => { clearTimeout(timer.current); if (wait.current) { const n = tidy(wait.current); wait.current = null; now.current.save(now.current.slot, n); } };
  useEffect(() => { addEventListener('pagehide', flush); return () => { removeEventListener('pagehide', flush); flush(); }; }, []);
  const change = (next: Remark) => { const n = { ...note, ...next }; setNote(n); wait.current = n; clearTimeout(timer.current); timer.current = setTimeout(flush, 400) as unknown as number; };
  const cost = note.paid === undefined ? null : { amount: note.paid, currency: note.currency ?? state.currency }, worth = slotPrice(slot, (k) => byKey.get(k));
  const then = cost && convert(cost.amount, cost.currency), gain = then && worth && worth.currency === then.currency ? worth.amount - then.amount : null;
  const sum = [note.condition, cost && `paid ${money(cost)}`, note.date && day(note.date), note.text?.trim()].filter(Boolean).join(' · ');
  return (
    <details class="options note" onToggle={(e) => setOpen(e.currentTarget.open)} onFocusOut={flush}>
      <summary><span>Condition and notes{!open && sum && <small>{sum}</small>}</span></summary>
      <div class="form">
        <label>Condition<select value={note.condition ?? ''} onChange={(e) => change({ condition: e.currentTarget.value })}>
          <option value="">Not noted</option>{CONDITIONS.map((c) => <option>{c}</option>)}</select></label>
        <div class="pair"><label>Paid{many && ' for each'} ({cost?.currency ?? state.currency})<input inputMode="decimal" autocomplete="off" value={paid} onInput={(e) => { setPaid(e.currentTarget.value); change({ paid: amount(e.currentTarget.value), currency: slot.note?.currency ?? state.currency }); }} /></label>
          <label>Date<input type="date" value={note.date ?? ''} onChange={(e) => change({ date: e.currentTarget.value })} /></label></div>
        {gain !== null && <p class="hint">{Math.abs(gain) < 0.005 ? 'Worth what you paid.' : `Worth ${money({ amount: Math.abs(gain), currency: worth!.currency })} ${gain > 0 ? 'more' : 'less'} than you paid.`}</p>}
        <label>Note<textarea rows={2} maxLength={500} placeholder="Signed, a gift, from which shop…" value={note.text ?? ''} onInput={(e) => change({ text: e.currentTarget.value })} /></label>
      </div>
    </details>
  );
}

/** What was paid for the cards where that was noted, beside what they are worth. */
export function Paid() {
  const some = held(state).filter(({ slot }) => slot.note?.paid !== undefined), n = some.reduce((m, x) => m + x.count, 0);
  if (!n) return null;
  const add = (f: (s: Slot) => ReturnType<typeof slotPrice>) => total(some.flatMap(({ slot, count }) => Array(count).fill(f(slot)))).text;
  return <p class="hint paid">You noted what you paid for {n.toLocaleString()} card{n === 1 ? '' : 's'}: <b>{add((s) => convert(s.note!.paid!, s.note!.currency ?? state.currency))}</b>. {n === 1 ? 'It is' : 'They are'} worth <b>{add((s) => slotPrice(s, (k) => byKey.get(k)))}</b> now.</p>;
}
