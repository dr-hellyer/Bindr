// Putting Bindr on the home screen, and word of whether the cards are safe there.
import { useEffect, useState } from 'preact/hooks';
import { howToInstall, install, notNow, onPhone, putOff, safe } from '../phone';
import { state, unsaved } from '../store';

const usePhone = () => { const [, bump] = useState(0); useEffect(() => onPhone(() => bump((n) => n + 1)), []); };

function Steps({ how }: { how: 'apple' | 'menu' }) {
  const have = state.binders.length + state.stacks.length > 0;
  return how === 'menu' ? <p class="hint">Open your browser’s menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p> : <>
    <ol class="steps"><li>In Safari, tap <b>Share</b>, the square with an arrow. It may be behind the <b>•••</b> button.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Bindr from your home screen from then on.</li></ol>
    {have && <p class="hint"><b>Save a backup first.</b> On an iPhone the app starts empty, so restore the backup there under Settings.</p>}</>;
}

/** On the home page, until it is installed or turned down. */
export function InstallCard() {
  usePhone();
  const how = howToInstall(), [open, setOpen] = useState(false);
  if (!how || how === 'menu' || putOff()) return null;
  return (
    <section class="remind install" aria-label="Install Bindr">
      <p><b>Put Bindr on your home screen</b><small>{how === 'apple' ? 'It opens full screen, like an app. iPhones can clear cards kept in Safari if you don’t visit for a while.' : 'It opens full screen, like an app, and keeps the cards you have now.'}</small></p>
      {open && how === 'apple' && <Steps how="apple" />}
      <div>{!open && <button class="btn" onClick={() => (how === 'button' ? install() : setOpen(true))}>{how === 'button' ? 'Install Bindr' : 'Show me how'}</button>}
        <button class="btn quiet" onClick={notNow}>{open ? 'Done' : 'Not now'}</button></div>
    </section>
  );
}

/** In Settings, always there until it is installed. */
export function InstallHelp() {
  usePhone();
  const how = howToInstall();
  if (!how) return null;
  return <><h2>Install</h2>{how === 'button' ? <><p class="hint">Bindr opens full screen from your home screen, like an app, with the cards you have now.</p><button class="btn quiet" onClick={install}>Install Bindr</button></> : <Steps how={how} />}</>;
}

/** What the browser says about keeping the cards. */
export function Safe() {
  usePhone();
  if (unsaved || safe === null || !(state.binders.length + state.stacks.length)) return null;
  return <p class="hint">{safe ? 'Your browser has agreed not to clear your cards when your phone runs short of space.' : `Your browser may clear your cards if your phone runs short of space, so keep a backup.${howToInstall() ? ' Installing Bindr makes that less likely.' : ''}`}</p>;
}

/** The last change could not be written down. */
export const Unsaved = () => (unsaved ? <p class="remind" role="alert"><b>Your latest changes are not being saved</b><small>This browser’s storage is full or blocked, and they will be gone when Bindr closes. Save a backup now in Settings.</small></p> : null);
