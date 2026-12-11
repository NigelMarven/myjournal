import React, { useMemo, useState } from 'react';
import { Check, Flame, Play, Plus, Star } from 'lucide-react';
import { useStore } from '../lib/store';
import {
  INBOX_SECTION_ID,
  cardWeight,
  cardsForDate,
  computeFocusStats,
  countdownInfo,
  countToScore,
  formatDateRu,
  makeMission,
  pad2,
  priorityColorVar,
  priorityLabel,
  scoreColorVar,
  scoreStatusText,
  todayKey,
  weightedAvg,
} from '../lib/utils';
import type { DayScoreItem, HabitCard, Mission } from '../lib/types';
import { MarkdownView, ThinRing } from '../components/Primitives';
import { shouldShowSundayReviewBanner } from '../lib/analytics';
import { sfx } from '../lib/audio';

export const TodayScreen: React.FC = () => {
  const {
    data,
    update,
    toast,
    setTab,
    startFocusForMission,
    eveningPromptDate,
    dismissEveningPrompt,
    setEveningModalDate,
    setWeeklyReviewOpen,
  } = useStore();

  const [sundayDismissed, setSundayDismissed] = useState(false);
  const showSundayReview = !sundayDismissed && shouldShowSundayReviewBanner(data);

  const today = todayKey();
  const [quickTitle, setQuickTitle] = useState('');
  const [selKind, setSelKind] = useState<'task' | 'habit'>('task');
  const [selId, setSelId] = useState<string>('');

  const sectionById = useMemo(
    () => Object.fromEntries(data.sections.map((s) => [s.id, s.name])),
    [data.sections]
  );

  // Today's MIT (up to 3 pinned) + scheduled/due today + overdue
  const mits = useMemo(
    () => data.missions.filter((m) => m.mitDate === today).slice(0, 3),
    [data.missions, today]
  );

  const otherToday = useMemo(
    () =>
      data.missions.filter(
        (m) =>
          !m.done &&
          m.mitDate !== today &&
          (m.scheduledDate === today || (m.deadline && m.deadline.slice(0, 10) <= today))
      ),
    [data.missions, today]
  );

  const todayHabits = useMemo(() => cardsForDate(data.cards, today), [data.cards, today]);
  const todayRating = data.ratings[today];
  const dayAvg = todayRating?.avg ?? null;
  const focusStats = useMemo(() => computeFocusStats(data.focus, today), [data.focus, today]);

  const topCounters = useMemo(() => {
    return [...data.timers]
      .sort((a, b) => countdownInfo(a).days - countdownInfo(b).days)
      .slice(0, 3);
  }, [data.timers]);

  // Resolve active selected item for right inspector
  const activeTask: Mission | undefined =
    selKind === 'task'
      ? data.missions.find((m) => m.id === selId) || mits[0] || otherToday[0]
      : undefined;
  const activeHabit: HabitCard | undefined =
    selKind === 'habit'
      ? todayHabits.find((h) => h.id === selId) || todayHabits[0]
      : !activeTask
        ? todayHabits[0]
        : undefined;

  const effectiveKind: 'task' | 'habit' =
    selKind === 'habit' && activeHabit ? 'habit' : activeTask ? 'task' : 'habit';

  const quickAddMit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const isMit = mits.length < 3;
    const m = makeMission(INBOX_SECTION_ID, title, {
      mitDate: isMit ? today : undefined,
      scheduledDate: today,
      priority: isMit ? 'p1' : '',
    });
    update('missions', (prev) => [m, ...prev]);
    setQuickTitle('');
    setSelKind('task');
    setSelId(m.id);
    sfx('ok');
    toast(isMit ? 'Добавлено в MIT на сегодня' : 'Добавлено на сегодня');
  };

  const toggleMissionDone = (m: Mission) => {
    const nextDone = !m.done;
    update('missions', (prev) =>
      prev.map((x) =>
        x.id === m.id
          ? {
              ...x,
              done: nextDone,
              completedAt: nextDone ? new Date().toISOString() : '',
              updatedAt: new Date().toISOString(),
            }
          : x
      )
    );
    sfx('ok');
    toast(nextDone ? 'Задача выполнена' : 'Возвращена в работу');
  };

  const toggleStep = (m: Mission, stepId: string) => {
    const nextSteps = m.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s));
    const reqSteps = nextSteps.filter((s) => !s.optional);
    const allReqDone = reqSteps.length > 0 && reqSteps.every((s) => s.done);
    update('missions', (prev) =>
      prev.map((x) =>
        x.id === m.id ? { ...x, steps: nextSteps, updatedAt: new Date().toISOString() } : x
      )
    );
    sfx('ok');
    if (allReqDone && !m.done) {
      toast('Все обязательные шаги закрыты', {
        label: 'Завершить задачу',
        run: () => toggleMissionDone(m),
      });
    }
  };

  const toggleMitPin = (m: Mission) => {
    const pinned = m.mitDate === today;
    if (!pinned && mits.length >= 3) {
      sfx('error');
      toast('В MIT максимум 3 главные задачи — сними одну, чтобы закрепить новую');
      return;
    }
    update('missions', (prev) =>
      prev.map((x) =>
        x.id === m.id ? { ...x, mitDate: pinned ? undefined : today, scheduledDate: today } : x
      )
    );
    sfx('nav');
  };

  // Live inline habit rating right from Today screen!
  const setHabitLiveScore = (card: HabitCard, score: number | null, raw?: number | boolean) => {
    sfx('ok');
    update('ratings', (prev) => {
      const curDay = prev[today] || { scores: {}, note: '', avg: null, at: new Date().toISOString() };
      const nextScores: Record<string, DayScoreItem> = { ...curDay.scores };
      if (score === undefined) {
        delete nextScores[card.id];
      } else {
        nextScores[card.id] = {
          score,
          raw,
          name: card.name,
          w: cardWeight(card),
        };
      }
      return {
        ...prev,
        [today]: {
          ...curDay,
          scores: nextScores,
          avg: weightedAvg(Object.values(nextScores)),
          at: new Date().toISOString(),
        },
      };
    });
  };

  const mitDone = mits.filter((m) => m.done).length;
  const pct = dayAvg !== null ? Math.round((dayAvg / 5) * 100) : 0;
  const thr = data.settings.thr;

  return (
    <div className="h-full flex flex-col gap-3" style={{ transformStyle: 'preserve-3d' }}>
      {/* Soft non-intrusive Sunday Weekly Review prompt */}
      {showSundayReview && (
        <div
          className="col-pane px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 holo-in"
          style={{ borderLeft: '3px solid var(--bar-blue)' }}
        >
          <div className="text-xs">
            <span className="font-semibold mr-2" style={{ color: 'var(--bar-blue)' }}>
              WEEKLY REVIEW
            </span>
            <span style={{ color: 'var(--fg-2)' }}>
              Воскресенье — самое время подвести итог недели за 5 минут и почистить хвосты.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWeeklyReviewOpen(true)}
              className="btn-amber text-xs py-1.5 px-3"
            >
              Начать разбор
            </button>
            <button
              type="button"
              onClick={() => setSundayDismissed(true)}
              className="btn-ghost text-xs py-1.5 px-2.5"
            >
              Позже
            </button>
          </div>
        </div>
      )}

      {/* Soft non-intrusive evening / missed-day banner */}
      {eveningPromptDate && (
        <div
          className="col-pane px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 holo-in"
          style={{ borderLeft: '3px solid var(--orange)' }}
        >
          <div className="text-xs">
            <span className="font-semibold mr-2" style={{ color: 'var(--orange)' }}>
              {eveningPromptDate === today ? 'ВЕЧЕРНИЙ ИТОГ' : 'ПРОПУЩЕННЫЙ ДЕНЬ'}
            </span>
            <span style={{ color: 'var(--fg-2)' }}>
              {eveningPromptDate === today
                ? 'Подвести итог дня и дозакрыть неоценённые привычки?'
                : `День ${formatDateRu(eveningPromptDate)} ещё не оценён.`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEveningModalDate(eveningPromptDate)}
              className="btn-amber text-xs py-1.5 px-3"
            >
              Оценить
            </button>
            <button
              type="button"
              onClick={() => dismissEveningPrompt(eveningPromptDate)}
              className="btn-ghost text-xs py-1.5 px-2.5"
            >
              Позже
            </button>
          </div>
        </div>
      )}

      {/* 3-Column Division Master-Detail */}
      <div
        className="grid flex-1 min-h-0 gap-3.5 grid-cols-1 lg:grid-cols-[224px_1.22fr_0.95fr]"
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* COL 1: PROGRESSION & DAY SUMMARY */}
        <section className="col-pane p-5 flex flex-col justify-between holo-in">
          <div className="flex flex-row lg:flex-col items-center justify-between lg:justify-start lg:text-center gap-4">
            <div className="flex flex-col items-center">
              <div className="text-xs mb-3 hidden lg:block tracking-wide" style={{ color: 'var(--fg-2)' }}>
                Индекс дня
              </div>
              <ThinRing
                pct={dayAvg !== null ? dayAvg / 5 : 0}
                size={122}
                topVal={dayAvg !== null ? dayAvg.toFixed(1) : '—'}
                subVal={`${pad2(mitDone)}/${pad2(mits.length)} MIT`}
                strokeColor={dayAvg !== null ? scoreColorVar(dayAvg, thr) : undefined}
                glow
              />
            </div>

            <div className="text-right lg:text-center">
              <div className="tnum text-[30px] font-light leading-none">{pad2(pct)} %</div>
              <div className="text-xs mt-1.5" style={{ color: scoreColorVar(dayAvg, thr) }}>
                {scoreStatusText(dayAvg, thr)}
              </div>
              <button
                type="button"
                onClick={() => setEveningModalDate(today)}
                className="text-xs font-semibold mt-2 cursor-pointer hover:underline"
                style={{ color: 'var(--orange)' }}
              >
                Итог дня →
              </button>
            </div>
          </div>

          {/* Focus bar & compact counters */}
          <div className="space-y-3 pt-4 mt-4 text-xs" style={{ borderTop: '1px solid var(--hair)' }}>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="flex items-center gap-1.5" style={{ color: 'var(--fg-2)' }}>
                  <Flame size={13} style={{ color: 'var(--orange)' }} />
                  Фокус ({focusStats.streak}д)
                </span>
                <span className="tnum">
                  {Math.round(focusStats.todayMin)} / {focusStats.goal}м
                </span>
              </div>
              <div className="h-[2.5px]" style={{ background: 'var(--hair)' }}>
                <div
                  className="h-full"
                  style={{
                    width: `${Math.min(100, (focusStats.todayMin / Math.max(1, focusStats.goal)) * 100)}%`,
                    background: 'var(--orange-grad)',
                    boxShadow: '0 0 10px var(--orange)',
                  }}
                />
              </div>
            </div>

            {topCounters.length > 0 && (
              <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--hair)' }}>
                {topCounters.map((c) => {
                  const info = countdownInfo(c);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setTab('analytics')}
                      className="w-full flex items-center justify-between text-left cursor-pointer hover:opacity-80"
                    >
                      <span className="truncate pr-2" style={{ color: 'var(--fg-2)' }}>
                        {c.title}
                      </span>
                      <span
                        className="tnum shrink-0"
                        style={{ color: c.mode === 'since' ? 'var(--bar-green)' : 'var(--orange)' }}
                      >
                        {c.mode === 'since' ? `${pad2(info.days)} дн.` : `−${pad2(info.days)} дн.`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* COL 2: MIT + OTHER TODAY + LIVE HABITS */}
        <section
          className="col-pane p-4 sm:p-5 overflow-y-auto shd-scroll holo-in hd1"
          style={{ overflowX: 'visible' }}
        >
          <div className="flex items-center justify-between text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
            <span>Приоритет · Главное на сегодня (MIT)</span>
            <span className="tnum">
              {pad2(mitDone)}/{pad2(mits.length)}
            </span>
          </div>

          <div className="space-y-1.5 mb-3" style={{ transformStyle: 'preserve-3d' }}>
            {mits.map((m) => {
              const selected = effectiveKind === 'task' && activeTask?.id === m.id;
              const dSt = m.steps.filter((s) => s.done).length;
              return (
                <div
                  key={m.id}
                  onClick={() => {
                    setSelKind('task');
                    setSelId(m.id);
                    sfx('nav');
                  }}
                  className={`shd-row ${selected ? 'selected' : ''}`}
                >
                  <div className="sheen" />
                  <div
                    className="w-[4.5px] shrink-0"
                    style={{ background: selected ? '#09090B' : priorityColorVar(m.priority) }}
                  />
                  <div className="flex-1 min-w-0 px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[14px] font-medium truncate ${m.done ? 'line-through opacity-55' : ''}`}>
                        {m.title || 'Без названия'}
                      </span>
                      <span className="tnum text-xs shrink-0">
                        {m.done ? '✓' : m.steps.length ? `${pad2(dSt)}/${pad2(m.steps.length)}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-1 text-[11px] muted" style={{ color: 'var(--fg-2)' }}>
                      <span className="truncate">{sectionById[m.sectionId] || 'Проект'}</span>
                      <span className="tnum">{priorityLabel(m.priority)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
            {mits.length < 3 && (
              <div
                onClick={() => document.getElementById('today-quick-inp')?.focus()}
                className="empty-slot"
                title="Свободный слот MIT — добавь главную задачу дня"
              />
            )}
          </div>

          {/* 1-line Quick Add */}
          <form onSubmit={quickAddMit} className="flex items-center mb-5" style={{ border: '1px solid var(--hair)', background: 'var(--inp-bg)' }}>
            <input
              id="today-quick-inp"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={mits.length < 3 ? 'Добавить главную задачу (MIT) → Enter' : 'Добавить задачу на сегодня → Enter'}
              className="flex-1 bg-transparent outline-none px-3 py-2 text-[13px] f-read"
              style={{ color: 'var(--fg)' }}
            />
            <button type="submit" className="px-3 py-2 cursor-pointer" style={{ color: 'var(--orange)' }} title="Добавить">
              <Plus size={16} />
            </button>
          </form>

          {otherToday.length > 0 && (
            <div className="mb-5">
              <div className="flex items-center justify-between text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
                <span>На сегодня / С дедлайном</span>
                <span className="tnum">{pad2(otherToday.length)}</span>
              </div>
              <div className="space-y-1">
                {otherToday.map((m) => {
                  const selected = effectiveKind === 'task' && activeTask?.id === m.id;
                  const overdue = m.deadline && m.deadline.slice(0, 10) < today;
                  return (
                    <div
                      key={m.id}
                      onClick={() => {
                        setSelKind('task');
                        setSelId(m.id);
                        sfx('nav');
                      }}
                      className={`shd-row ${selected ? 'selected' : ''}`}
                    >
                      <div className="sheen" />
                      <div
                        className="w-[4.5px] shrink-0"
                        style={{ background: overdue ? 'var(--bar-red)' : priorityColorVar(m.priority) }}
                      />
                      <div className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-[13.5px] truncate">{m.title}</span>
                        <span className="tnum text-[11px] muted shrink-0" style={{ color: overdue ? 'var(--bar-red)' : 'var(--fg-2)' }}>
                          {overdue ? 'Просрочено' : priorityLabel(m.priority)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Habits of Today */}
          <div className="flex items-center justify-between text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
            <span>Привычки дня (живой чек-ин)</span>
            <span>{todayHabits.length}</span>
          </div>
          <div className="space-y-1.5" style={{ transformStyle: 'preserve-3d' }}>
            {todayHabits.map((h) => {
              const selected = effectiveKind === 'habit' && activeHabit?.id === h.id;
              const rec = todayRating?.scores?.[h.id];
              const sc = typeof rec?.score === 'number' ? rec.score : null;
              const kind = h.kind || 'scale5';
              const rightTxt =
                rec && rec.score === null
                  ? 'ПРОП.'
                  : kind === 'bool'
                    ? sc === 5
                      ? 'ДА'
                      : sc === 1
                        ? 'НЕТ'
                        : '—'
                    : kind === 'count'
                      ? `${typeof rec?.raw === 'number' ? rec.raw : 0}/${h.target || 20}`
                      : sc !== null
                        ? pad2(sc)
                        : '—';
              const w = cardWeight(h);

              return (
                <div
                  key={h.id}
                  onClick={() => {
                    setSelKind('habit');
                    setSelId(h.id);
                    sfx('nav');
                  }}
                  className={`shd-row ${selected ? 'selected' : ''} items-center`}
                >
                  <div className="sheen" />
                  <div
                    className="w-[4.5px] self-stretch shrink-0"
                    style={{ background: sc !== null ? scoreColorVar(sc, thr) : 'var(--bar-gray)' }}
                  />
                  <div className="flex items-center gap-3 flex-1 min-w-0 px-3 py-2.5">
                    <ThinRing pct={sc !== null ? sc / 5 : 0} size={28} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium truncate">{h.name}</div>
                      <div className="text-[11px] muted tnum" style={{ color: 'var(--fg-2)' }}>
                        {kind === 'scale5' ? 'Шкала 1–5' : kind === 'bool' ? 'Да / Нет' : `Цель ${h.target} ${h.unit || ''}`}
                        {w !== 1 ? ` · ×${w}` : ''}
                      </div>
                    </div>
                    <div className="tnum text-[16px] font-semibold pr-1">{rightTxt}</div>
                  </div>
                </div>
              );
            })}
            {!todayHabits.length && (
              <div className="p-4 text-xs" style={{ color: 'var(--fg-3)', background: 'var(--row-bg)' }}>
                На сегодня привычек нет. Создай их на вкладке «Итоги».
              </div>
            )}
          </div>
        </section>

        {/* COL 3: LIVE DETAIL INSPECTOR */}
        <section className="col-pane p-5 overflow-y-auto shd-scroll holo-in hd2">
          {effectiveKind === 'task' && activeTask ? (
            <div className="flex flex-col h-full justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[21px] font-normal leading-snug">{activeTask.title || 'Без названия'}</h2>
                  <button
                    type="button"
                    onClick={() => toggleMitPin(activeTask)}
                    title={activeTask.mitDate === today ? 'Убрать из MIT' : 'Закрепить в MIT'}
                    className="p-1.5 cursor-pointer shrink-0"
                    style={{ color: activeTask.mitDate === today ? 'var(--orange)' : 'var(--fg-3)' }}
                  >
                    <Star size={17} fill={activeTask.mitDate === today ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 mt-2.5 text-xs">
                  <span style={{ color: activeTask.done ? 'var(--bar-green)' : 'var(--orange)' }}>
                    {activeTask.done ? 'Выполнена' : 'В работе'}
                  </span>
                  <span style={{ color: 'var(--fg-2)' }}>{sectionById[activeTask.sectionId] || 'Проект'}</span>
                  {activeTask.priority && (
                    <span className="tnum font-semibold" style={{ color: priorityColorVar(activeTask.priority) }}>
                      {priorityLabel(activeTask.priority)}
                    </span>
                  )}
                  {activeTask.deadline && (
                    <span className="tnum" style={{ color: 'var(--fg-2)' }}>
                      Дедлайн: {activeTask.deadline.replace('T', ' ')}
                    </span>
                  )}
                </div>

                {activeTask.description && (
                  <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
                    <MarkdownView text={activeTask.description} />
                  </div>
                )}

                {activeTask.steps.length > 0 && (
                  <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
                    <div className="flex justify-between text-xs mb-2.5" style={{ color: 'var(--fg-2)' }}>
                      <span>Шаги</span>
                      <span className="tnum">
                        {pad2(activeTask.steps.filter((s) => s.done).length)}/{pad2(activeTask.steps.length)}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {activeTask.steps.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => toggleStep(activeTask, st.id)}
                          className="shd-row w-full text-left px-3 py-2 justify-between items-center text-[13px]"
                        >
                          <span className={st.done ? 'line-through opacity-50' : ''}>
                            {st.text}
                            {st.optional ? ' (опц.)' : ''}
                          </span>
                          <span
                            className="tnum text-[11px] ml-2 shrink-0"
                            style={{ color: st.done ? 'var(--bar-green)' : 'var(--fg-3)' }}
                          >
                            {st.done ? '1/1' : '0/1'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-5 mt-6" style={{ borderTop: '1px solid var(--hair)' }}>
                <button
                  type="button"
                  onClick={() => startFocusForMission(activeTask.id)}
                  className="btn-amber flex-1 text-xs"
                >
                  <Play size={13} /> В фокус
                </button>
                <button
                  type="button"
                  onClick={() => toggleMissionDone(activeTask)}
                  className="btn-ghost text-xs"
                >
                  <Check size={14} /> {activeTask.done ? 'Вернуть' : 'Завершить'}
                </button>
              </div>
            </div>
          ) : activeHabit ? (
            <div className="flex flex-col h-full justify-between">
              <div>
                <h2 className="text-[21px] font-normal leading-snug">{activeHabit.name}</h2>
                <div className="flex items-center gap-3 mt-2 text-xs">
                  <span style={{ color: 'var(--orange)' }}>Вес ×{cardWeight(activeHabit)}</span>
                  <span style={{ color: 'var(--fg-2)' }}>{formatDateRu(today)}</span>
                </div>
                {activeHabit.maxim && (
                  <p className="f-read text-xs mt-3" style={{ color: 'var(--fg-2)' }}>
                    {activeHabit.maxim}
                  </p>
                )}

                <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
                  {(activeHabit.kind || 'scale5') === 'scale5' && (
                    <div className="space-y-1.5">
                      {[5, 4, 3, 2, 1].map((n) => {
                        const on = todayRating?.scores?.[activeHabit.id]?.score === n;
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setHabitLiveScore(activeHabit, n)}
                            className={`shd-row ${on ? 'selected' : ''} w-full text-left px-3.5 py-2.5 items-center gap-3`}
                          >
                            <div className="sheen" />
                            <span className="tnum text-[15px] font-semibold w-6">{pad2(n)}</span>
                            <span className="f-read text-[12.5px] flex-1">
                              {activeHabit.criteria[n] || `Оценка ${n}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeHabit.kind === 'bool' && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setHabitLiveScore(activeHabit, 5, true)}
                        className={
                          todayRating?.scores?.[activeHabit.id]?.score === 5
                            ? 'btn-amber py-3 text-sm'
                            : 'btn-ghost py-3 text-sm'
                        }
                      >
                        Выполнено
                      </button>
                      <button
                        type="button"
                        onClick={() => setHabitLiveScore(activeHabit, 1, false)}
                        className={
                          todayRating?.scores?.[activeHabit.id]?.score === 1
                            ? 'btn-amber py-3 text-sm'
                            : 'btn-ghost py-3 text-sm'
                        }
                      >
                        Пропущено
                      </button>
                    </div>
                  )}

                  {activeHabit.kind === 'count' && (() => {
                    const curVal =
                      typeof todayRating?.scores?.[activeHabit.id]?.raw === 'number'
                        ? (todayRating.scores[activeHabit.id].raw as number)
                        : 0;
                    const tgt = activeHabit.target || 20;
                    const step = tgt >= 50 ? 10 : tgt >= 10 ? 5 : 1;
                    const applyVal = (v: number) => {
                      const nv = Math.max(0, v);
                      setHabitLiveScore(activeHabit, countToScore(nv, tgt), nv);
                    };
                    return (
                      <div className="p-4" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                        <div className="flex justify-between text-sm mb-3">
                          <span>Факт за сегодня</span>
                          <span className="tnum font-semibold">
                            {curVal} / {tgt} {activeHabit.unit || ''}
                          </span>
                        </div>
                        <div className="h-1.5 mb-4" style={{ background: 'var(--hair)' }}>
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, (curVal / tgt) * 100)}%`,
                              background: 'var(--orange-grad)',
                            }}
                          />
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => applyVal(curVal + step)} className="btn-amber flex-1 text-xs">
                            +{step} {activeHabit.unit || ''}
                          </button>
                          <button type="button" onClick={() => applyVal(curVal + 1)} className="btn-ghost text-xs px-3">
                            +1
                          </button>
                          <button type="button" onClick={() => applyVal(curVal - 1)} className="btn-ghost text-xs px-3">
                            −1
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="pt-4 mt-5 flex items-center justify-between text-xs" style={{ borderTop: '1px solid var(--hair)', color: 'var(--fg-3)' }}>
                <span>Оценка сразу обновляет кольцо дня</span>
                <button
                  type="button"
                  onClick={() => setHabitLiveScore(activeHabit, null)}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--fg-2)' }}
                >
                  Пропустить
                </button>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-4" style={{ color: 'var(--fg-3)' }}>
              <div className="text-sm">Выбери задачу или привычку слева</div>
              <button type="button" onClick={() => setTab('tasks')} className="btn-ghost text-xs mt-4">
                Перейти к задачам
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
