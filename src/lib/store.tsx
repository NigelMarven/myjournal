import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, SyncRuntime, TabId } from './types';
import {
  STORAGE_KEY,
  createEmptyData,
  eveningDateKey,
  inEveningWindow,
  parseDateSafe,
  sanitizeAndMigrate,
  todayKey,
  addDays,
  toDateKey,
  cardsForDate,
} from './utils';
import { setAudioPrefs, sfx } from './audio';
import { sendNotification } from './notifications';
import { ensureDailySnapshot, saveSnapshot } from './idb';
import {
  allowOneReplaceReset,
  bindSyncApp,
  confirmBulkDeletePush,
  finishSyncSetup,
  getSyncRuntime,
  markDirty,
  scheduleSync,
  subscribeSync,
} from './sync';

export interface DialogRequest {
  title: string;
  text?: string;
  ok?: string;
  cancel?: string;
  extra?: string;
  danger?: boolean;
  input?: boolean;
  value?: string;
  placeholder?: string;
}

interface ActiveDialog extends DialogRequest {
  resolve: (val: boolean | string | null) => void;
}

interface ToastItem {
  msg: string;
  undoLabel?: string;
  onUndo?: () => void;
  k: number;
}

interface StoreValue {
  data: AppData;
  update: <K extends keyof AppData>(key: K, val: AppData[K] | ((prev: AppData[K]) => AppData[K])) => void;
  patchData: (fn: (prev: AppData) => AppData) => void;
  replaceAll: (next: AppData) => void;
  undoable: (msg: string, keys: Array<keyof AppData> | null, run: () => void) => void;
  toast: (msg: string, action?: { label: string; run: () => void }) => void;
  ask: (req: DialogRequest) => Promise<boolean | string | null>;
  tab: TabId;
  setTab: (t: TabId) => void;
  resolvedTheme: 'dark' | 'light';
  sync: SyncRuntime;
  eveningPromptDate: string | null;
  dismissEveningPrompt: (ignoreRetroDate?: string) => void;
  focusOverlayOpen: boolean;
  setFocusOverlayOpen: (open: boolean) => void;
  startFocusForMission: (missionId?: string) => void;
  pendingFocusMissionId: string | null;
  clearPendingFocusMission: () => void;
  cmdOpen: boolean;
  setCmdOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  eveningModalDate: string | null;
  setEveningModalDate: (d: string | null) => void;
  weeklyReviewOpen: boolean;
  setWeeklyReviewOpen: (open: boolean) => void;
  markBackupDone: () => void;
  registerBackHandler: (fn: () => boolean) => () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

function loadInitialData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeAndMigrate(JSON.parse(raw));
    }
  } catch (err) {
    console.error('[MyJournal] Failed to parse localStorage, preserving broken snapshot:', err);
    try {
      const broken = localStorage.getItem(STORAGE_KEY);
      if (broken) void saveSnapshot('broken', broken, 'Повреждённые данные при запуске');
    } catch {
      /* ignore */
    }
  }
  return createEmptyData();
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [data, setData] = useState<AppData>(loadInitialData);
  const dataRef = useRef<AppData>(data);
  dataRef.current = data;

  const [tab, setTabState] = useState<TabId>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}.tab2`) as TabId | null;
      if (saved && ['today', 'tasks', 'focus', 'journal', 'analytics'].includes(saved)) return saved;
    } catch {
      /* ignore */
    }
    return 'today';
  });

  const [dialog, setDialog] = useState<ActiveDialog | null>(null);
  const [toastItem, setToastItem] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sync, setSync] = useState<SyncRuntime>(getSyncRuntime);

  const [focusOverlayOpen, setFocusOverlayOpen] = useState(false);
  const [pendingFocusMissionId, setPendingFocusMissionId] = useState<string | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [eveningModalDate, setEveningModalDate] = useState<string | null>(null);
  const [weeklyReviewOpen, setWeeklyReviewOpen] = useState(false);
  const [eveningDismissed, setEveningDismissed] = useState<string>('');
  const backHandlersRef = useRef<Array<() => boolean>>([]);

  const registerBackHandler = useCallback((fn: () => boolean) => {
    backHandlersRef.current.push(fn);
    return () => {
      backHandlersRef.current = backHandlersRef.current.filter((h) => h !== fn);
    };
  }, []);

  const [sysDark, setSysDark] = useState<boolean>(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => setSysDark(mq.matches);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    } catch {
      return undefined;
    }
  }, []);

  const resolvedTheme: 'dark' | 'light' =
    data.settings.theme === 'auto' ? (sysDark ? 'dark' : 'light') : data.settings.theme;

  useEffect(() => {
    setAudioPrefs(!!data.settings.sound, !!data.settings.haptics);
  }, [data.settings.sound, data.settings.haptics]);

  useEffect(() => {
    const bg = resolvedTheme === 'dark' ? '#020203' : '#E7E8EC';
    document.body.style.background = bg;
    document.documentElement.style.background = bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
  }, [resolvedTheme]);

  // Persist to localStorage + markDirty for Supabase E2EE sync
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      void ensureDailySnapshot();
      return;
    }
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        toast('Память переполнена — удали лишние фото');
      }
      if (markDirty(data)) scheduleSync();
    }, 220);
    return () => clearTimeout(timer);
  }, [data]);

  const toast = useCallback((msg: string, action?: { label: string; run: () => void }) => {
    setToastItem({ msg, undoLabel: action?.label, onUndo: action?.run, k: Date.now() });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastItem(null), action ? 5500 : 2300);
  }, []);

  const ask = useCallback((req: DialogRequest) => {
    return new Promise<boolean | string | null>((resolve) => {
      setDialog({ ...req, resolve });
    });
  }, []);

  const update = useCallback(
    <K extends keyof AppData>(key: K, val: AppData[K] | ((prev: AppData[K]) => AppData[K])) => {
      setData((prev) => ({
        ...prev,
        [key]: typeof val === 'function' ? (val as (p: AppData[K]) => AppData[K])(prev[key]) : val,
      }));
    },
    []
  );

  const patchData = useCallback((fn: (prev: AppData) => AppData) => {
    setData((prev) => fn(prev));
  }, []);

  const replaceAll = useCallback((next: AppData) => {
    allowOneReplaceReset();
    setData(sanitizeAndMigrate(next));
  }, []);

  const undoable = useCallback(
    (msg: string, keys: Array<keyof AppData> | null, run: () => void) => {
      const snap = dataRef.current;
      run();
      toast(msg, {
        label: 'Отменить',
        run: () => {
          setData((cur) => {
            const next = { ...cur };
            const restoreKeys = keys || (Object.keys(snap) as Array<keyof AppData>);
            restoreKeys.forEach((k) => {
              (next as Record<string, unknown>)[k as string] = snap[k];
            });
            return next;
          });
          sfx('ok');
          toast('Удаление отменено');
        },
      });
    },
    [toast]
  );

  const setTab = useCallback((t: TabId) => {
    setTabState(t);
    try {
      localStorage.setItem(`${STORAGE_KEY}.tab2`, t);
    } catch {
      /* ignore */
    }
  }, []);

  const startFocusForMission = useCallback((missionId?: string) => {
    setPendingFocusMissionId(missionId || '');
    setTab('focus');
  }, [setTab]);

  const clearPendingFocusMission = useCallback(() => setPendingFocusMissionId(null), []);

  const markBackupDone = useCallback(() => {
    update('meta', (m) => ({ ...m, lastBackupAt: new Date().toISOString() }));
  }, [update]);

  // Subscribe to Supabase E2EE sync runtime
  useEffect(() => {
    const unsub = subscribeSync(() => setSync(getSyncRuntime()));
    const unbind = bindSyncApp({
      get: () => dataRef.current,
      set: (next) => {
        dataRef.current = next;
        setData(next);
      },
      onHold: async (count) => {
        const ans = await ask({
          title: 'Синхронизация приостановлена',
          text: `Устройство собирается удалить в облаке ${count} записей сразу. Выбери действие.`,
          ok: 'Взять из облака',
          extra: 'Удалить в облаке',
          cancel: 'Позже',
        });
        if (ans === 'extra') {
          confirmBulkDeletePush();
        } else if (ans === true && getSyncRuntime().st) {
          try {
            await finishSyncSetup(getSyncRuntime().st as never, 'replace');
            sfx('ok');
            toast('Данные загружены из облака');
          } catch {
            sfx('error');
            toast('Не удалось загрузить из облака');
          }
        }
      },
    });
    return () => {
      unsub();
      unbind();
    };
  }, [ask, toast]);

  // Soft non-intrusive evening/retro prompt computation (NEVER hijacks full screen!)
  const [minuteTick, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinuteTick((x) => x + 1), 60000);
    return () => clearInterval(id);
  }, []);

  // Periodic native OS notifications: evening window & upcoming task deadlines (<= 60 min)
  useEffect(() => {
    void minuteTick;
    if (!data.settings.notifications) return;

    const now = new Date();
    const nowMs = now.getTime();
    const { winStart, winEnd } = data.settings;

    // 1. Evening review reminder (once per day when evening window opens and day is unrated)
    if (inEveningWindow(now, winStart, winEnd)) {
      const evKey = eveningDateKey(now, winStart, winEnd);
      if (!data.ratings[evKey] && cardsForDate(data.cards, evKey).length > 0) {
        try {
          const storageKey = `${STORAGE_KEY}.notif.evening`;
          if (localStorage.getItem(storageKey) !== evKey) {
            localStorage.setItem(storageKey, evKey);
            void sendNotification(
              'Вечерний итог дня',
              'Окно оценки открыто — отметь сегодняшние привычки за 30 секунд.',
              true
            );
          }
        } catch {
          /* ignore */
        }
      }
    }

    // 2. Task deadline reminder (once per task+deadline when <= 60 min remaining)
    try {
      const dlKey = `${STORAGE_KEY}.notif.deadlines`;
      const rawSent = localStorage.getItem(dlKey);
      const sentMap: Record<string, number> = rawSent ? JSON.parse(rawSent) : {};
      let changed = false;

      for (const m of data.missions) {
        if (m.done || !m.deadline) continue;
        const due = parseDateSafe(m.deadline);
        if (!due) continue;
        const diffMs = due.getTime() - nowMs;
        if (diffMs > -5 * 60000 && diffMs <= 60 * 60000) {
          const sig = `${m.id}@${m.deadline}`;
          if (!sentMap[sig]) {
            sentMap[sig] = nowMs;
            changed = true;
            const minsLeft = Math.max(1, Math.round(diffMs / 60000));
            const sub = diffMs <= 0 ? 'Срок наступил' : `Осталось ~${minsLeft} мин`;
            void sendNotification('Скоро дедлайн', `${m.title || 'Задача'} · ${sub}`, true);
          }
        }
      }

      if (changed) {
        // Prune entries older than 7 days
        const cutoff = nowMs - 7 * 86400000;
        const pruned: Record<string, number> = {};
        for (const [k, ts] of Object.entries(sentMap)) {
          if (ts >= cutoff) pruned[k] = ts;
        }
        localStorage.setItem(dlKey, JSON.stringify(pruned));
      }
    } catch {
      /* ignore */
    }
  }, [data.cards, data.missions, data.ratings, data.settings, minuteTick]);

  const eveningPromptDate = useMemo(() => {
    void minuteTick;
    const now = new Date();
    const { winStart, winEnd, retro } = data.settings;
    // 1. Evening window for today
    if (inEveningWindow(now, winStart, winEnd)) {
      const k = eveningDateKey(now, winStart, winEnd);
      if (!data.ratings[k] && eveningDismissed !== k && cardsForDate(data.cards, k).length > 0) {
        return k;
      }
    }
    // 2. Missed yesterday (soft banner, never forced popup)
    if (retro) {
      const y = toDateKey(addDays(now, -1));
      if (
        !data.ratings[y] &&
        !data.meta.retroIgnored.includes(y) &&
        eveningDismissed !== y &&
        cardsForDate(data.cards, y).length > 0
      ) {
        return y;
      }
    }
    return null;
  }, [data.cards, data.meta.retroIgnored, data.ratings, data.settings, eveningDismissed, minuteTick]);

  const dismissEveningPrompt = useCallback(
    (ignoreRetroDate?: string) => {
      if (ignoreRetroDate) {
        setEveningDismissed(ignoreRetroDate);
        if (ignoreRetroDate !== todayKey()) {
          update('meta', (m) => ({
            ...m,
            retroIgnored: [...m.retroIgnored.filter((d) => d !== ignoreRetroDate), ignoreRetroDate].slice(-90),
          }));
        }
      }
    },
    [update]
  );

  // Android native Back button hook integration
  useEffect(() => {
    (window as unknown as { __mjAppHandleBack?: () => boolean }).__mjAppHandleBack = () => {
      if (dialog) {
        dialog.resolve(null);
        setDialog(null);
        return true;
      }
      if (cmdOpen) {
        setCmdOpen(false);
        return true;
      }
      if (weeklyReviewOpen) {
        setWeeklyReviewOpen(false);
        return true;
      }
      if (eveningModalDate) {
        setEveningModalDate(null);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (focusOverlayOpen) {
        setFocusOverlayOpen(false);
        return true;
      }
      // Screen-level mobile detail sheets / drawers
      for (let i = backHandlersRef.current.length - 1; i >= 0; i -= 1) {
        if (backHandlersRef.current[i]()) return true;
      }
      if (tab !== 'today') {
        setTab('today');
        return true;
      }
      return false;
    };
    return () => {
      delete (window as unknown as { __mjAppHandleBack?: () => boolean }).__mjAppHandleBack;
    };
  }, [cmdOpen, dialog, eveningModalDate, focusOverlayOpen, setTab, settingsOpen, tab, weeklyReviewOpen]);

  const value = useMemo<StoreValue>(
    () => ({
      data,
      update,
      patchData,
      replaceAll,
      undoable,
      toast,
      ask,
      tab,
      setTab,
      resolvedTheme,
      sync,
      eveningPromptDate,
      dismissEveningPrompt,
      focusOverlayOpen,
      setFocusOverlayOpen,
      startFocusForMission,
      pendingFocusMissionId,
      clearPendingFocusMission,
      cmdOpen,
      setCmdOpen,
      settingsOpen,
      setSettingsOpen,
      eveningModalDate,
      setEveningModalDate,
      weeklyReviewOpen,
      setWeeklyReviewOpen,
      markBackupDone,
      registerBackHandler,
    }),
    [
      data,
      update,
      patchData,
      replaceAll,
      undoable,
      toast,
      ask,
      tab,
      setTab,
      resolvedTheme,
      sync,
      eveningPromptDate,
      dismissEveningPrompt,
      focusOverlayOpen,
      startFocusForMission,
      pendingFocusMissionId,
      clearPendingFocusMission,
      cmdOpen,
      settingsOpen,
      eveningModalDate,
      weeklyReviewOpen,
      markBackupDone,
      registerBackHandler,
    ]
  );

  return (
    <StoreContext.Provider value={value}>
      {children}
      {dialog && <DialogModal dialog={dialog} close={() => setDialog(null)} />}
      {toastItem && (
        <div
          key={toastItem.k}
          className="fixed bottom-[74px] md:bottom-12 left-1/2 -translate-x-1/2 z-[260] flex items-center gap-3 px-4 py-2.5 text-xs font-semibold tracking-wide max-w-[92vw]"
          style={{
            background: 'var(--orange-grad)',
            color: 'var(--orange-fg)',
            boxShadow: 'var(--orange-glow)',
          }}
        >
          <span>{toastItem.msg}</span>
          {toastItem.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toastItem.onUndo;
                setToastItem(null);
                fn?.();
              }}
              className="px-2 py-0.5 text-[11px] font-bold uppercase cursor-pointer"
              style={{ background: 'rgba(0,0,0,0.2)', color: '#09090B' }}
            >
              {toastItem.undoLabel || 'Отменить'}
            </button>
          )}
        </div>
      )}
    </StoreContext.Provider>
  );
};

const DialogModal: React.FC<{ dialog: ActiveDialog; close: () => void }> = ({ dialog, close }) => {
  const [val, setVal] = useState(dialog.value || '');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dialog.resolve(null);
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, close]);

  const confirm = () => {
    dialog.resolve(dialog.input ? val : true);
    close();
  };

  return (
    <div
      className="modal-bg fixed inset-0 z-[240] flex items-center justify-center p-4"
      style={{ background: 'rgba(2,2,4,0.8)', backdropFilter: 'blur(10px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          dialog.resolve(null);
          close();
        }
      }}
    >
      <div
        className="w-full max-w-[440px] holo-in"
        style={{
          background: 'var(--bg-solid)',
          border: '1px solid var(--hair-hi)',
          boxShadow: '0 28px 80px rgba(0,0,0,0.82)',
        }}
      >
        <div className="h-[2px]" style={{ background: dialog.danger ? 'var(--bar-red)' : 'var(--orange-grad)' }} />
        <div className="p-5">
          <div className="text-lg font-medium">{dialog.title}</div>
          {dialog.text && (
            <div className="f-read text-[13.5px] leading-relaxed mt-2.5 whitespace-pre-line" style={{ color: 'var(--fg-2)' }}>
              {dialog.text}
            </div>
          )}
          {dialog.input && (
            <input
              autoFocus
              className="shd-inp mt-4"
              value={val}
              placeholder={dialog.placeholder}
              onChange={(e) => setVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirm();
              }}
            />
          )}
          <div className="flex flex-wrap justify-end gap-2 mt-5 pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => {
                dialog.resolve(null);
                close();
              }}
            >
              {dialog.cancel || 'Отмена'}
            </button>
            {dialog.extra && (
              <button
                type="button"
                className="btn-ghost text-xs"
                onClick={() => {
                  dialog.resolve('extra');
                  close();
                }}
              >
                {dialog.extra}
              </button>
            )}
            <button
              type="button"
              className={dialog.danger ? 'btn-danger text-xs font-semibold' : 'btn-amber text-xs'}
              onClick={confirm}
            >
              {dialog.ok || 'Подтвердить'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
