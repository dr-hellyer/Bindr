// A problem, written down with what is needed to find it. Nothing is sent unless the person sends it.
import { useEffect, useState } from 'preact/hooks';
import { errors, installed } from '../phone';
import { scanner } from '../scanner';
import { PAGE } from '../site';
import { held, state } from '../store';
import { Sheet } from './bits';

declare const __VERSION__: string;
export const VERSION = __VERSION__;

async function details(): Promise<string> {
  const ua = (navigator as any).userAgentData, more = await ua?.getHighEntropyValues?.(['model', 'platformVersion']).catch(() => null);
  const s = scanner.status, { find, read, of } = scanner.pace;
  return [`Bindr: ${VERSION}${PAGE ? ', test page' : installed() ? ', installed' : ', in the browser'}`,
    more?.model && `Phone: ${more.model}, ${ua.platform} ${more.platformVersion}`,
    `Browser: ${navigator.userAgent}`, `Screen: ${innerWidth} × ${innerHeight}`,
    `Scanner: ${s.state === 'ready' ? `${s.device === 'webgpu' ? 'graphics chip' : 'processor'}${find ? `, ${Math.round(find)} ms to find, ${Math.round(read)} ms a card (${of.map(Math.round).join(' + ')})` : ''}` : s.state}`,
    `Scans: ${state.languages.join(', ')}`, `Cards: ${held(state).reduce((n, x) => n + x.count, 0)}`,
    errors.length && `Errors: ${errors.join(' | ')}`].filter(Boolean).join('\n');
}

export function Report({ close }: { close: () => void }) {
  const [text, setText] = useState(''), [about, setAbout] = useState(''), [said, setSaid] = useState('');
  useEffect(() => { details().then(setAbout); }, []);
  const full = `${text.trim()}\n\n${about}`;
  const copy = async () => { try { await navigator.clipboard.writeText(full); setSaid('Copied. Paste it into a message.'); } catch { setSaid('It could not be copied. Select the text below instead.'); } };
  const share = async () => {
    if (!navigator.share) return copy();
    try { await navigator.share({ title: 'Bindr problem', text: full }); } catch (e) { if ((e as Error).name !== 'AbortError') await copy(); }
  };
  const first = text.trim().split('\n')[0].slice(0, 70);
  return (
    <Sheet title="Report a problem" close={close}>
      <div class="form">
        <label>What went wrong?<textarea rows={4} maxLength={1500} placeholder="What you did, and what happened" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        <button class="btn" disabled={!text.trim()} onClick={share}>Send to whoever shared Bindr</button>
        {text.trim() && <a class="btn quiet" target="_blank" rel="noreferrer" href={`https://github.com/dr-hellyer/Bindr/issues/new?title=${encodeURIComponent(first)}&body=${encodeURIComponent(full)}`}>Post it on GitHub</a>}
        {said && <p role="status">{said}</p>}
        <p class="hint">GitHub needs a free account, and anyone can read what is posted there.</p>
        <details class="options"><summary><span>What goes with it</span></summary><pre class="about-phone">{about}</pre></details>
      </div>
    </Sheet>
  );
}
