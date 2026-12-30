import { useEffect, useMemo, useState } from 'preact/hooks';
import { later, saveBackup, status } from '../backup';
import { state } from '../store';

const cards = (n: number) => `${n.toLocaleString()} card${n === 1 ? '' : 's'}`;
export const SAVED = 'Backup saved. Keep the file somewhere other than this phone, such as a cloud drive.';

/** Asks for a backup when there is enough to lose. Not a pop-up: it waits on the page. */
export function BackupReminder() {
  const [tick, bump] = useState(0);
  const at = useMemo(() => status(), [state, tick]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 8000); return () => clearTimeout(t); }, [done]);
  if (done) return <p class="remind ok" role="status">{SAVED}</p>;
  if (!at.due) return null;
  return (
    <section class="remind" aria-label="Backup reminder">
      <p><b>{at.fresh ? `${cards(at.fresh)} not backed up` : 'Changes not backed up'}</b>
        <small>Your cards are stored in this browser only. Save a copy in case your phone or browser loses them.</small></p>
      {failed && <p class="error" role="alert">The backup was not saved. Please try again.</p>}
      <div><button class="btn" disabled={busy} onClick={async () => {
        setBusy(true); setFailed(false);
        const r = await saveBackup();
        setBusy(false); setDone(r === 'saved'); setFailed(r === 'failed'); bump((n) => n + 1);
      }}>{busy ? 'Saving…' : 'Save backup'}</button>
        <button class="btn quiet" onClick={() => { later(); bump((n) => n + 1); }}>Later</button></div>
    </section>
  );
}

/** For Settings: when the last backup was, and what it lacks. */
export function lastBackup(): string {
  const { at, changed, fresh } = status();
  if (!at) return state.binders.length || state.stacks.length ? 'You have not saved a backup yet.' : '';
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `on ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `Last backup ${when}. ${!changed ? 'Everything is in it.' : fresh ? `${cards(fresh)} added since.` : 'You have made changes since.'}`;
}
