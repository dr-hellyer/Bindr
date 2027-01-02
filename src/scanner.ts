import { loaded, sets, cards, stampLead } from './catalog';
import { state } from './store';
import type { FromWorker, Kind, Spent, ToWorker } from './vision/worker';

export type Status =
  | { state: 'idle' } | { state: 'loading'; share: number }
  | { state: 'ready'; device: string } | { state: 'failed'; message: string };

type SeenMessage = Extract<FromWorker, { type: 'seen' }>;

/** One scanner for the life of the page: loading it is the slow part. */
class Scanner {
  status: Status = { state: 'idle' };
  /** the last photo or snapshot read, or else the last live picture: how many cards, and milliseconds */
  pace: { reads: number; close: boolean; ms: number; find: number; spent: Spent } | null = null;
  /** seconds without a word while a picture is waiting, and how often that ended in a restart */
  private quiet = 0;
  private pulse = 0;
  stalls = 0;
  private trying?: (said: string[]) => void;
  onStatus: () => void = () => {};
  private worker?: Worker;
  private tryGpu = true;
  private watchdog = 0;
  private waiting: { part?: (m: SeenMessage) => void; done: (m: SeenMessage) => void; fail: (e: Error) => void }[] = [];

  start() {
    if (this.worker) return;
    this.set({ state: 'loading', share: 0 });
    this.worker = new Worker(new URL('./vision/worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      this.quiet = 0;
      if (data.type === 'loading') {
        this.set({ state: 'loading', share: data.done / data.total });
        if (data.done >= data.total) this.watch();
      } else if (data.type === 'ready') { clearTimeout(this.watchdog); this.set({ state: 'ready', device: data.device }); }
      else if (data.type === 'seen' && data.part) this.waiting[0]?.part?.(data);
      else if (data.type === 'seen') { const { reads, ms, find, spent, close = false } = data; if (reads && (close || !this.pace?.close)) this.pace = { reads, close, ms, find, spent }; this.waiting.shift()?.done(data); }
      else if (data.type === 'trial') { try { localStorage.setItem('bindr-chip', data.best); } catch { /* only for the next start */ } this.trying?.([...data.lines, `Quicker here: ${data.best === 'half' ? '16' : '32'} bit`]); this.stop(); }
      else if (data.type === 'cuts') this.cutting.shift()?.(new Map(data.pictures));
      else this.fail(data.message);
    };
    this.worker.onerror = (e) => this.fail(e.message || 'The scanner stopped.');
    this.send({ type: 'init', base: new URL(import.meta.env.BASE_URL, location.href).href, sets: Uint16Array.from(cards, (c) => c.set),
      languageOf: Uint8Array.from(sets, (s) => loaded.findIndex((l) => l.language === s.language)), lead: stampLead(),
      packs: loaded.filter((l) => state.languages.includes(l.language)), tryGpu: this.tryGpu, prefer: (() => { try { return (localStorage.getItem('bindr-chip') as Kind) ?? undefined; } catch { return undefined; } })() });
  }

  /** In words, for the settings and problem reports. */
  get speed(): string {
    const p = this.pace; if (!p) return '';
    const s = (x: number) => (x / 1000).toFixed(1);
    return `${p.close ? 'last snapshot or photo' : 'last live picture'}: ${p.reads} read in ${s(p.ms)} s (get picture ${s(p.spent.get)}, find ${s(p.find - Math.min(p.find, p.spent.get))}, cut out ${s(p.spent.cut)}, recognise ${s(p.spent.think)}, look up ${s(p.spent.look)})${p.spent.lots.length > 1 ? `. Each four: ${p.spent.lots.join(', ')} ms` : ''}`;
  }
  /** Times both kinds of model and uses the quicker from now on. */
  trial(): Promise<string[]> { return new Promise((done) => { this.trying = done; this.send({ type: 'trial' }); }); }

  /** A graphics driver can stall for good while starting. Give it a while, then do without it. */
  private watch() {
    clearTimeout(this.watchdog);
    if (this.tryGpu) this.watchdog = setTimeout(() => { this.tryGpu = false; this.retry(); }, 25000) as unknown as number;
  }

  /** Stops it, so the next scan starts with the languages now chosen. */
  stop() { this.cutting = []; clearTimeout(this.watchdog); this.worker?.terminate(); this.worker = undefined; this.waiting = []; this.set({ state: 'idle' }); }

  retry() { this.cutting = []; clearTimeout(this.watchdog); this.worker?.terminate(); this.worker = undefined; this.start(); }
  /** It stopped answering: give up on what it was reading and start afresh. */
  private restart() {
    const w = this.waiting; this.waiting = []; this.quiet = 0; this.stalls++;
    w.forEach((x) => x.fail(new Error('The scanner stopped answering.')));
    this.retry();
  }
  reset() { this.send({ type: 'reset' }); }

  /** `part` gets what has been read so far, for a photo or a held page. */
  scan(bitmap: ImageBitmap, still: boolean, hold = false, part?: (m: SeenMessage) => void): Promise<SeenMessage> {
    return new Promise((done, fail) => {
      if (!this.waiting.length) this.quiet = 0;
      this.waiting.push({ part, done, fail });
      // counted in ticks, which stop along with the scanner when the phone is put away
      this.pulse ||= setInterval(() => { if (!this.waiting.length) { clearInterval(this.pulse); this.pulse = 0; } else if (!document.hidden && ++this.quiet > 20) this.restart(); }, 1000) as unknown as number;
      this.worker!.postMessage({ type: 'frame', bitmap, still, hold } satisfies ToWorker, [bitmap]);
    });
  }

  private cutting: ((m: Map<number, Blob>) => void)[] = [];
  /** Pictures of the cards last seen, by their id. Never holds up a save for long. */
  cut(only?: number): Promise<Map<number, Blob>> {
    if (!this.worker) return Promise.resolve(new Map());
    return new Promise((done) => { this.cutting.push(done); setTimeout(() => done(new Map()), 5000); this.send({ type: 'cut', only }); });
  }

  private fail(message: string) {
    clearTimeout(this.watchdog);
    const w = this.waiting; this.waiting = [];
    w.forEach((x) => x.fail(new Error(message)));
    this.set({ state: 'failed', message });
  }
  private send(m: ToWorker) { this.worker?.postMessage(m); }
  private set(s: Status) { this.status = s; this.onStatus(); }
}
export const scanner = new Scanner();
