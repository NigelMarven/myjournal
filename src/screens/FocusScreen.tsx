import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Play, Plus, Settings2, Snowflake, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import {
  FOCUS_LEFT_KEY,
  computeFocusStats,
  formatDateTime,
  formatDurationMin,
  pad2,
  sessionMinutes,
  todayKey,
  uid,
} from '../lib/utils';
import type { ActiveFocus, FocusSession } from '../lib/types';
import { DimNum, ModalShell } from '../components/Primitives';
import { sfx } from '../lib/audio';

const PRESET_MINS = [15, 25, 30, 45, 60, 90];
const BREAK_OPTS = [0, 5, 10, 15];

export const FocusScreen: React.FC = () => {
  const {
    data,
    update,
    undoable,
    toast,
    setFocusOverlayOpen,
    pendingFocusMissionId,
    clearPendingFocusMission,
  } = useStore();

  const focus = data.focus;
  const activeMissions = useMemo(() => data.missions.filter((m) => !m.done), [data.missions]);
  const stats = useMemo(() => computeFocusStats(focus), [focus]);

  const [missionId, setMissionId] = useState('');
  const [goal, setGoal] = useState('');
  const [planMin, setPlanMin] = useState(focus.lastMin || 25);
  const [breakMin, setBreakMin] = useState(focus.breakMin ?? 5);
  const [strictScreen, setStrictScreen] = useState(!!focus.strictScreen);
  const [configOpen, setConfigOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMin, setManualMin] = useState(30);
  const [manualGoal, setManualGoal] = useState('');

  // Auto-select mission when launched from Today / Tasks screen
  useEffect(() => {
    if (pendingFocusMissionId === null) return;
    setMissionId(pendingFocusMissionId);
    const m = activeMissions.find((x) => x.id === pendingFocusMissionId);
    const nextStep = m?.steps.find((s) => !s.done && s.text.trim());
    setGoal(nextStep?.text || '');
    clearPendingFocusMission();
  }, [activeMissions, clearPendingFocusMission, pendingFocusMissionId]);

  const startSession = (mode: 'timer' | 'stopwatch') => {
    if (focus.active) {
      setFocusOverlayOpen(true);
      return;
    }
    const m = activeMissions.find((x) => x.id === missionId);
    const now = Date.now();
    try {
      localStorage.removeItem(FOCUS_LEFT_KEY);
    } catch {
      /* ignore */
    }
    const nextActive: ActiveFocus = {
      id: uid('fs'),
      missionId: m?.id || '',
      title: m?.title || '',
      goal: goal.trim(),
      mode,
      planMin: mode === 'timer' ? planMin : 0,
      breakMin: mode === 'timer' ? breakMin : 0,
      phase: 'work',
      strictScreen,
      startAt: now,
      endAt: mode === 'timer' ? now + planMin * 60000 : now + 12 * 3600000,
      leaves: 0,
      away: 0,
      stoppedAt: 0,
      pausedAt: 0,
      pausedMs: 0,
    };
    update('focus', (f) => ({
      ...f,
      lastMode: mode,
      lastMin: planMin,
      breakMin,
      strictScreen,
      active: nextActive,
    }));
    sfx('ok');
    setFocusOverlayOpen(true);
  };

  const addManualSession = () => {
    const mins = Math.max(1, Math.min(720, Math.round(manualMin)));
    const m = activeMissions.find((x) => x.id === missionId);
    const now = Date.now();
    const sess: FocusSession = {
      id: uid('fs'),
      missionId: m?.id || '',
      title: m?.title || '',
      goal: manualGoal.trim() || 'Ручная запись',
      start: new Date(now - mins * 60000).toISOString(),
      planMin: mins,
      ms: mins * 60000,
      away: 0,
      leaves: 0,
      score: 4,
      completed: true,
      goalDone: true,
      mode: 'timer',
      manual: true,
    };
    update('focus', (f) => ({ ...f, sessions: [...f.sessions, sess] }));
    sfx('ok');
    toast(`Добавлено +${mins} мин в историю фокуса`);
    setManualGoal('');
    setManualOpen(false);
  };

  const updateDailyGoal = (min: number) => {
    const clamped = Math.max(5, Math.min(720, Math.round(min / 5) * 5));
    const t = todayKey();
    update('focus', (f) => ({
      ...f,
      goals: [...f.goals.filter((g) => g.from !== t), { from: t, min: clamped }],
    }));
  };

  const recentSessions = useMemo(
    () => [...focus.sessions].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 20),
    [focus.sessions]
  );

  const deleteSession = (s: FocusSession) => {
    undoable('Сессия удалена', ['focus'], () => {
      update('focus', (f) => ({ ...f, sessions: f.sessions.filter((x) => x.id !== s.id) }));
    });
  };

  return (
    <div className="lg:h-full flex flex-col gap-3 lg:gap-3.5 lg:overflow-y-auto shd-scroll lg:pr-0.5 pb-3 lg:pb-0" style={{ transformStyle: 'preserve-3d' }}>
      {/* Active Session Resume Strip */}
      {focus.active && (
        <div
          onClick={() => setFocusOverlayOpen(true)}
          className="col-pane px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer holo-in"
          style={{ background: 'var(--orange-grad)', color: 'var(--orange-fg)', boxShadow: 'var(--orange-glow)' }}
        >
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider">Сессия идёт прямо сейчас</div>
            <div className="text-sm font-medium mt-0.5 truncate">{focus.active.title || 'Фокус-сессия'}</div>
          </div>
          <span className="text-xs font-bold shrink-0">Развернуть →</span>
        </div>
      )}

      {/* 3 Floating Division Tiles (Mobile: Timer full-width + Stopwatch & Streak side-by-side) */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-3.5 shrink-0" style={{ transformStyle: 'preserve-3d' }}>
        {/* Tile 1: Countdown Timer */}
        <div onClick={() => startSession('timer')} className="shd-tile active holo-in col-span-2 md:col-span-1">
          <div className="flex justify-between items-center text-xs relative z-10">
            <span className="flex items-center gap-2 font-semibold">
              <span className="inline-block w-[3px] h-3.5 bg-current opacity-85" />
              Таймер
            </span>
            <span className="tnum font-semibold">
              {planMin}м{breakMin > 0 ? ` / ${breakMin}м` : ''}
            </span>
          </div>
          <div className="my-3 md:my-5 text-center relative z-10">
            <div className="tnum text-[44px] md:text-[50px] font-light leading-none tracking-tight">
              <DimNum value={planMin} />:00
            </div>
            <div className="text-xs mt-1.5 md:mt-2 muted">
              {strictScreen ? 'Строгий экран ВКЛ' : 'Фоновый учёт включён'}
            </div>
          </div>
          <div className="text-xs font-semibold flex justify-between items-center relative z-10">
            <span className="flex items-center gap-1.5">
              <Play size={13} /> Запустить таймер
            </span>
            <span>→</span>
          </div>
        </div>

        {/* Tile 2: Pure Stopwatch (NO CAPTCHA!) */}
        <div onClick={() => startSession('stopwatch')} className="shd-tile holo-in hd1">
          <div className="flex justify-between items-center text-xs muted relative z-10" style={{ color: 'var(--fg-2)' }}>
            <span className="flex items-center gap-2">
              <span className="inline-block w-[3px] h-3.5" style={{ background: 'var(--orange)' }} />
              Секундомер
            </span>
            <span className="tnum">∞</span>
          </div>
          <div className="my-3 md:my-5 text-center relative z-10">
            <div className="tnum text-[32px] md:text-[50px] font-light leading-none tracking-tight">
              <span className="dim-zero">00</span>:<span className="dim-zero">00</span>
            </div>
            <div className="text-[11px] md:text-xs mt-1.5 md:mt-2 muted" style={{ color: 'var(--fg-2)' }}>
              Без лимита
            </div>
          </div>
          <div className="text-[11px] md:text-xs flex justify-between items-center muted relative z-10" style={{ color: 'var(--fg-2)' }}>
            <span>Свободный поток</span>
            <span>→</span>
          </div>
        </div>

        {/* Tile 3: Streak, Freezes & Daily Goal */}
        <div onClick={() => setConfigOpen(true)} className="shd-tile holo-in hd2">
          <div className="flex justify-between items-center text-xs muted relative z-10" style={{ color: 'var(--fg-2)' }}>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-[3px] h-3.5" style={{ background: 'var(--orange)' }} />
              <Flame size={13} /> Серия
            </span>
            <span className="tnum flex items-center gap-1">
              <Snowflake size={12} /> {stats.freezes}/2
            </span>
          </div>
          <div className="my-3 md:my-5 text-center relative z-10">
            <div className="tnum text-[32px] md:text-[50px] font-light leading-none tracking-tight">
              <DimNum value={stats.streak} /> <span className="text-[20px] opacity-70">дн.</span>
            </div>
            <div className="text-[11px] md:text-xs mt-1.5 md:mt-2 muted tnum" style={{ color: 'var(--fg-2)' }}>
              {Math.round(stats.todayMin)}/{stats.goal}м · рек. {stats.best}д
            </div>
          </div>
          <div className="text-[11px] md:text-xs flex justify-between items-center muted relative z-10" style={{ color: 'var(--fg-2)' }}>
            <span className="flex items-center gap-1 truncate">
              <Settings2 size={12} /> Цель / цикл
            </span>
            <span>⚙</span>
          </div>
        </div>
      </div>

      {/* Session Context & History */}
      <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.15fr] gap-3 lg:gap-3.5 lg:flex-1 lg:min-h-0">
        {/* Session Setup Panel */}
        <section className="col-pane p-4 sm:p-5 space-y-4 holo-in hd2">
          <div className="flex items-center justify-between">
            <div className="text-xs" style={{ color: 'var(--fg-2)' }}>
              Параметры следующей сессии
            </div>
            <button type="button" onClick={() => setManualOpen(true)} className="btn-ghost text-xs py-1 px-2.5">
              <Plus size={13} /> Вручную
            </button>
          </div>

          <div>
            <div className="text-[11px] mb-1" style={{ color: 'var(--fg-3)' }}>
              Привязать задачу
            </div>
            <select
              className="shd-inp text-xs"
              value={missionId}
              onChange={(e) => {
                setMissionId(e.target.value);
                const m = activeMissions.find((x) => x.id === e.target.value);
                const st = m?.steps.find((s) => !s.done && s.text.trim());
                if (st) setGoal(st.text);
              }}
            >
              <option value="">Без привязки к задаче</option>
              {activeMissions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-[11px] mb-1" style={{ color: 'var(--fg-3)' }}>
              Конкретная цель сессии
            </div>
            <input
              className="shd-inp text-xs"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Что будет готово к концу сессии?"
            />
          </div>

          <div>
            <div className="text-[11px] mb-1.5" style={{ color: 'var(--fg-3)' }}>
              Длительность таймера (мин)
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {PRESET_MINS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setPlanMin(m);
                  }}
                  className="py-2.5 lg:py-1.5 tnum text-xs font-semibold cursor-pointer"
                  style={{
                    background: planMin === m ? 'var(--orange-grad)' : 'var(--row-bg)',
                    color: planMin === m ? 'var(--orange-fg)' : 'var(--fg-2)',
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 pt-2 text-xs cursor-pointer" style={{ borderTop: '1px solid var(--hair)', color: 'var(--fg-2)' }}>
            <span>Строгий экран (штрафовать за сворачивание)</span>
            <input
              type="checkbox"
              checked={strictScreen}
              onChange={(e) => setStrictScreen(e.target.checked)}
              className="accent-[#FF8200] w-4 h-4"
            />
          </label>
        </section>

        {/* Recent Sessions History */}
        <section className="col-pane p-4 sm:p-5 flex flex-col lg:min-h-0 holo-in hd3">
          <div className="flex items-center justify-between text-xs mb-3" style={{ color: 'var(--fg-2)' }}>
            <span>Последние сессии</span>
            <span className="tnum">Всего: {focus.sessions.length}</span>
          </div>
          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto shd-scroll space-y-1.5">
            {recentSessions.map((s) => (
              <div key={s.id} className="shd-row px-3.5 py-2.5 justify-between items-center gap-3">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium truncate">
                    {s.title || s.goal || 'Фокус-сессия'}
                  </div>
                  <div className="text-[11px] muted tnum mt-0.5" style={{ color: 'var(--fg-2)' }}>
                    {formatDateTime(s.start)}
                    {s.goal && s.title ? ` · ${s.goal}` : ''}
                    {s.manual ? ' · вручную' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="tnum text-xs font-semibold" style={{ color: 'var(--orange)' }}>
                      {formatDurationMin(sessionMinutes(s))}
                    </div>
                    {typeof s.score === 'number' && (
                      <div className="tnum text-[10.5px]" style={{ color: 'var(--fg-3)' }}>
                        вним. {s.score}/5
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSession(s)}
                    className="p-1 opacity-40 hover:opacity-100 cursor-pointer"
                    title="Удалить сессию"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
            {!recentSessions.length && (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--fg-3)' }}>
                Сессий пока нет — начни с 25 минут на одну задачу.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Focus Settings Modal */}
      {configOpen && (
        <ModalShell title="Настройки фокуса" onClose={() => setConfigOpen(false)}>
          <div className="space-y-5">
            <div>
              <div className="flex justify-between text-xs mb-2">
                <span style={{ color: 'var(--fg-2)' }}>Цель в день (для серии)</span>
                <span className="tnum font-semibold" style={{ color: 'var(--orange)' }}>
                  {formatDurationMin(stats.goal)}
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={360}
                step={5}
                value={Math.min(360, stats.goal)}
                onChange={(e) => updateDailyGoal(Number(e.target.value))}
                className="w-full accent-[#FF8200]"
              />
              <div className="text-[11px] mt-1" style={{ color: 'var(--fg-3)' }}>
                Действует с сегодняшнего дня, прошлые дни серии не пересчитываются.
              </div>
            </div>

            <div>
              <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
                Перерыв после таймера (мин)
              </div>
              <div className="grid grid-cols-4 gap-2">
                {BREAK_OPTS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setBreakMin(b);
                      update('focus', (f) => ({ ...f, breakMin: b }));
                      sfx('nav');
                    }}
                    className={breakMin === b ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                  >
                    {b === 0 ? 'Выкл' : `${b} мин`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Manual Focus Session Modal */}
      {manualOpen && (
        <ModalShell
          title="Записать фокус вручную"
          subtitle="Если работал офлайн или забыл запустить таймер"
          onClose={() => setManualOpen(false)}
          footer={
            <>
              <button type="button" className="btn-ghost text-xs" onClick={() => setManualOpen(false)}>
                Отмена
              </button>
              <button type="button" className="btn-amber text-xs" onClick={addManualSession}>
                Добавить в историю
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div>
              <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
                Длительность (минут)
              </div>
              <input
                type="number"
                min={1}
                max={720}
                className="shd-inp tnum"
                value={manualMin}
                onChange={(e) => setManualMin(Number(e.target.value) || 0)}
              />
            </div>
            <div>
              <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
                Над чем работал
              </div>
              <input
                className="shd-inp"
                value={manualGoal}
                onChange={(e) => setManualGoal(e.target.value)}
                placeholder="Например: Чтение учебника, работа над проектом"
              />
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
};
