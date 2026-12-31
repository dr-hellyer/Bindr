import { loaded, sets, cards } from './catalog';
import { state } from './store';
import type { FromWorker, ToWorker } from './vision/worker';

export type Status =
  | { state: 'idle' } | { state: 'loading'; share: number }
  | { state: 'ready'; device: string } | { state: 'failed'; message: string };

type SeenMessage = Extract<FromWorker, { type: 'seen' }>;

/** One scanner for the life of the page: loading it is the slow part. */
class Scanner {
  status: Status = { state: 'idle' };
  /** milliseconds lately: finding the cards in a frame, and reading one card */ pace = { find: 0, read: 0 };
  onStatus: () => void = () => {};
  private worker?: Worker;
  private tryGpu = true;
  private watchdog = 0;
  private waiting: { done: (m: SeenMessage) => void; fail: (e: Error) => void }[] = [];

  start() {
    if (this.worker) return;
    this.set({ state: 'loading', share: 0 });
    this.worker = new Worker(new URL('./vision/worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'loading') {
        this.set({ state: 'loading', share: data.done / data.total });
        if (data.done >= data.total) this.watch();
      } else if (data.type === 'ready') { clearTimeout(this.watchdog); this.set({ state: 'ready', device: data.device }); }
      else if (data.type === 'seen') { this.pace = { find: data.find, read: data.reads ? (data.ms - data.find) / data.reads : this.pace.read }; this.waiting.shift()?.done(data); }
      else if (data.type === 'cuts') this.cutting.shift()?.(new Map(data.pictures));
      else this.fail(data.message);
    };
    this.worker.onerror = (e) => this.fail(e.message || 'The scanner stopped.');
    this.send({ type: 'init', base: new URL(import.meta.env.BASE_URL, location.href).href, sets: Uint16Array.from(cards, (c) => c.set),
      languageOf: Uint8Array.from(sets, (s) => loaded.findIndex((l) => l.language === s.language)),
      packs: loaded.filter((l) => state.languages.includes(l.language)), tryGpu: this.tryGpu });
  }

  /** A graphics driver can stall for good while starting. Give it a while, then do without it. */
  private watch() {
    clearTimeout(this.watchdog);
    if (this.tryGpu) this.watchdog = setTimeout(() => { this.tryGpu = false; this.retry(); }, 25000) as unknown as number;
  }

  /** Stops it, so the next scan starts with the languages now chosen. */
  stop() { this.cutting = []; clearTimeout(this.watchdog); this.worker?.terminate(); this.worker = undefined; this.waiting = []; this.set({ state: 'idle' }); }

  retry() { this.cutting = []; clearTimeout(this.watchdog); this.worker?.terminate(); this.worker = undefined; this.start(); }
  reset() { this.send({ type: 'reset' }); }

  scan(bitmap: ImageBitmap, still: boolean, hold = false): Promise<SeenMessage> {
    return new Promise((done, fail) => {
      this.waiting.push({ done, fail });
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
