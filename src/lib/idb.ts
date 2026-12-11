import type { AppData } from './types';
import { STORAGE_KEY, toDateKey, uid } from './utils';

export const isIdbRef = (s?: string): s is string => typeof s === 'string' && s.startsWith('idb:');
export const isDataImg = (s?: string): s is string => typeof s === 'string' && s.startsWith('data:image/');

const imgState = {
  dbPromise: null as Promise<IDBDatabase> | null,
  urls: new Map<string, string>(),
  gen: 0,
  subs: new Set<() => void>(),
};

export function bumpImages() {
  imgState.gen++;
  imgState.subs.forEach((fn) => fn());
}

export function subscribeImages(fn: () => void): () => void {
  imgState.subs.add(fn);
  return () => imgState.subs.delete(fn);
}

export function getImageGen() {
  return imgState.gen;
}

function openDb(name: string, storeName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no-idb'));
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function runTx<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, out: { v?: T }) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const out: { v?: T } = {};
    fn(tx.objectStore(storeName), out);
    tx.oncomplete = () => resolve(out.v as T);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function withImg<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore, out: { v?: T }) => void): Promise<T> {
  if (!imgState.dbPromise) {
    imgState.dbPromise = openDb('cyberjournal2077-img', 'img').catch((err) => {
      imgState.dbPromise = null;
      throw err;
    });
  }
  return imgState.dbPromise.then((db) => runTx(db, 'img', mode, fn));
}

export const idbPut = (entries: Array<[string, Blob | null]>) =>
  withImg<void>('readwrite', (store) => {
    const now = Date.now();
    entries.forEach(([key, blob]) => {
      if (blob) store.put({ blob, at: now }, key);
    });
  });

export const idbGet = (key: string): Promise<Blob | null> =>
  withImg<Blob | null>('readonly', (store, out) => {
    const req = store.get(key);
    req.onsuccess = () => {
      out.v = req.result ? req.result.blob : null;
    };
  });

export const idbList = (): Promise<Array<{ id: string; size: number; at: number }>> =>
  withImg<Array<{ id: string; size: number; at: number }>>('readonly', (store, out) => {
    out.v = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        out.v!.push({ id: String(cur.key), size: cur.value?.blob?.size || 0, at: cur.value?.at || 0 });
        cur.continue();
      }
    };
  });

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const header = dataUrl.slice(5, comma);
  const isBase64 = /;base64/i.test(header);
  const mime = header.split(';')[0] || 'application/octet-stream';
  if (!isBase64) return new Blob([decodeURIComponent(dataUrl.slice(comma + 1))], { type: mime });
  const raw = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function decodeImg(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

export function resizeImg(img: HTMLImageElement, maxDim: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, quality));
  return toBlob('image/webp').then((b) => (b && b.type === 'image/webp' ? b : toBlob('image/jpeg')));
}

export async function makeThumb(img: HTMLImageElement): Promise<Blob | null> {
  if (Math.max(img.width, img.height) <= 360) return null;
  try {
    return await resizeImg(img, 240, 0.75);
  } catch {
    return null;
  }
}

export async function storeImageFile(file: File, maxDim = 1440, quality = 0.86): Promise<string> {
  const img = await decodeImg(file);
  const full = (await resizeImg(img, maxDim, quality)) || file;
  const thumb = await makeThumb(img);
  const id = uid('img');
  await idbPut([
    [id, full],
    [`${id}.t`, thumb],
  ]);
  bumpImages();
  return `idb:${id}`;
}

export async function resolveImageUrl(id: string, thumb = false): Promise<string> {
  const key = thumb ? `${id}.t` : id;
  if (imgState.urls.has(key)) return imgState.urls.get(key)!;
  let blob: Blob | null = null;
  try {
    blob = await idbGet(key);
  } catch {
    /* ignore */
  }
  if (!blob && thumb) return resolveImageUrl(id, false);
  const url = blob ? URL.createObjectURL(blob) : '';
  if (url) imgState.urls.set(key, url);
  return url;
}

export function getCachedImageUrl(ref?: string, thumb = false): string | null {
  if (!isIdbRef(ref)) return ref || '';
  const id = ref.slice(4);
  return imgState.urls.get(thumb ? `${id}.t` : id) || null;
}

export function collectImages(data: AppData): string[] {
  const refs: string[] = [];
  const push = (s?: string) => {
    if (s) refs.push(s);
  };
  data.missions.forEach((m) => push(m.image));
  data.shards.forEach((s) => {
    push(s.image);
    (s.images || []).forEach(push);
  });
  data.cards.forEach((c) => {
    if (c.icon && c.icon.startsWith('url:')) push(c.icon.slice(4));
  });
  data.timers.forEach((t) => push(t.bgUrl));
  push(data.focus.bg);
  return refs;
}

// ============================================================
// AUTOMATIC SNAPSHOTS (cyberjournal2077-snap)
// ============================================================
export interface SnapshotRecord {
  id: string;
  app: string;
  kind: 'day' | 'before' | 'broken';
  at: number;
  label: string;
  stats: { missions: number; shards: number; days: number } | null;
  imgs: string[];
  body: Blob;
}

const snapState = { dbPromise: null as Promise<IDBDatabase> | null, lastDay: '' };
const SNAP_LIMITS: Record<string, number> = { day: 7, before: 3, broken: 3 };

function withSnap<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore, out: { v?: T }) => void): Promise<T> {
  if (!snapState.dbPromise) {
    snapState.dbPromise = openDb('cyberjournal2077-snap', 'snap').catch((err) => {
      snapState.dbPromise = null;
      throw err;
    });
  }
  return snapState.dbPromise.then((db) => runTx(db, 'snap', mode, fn));
}

export async function listSnapshots(): Promise<SnapshotRecord[]> {
  try {
    const all = await withSnap<SnapshotRecord[]>('readonly', (store, out) => {
      const req = store.getAll();
      req.onsuccess = () => {
        out.v = req.result || [];
      };
    });
    return all.filter((s) => s.app === STORAGE_KEY).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export async function saveSnapshot(kind: 'day' | 'before' | 'broken', jsonStr: string, label = '') {
  try {
    const now = Date.now();
    const id = `${STORAGE_KEY}|${kind}|${kind === 'day' ? toDateKey(new Date(now)) : now}`;
    let stats: SnapshotRecord['stats'] = null;
    try {
      const parsed = JSON.parse(jsonStr);
      stats = {
        missions: (parsed.missions || []).length,
        shards: (parsed.shards || []).length,
        days: Object.keys(parsed.ratings || {}).length,
      };
    } catch {
      /* ignore */
    }
    const rec: SnapshotRecord = {
      id,
      app: STORAGE_KEY,
      kind,
      at: now,
      label,
      stats,
      imgs: Array.from(new Set(jsonStr.match(/idb:[\w.-]+/g) || [])),
      body: new Blob([jsonStr], { type: 'application/json' }),
    };
    const existing = (await listSnapshots()).filter((s) => s.kind === kind && s.id !== id);
    const toDelete = existing.slice((SNAP_LIMITS[kind] || 3) - 1);
    await withSnap<void>('readwrite', (store) => {
      store.put(rec, id);
      toDelete.forEach((s) => store.delete(s.id));
    });
  } catch {
    /* ignore */
  }
}

export async function ensureDailySnapshot() {
  const day = toDateKey(new Date());
  if (snapState.lastDay === day) return;
  snapState.lastDay = day;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const all = await listSnapshots();
    if (!all.some((s) => s.id === `${STORAGE_KEY}|day|${day}`)) {
      await saveSnapshot('day', raw);
    }
  } catch {
    snapState.lastDay = '';
  }
}

export async function exportFullBackupJson(data: AppData, pretty = true): Promise<string> {
  const images: Record<string, string> = {};
  try {
    const ids = Array.from(new Set(collectImages(data).filter(isIdbRef).map((s) => s.slice(4))));
    for (const id of ids) {
      for (const k of [id, `${id}.t`]) {
        try {
          const blob = await idbGet(k);
          if (blob) images[k] = await blobToDataUrl(blob);
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
  return JSON.stringify(
    {
      app: 'cyberjournal2077',
      version: (window as unknown as { MJ_APP_VERSION?: string }).MJ_APP_VERSION || '2.0.0',
      exportedAt: new Date().toISOString(),
      data,
      images,
    },
    null,
    pretty ? 2 : 0
  );
}

export function triggerFileDownload(filename: string, content: string, mime = 'application/json'): boolean {
  try {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    return true;
  } catch {
    return false;
  }
}
