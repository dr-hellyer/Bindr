// Pictures cut from the person's own scans, kept in this browser (IndexedDB:
// localStorage is far too small for them).
import { useEffect, useState } from 'preact/hooks';

let opening: Promise<IDBDatabase> | undefined;
const open = () => (opening ??= new Promise((done, fail) => {
  const r = indexedDB.open('bindr-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos');
  r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
}));
/** Works even where the browser refuses storage: then they last until the page closes. */
const memory = new Map<string, Blob>();
const urls = new Map<string, string>();

function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise((done, fail) => {
    const t = db.transaction('photos', mode), r = f(t.objectStore('photos'));
    t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => fail(t.error);
  }));
}

export async function keepPhotos(photos: Map<string, Blob>): Promise<void> {
  for (const [id, b] of photos) {
    memory.set(id, b);
    await run('readwrite', (s) => s.put(b, id)).then(() => memory.delete(id), () => {});
  }
}
export const readPhoto = async (id: string): Promise<Blob | undefined> => memory.get(id) ?? run<Blob>('readonly', (s) => s.get(id)).catch(() => undefined);

/** Forgets pictures no pocket uses any more. */
export async function dropUnused(used: Set<string>): Promise<void> {
  const keys = await run('readonly', (s) => s.getAllKeys()).catch(() => [] as IDBValidKey[]);
  for (const k of keys) if (!used.has(String(k))) await run('readwrite', (s) => s.delete(k)).catch(() => {});
}

export function usePhoto(id: string | undefined): string {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!id || urls.has(id)) return;
    let off = false;
    readPhoto(id).then((b) => { if (b) urls.set(id, URL.createObjectURL(b)); if (!off) bump((n) => n + 1); });
    return () => { off = true; };
  }, [id]);
  return (id && urls.get(id)) || '';
}

export const toText = (b: Blob): Promise<string> => new Promise((done, fail) => {
  const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(b);
});
export function fromText(url: string): Blob {
  const [head, body] = url.split(','), type = /^data:(image\/(?:jpeg|png|webp));base64$/.exec(head)?.[1];
  if (!type) throw new Error('That backup is damaged.');
  return new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type });
}
