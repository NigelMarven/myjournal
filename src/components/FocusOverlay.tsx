import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import {
  FOCUS_LEFT_KEY,
  computeFocusStats,
  formatClock,
  formatDurationMin,
  pad2,
  plural,
  toDateKey,
} from '../lib/utils';
import type { ActiveFocus, FocusSession } from '../lib/types';
import { sfx } from '../lib/audio';
import { sendNotification } from '../lib/notifications';

const SCORE_LABELS: Record<number, string> = {
  5: 'Поток',
  4: 'Собран',
  3: 'Средне',
  2: 'Рассеян',
  1: 'Провал',
};

function popLeftTime(): number {
  try {
    const v = Number(localStorage.getItem(FOCUS_LEFT_KEY)) || 0;
    localStorage.removeItem(FOCUS_LEFT_KEY);
    return v;
  } catch {
    return 0;
  }
}

export function resumePausedFocus(a: ActiveFocus): ActiveFocus {
  if (!a.pausedAt) return a;
  const delta = Math.max(0, Date.now() - a.pausedAt);
  return {
    ...a,
    pausedAt: 0,
    pausedMs: a.pausedMs + delta,
    startAt: a.startAt + delta,
    endAt: a.endAt + delta,
  };
}

export const FocusOverlay: React.FC = () => {
  const { data, update, ask, toast, focusOverlayOpen, setFocusOverlayOpen } = useStore();
  const active = data.focus.active;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [now, setNow] = useState(Date.now());
  const [score, setScore] = useState<number | null>(null);
  const [goalDone, setGoalDone] = useState<boolean | null>(null);
  const [leaveAlert, setLeaveAlert] = useState<{ awayMs: number; leaves: number } | null>(null);

  const isPaused = !!(active && active.pausedAt && !active.stoppedAt);
  const isFinished = !!(
    active &&
    (active.stoppedAt || (active.mode === 'timer' && !isPaused && now >= active.endAt))
  );

  // Tick every second while active
  useEffect(() => {
    if (!active || isFinished) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [active, isFinished]);

  // Reset reflection state when a new session starts
  useEffect(() => {
    setScore(null);
    setGoalDone(null);
    setLeaveAlert(null);
  }, [active?.id]);

  // STRICT SCREEN mode ONLY when user explicitly opted in!
  // By default (strictScreen === false), switching windows on Windows or locking phone NEVER steals focus time!
  useEffect(() => {
    if (!active || !active.strictScreen || active.phase === 'break') return;

    const handleReturn = () => {
      const leftAt = popLeftTime();
      const cur = activeRef.current;
      if (!leftAt || !cur || !cur.strictScreen || cur.stoppedAt || cur.pausedAt || leftAt < cur.startAt) return;
      const tNow = Date.now();
      const cap = cur.mode === 'timer' ? Math.min(tNow, cur.endAt) : tNow;
      const away = cap - leftAt;
      if (away < 3000) return;
      update('focus', (f) =>
        f.active && f.active.id === cur.id
          ? {
              ...f,
              active: {
                ...f.active,
                leaves: f.active.leaves + 1,
                away: f.active.away + away,
              },
            }
          : f
      );
      sfx('error');
      setLeaveAlert({ awayMs: away, leaves: cur.leaves + 1 });
    };

    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        const cur = activeRef.current;
        if (cur && cur.strictScreen && !cur.stoppedAt && !cur.pausedAt) {
          try {
            localStorage.setItem(FOCUS_LEFT_KEY, String(Date.now()));
          } catch {
            /* ignore */
          }
        }
      } else {
        handleReturn();
      }
    };

    handleReturn();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [active?.id, active?.strictScreen, active?.phase, update]);

  useEffect(() => {
    if (!leaveAlert) return;
    const t = setTimeout(() => setLeaveAlert(null), 4500);
    return () => clearTimeout(t);
  }, [leaveAlert]);

  // Screen WakeLock while timer is running and overlay is open
  useEffect(() => {
    if (!active || isFinished || isPaused || !focusOverlayOpen) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const wl = (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        if (!wl || document.visibilityState !== 'visible') return;
        const lock = await wl.request('screen');
        if (cancelled) void lock.release();
        else sentinel = lock;
      } catch {
        /* ignore */
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      sentinel?.release().catch(() => {});
    };
  }, [active, focusOverlayOpen, isFinished, isPaused]);

  // Sound + native OS notification when countdown finishes naturally
  const prevFinishedRef = useRef(isFinished);
  useEffect(() => {
    if (isFinished && !prevFinishedRef.current && active && !active.stoppedAt) {
      sfx('ok');
      setFocusOverlayOpen(true);
      if (active.phase === 'break') {
        void sendNotification(
          'Перерыв завершён',
          'Пора возвращаться к следующей фокус-сессии.',
          data.settings.notifications
        );
      } else {
        void sendNotification(
          'Фокус-сессия завершена',
          `${active.title || 'Сессия'} (${active.planMin} мин) — оцени внимание и запиши результат.`,
          data.settings.notifications
        );
      }
    }
    prevFinishedRef.current = isFinished;
  }, [active, data.settings.notifications, isFinished, setFocusOverlayOpen]);

  // Space to pause/resume & Esc to minimize
  useEffect(() => {
    if (!active || !focusOverlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((document.activeElement?.tagName || '').toUpperCase())) return;
      if (e.key === 'Escape' && !isFinished) {
        setFocusOverlayOpen(false);
      } else if (e.key === ' ' && !isFinished) {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const statsPreview = useMemo(() => {
    if (!active) return null;
    const endTime = active.stoppedAt || (active.mode === 'timer' ? active.endAt : now);
    const ms = Math.max(0, endTime - active.startAt);
    const startOrigin = active.startAt - active.pausedMs;
    const dayKey = toDateKey(new Date(startOrigin));
    const draftSession: FocusSession = {
      id: active.id,
      missionId: active.missionId,
      title: active.title,
      goal: active.goal,
      start: new Date(startOrigin).toISOString(),
      planMin: active.mode === 'timer' ? active.planMin : Math.round(ms / 60000),
      ms,
      away: active.away,
      leaves: active.leaves,
      score,
      completed: active.mode === 'stopwatch' ? true : !active.stoppedAt,
      goalDone,
      mode: active.mode,
    };
    const before = computeFocusStats(data.focus, dayKey);
    const after = computeFocusStats({ ...data.focus, sessions: [...data.focus.sessions, draftSession] }, dayKey);
    return { draftSession, before, after, effectiveMin: Math.max(0, (ms - active.away) / 60000) };
  }, [active, data.focus, goalDone, now, score]);

  if (!active || (!focusOverlayOpen && !isFinished)) return null;

  const patchActive = (fn: (cur: ActiveFocus) => ActiveFocus) => {
    update('focus', (f) => (f.active && f.active.id === active.id ? { ...f, active: fn(f.active) } : f));
  };

  const togglePause = () => {
    sfx('ok');
    patchActive((cur) => (cur.pausedAt ? resumePausedFocus(cur) : { ...cur, pausedAt: Date.now() }));
  };

  const stopNow = async () => {
    const elapsedMin = Math.floor(((isPaused ? active.pausedAt : Date.now()) - active.startAt) / 60000);
    if (active.phase === 'break') {
      update('focus', (f) => ({ ...f, active: null }));
      setFocusOverlayOpen(false);
      toast('Перерыв завершён');
      return;
    }
    if (active.mode === 'stopwatch') {
      patchActive((cur) => ({ ...resumePausedFocus(cur), stoppedAt: Date.now() }));
      return;
    }
    const ans = await ask({
      title: 'Завершить сессию?',
      text: `Прошло ${elapsedMin} из ${active.planMin} мин. Время будет записано в историю.`,
      ok: 'Завершить и оценить',
      cancel: 'Продолжить',
      extra: 'Удалить без записи',
    });
    if (ans === true) {
      patchActive((cur) => ({ ...resumePausedFocus(cur), stoppedAt: Date.now() }));
    } else if (ans === 'extra') {
      popLeftTime();
      update('focus', (f) => ({ ...f, active: null }));
      setFocusOverlayOpen(false);
      toast('Сессия удалена');
    }
  };

  const saveSession = (startBreak = false) => {
    if (!statsPreview) return;
    popLeftTime();
    const { draftSession, before, after } = statsPreview;
    const breakMin = active.breakMin || 0;

    update('focus', (f) => ({
      ...f,
      sessions: [...f.sessions, draftSession],
      active:
        startBreak && breakMin > 0
          ? {
              id: `brk_${Date.now()}`,
              missionId: active.missionId,
              title: 'Перерыв',
              goal: 'Восстановить глаза и размяться',
              mode: 'timer',
              planMin: breakMin,
              breakMin: 0,
              phase: 'break',
              strictScreen: false,
              startAt: Date.now(),
              endAt: Date.now() + breakMin * 60000,
              leaves: 0,
              away: 0,
              stoppedAt: 0,
              pausedAt: 0,
              pausedMs: 0,
            }
          : null,
    }));

    sfx('ok');
    if (startBreak && breakMin > 0) {
      toast(`Сессия записана · перерыв ${breakMin} мин`);
    } else {
      setFocusOverlayOpen(false);
      toast(
        after.todayDone && !before.todayDone
          ? `Цель дня выполнена · серия ${after.streak} ${plural(after.streak, 'день', 'дня', 'дней')}`
          : 'Сессия записана'
      );
    }
  };

  const discardSession = async () => {
    const ok = await ask({
      title: 'Не сохранять сессию?',
      text: 'Время не попадёт в историю и стрик.',
      ok: 'Удалить',
      danger: true,
    });
    if (ok === true) {
      popLeftTime();
      update('focus', (f) => ({ ...f, active: null }));
      setFocusOverlayOpen(false);
      toast('Сессия не сохранена');
    }
  };

  const currentTs = active.pausedAt || now;
  const elapsedMs = Math.max(0, currentTs - active.startAt);
  const totalPlanMs = Math.max(60000, active.planMin * 60000);
  const remainMs = Math.max(0, active.endAt - currentTs);
  const pct = active.mode === 'timer' ? Math.min(1, elapsedMs / totalPlanMs) : (elapsedMs % 3600000) / 3600000;
  const ringR = 142;
  const ringCirc = 2 * Math.PI * ringR;

  // Break phase finished cleanly
  if (isFinished && active.phase === 'break') {
    return (
      <div
        className="modal-bg fixed inset-0 z-[220] flex flex-col items-center justify-center p-6 text-[#F3F3F5]"
        style={{ background: 'radial-gradient(55% 60% at 50% 48%, rgba(88,214,56,0.14) 0%, #020203 70%)' }}
      >
        <div className="text-xs tracking-[0.2em] uppercase" style={{ color: '#58D638' }}>
          ПЕРЕРЫВ ЗАВЕРШЁН
        </div>
        <h2 className="text-3xl font-light mt-2">Готов к следующему циклу?</h2>
        <div className="flex gap-3 mt-8">
          <button
            type="button"
            className="btn-amber px-7 py-2.5"
            onClick={() => {
              update('focus', (f) => ({ ...f, active: null }));
              setFocusOverlayOpen(false);
              sfx('ok');
            }}
          >
            Вернуться в Фокус
          </button>
        </div>
      </div>
    );
  }

  // Post-session reflection screen
  if (isFinished && statsPreview) {
    const { before, after, effectiveMin } = statsPreview;
    return (
      <div
        className="modal-bg fixed inset-0 z-[220] flex items-center justify-center p-4 text-[#F3F3F5] overflow-y-auto"
        style={{ background: 'radial-gradient(55% 60% at 50% 30%, rgba(255,128,0,0.14) 0%, #020203 70%)' }}
      >
        <div
          className="w-full max-w-[500px] p-6 holo-in"
          style={{ background: '#090A0D', border: '1px solid rgba(255,255,255,0.22)' }}
        >
          <div className="text-xs tracking-[0.18em] uppercase" style={{ color: '#FF8200' }}>
            {active.mode === 'timer' && active.stoppedAt ? 'СЕССИЯ ПРЕРВАНА' : 'СЕССИЯ ЗАВЕРШЕНА'}
          </div>
          <h2 className="text-2xl font-normal mt-1">{active.title || 'Фокус-сессия'}</h2>
          {active.goal && (
            <div className="f-read text-sm mt-1" style={{ color: 'rgba(243,243,245,0.62)' }}>
              {active.goal}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 mt-5">
            <div className="p-3.5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)' }}>
              <div className="tnum text-2xl font-light" style={{ color: '#FF8200' }}>
                {formatDurationMin(effectiveMin)}
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'rgba(243,243,245,0.5)' }}>
                {active.mode === 'timer' ? `Засчитано из ${active.planMin} мин` : 'Засчитано (секундомер)'}
              </div>
            </div>
            <div className="p-3.5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)' }}>
              <div className="tnum text-2xl font-light">{pad2(after.streak)} дн.</div>
              <div className="text-[11px] mt-1" style={{ color: 'rgba(243,243,245,0.5)' }}>
                {after.todayDone && !before.todayDone
                  ? 'Цель дня закрыта!'
                  : `Сегодня ${Math.round(after.todayMin)} / ${after.goal} мин`}
              </div>
            </div>
          </div>

          {active.goal && (
            <div className="mt-5">
              <div className="text-xs mb-2" style={{ color: 'rgba(243,243,245,0.6)' }}>
                Цель сессии достигнута?
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setGoalDone(true);
                  }}
                  className={goalDone === true ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                >
                  Да
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setGoalDone(false);
                  }}
                  className={goalDone === false ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                >
                  Нет
                </button>
              </div>
            </div>
          )}

          <div className="mt-5">
            <div className="text-xs mb-2" style={{ color: 'rgba(243,243,245,0.6)' }}>
              Как держалось внимание (1–5)
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[5, 4, 3, 2, 1].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setScore(score === n ? null : n);
                  }}
                  className="py-2.5 text-center cursor-pointer transition"
                  style={{
                    background: score === n ? 'var(--orange-grad)' : 'rgba(255,255,255,0.04)',
                    color: score === n ? '#09090B' : '#F3F3F5',
                    border: `1px solid ${score === n ? 'transparent' : 'rgba(255,255,255,0.14)'}`,
                  }}
                >
                  <div className="tnum text-base font-semibold">{n}</div>
                  <div className="text-[10px] mt-0.5 opacity-80">{SCORE_LABELS[n]}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-6 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
            <button type="button" className="btn-danger text-xs" onClick={discardSession}>
              Удалить
            </button>
            <div className="flex-1" />
            {active.breakMin > 0 && (
              <button type="button" className="btn-ghost text-xs" onClick={() => saveSession(true)}>
                Записать + перерыв {active.breakMin}м
              </button>
            )}
            <button type="button" className="btn-amber text-xs px-6" onClick={() => saveSession(false)}>
              Записать
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active live running focus screen
  const todayStats = computeFocusStats(data.focus);
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const a = ((i * 6 - 90) * Math.PI) / 180;
    const maj = i % 5 === 0;
    const r1 = maj ? 149 : 152;
    const r2 = 157;
    return (
      <line
        key={i}
        x1={160 + r1 * Math.cos(a)}
        y1={160 + r1 * Math.sin(a)}
        x2={160 + r2 * Math.cos(a)}
        y2={160 + r2 * Math.sin(a)}
        stroke={`rgba(255,255,255,${maj ? 0.32 : 0.12})`}
        strokeWidth={maj ? 1.2 : 0.8}
      />
    );
  });

  return (
    <div
      className="modal-bg fixed inset-0 z-[220] flex flex-col justify-between p-6 sm:p-10 text-[#F3F3F5]"
      style={{
        background:
          active.phase === 'break'
            ? 'radial-gradient(55% 60% at 50% 48%, rgba(88,214,56,0.14) 0%, #020203 70%)'
            : 'radial-gradient(55% 60% at 50% 48%, rgba(255,128,0,0.14) 0%, #020203 70%)',
      }}
    >
      <div className="max-w-[1080px] w-full mx-auto flex items-start justify-between gap-4 pb-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.14)' }}>
        <div className="min-w-0">
          <div
            className="text-xs tracking-wider uppercase font-semibold"
            style={{ color: active.phase === 'break' ? '#58D638' : '#FF8200' }}
          >
            {active.phase === 'break'
              ? `Перерыв · ${active.planMin} мин`
              : active.mode === 'timer'
                ? `Таймер ${active.planMin}м · ${active.strictScreen ? 'Строгий экран ВКЛ' : 'Фоновый учёт ВКЛ'}`
                : `Секундомер · ${active.strictScreen ? 'Строгий экран ВКЛ' : 'Фоновый учёт ВКЛ'}`}
          </div>
          <div className="text-lg font-normal mt-0.5 truncate">{active.title || 'Фокус-сессия'}</div>
          {active.goal && (
            <div className="f-read text-xs mt-1 truncate" style={{ color: 'rgba(243,243,245,0.6)' }}>
              Цель: {active.goal}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setFocusOverlayOpen(false)}
          className="btn-ghost text-xs shrink-0"
          style={{ color: '#F3F3F5', borderColor: 'rgba(255,255,255,0.24)' }}
        >
          Свернуть [ESC]
        </button>
      </div>

      <div className="flex flex-col items-center justify-center my-auto relative">
        {leaveAlert && (
          <div
            className="mb-4 px-4 py-2 text-xs text-center"
            style={{ background: 'rgba(255,59,71,0.18)', border: '1px solid #FF3B47', color: '#FFB4B8' }}
          >
            Строгий режим: выход из приложения ({formatClock(leaveAlert.awayMs)} · выход №{leaveAlert.leaves})
          </div>
        )}

        <div className="relative w-[290px] h-[290px] sm:w-[340px] sm:h-[340px] flex items-center justify-center">
          <svg viewBox="0 0 320 320" className="absolute inset-0 w-full h-full">
            {ticks}
            <circle cx="160" cy="160" r={ringR} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
            <circle
              cx="160"
              cy="160"
              r={ringR}
              fill="none"
              stroke={active.phase === 'break' ? '#58D638' : '#FF8200'}
              strokeWidth="2.8"
              style={{
                filter: `drop-shadow(0 0 12px ${active.phase === 'break' ? 'rgba(88,214,56,0.75)' : 'rgba(255,130,0,0.75)'})`,
                transition: 'stroke-dashoffset 350ms linear',
              }}
              strokeDasharray={ringCirc}
              strokeDashoffset={ringCirc * (1 - Math.max(0.012, pct))}
              transform="rotate(-90 160 160)"
            />
            <rect
              x="158.5"
              y="10"
              width="3"
              height="10"
              fill={active.phase === 'break' ? '#58D638' : '#FF981A'}
            />
          </svg>
          <div className="text-center relative z-10">
            <div
              className="tnum text-[62px] sm:text-[74px] font-light tracking-tight leading-none"
              style={{ opacity: isPaused ? 0.5 : 1 }}
            >
              {active.mode === 'timer' ? formatClock(remainMs) : formatClock(elapsedMs)}
            </div>
            <div className="text-xs mt-3 tracking-[0.2em] uppercase" style={{ color: active.phase === 'break' ? '#58D638' : '#FF9420' }}>
              {isPaused ? `Пауза · ${formatClock(now - active.pausedAt)}` : active.phase === 'break' ? 'Отдых' : 'В потоке'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 mt-9">
          <button type="button" onClick={togglePause} className="btn-amber px-9 py-2.5 text-sm">
            {isPaused ? 'Продолжить' : 'Пауза'}
          </button>
          <button
            type="button"
            onClick={stopNow}
            className="btn-ghost px-5 py-2.5 text-sm"
            style={{ color: '#F3F3F5', borderColor: 'rgba(255,255,255,0.24)' }}
          >
            Завершить
          </button>
        </div>
      </div>

      <div
        className="max-w-[1080px] w-full mx-auto flex flex-wrap justify-between gap-4 pt-3 text-xs tnum"
        style={{ borderTop: '1px solid rgba(255,255,255,0.14)', color: 'rgba(243,243,245,0.58)' }}
      >
        <span>
          Сегодня: {Math.round(todayStats.todayMin)} / {todayStats.goal} мин · Серия: {todayStats.streak} дн.
        </span>
        <span>
          <b style={{ color: '#FF8200' }}>SPACE</b> Пауза · <b style={{ color: '#FF8200' }}>ESC</b> Свернуть (таймер продолжит идти)
        </span>
      </div>
    </div>
  );
};
