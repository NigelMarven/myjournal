import type { AppData, SyncRuntime } from './types';
import {
  CHECK_MAGIC,
  SYNC_STORAGE_KEY,
  plural,
  sanitizeAndMigrate,
} from './utils';
import {
  bumpImages,
  collectImages,
  decodeImg,
  idbGet,
  idbPut,
  isIdbRef,
  makeThumb,
  saveSnapshot,
} from './idb';

// Exact 53-bit hash compatible with v1.1.3 encrypted Supabase mj_items & mj-files!
function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const hashVal = (v: unknown) => cyrb53(JSON.stringify(v === undefined ? null : v)).toString(36);
export const hashRaw = (s: string) =>
  (cyrb53(s, 1).toString(36).padStart(11, '0') + cyrb53(s, 7).toString(36).padStart(11, '0')).slice(0, 15);

const toBase64 = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 32768)));
  }
  return btoa(out);
};

const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const encodeUtf8 = (s: string): Uint8Array<ArrayBuffer> => {
  const bytes = new TextEncoder().encode(s);
  const out = new Uint8Array(new ArrayBuffer(bytes.length));
  out.set(bytes);
  return out;
};

const keyCache = { raw: '', key: null as CryptoKey | null, ids: '' };

async function importKey(rawB64: string): Promise<CryptoKey> {
  if (keyCache.raw !== rawB64 || !keyCache.key) {
    keyCache.key = await crypto.subtle.importKey('raw', fromBase64(rawB64), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
    keyCache.ids = toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', encodeUtf8(`ids:${rawB64}`))));
    keyCache.raw = rawB64;
  }
  return keyCache.key;
}

async function encryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new Uint8Array(new ArrayBuffer(data.byteLength));
  plain.set(data);
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(new ArrayBuffer(12 + enc.length));
  out.set(iv);
  out.set(enc, 12);
  return out;
}

async function decryptBytes(key: CryptoKey, packed: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const iv = new Uint8Array(new ArrayBuffer(12));
  iv.set(packed.subarray(0, 12));
  const body = new Uint8Array(new ArrayBuffer(packed.byteLength - 12));
  body.set(packed.subarray(12));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body));
}

const encryptText = async (key: CryptoKey, text: string) => toBase64(await encryptBytes(key, encodeUtf8(text)));
const decryptText = async (key: CryptoKey, b64: string) =>
  new TextDecoder().decode(await decryptBytes(key, fromBase64(b64)));
const hashKey = (k: string) => hashRaw(`${keyCache.ids}|${k}`);

// Collections & scalar paths identical to v1.1.3 for seamless cross-version E2EE sync
const COLLECTIONS: string[][] = [
  ['sections'],
  ['missions'],
  ['shards'],
  ['tags'],
  ['cards'],
  ['timers'],
  ['focus', 'sessions'],
  ['focus', 'inbox'],
  ['persona', 'traits'],
];

const SCALARS: Record<string, string[]> = {
  focus: ['goals', 'lastMin', 'breakMin', 'strictScreen', 'bg', 'bgDim', 'lastMode', 'checkEvery', 'checkWin'],
  persona: ['name'],
  meta: ['retroIgnored', 'since', 'lastBackupAt'],
};

export function flattenData(data: AppData): Map<string, unknown> {
  const map = new Map<string, unknown>();
  const obj = data as unknown as Record<string, Record<string, unknown>>;
  for (const path of COLLECTIONS) {
    const name = path.join('.');
    const list = (path.reduce<unknown>((cur, p) => (cur as Record<string, unknown>)?.[p], data) || []) as Array<{
      id?: string;
    }>;
    const order: string[] = [];
    for (const item of list) {
      if (item && item.id != null) {
        map.set(`${name}:${item.id}`, item);
        order.push(item.id);
      }
    }
    map.set(`order:${name}`, order);
  }
  for (const [k, v] of Object.entries(data.ratings || {})) map.set(`ratings:${k}`, v);
  for (const [k, v] of Object.entries(data.settings || {})) map.set(`settings:${k}`, v);
  for (const [group, keys] of Object.entries(SCALARS)) {
    for (const k of keys) {
      if (obj[group] && obj[group][k] !== undefined) map.set(`${group}:${k}`, obj[group][k]);
    }
  }
  return map;
}

function unflattenData(map: Map<string, unknown>, base: AppData): AppData {
  const out = {
    ...base,
    focus: { ...base.focus },
    persona: { ...base.persona },
    meta: { ...base.meta },
    ratings: {} as AppData['ratings'],
    settings: { ...base.settings } as unknown as Record<string, unknown>,
  } as unknown as Record<string, Record<string, unknown>>;

  const buckets: Record<string, Map<string, unknown>> = {};
  for (const [fullKey, val] of map) {
    const idx = fullKey.indexOf(':');
    const prefix = fullKey.slice(0, idx);
    const id = fullKey.slice(idx + 1);
    if (prefix === 'order') continue;
    if (prefix === 'ratings') (out.ratings as Record<string, unknown>)[id] = val;
    else if (prefix === 'settings') (out.settings as Record<string, unknown>)[id] = val;
    else if (SCALARS[prefix]) {
      if (!out[prefix]) out[prefix] = {};
      out[prefix][id] = val;
    } else {
      if (!buckets[prefix]) buckets[prefix] = new Map();
      buckets[prefix].set(id, val);
    }
  }

  for (const path of COLLECTIONS) {
    const name = path.join('.');
    const bucket = buckets[name] || new Map<string, unknown>();
    const ordered: unknown[] = [];
    const seen = new Set<string>();
    const orderList = (map.get(`order:${name}`) as string[] | undefined) || [];
    for (const rawId of orderList) {
      const id = String(rawId);
      if (bucket.has(id) && !seen.has(id)) {
        ordered.push(bucket.get(id));
        seen.add(id);
      }
    }
    for (const [id, val] of bucket) {
      if (!seen.has(id)) ordered.push(val);
    }
    if (path.length === 1) (out as unknown as Record<string, unknown>)[path[0]] = ordered;
    else out[path[0]][path[1]] = ordered;
  }

  return sanitizeAndMigrate(out);
}

interface SyncState {
  provider: 'supabase';
  url: string;
  anonKey: string;
  email: string;
  uid: string;
  key: string;
  token: string;
  refreshToken: string;
  tokenAt: number;
  expiresAt: number;
  cursor: number;
  local: Record<string, string>;
  dirty: Record<string, number>;
  files: Record<string, number>;
  last: string;
}

interface SyncEngineInternal {
  st: SyncState | null;
  app: {
    get: () => AppData;
    apply: (changes: Array<{ k: string; t: number; v?: unknown; x?: number }>, replace?: boolean) => number;
    hold: () => void;
  } | null;
  busy: boolean;
  again: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  retry: ReturnType<typeof setTimeout> | null;
  es: WebSocket | null;
  status: string;
  err: string;
  fail: number;
  subs: Set<() => void>;
  filesBusy: boolean;
  miss: Record<string, number>;
  okDel: boolean;
  hold: number;
  holdAsked: boolean;
}

interface MjSupabaseGlobal {
  DEFAULT_URL: string;
  DEFAULT_KEY: string;
  isRealtimeConnected: () => boolean;
  getFileSyncError: () => string;
  refreshSession: (st: SyncState, ctx: unknown) => Promise<string>;
  pull: (st: SyncState, cursor: number, ctx: unknown) => Promise<{ changes: Array<{ k: string; t: number; v?: unknown; x?: number }>; max: number }>;
  push: (ctx: unknown) => Promise<void>;
  syncNow: (ctx: unknown) => Promise<void>;
  connectRealtime: (ctx: unknown) => Promise<void>;
  disconnectRealtime: (ctx: unknown) => void;
  authenticate: (params: Record<string, string>, ctx: unknown) => Promise<{ st: SyncState; empty: boolean; same: boolean }>;
}

const getSB = (): MjSupabaseGlobal | null =>
  ((window as unknown as { __MJ_SUPABASE?: MjSupabaseGlobal }).__MJ_SUPABASE) || null;

export const syncAvailable =
  typeof window !== 'undefined' && !!(window.crypto && window.crypto.subtle);

const Ia: SyncEngineInternal = {
  st: null,
  app: null,
  busy: false,
  again: false,
  timer: null,
  retry: null,
  es: null,
  status: 'off',
  err: '',
  fail: 0,
  subs: new Set(),
  filesBusy: false,
  miss: {},
  okDel: false,
  hold: 0,
  holdAsked: false,
};

function loadSt(): SyncState | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_STORAGE_KEY) || 'null');
    return raw && raw.url && raw.uid && raw.provider === 'supabase' ? raw : null;
  } catch {
    return null;
  }
}

if (syncAvailable) Ia.st = loadSt();

function saveSt() {
  try {
    if (Ia.st) localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(Ia.st));
    else localStorage.removeItem(SYNC_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

const isOn = () => !!(Ia.st && Ia.st.token);

function setStatus(status: string | null, err?: string) {
  if (status) Ia.status = status;
  if (err !== undefined) Ia.err = err;
  Ia.subs.forEach((fn) => fn());
}

export function subscribeSync(fn: () => void): () => void {
  Ia.subs.add(fn);
  return () => Ia.subs.delete(fn);
}

export function getSyncRuntime(): SyncRuntime {
  const sb = getSB();
  const st = Ia.st;
  const on = isOn();
  return {
    ok: syncAvailable && !!sb,
    on,
    st: st as unknown as Record<string, unknown> | null,
    status: Ia.status,
    err: Ia.err,
    pending: st ? Object.keys(st.dirty || {}).length : 0,
    realtime: !!(on && sb && sb.isRealtimeConnected()),
    fileErr: on && sb && typeof sb.getFileSyncError === 'function' ? sb.getFileSyncError() : '',
  };
}

export function markDirty(data: AppData, ts?: number): boolean {
  const st = Ia.st;
  if (!st || !st.token) return false;
  const flat = flattenData(data);
  const now = ts || Date.now();
  let changed = 0;
  for (const [k, v] of flat) {
    const h = hashVal(v);
    if (st.local[k] !== h) {
      st.local[k] = h;
      st.dirty[k] = now;
      changed++;
    }
  }
  for (const k of Object.keys(st.local)) {
    if (!flat.has(k)) {
      delete st.local[k];
      st.dirty[k] = now;
      changed++;
    }
  }
  if (changed) saveSt();
  return changed > 0;
}

function applyChanges(
  data: AppData,
  changes: Array<{ k: string; t: number; v?: unknown; x?: number }>,
  replace?: boolean
): { n: number; d?: AppData } {
  const st = Ia.st!;
  if (!replace) markDirty(data);
  const base: AppData = replace
    ? {
        ...data,
        sections: [],
        missions: [],
        shards: [],
        tags: [],
        cards: [],
        timers: [],
        ratings: {},
        focus: { ...data.focus, sessions: [], inbox: [] },
      }
    : data;
  const flat = flattenData(base);
  const applied: string[] = [];
  for (const ch of changes) {
    const k = ch.k;
    if (!replace) {
      if ((st.dirty[k] || 0) >= ch.t) continue;
      if (ch.x ? !(k in st.local) : st.local[k] === hashVal(ch.v)) {
        delete st.dirty[k];
        continue;
      }
    }
    if (ch.x) flat.delete(k);
    else flat.set(k, ch.v);
    delete st.dirty[k];
    applied.push(k);
  }
  if (!applied.length && !replace) {
    saveSt();
    return { n: 0 };
  }
  const next = unflattenData(flat, base);
  const nextFlat = flattenData(next);
  for (const k of applied) {
    if (nextFlat.has(k)) st.local[k] = hashVal(nextFlat.get(k));
    else delete st.local[k];
  }
  saveSt();
  return { n: applied.length, d: next };
}

function buildCtx() {
  return {
    Ia,
    Ea: 20,
    va: 0.3,
    CHECK_MAGIC,
    isOn,
    saveSt,
    setStatus,
    markDirty,
    flatten: flattenData,
    importKey,
    encryptText,
    decryptText,
    encryptBytes,
    decryptBytes,
    hashKey,
    hashRaw,
    encodeUtf8,
    toBase64,
    plural,
    collectImages,
    isIdb: isIdbRef,
    idbGet,
    idbPut,
    makeThumb,
    decodeImg,
    bumpImages,
    scheduleSync,
  };
}

export function syncNow(): Promise<void> {
  const sb = getSB();
  if (!sb) return Promise.resolve();
  return sb.syncNow(buildCtx());
}

export function scheduleSync(delay = 1500) {
  if (Ia.timer) clearTimeout(Ia.timer);
  Ia.timer = setTimeout(() => {
    void syncNow();
  }, delay);
}

export function connectRealtime() {
  const sb = getSB();
  if (sb) void sb.connectRealtime(buildCtx());
}

export function disconnectRealtime() {
  const sb = getSB();
  if (sb) sb.disconnectRealtime(buildCtx());
}

export async function authenticateSupabase(params: {
  email: string;
  password: string;
  phrase: string;
  mode: 'signin' | 'signup';
  url?: string;
  anonKey?: string;
}) {
  const sb = getSB();
  if (!sb) throw new Error('Модуль Supabase не загружен');
  return sb.authenticate(
    {
      url: params.url || sb.DEFAULT_URL,
      anonKey: params.anonKey || sb.DEFAULT_KEY,
      email: params.email,
      password: params.password,
      phrase: params.phrase,
      mode: params.mode,
    },
    buildCtx()
  );
}

export async function finishSyncSetup(st: SyncState, strategy: 'resume' | 'push' | 'replace' | 'merge') {
  const sb = getSB();
  if (!sb || !Ia.app) return;
  const ctx = buildCtx();
  if (strategy !== 'resume') {
    st.local = {};
    st.dirty = {};
    st.cursor = 0;
    st.files = {};
  }
  Ia.st = st;
  saveSt();
  if (strategy === 'replace') {
    await saveSnapshot('before', JSON.stringify(Ia.app.get()), 'Перед загрузкой из облака');
    const pulled = await sb.pull(st, 0, ctx);
    Ia.app.apply(pulled.changes, true);
    st.cursor = pulled.max;
    saveSt();
  }
  connectRealtime();
  await syncNow();
}

export function disconnectSync() {
  disconnectRealtime();
  if (Ia.timer) clearTimeout(Ia.timer);
  if (Ia.retry) clearTimeout(Ia.retry);
  Ia.st = null;
  saveSt();
  setStatus('off', '');
}

export function confirmBulkDeletePush() {
  Ia.okDel = true;
  Ia.holdAsked = false;
  scheduleSync(0);
}

export function allowOneReplaceReset() {
  Ia.okDel = true;
}

export function bindSyncApp(handlers: {
  get: () => AppData;
  set: (next: AppData) => void;
  onHold: (count: number) => void;
}): () => void {
  const sb = getSB();
  if (!syncAvailable || !sb) return () => {};

  Ia.app = {
    get: handlers.get,
    apply: (changes, replace) => {
      const res = applyChanges(handlers.get(), changes, replace);
      if (res.d) handlers.set(res.d);
      return res.n;
    },
    hold: () => {
      if (Ia.holdAsked) return;
      Ia.holdAsked = true;
      handlers.onHold(Ia.hold);
    },
  };

  const ctx = buildCtx();
  if (isOn()) {
    const st = Ia.st!;
    (async () => {
      if (st.refreshToken && (!st.expiresAt || Date.now() >= st.expiresAt)) {
        try {
          await sb.refreshSession(st, ctx);
        } catch (err: unknown) {
          if ((err as { auth?: boolean })?.auth) {
            st.token = '';
            st.refreshToken = '';
            saveSt();
            disconnectRealtime();
            setStatus('auth', 'Сессия истекла — войди заново');
          }
        }
      }
      if (isOn()) {
        connectRealtime();
        void syncNow();
      }
    })();
  }

  const onVis = () => {
    if (document.visibilityState === 'visible' && isOn()) {
      if (!Ia.es) connectRealtime();
      scheduleSync(250);
    }
  };
  const onOnline = () => {
    if (isOn()) scheduleSync(250);
  };

  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('online', onOnline);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('online', onOnline);
    disconnectRealtime();
  };
}
