import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useStore } from '../lib/store';
import {
  MONTHS_NOM,
  WEEKDAYS,
  cardWeight,
  countdownInfo,
  formatDateRu,
  formatDurationMin,
  fromDateKey,
  makeHabitCard,
  makeTimer,
  pad2,
  scoreColorVar,
  sessionMinutes,
  toDateKey,
  toLocalDateTime,
  todayKey,
  weightedAvg,
} from '../lib/utils';
import {
  computeCorrelations,
  computeHabitDeepStats,
  computePlanVsFact,
  computeProjectFocus,
  computeTrendSeries,
  computeWeeklyFocusHistory,
} from '../lib/analytics';
import type { CountdownTimer, HabitCard, HabitKind } from '../lib/types';
import { ModalShell } from '../components/Primitives';
import {
  HabitWeekdayBars,
  TrendLineChart,
  WeeklyFocusBarChart,
} from '../components/AnalyticsCharts';
import { useIsMobile } from '../lib/mobile';
import { sfx } from '../lib/audio';

type SubView = 'calendar' | 'trends' | 'habits';

export const AnalyticsScreen: React.FC = () => {
  const { data, update, ask, undoable, toast, setEveningModalDate, setWeeklyReviewOpen } = useStore();
  const isMobile = useIsMobile();
  const today = todayKey();

  const [subView, setSubView] = useState<SubView>('calendar');
  const [trendRange, setTrendRange] = useState<30 | 90 | 365>(30);
  const [focusRange, setFocusRange] = useState<7 | 30 | 90>(30);
  const [selDay, setSelDay] = useState(today);
  const [selHabitId, setSelHabitId] = useState<string>(() => data.cards[0]?.id || '');
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const [editingHabit, setEditingHabit] = useState<HabitCard | null>(null);
  const [editingTimer, setEditingTimer] = useState<CountdownTimer | null>(null);

  const thr = data.settings.thr;
  const weekStart = data.settings.weekStart;
  const dayNames = weekStart === 1 ? WEEKDAYS : ['Вс', ...WEEKDAYS.slice(0, 6)];

  // Calendar grid
  const calGrid = useMemo(() => {
    const first = new Date(calMonth.y, calMonth.m, 1);
    const total = new Date(calMonth.y, calMonth.m + 1, 0).getDate();
    const offset = (first.getDay() - weekStart + 7) % 7;
    const cells: Array<number | null> = [
      ...Array<null>(offset).fill(null),
      ...Array.from({ length: total }, (_, i) => i + 1),
    ];
    const monthAvgs = Array.from({ length: total }, (_, i) => {
      const k = toDateKey(new Date(calMonth.y, calMonth.m, i + 1));
      return { score: data.ratings[k]?.avg ?? null };
    });
    return { cells, monthAvg: weightedAvg(monthAvgs) };
  }, [calMonth, data.ratings, weekStart]);

  // Selected Day Time Machine
  const daySnapshot = useMemo(() => {
    const rating = data.ratings[selDay];
    const focusSessions = data.focus.sessions.filter((s) => toDateKey(new Date(s.start)) === selDay);
    const focusMin = focusSessions.reduce((acc, s) => acc + sessionMinutes(s), 0);
    const completedTasks = data.missions.filter(
      (m) => m.done && m.completedAt && toDateKey(new Date(m.completedAt)) === selDay
    );
    const journalEntries = data.shards.filter(
      (s) => (s.entryDate || s.dayKey || toDateKey(new Date(s.createdAt))) === selDay
    );
    return { rating, focusSessions, focusMin, completedTasks, journalEntries };
  }, [data.focus.sessions, data.missions, data.ratings, data.shards, selDay]);

  // Deep stats for all habits
  const allHabitDeep = useMemo(
    () => data.cards.map((c) => computeHabitDeepStats(data, c)),
    [data]
  );

  const activeHabitDeep = useMemo(
    () => allHabitDeep.find((h) => h.card.id === selHabitId) || allHabitDeep[0] || null,
    [allHabitDeep, selHabitId]
  );

  // Trends, Focus Allocation, Correlations, Plan vs Fact
  const trendSeries = useMemo(() => computeTrendSeries(data, trendRange), [data, trendRange]);
  const projectFocus = useMemo(() => computeProjectFocus(data, focusRange), [data, focusRange]);
  const weeklyFocus = useMemo(() => computeWeeklyFocusHistory(data, 8), [data]);
  const correlations = useMemo(() => computeCorrelations(data), [data]);
  const planVsFact = useMemo(() => computePlanVsFact(data), [data]);

  const shiftMonth = (delta: number) => {
    sfx('nav');
    setCalMonth(({ y, m }) => {
      const d = new Date(y, m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };

  const logRelapse = async (t: CountdownTimer) => {
    const info = countdownInfo(t);
    const note = await ask({
      title: `Сбросить «${t.title}»?`,
      text: `Текущая серия: ${info.days} дн. Рекорд (${info.best} дн.) и история срывов сохранятся.\nМожно указать причину срыва:`,
      input: true,
      placeholder: 'Причина (необязательно)',
      ok: 'Записать срыв и начать заново',
      danger: true,
    });
    if (note === null) return;
    const nowIso = new Date().toISOString();
    update('timers', (prev) =>
      prev.map((x) =>
        x.id === t.id
          ? {
              ...x,
              bestDays: Math.max(x.bestDays || 0, info.days),
              relapses: [
                { at: nowIso, days: info.days, note: typeof note === 'string' ? note.trim() : '' },
                ...(x.relapses || []),
              ],
              target: toLocalDateTime(new Date()),
            }
          : x
      )
    );
    sfx('ok');
    toast(`Срыв записан · рекорд ${info.best} дн. сохранён`);
  };

  return (
    <div className="lg:h-full flex flex-col gap-3 pb-3 lg:pb-0" style={{ transformStyle: 'preserve-3d' }}>
      {/* Sub-Navigation Bar (Mobile: clean 4-col fit without clipping · Desktop: full labels) */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        {isMobile ? (
          <div className="grid grid-cols-4 gap-1.5 w-full">
            {(
              [
                ['calendar', 'Календарь'],
                ['trends', 'Тренды'],
                ['habits', 'Привычки'],
              ] as Array<[SubView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  sfx('nav');
                  setSubView(id);
                }}
                className={`${subView === id ? 'btn-amber' : 'btn-ghost'} text-[11.5px] py-2 px-1 justify-center`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                sfx('tab');
                setWeeklyReviewOpen(true);
              }}
              className="btn-ghost text-[11.5px] py-2 px-1 justify-center"
              style={{ borderColor: 'var(--orange)', color: 'var(--orange)' }}
            >
              Неделя
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 shrink-0">
              {(
                [
                  ['calendar', 'Календарь и Срез', Calendar],
                  ['trends', 'Тренды и Корреляции', Activity],
                  ['habits', 'Разбор привычек', BarChart2],
                ] as Array<[SubView, string, React.ComponentType<{ size?: number }>]>
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setSubView(id);
                  }}
                  className={`${subView === id ? 'btn-amber' : 'btn-ghost'} text-xs py-1.5 px-3.5 shrink-0 whitespace-nowrap`}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                sfx('tab');
                setWeeklyReviewOpen(true);
              }}
              className="btn-ghost text-xs py-1.5 px-3 shrink-0 whitespace-nowrap"
              style={{ borderColor: 'var(--orange)', color: 'var(--orange)' }}
            >
              Weekly Review →
            </button>
          </>
        )}
      </div>

      {/* ============================================================
          SUBVIEW 1: CALENDAR + COMPACT HABITS & COUNTERS + TIME MACHINE
          ============================================================ */}
      {subView === 'calendar' && (
        <div
          className="grid lg:flex-1 lg:min-h-0 gap-3 lg:gap-3.5 grid-cols-1 lg:grid-cols-[1fr_1.02fr_0.95fr]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* COL 1: CALENDAR + COUNTERS */}
          <section className="col-pane p-4 sm:p-5 lg:overflow-y-auto shd-scroll space-y-5 holo-in order-1">
            <div>
              <div className="flex items-center justify-between mb-3">
                <button type="button" onClick={() => shiftMonth(-1)} className="p-1.5 cursor-pointer hover:bg-[var(--row-hover)]">
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    setCalMonth({ y: d.getFullYear(), m: d.getMonth() });
                    setSelDay(today);
                    sfx('nav');
                  }}
                  className="text-center cursor-pointer"
                >
                  <div className="text-sm font-medium">
                    {MONTHS_NOM[calMonth.m]} {calMonth.y}
                  </div>
                  <div className="tnum text-[11px]" style={{ color: 'var(--fg-2)' }}>
                    {calGrid.monthAvg !== null ? `Средний балл: ${calGrid.monthAvg.toFixed(1)}` : 'Нет оценок'}
                  </div>
                </button>
                <button type="button" onClick={() => shiftMonth(1)} className="p-1.5 cursor-pointer hover:bg-[var(--row-hover)]">
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {dayNames.map((w) => (
                  <div key={w} className="text-[10.5px] pb-1" style={{ color: 'var(--fg-3)' }}>
                    {w}
                  </div>
                ))}
                {calGrid.cells.map((num, idx) => {
                  if (!num) return <div key={`e-${idx}`} />;
                  const key = toDateKey(new Date(calMonth.y, calMonth.m, num));
                  const rec = data.ratings[key];
                  const avg = rec?.avg ?? null;
                  const isSel = key === selDay;
                  const isFuture = key > today;
                  const col = scoreColorVar(avg, thr);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSelDay(key);
                        sfx('nav');
                      }}
                      className="aspect-square flex flex-col items-center justify-center cursor-pointer transition relative"
                      style={{
                        background: isSel ? 'var(--orange-grad)' : rec ? 'var(--row-bg)' : 'transparent',
                        color: isSel ? 'var(--orange-fg)' : isFuture ? 'var(--fg-3)' : 'var(--fg)',
                        border: `1px solid ${isSel ? 'rgba(255,232,190,0.6)' : key === today ? 'var(--orange)' : 'var(--hair)'}`,
                        boxShadow: isSel ? 'var(--orange-soft-glow)' : 'none',
                      }}
                    >
                      <span className="tnum text-xs font-medium leading-none">{pad2(num)}</span>
                      {avg !== null && (
                        <span
                          className="tnum text-[9.5px] mt-0.5 leading-none font-semibold"
                          style={{ color: isSel ? '#09090B' : col }}
                        >
                          {avg.toFixed(1)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs" style={{ color: 'var(--fg-2)' }}>
                  Отсчёты и воздержания ({data.timers.length})
                </span>
                <button
                  type="button"
                  onClick={() => setEditingTimer(makeTimer())}
                  className="btn-ghost text-[11px] py-1 px-2"
                >
                  <Plus size={12} /> Добавить
                </button>
              </div>
              <div className="space-y-1.5">
                {data.timers.map((t) => {
                  const info = countdownInfo(t);
                  return (
                    <div key={t.id} className="shd-row px-3 py-2.5 flex-col gap-1">
                      <div className="w-full flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium truncate">{t.title || 'Без названия'}</span>
                        <span
                          className="tnum text-sm font-semibold shrink-0"
                          style={{ color: t.mode === 'since' ? 'var(--bar-green)' : 'var(--orange)' }}
                        >
                          {t.mode === 'since' ? `${info.days} дн.` : info.done ? 'Готово' : `−${info.days} дн.`}
                        </span>
                      </div>
                      <div className="w-full flex items-center justify-between text-[11px]" style={{ color: 'var(--fg-3)' }}>
                        <span className="tnum">
                          {t.mode === 'since'
                            ? `Рекорд: ${info.best} дн.${t.relapses?.length ? ` · срывов: ${t.relapses.length}` : ''}`
                            : t.annual
                              ? 'Ежегодный'
                              : t.target.slice(0, 10)}
                        </span>
                        <div className="flex items-center gap-2">
                          {t.mode === 'since' && (
                            <button
                              type="button"
                              onClick={() => logRelapse(t)}
                              title="Записать срыв (рекорд сохранится)"
                              className="cursor-pointer hover:text-[var(--bar-red)]"
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingTimer(t)}
                            className="cursor-pointer hover:text-[var(--fg)]"
                          >
                            <Edit3 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {!data.timers.length && (
                  <div className="text-xs py-2" style={{ color: 'var(--fg-3)' }}>
                    Нет отсчётов — добавь важную дату или трекер воздержания.
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* COL 2: COMPACT HABIT CATALOG */}
          <section className="col-pane p-4 sm:p-5 lg:overflow-y-auto shd-scroll holo-in hd1 order-3 lg:order-2">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-sm font-medium">Привычки ({data.cards.length})</div>
                <div className="text-[11px]" style={{ color: 'var(--fg-3)' }}>
                  Клик — статистика · карандаш — редактор
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingHabit(makeHabitCard())}
                className="btn-amber text-xs py-1.5 px-3"
              >
                <Plus size={13} /> Новая
              </button>
            </div>

            <div className="space-y-1.5">
              {allHabitDeep.map((st) => {
                const c = st.card;
                const kind = c.kind || 'scale5';
                const w = cardWeight(c);
                const sched =
                  c.type === 'once'
                    ? c.date
                    : c.days.length === 7
                      ? 'Каждый день'
                      : c.days.map((d) => WEEKDAYS[d]).join(' ');
                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setSelHabitId(c.id);
                      setSubView('habits');
                      sfx('nav');
                    }}
                    className="shd-row items-center"
                    style={{ '--row-accent': st.avg30 !== null ? scoreColorVar(st.avg30, thr) : 'var(--bar-blue)' } as React.CSSProperties}
                  >
                    <div
                      className="w-[4.5px] self-stretch shrink-0"
                      style={{ background: st.avg30 !== null ? scoreColorVar(st.avg30, thr) : 'var(--bar-gray)' }}
                    />
                    <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium truncate">{c.name}</span>
                          {w !== 1 && (
                            <span className="tnum text-[10px] px-1" style={{ background: 'var(--row-hover)', color: 'var(--orange)' }}>
                              ×{w}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] muted mt-0.5 truncate tnum" style={{ color: 'var(--fg-2)' }}>
                          {sched} · {kind === 'scale5' ? '1–5' : kind === 'bool' ? 'Да/Нет' : `${c.target} ${c.unit || ''}`}
                          {st.currentStreak > 0 ? ` · стрик ${st.currentStreak}д` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <div className="tnum text-sm font-semibold" style={{ color: scoreColorVar(st.avg30, thr) }}>
                            {st.avg30 !== null ? st.avg30.toFixed(1) : '—'}
                          </div>
                          {st.trend14 !== null && st.trend14 !== 0 && (
                            <div
                              className="tnum text-[10px]"
                              style={{ color: st.trend14 > 0 ? 'var(--bar-green)' : 'var(--bar-red)' }}
                            >
                              {st.trend14 > 0 ? `+${st.trend14.toFixed(1)}` : st.trend14.toFixed(1)}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingHabit(c);
                          }}
                          className="p-1.5 cursor-pointer opacity-60 hover:opacity-100"
                          title="Редактировать"
                        >
                          <Edit3 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* COL 3: FULL DAY TIME MACHINE (On mobile sits right below Calendar!) */}
          <section className="col-pane p-4 sm:p-5 lg:overflow-y-auto shd-scroll space-y-4 holo-in hd2 order-2 lg:order-3">
            <div className="flex items-baseline justify-between pb-3" style={{ borderBottom: '1px solid var(--hair)' }}>
              <div>
                <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--orange)' }}>
                  Срез дня
                </div>
                <div className="text-lg font-normal mt-0.5">{formatDateRu(selDay)}</div>
              </div>
              <div
                className="tnum text-2xl font-light"
                style={{ color: scoreColorVar(daySnapshot.rating?.avg ?? null, thr) }}
              >
                {daySnapshot.rating?.avg != null ? daySnapshot.rating.avg.toFixed(1) : '—'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="p-2.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                <div className="tnum font-semibold">{formatDurationMin(daySnapshot.focusMin)}</div>
                <div className="text-[10px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                  Фокус
                </div>
              </div>
              <div className="p-2.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                <div className="tnum font-semibold">{pad2(daySnapshot.completedTasks.length)}</div>
                <div className="text-[10px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                  Задачи ✓
                </div>
              </div>
              <div className="p-2.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                <div className="tnum font-semibold">{pad2(daySnapshot.journalEntries.length)}</div>
                <div className="text-[10px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                  Дневник
                </div>
              </div>
            </div>

            {daySnapshot.rating && Object.keys(daySnapshot.rating.scores).length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--fg-3)' }}>
                  Оценки привычек
                </div>
                {Object.entries(daySnapshot.rating.scores).map(([cid, item]) => (
                  <div
                    key={cid}
                    className="flex items-center justify-between px-3 py-1.5 text-xs"
                    style={{ background: 'var(--row-bg)' }}
                  >
                    <span className="truncate pr-2">{item.name}</span>
                    <span className="tnum font-semibold" style={{ color: scoreColorVar(item.score, thr) }}>
                      {item.score !== null ? item.score : 'проп.'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {daySnapshot.completedTasks.length > 0 && (
              <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--hair)' }}>
                <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--fg-3)' }}>
                  Выполненные задачи
                </div>
                {daySnapshot.completedTasks.map((m) => (
                  <div key={m.id} className="text-xs flex items-start gap-2" style={{ color: 'var(--fg-2)' }}>
                    <span style={{ color: 'var(--bar-green)' }}>✓</span>
                    <span>{m.title}</span>
                  </div>
                ))}
              </div>
            )}

            {(daySnapshot.rating?.note || daySnapshot.journalEntries.length > 0) && (
              <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--hair)' }}>
                <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--fg-3)' }}>
                  Дневник и итог
                </div>
                {daySnapshot.rating?.note && (
                  <div
                    className="f-read text-xs leading-relaxed p-3 whitespace-pre-wrap"
                    style={{ background: 'var(--row-bg)', borderLeft: '2px solid var(--orange)', color: 'var(--fg)' }}
                  >
                    {daySnapshot.rating.note}
                  </div>
                )}
                {daySnapshot.journalEntries
                  .filter((s) => s.dayKey !== selDay || !daySnapshot.rating?.note)
                  .map((s) => (
                    <div key={s.id} className="p-2.5 text-xs" style={{ background: 'var(--row-bg)' }}>
                      <div className="font-medium">{s.title || 'Без названия'}</div>
                      <div className="f-read mt-1 line-clamp-3" style={{ color: 'var(--fg-2)' }}>
                        {s.body}
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {selDay <= today && (
              <button
                type="button"
                onClick={() => setEveningModalDate(selDay)}
                className="btn-ghost w-full text-xs mt-2"
              >
                {daySnapshot.rating ? 'Редактировать оценки за этот день' : 'Оценить этот день'}
              </button>
            )}
          </section>
        </div>
      )}

      {/* ============================================================
          SUBVIEW 2: TRENDS, FOCUS ALLOCATION, CORRELATIONS, PLAN VS FACT
          ============================================================ */}
      {subView === 'trends' && (
        <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto shd-scroll space-y-3.5 lg:pr-0.5">
          {/* Row 1: Day Score Trend + Weekly Focus */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.95fr] gap-3.5">
            <section className="col-pane p-5 holo-in">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <div className="text-sm font-medium">Динамика среднего балла дня</div>
                  <div className="text-[11px]" style={{ color: 'var(--fg-3)' }}>
                    Оранжевая линия — 7-дневное скользящее среднее
                  </div>
                </div>
                <div className="flex gap-1">
                  {([30, 90, 365] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        sfx('nav');
                        setTrendRange(r);
                      }}
                      className="px-2.5 py-1 tnum text-[11px] cursor-pointer"
                      style={{
                        background: trendRange === r ? 'var(--orange-grad)' : 'var(--row-bg)',
                        color: trendRange === r ? 'var(--orange-fg)' : 'var(--fg-2)',
                        fontWeight: trendRange === r ? 600 : 400,
                      }}
                    >
                      {r}д
                    </button>
                  ))}
                </div>
              </div>
              <TrendLineChart points={trendSeries} thr={thr} />
            </section>

            <section className="col-pane p-5 holo-in hd1">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="text-sm font-medium">Фокус по неделям</div>
                  <div className="text-[11px]" style={{ color: 'var(--fg-3)' }}>
                    Последние 8 недель (текущая выделена оранжевым)
                  </div>
                </div>
              </div>
              <WeeklyFocusBarChart buckets={weeklyFocus} />
            </section>
          </div>

          {/* Row 2: Correlations + Focus Allocation by Project + Plan vs Fact */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.95fr_0.85fr] gap-3.5">
            {/* Correlations Engine */}
            <section className="col-pane p-5 holo-in hd1">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <div className="text-sm font-medium">Корреляции и закономерности</div>
                  <div className="text-[11px]" style={{ color: 'var(--fg-3)' }}>
                    Честный расчёт без самокорреляции (выборка: {correlations.ratedDays} дн.)
                  </div>
                </div>
              </div>

              {correlations.ratedDays < 7 ? (
                <div className="p-4 text-xs leading-relaxed" style={{ background: 'var(--row-bg)', color: 'var(--fg-2)' }}>
                  Накоплено <b className="tnum">{correlations.ratedDays} из 7</b> оценённых дней. Как только наберётся
                  неделя честных оценок, система автоматически найдёт, какие привычки сильнее всего бустят или ломают твой
                  день и фокус.
                </div>
              ) : correlations.insights.length === 0 ? (
                <div className="p-4 text-xs leading-relaxed" style={{ background: 'var(--row-bg)', color: 'var(--fg-2)' }}>
                  Твои дни пока слишком ровные или не хватает контрастных дней для статистически значимой корреляции.
                  Продолжай вести оценки.
                </div>
              ) : (
                <div className="space-y-2">
                  {correlations.insights.map((ins) => {
                    const col =
                      ins.kind === 'positive'
                        ? 'var(--bar-green)'
                        : ins.kind === 'warning'
                          ? 'var(--bar-red)'
                          : 'var(--orange)';
                    return (
                      <div
                        key={ins.id}
                        className="shd-row items-stretch"
                        style={{ '--row-accent': col } as React.CSSProperties}
                      >
                        <div className="w-[4px] shrink-0" style={{ background: col }} />
                        <div className="flex-1 p-3">
                          <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                            <span style={{ color: col, fontWeight: 600 }}>{ins.category}</span>
                            <span className="tnum font-semibold">{ins.metric}</span>
                          </div>
                          <div className="text-[13px] font-medium leading-snug">{ins.title}</div>
                          <div className="text-[11px] mt-1" style={{ color: 'var(--fg-3)' }}>
                            {ins.detail}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Project Focus Allocation */}
            <section className="col-pane p-5 holo-in hd2">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-medium">Куда уходит фокус</div>
                <div className="flex gap-1">
                  {([7, 30, 90] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setFocusRange(d)}
                      className="px-2 py-0.5 tnum text-[11px] cursor-pointer"
                      style={{
                        background: focusRange === d ? 'var(--orange-grad)' : 'var(--row-bg)',
                        color: focusRange === d ? 'var(--orange-fg)' : 'var(--fg-2)',
                      }}
                    >
                      {d}д
                    </button>
                  ))}
                </div>
              </div>

              {projectFocus.length > 0 ? (
                <div className="space-y-3">
                  {projectFocus.slice(0, 7).map((p) => (
                    <div key={p.id} className="text-xs">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="truncate font-medium">{p.name}</span>
                        <span className="tnum shrink-0" style={{ color: 'var(--fg-2)' }}>
                          {formatDurationMin(p.minutes)} · {p.pct}%
                        </span>
                      </div>
                      <div className="h-[4px]" style={{ background: 'var(--hair)' }}>
                        <div
                          className="h-full"
                          style={{ width: `${Math.max(3, p.pct)}%`, background: 'var(--orange-grad)' }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs py-6 text-center" style={{ color: 'var(--fg-3)' }}>
                  Нет фокус-сессий за {focusRange} дн.
                </div>
              )}
            </section>

            {/* Plan vs Fact Realism */}
            <section className="col-pane p-5 space-y-3.5 holo-in hd3">
              <div>
                <div className="text-sm font-medium">План vs Факт</div>
                <div className="text-[11px]" style={{ color: 'var(--fg-3)' }}>
                  Калибровка реальной пропускной способности
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                  <div className="tnum text-xl font-light" style={{ color: 'var(--bar-green)' }}>
                    {pad2(planVsFact.completed7)}
                  </div>
                  <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                    Закрыто за 7д
                  </div>
                </div>
                <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                  <div className="tnum text-xl font-light">{planVsFact.avgCompletedPerDay.toFixed(1)}</div>
                  <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                    Задач в день (30д)
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs pt-2" style={{ borderTop: '1px solid var(--hair)' }}>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--fg-2)' }}>Активных задач</span>
                  <span className="tnum font-semibold">{planVsFact.activeCount}</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--fg-2)' }}>Неразобрано в Inbox</span>
                  <span className="tnum font-semibold" style={{ color: planVsFact.inboxCount > 5 ? 'var(--orange)' : 'var(--fg)' }}>
                    {planVsFact.inboxCount}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--fg-2)' }}>Зависших (14+ дн.)</span>
                  <span className="tnum font-semibold" style={{ color: planVsFact.staleTasks.length > 0 ? 'var(--bar-red)' : 'var(--bar-green)' }}>
                    {planVsFact.staleTasks.length}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--fg-2)' }}>Просроченных</span>
                  <span className="tnum font-semibold" style={{ color: planVsFact.overdueTasks.length > 0 ? 'var(--bar-red)' : 'var(--bar-green)' }}>
                    {planVsFact.overdueTasks.length}
                  </span>
                </div>
                {planVsFact.stepCompletionRate !== null && (
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--fg-2)' }}>Прогресс по шагам</span>
                    <span className="tnum font-semibold">{planVsFact.stepCompletionRate}%</span>
                  </div>
                )}
              </div>

              {(planVsFact.staleTasks.length > 0 || planVsFact.inboxCount > 4) && (
                <button
                  type="button"
                  onClick={() => setWeeklyReviewOpen(true)}
                  className="btn-amber w-full text-xs mt-1"
                >
                  Разобрать хвосты в Weekly Review
                </button>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ============================================================
          SUBVIEW 3: HABIT DEEP-DIVE (WEEKDAYS, STREAKS, 30D HEATMAP)
          ============================================================ */}
      {subView === 'habits' && (
        <div
          className="grid lg:flex-1 lg:min-h-0 gap-3 lg:gap-3.5 grid-cols-1 lg:grid-cols-[340px_1fr]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Habit selector (Mobile: horizontal chips · Desktop: vertical list) */}
          {isMobile ? (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {allHabitDeep.map((st) => {
                const sel = activeHabitDeep?.card.id === st.card.id;
                return (
                  <button
                    key={st.card.id}
                    type="button"
                    onClick={() => {
                      setSelHabitId(st.card.id);
                      sfx('nav');
                    }}
                    className="px-3 py-2 text-xs shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
                    style={{
                      background: sel ? 'var(--orange-grad)' : 'var(--row-bg)',
                      color: sel ? 'var(--orange-fg)' : 'var(--fg)',
                      border: `1px solid ${sel ? 'transparent' : 'var(--hair)'}`,
                      fontWeight: sel ? 600 : 400,
                    }}
                  >
                    <span>{st.card.name}</span>
                    <span className="tnum opacity-80">{st.avg30 !== null ? st.avg30.toFixed(1) : '—'}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setEditingHabit(makeHabitCard())}
                className="btn-ghost text-xs py-2 px-3 shrink-0 whitespace-nowrap"
              >
                + Новая
              </button>
            </div>
          ) : (
            <section className="col-pane p-4 overflow-y-auto shd-scroll space-y-1.5 holo-in">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs" style={{ color: 'var(--fg-2)' }}>
                  Выбери привычку для разбора
                </span>
                <button
                  type="button"
                  onClick={() => setEditingHabit(makeHabitCard())}
                  className="btn-ghost text-[11px] py-1 px-2"
                >
                  + Новая
                </button>
              </div>
              {allHabitDeep.map((st) => {
                const sel = activeHabitDeep?.card.id === st.card.id;
                return (
                  <div
                    key={st.card.id}
                    onClick={() => {
                      setSelHabitId(st.card.id);
                      sfx('nav');
                    }}
                    className={`shd-row ${sel ? 'selected' : ''} items-center`}
                    style={{ '--row-accent': scoreColorVar(st.avg30, thr) } as React.CSSProperties}
                  >
                    <div className="sheen" />
                    <div
                      className="w-[4.5px] self-stretch shrink-0"
                      style={{ background: sel ? '#09090B' : scoreColorVar(st.avg30, thr) }}
                    />
                    <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium truncate">{st.card.name}</div>
                        <div className="text-[11px] muted tnum" style={{ color: 'var(--fg-2)' }}>
                          Стрик: {st.currentStreak}д (рек. {st.bestStreak}д)
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="tnum text-base font-semibold">
                          {st.avg30 !== null ? st.avg30.toFixed(1) : '—'}
                        </div>
                        {st.trend14 !== null && (
                          <div className="tnum text-[10px] flex items-center justify-end gap-0.5 muted">
                            {st.trend14 > 0 ? <TrendingUp size={10} /> : st.trend14 < 0 ? <TrendingDown size={10} /> : null}
                            {st.trend14 > 0 ? `+${st.trend14.toFixed(1)}` : st.trend14.toFixed(1)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Right habit deep analytics */}
          <section className="col-pane p-4 sm:p-6 lg:overflow-y-auto shd-scroll space-y-5 holo-in hd1">
            {activeHabitDeep ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4" style={{ borderBottom: '1px solid var(--hair)' }}>
                  <div>
                    <h2 className="text-2xl font-normal">{activeHabitDeep.card.name}</h2>
                    <div className="text-xs mt-1 tnum" style={{ color: 'var(--fg-2)' }}>
                      Вес ×{cardWeight(activeHabitDeep.card)} · 30д: {activeHabitDeep.avg30?.toFixed(1) ?? '—'} · 90д:{' '}
                      {activeHabitDeep.avg90?.toFixed(1) ?? '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingHabit(activeHabitDeep.card)}
                    className="btn-ghost text-xs py-1.5 px-3"
                  >
                    <Edit3 size={13} /> Редактировать
                  </button>
                </div>

                {/* Key Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                    <div className="tnum text-xl font-light" style={{ color: 'var(--orange)' }}>
                      {pad2(activeHabitDeep.currentStreak)} дн.
                    </div>
                    <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                      Текущий стрик (≥4)
                    </div>
                  </div>
                  <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                    <div className="tnum text-xl font-light">{pad2(activeHabitDeep.bestStreak)} дн.</div>
                    <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                      Лучший рекорд
                    </div>
                  </div>
                  <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                    <div className="tnum text-xl font-light" style={{ color: 'var(--bar-green)' }}>
                      {activeHabitDeep.strongestDay
                        ? `${activeHabitDeep.strongestDay.label} (${activeHabitDeep.strongestDay.avg.toFixed(1)})`
                        : '—'}
                    </div>
                    <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                      Лучший день
                    </div>
                  </div>
                  <div className="p-3" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                    <div className="tnum text-xl font-light" style={{ color: 'var(--bar-red)' }}>
                      {activeHabitDeep.weakestDay
                        ? `${activeHabitDeep.weakestDay.label} (${activeHabitDeep.weakestDay.avg.toFixed(1)})`
                        : '—'}
                    </div>
                    <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                      Просадка
                    </div>
                  </div>
                </div>

                {/* Weekday Breakdown */}
                <div>
                  <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
                    Разрез по дням недели (последние 90 дней)
                  </div>
                  <HabitWeekdayBars weekdayAvgs={activeHabitDeep.weekdayAvgs} thr={thr} />
                </div>

                {/* 30-day Tile Strip */}
                <div>
                  <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
                    Последние 30 дней
                  </div>
                  <div className="grid grid-cols-10 sm:grid-cols-15 gap-1">
                    {activeHabitDeep.points30.map((p) => (
                      <div
                        key={p.date}
                        title={`${p.date}: ${p.score !== null ? p.score : 'нет оценки'}`}
                        className="aspect-square flex items-center justify-center tnum text-[10px] font-semibold"
                        style={{
                          background: p.score !== null ? scoreColorVar(p.score, thr) : 'var(--row-bg)',
                          color: p.score !== null ? '#09090B' : 'var(--fg-3)',
                          border: '1px solid var(--hair)',
                        }}
                      >
                        {p.score !== null ? Math.round(p.score) : '·'}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Distribution 5..1 */}
                <div>
                  <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
                    Распределение оценок (90 дней)
                  </div>
                  <div className="space-y-1.5">
                    {[5, 4, 3, 2, 1].map((n) => {
                      const cnt = activeHabitDeep.distribution[n] || 0;
                      const total90 = Object.values(activeHabitDeep.distribution).reduce((a, b) => a + b, 0);
                      const pct = total90 ? Math.round((cnt / total90) * 100) : 0;
                      return (
                        <div key={n} className="flex items-center gap-3 text-xs">
                          <span className="tnum w-4 font-semibold" style={{ color: scoreColorVar(n, thr) }}>
                            {n}
                          </span>
                          <div className="flex-1 h-2" style={{ background: 'var(--row-bg)' }}>
                            <div
                              className="h-full"
                              style={{ width: `${pct}%`, background: scoreColorVar(n, thr) }}
                            />
                          </div>
                          <span className="tnum w-14 text-right" style={{ color: 'var(--fg-2)' }}>
                            {cnt} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--fg-3)' }}>
                Создай первую привычку, чтобы видеть её разбор.
              </div>
            )}
          </section>
        </div>
      )}

      {/* Habit Editor Modal */}
      {editingHabit && (
        <HabitEditorModal
          initial={editingHabit}
          exists={data.cards.some((c) => c.id === editingHabit.id)}
          onClose={() => setEditingHabit(null)}
          onSave={(card) => {
            update('cards', (prev) =>
              prev.some((c) => c.id === card.id) ? prev.map((c) => (c.id === card.id ? card : c)) : [...prev, card]
            );
            sfx('ok');
            toast('Привычка сохранена');
            setEditingHabit(null);
          }}
          onDelete={async (card) => {
            const ok = await ask({
              title: 'Удалить привычку?',
              text: `«${card.name}» исчезнет из списка. Прошлые оценки в календаре останутся.`,
              ok: 'Удалить',
              danger: true,
            });
            if (ok !== true) return;
            undoable('Привычка удалена', ['cards'], () => {
              update('cards', (prev) => prev.filter((c) => c.id !== card.id));
            });
            setEditingHabit(null);
          }}
        />
      )}

      {/* Timer Editor Modal */}
      {editingTimer && (
        <TimerEditorModal
          initial={editingTimer}
          exists={data.timers.some((t) => t.id === editingTimer.id)}
          onClose={() => setEditingTimer(null)}
          onSave={(t) => {
            update('timers', (prev) =>
              prev.some((x) => x.id === t.id) ? prev.map((x) => (x.id === t.id ? t : x)) : [...prev, t]
            );
            sfx('ok');
            toast('Отсчёт сохранён');
            setEditingTimer(null);
          }}
          onDelete={async (t) => {
            const ok = await ask({
              title: 'Удалить отсчёт?',
              text: `«${t.title}» будет удалён.`,
              ok: 'Удалить',
              danger: true,
            });
            if (ok !== true) return;
            undoable('Отсчёт удалён', ['timers'], () => {
              update('timers', (prev) => prev.filter((x) => x.id !== t.id));
            });
            setEditingTimer(null);
          }}
        />
      )}
    </div>
  );
};

const HabitEditorModal: React.FC<{
  initial: HabitCard;
  exists: boolean;
  onClose: () => void;
  onSave: (card: HabitCard) => void;
  onDelete: (card: HabitCard) => void;
}> = ({ initial, exists, onClose, onSave, onDelete }) => {
  const [c, setC] = useState<HabitCard>(() => JSON.parse(JSON.stringify(initial)));
  const patch = (p: Partial<HabitCard>) => setC((cur) => ({ ...cur, ...p }));
  const kind = c.kind || 'scale5';

  return (
    <ModalShell
      title={exists ? 'Редактор привычки' : 'Новая привычка'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button type="button" className="btn-danger text-xs mr-auto" onClick={() => onDelete(c)}>
              <Trash2 size={13} /> Удалить
            </button>
          )}
          <button type="button" className="btn-ghost text-xs" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn-amber text-xs"
            disabled={!c.name.trim() || (c.type === 'habit' && c.days.length === 0)}
            onClick={() => onSave({ ...c, name: c.name.trim() })}
          >
            Сохранить
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="text-xs mb-1" style={{ color: 'var(--fg-2)' }}>
            Название
          </div>
          <input
            className="shd-inp"
            value={c.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="Например: Сон, Чтение, Витамины"
          />
        </div>

        <div>
          <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
            Тип оценки
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['scale5', 'Шкала 1–5'],
                ['bool', 'Да / Нет'],
                ['count', 'Число / Цель'],
              ] as Array<[HabitKind, string]>
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => patch({ kind: k })}
                className={kind === k ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {kind === 'count' && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="text-xs mb-1" style={{ color: 'var(--fg-2)' }}>
                Дневная цель
              </div>
              <input
                type="number"
                min={1}
                className="shd-inp tnum"
                value={c.target || 20}
                onChange={(e) => patch({ target: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <div className="text-xs mb-1" style={{ color: 'var(--fg-2)' }}>
                Единица
              </div>
              <input
                className="shd-inp"
                value={c.unit || ''}
                onChange={(e) => patch({ unit: e.target.value })}
                placeholder="стр., шагов, л"
              />
            </div>
          </div>
        )}

        <div>
          <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
            Влияние на средний балл дня
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                [0.5, 'Фон ×0.5'],
                [1, 'Обычная ×1'],
                [2, 'Ключевая ×2'],
              ] as Array<[number, string]>
            ).map(([w, l]) => (
              <button
                key={w}
                type="button"
                onClick={() => patch({ weight: w })}
                className={cardWeight(c) === w ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
            Дни недели
          </div>
          <div className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w, i) => {
              const on = c.days.includes(i);
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() =>
                    patch({
                      type: 'habit',
                      days: on ? c.days.filter((x) => x !== i) : [...c.days, i].sort((a, b) => a - b),
                    })
                  }
                  className={on ? 'btn-amber text-xs py-1.5 px-0' : 'btn-ghost text-xs py-1.5 px-0'}
                >
                  {w}
                </button>
              );
            })}
          </div>
        </div>

        {kind === 'scale5' && (
          <div>
            <div className="text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
              Критерии (5 → 1)
            </div>
            <div className="space-y-1.5">
              {[5, 4, 3, 2, 1].map((n) => (
                <div key={n} className="flex items-center gap-2">
                  <span className="tnum text-sm font-semibold w-5 text-center" style={{ color: 'var(--orange)' }}>
                    {n}
                  </span>
                  <input
                    className="shd-inp text-xs py-1.5"
                    value={c.criteria[n] || ''}
                    onChange={(e) => patch({ criteria: { ...c.criteria, [n]: e.target.value } })}
                    placeholder={`Описание уровня ${n}`}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

const TimerEditorModal: React.FC<{
  initial: CountdownTimer;
  exists: boolean;
  onClose: () => void;
  onSave: (t: CountdownTimer) => void;
  onDelete: (t: CountdownTimer) => void;
}> = ({ initial, exists, onClose, onSave, onDelete }) => {
  const [t, setT] = useState<CountdownTimer>(() => ({ ...initial }));
  const patch = (p: Partial<CountdownTimer>) => setT((cur) => ({ ...cur, ...p }));

  return (
    <ModalShell
      title={exists ? 'Редактор отсчёта' : 'Новый отсчёт'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button type="button" className="btn-danger text-xs mr-auto" onClick={() => onDelete(t)}>
              <Trash2 size={13} /> Удалить
            </button>
          )}
          <button type="button" className="btn-ghost text-xs" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn-amber text-xs"
            disabled={!t.title.trim() || !t.target}
            onClick={() => onSave({ ...t, title: t.title.trim() })}
          >
            Сохранить
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="text-xs mb-1" style={{ color: 'var(--fg-2)' }}>
            Название
          </div>
          <input
            className="shd-inp"
            value={t.title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="Например: Без сахара / Отпуск / Дедлайн"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => patch({ mode: 'to' })}
            className={t.mode === 'to' ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
          >
            До события
          </button>
          <button
            type="button"
            onClick={() => patch({ mode: 'since', target: toLocalDateTime(new Date()) })}
            className={t.mode === 'since' ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
          >
            С момента (воздержание)
          </button>
        </div>

        <div>
          <div className="text-xs mb-1" style={{ color: 'var(--fg-2)' }}>
            {t.mode === 'to' ? 'Целевая дата' : 'Дата старта серии'}
          </div>
          <input
            type="datetime-local"
            className="shd-inp tnum"
            value={t.target}
            onChange={(e) => patch({ target: e.target.value })}
          />
        </div>

        {t.mode === 'to' && (
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--fg-2)' }}>
            <input
              type="checkbox"
              checked={!!t.annual}
              onChange={(e) => patch({ annual: e.target.checked })}
              className="accent-[#FF8200]"
            />
            Повторять ежегодно (дни рождения, праздники)
          </label>
        )}

        {t.mode === 'since' && t.relapses && t.relapses.length > 0 && (
          <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
              История срывов (лучший рекорд: {t.bestDays || 0} дн.)
            </div>
            <div className="space-y-1 max-h-32 overflow-y-auto shd-scroll text-xs">
              {t.relapses.map((r, idx) => (
                <div key={idx} className="flex justify-between gap-2 px-2.5 py-1.5" style={{ background: 'var(--row-bg)' }}>
                  <span className="truncate">{r.note || 'Без заметки'}</span>
                  <span className="tnum shrink-0" style={{ color: 'var(--fg-3)' }}>
                    {r.days} дн. · {fromDateKey(r.at.slice(0, 10)).toLocaleDateString('ru-RU')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
