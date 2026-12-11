import type { AppData, HabitCard, Mission } from './types';
import {
  INBOX_SECTION_ID,
  WEEKDAYS,
  addDays,
  fromDateKey,
  round1,
  sessionMinutes,
  taskStaleDays,
  toDateKey,
  todayKey,
  weightedAvg,
} from './utils';

export interface TrendPoint {
  date: string;
  avg: number | null;
  ma7: number | null; // 7-day moving average
  focusMin: number;
}

export interface ProjectFocusShare {
  id: string;
  name: string;
  minutes: number;
  sessions: number;
  pct: number;
}

export interface WeeklyFocusBucket {
  label: string;
  startDate: string;
  minutes: number;
  sessions: number;
}

export interface CorrelationInsight {
  id: string;
  kind: 'positive' | 'warning' | 'neutral';
  category: string;
  metric: string;
  title: string;
  detail: string;
  strength: number;
}

export interface HabitDeepStats {
  card: HabitCard;
  avg30: number | null;
  avg90: number | null;
  trend14: number | null; // delta: last 14d vs prev 14d
  currentStreak: number;
  bestStreak: number;
  weekdayAvgs: Array<{ dayIdx: number; label: string; avg: number | null; count: number }>;
  weakestDay: { label: string; avg: number } | null;
  strongestDay: { label: string; avg: number } | null;
  distribution: Record<number, number>; // 1..5 counts in last 90d
  points30: Array<{ date: string; score: number | null }>;
}

export interface PlanVsFactStats {
  completed7: number;
  completed30: number;
  avgCompletedPerDay: number;
  activeCount: number;
  inboxCount: number;
  staleTasks: Mission[];
  overdueTasks: Mission[];
  totalDefers: number;
  stepCompletionRate: number | null;
}

export interface WeeklyReviewSummary {
  weekStart: string;
  weekEnd: string;
  avgScore: number | null;
  prevAvgScore: number | null;
  scoreDelta: number | null;
  ratedDays: number;
  focusMin: number;
  prevFocusMin: number;
  focusDeltaMin: number;
  completedTasks: Mission[];
  topProjects: ProjectFocusShare[];
  bestHabit: { name: string; avg: number } | null;
  worstHabit: { name: string; avg: number } | null;
  inboxTasks: Mission[];
  staleOrOverdue: Mission[];
}

export function buildFocusByDay(data: AppData): Record<string, number> {
  const map: Record<string, number> = {};
  for (const s of data.focus.sessions) {
    const k = toDateKey(new Date(s.start));
    map[k] = (map[k] || 0) + sessionMinutes(s);
  }
  return map;
}

export function computeTrendSeries(data: AppData, daysCount: 30 | 90 | 365): TrendPoint[] {
  const today = fromDateKey(todayKey());
  const focusByDay = buildFocusByDay(data);
  const points: TrendPoint[] = [];

  for (let i = daysCount - 1; i >= 0; i--) {
    const k = toDateKey(addDays(today, -i));
    const avg = data.ratings[k]?.avg ?? null;
    points.push({ date: k, avg, ma7: null, focusMin: Math.round(focusByDay[k] || 0) });
  }

  for (let i = 0; i < points.length; i++) {
    const windowVals: number[] = [];
    for (let j = Math.max(0, i - 6); j <= i; j++) {
      if (points[j].avg !== null) windowVals.push(points[j].avg!);
    }
    if (windowVals.length >= 2) {
      points[i].ma7 = round1(windowVals.reduce((a, b) => a + b, 0) / windowVals.length);
    }
  }

  return points;
}

export function computeProjectFocus(data: AppData, daysCount: 7 | 30 | 90): ProjectFocusShare[] {
  const cutoff = toDateKey(addDays(fromDateKey(todayKey()), -(daysCount - 1)));
  const missionMap = new Map(data.missions.map((m) => [m.id, m]));
  const sectionMap = new Map(data.sections.map((s) => [s.id, s.name]));

  const acc = new Map<string, { id: string; name: string; minutes: number; sessions: number }>();
  let totalMin = 0;

  for (const s of data.focus.sessions) {
    const dayKey = toDateKey(new Date(s.start));
    if (dayKey < cutoff) continue;
    const mins = sessionMinutes(s);
    if (mins <= 0) continue;
    totalMin += mins;

    const m = s.missionId ? missionMap.get(s.missionId) : undefined;
    const secId = m?.sectionId || (s.title ? `title:${s.title.toLowerCase()}` : 'unassigned');
    const name = m ? sectionMap.get(m.sectionId) || m.title : s.title || 'Без проекта';

    const cur = acc.get(secId) || { id: secId, name, minutes: 0, sessions: 0 };
    cur.minutes += mins;
    cur.sessions += 1;
    acc.set(secId, cur);
  }

  return Array.from(acc.values())
    .sort((a, b) => b.minutes - a.minutes)
    .map((x) => ({
      ...x,
      minutes: Math.round(x.minutes),
      pct: totalMin > 0 ? Math.round((x.minutes / totalMin) * 100) : 0,
    }));
}

export function computeWeeklyFocusHistory(data: AppData, weeks = 8): WeeklyFocusBucket[] {
  const today = fromDateKey(todayKey());
  const weekStartSetting = data.settings.weekStart;
  const dowOffset = (today.getDay() - weekStartSetting + 7) % 7;
  const currentWeekStart = addDays(today, -dowOffset);

  const buckets: WeeklyFocusBucket[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = addDays(currentWeekStart, -w * 7);
    const end = addDays(start, 6);
    const startKey = toDateKey(start);
    const endKey = toDateKey(end);
    let minutes = 0;
    let sessions = 0;
    for (const s of data.focus.sessions) {
      const k = toDateKey(new Date(s.start));
      if (k >= startKey && k <= endKey) {
        minutes += sessionMinutes(s);
        sessions += 1;
      }
    }
    buckets.push({
      label: `${String(start.getDate()).padStart(2, '0')}.${String(start.getMonth() + 1).padStart(2, '0')}`,
      startDate: startKey,
      minutes: Math.round(minutes),
      sessions,
    });
  }
  return buckets;
}

export function computeHabitDeepStats(data: AppData, card: HabitCard): HabitDeepStats {
  const today = fromDateKey(todayKey());
  const points30: Array<{ date: string; score: number | null }> = [];
  const vals30: number[] = [];
  const vals90: number[] = [];
  const last14: number[] = [];
  const prev14: number[] = [];
  const distribution: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

  const byDow: Array<{ sum: number; count: number }> = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));

  for (let i = 89; i >= 0; i--) {
    const d = addDays(today, -i);
    const k = toDateKey(d);
    const sc = data.ratings[k]?.scores?.[card.id]?.score;
    const valid = typeof sc === 'number' ? sc : null;

    if (i < 30) points30.push({ date: k, score: valid });
    if (valid !== null) {
      vals90.push(valid);
      if (i < 30) vals30.push(valid);
      if (i < 14) last14.push(valid);
      else if (i < 28) prev14.push(valid);

      const rounded = Math.max(1, Math.min(5, Math.round(valid)));
      distribution[rounded] = (distribution[rounded] || 0) + 1;

      const dow = (d.getDay() + 6) % 7;
      byDow[dow].sum += valid;
      byDow[dow].count += 1;
    }
  }

  // Compute current & best streak across all recorded history (score >= 4 counts as solid execution)
  const allDates = Object.keys(data.ratings).sort();
  let bestStreak = 0;
  let run = 0;
  for (const k of allDates) {
    const sc = data.ratings[k]?.scores?.[card.id]?.score;
    if (typeof sc !== 'number') continue;
    if (sc >= 4) {
      run += 1;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 0;
    }
  }
  let currentStreak = 0;
  for (let i = allDates.length - 1; i >= 0; i--) {
    const sc = data.ratings[allDates[i]]?.scores?.[card.id]?.score;
    if (typeof sc !== 'number') continue;
    if (sc >= 4) currentStreak += 1;
    else break;
  }

  const avg = (arr: number[]) => (arr.length ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const a14 = avg(last14);
  const p14 = avg(prev14);

  const weekdayAvgs = byDow.map((b, idx) => ({
    dayIdx: idx,
    label: WEEKDAYS[idx],
    avg: b.count > 0 ? round1(b.sum / b.count) : null,
    count: b.count,
  }));

  const validDays = weekdayAvgs.filter((w): w is { dayIdx: number; label: string; avg: number; count: number } => w.avg !== null && w.count >= 2);
  const sortedDays = [...validDays].sort((a, b) => a.avg - b.avg);

  return {
    card,
    avg30: avg(vals30),
    avg90: avg(vals90),
    trend14: a14 !== null && p14 !== null ? round1(a14 - p14) : null,
    currentStreak,
    bestStreak,
    weekdayAvgs,
    weakestDay: sortedDays.length >= 2 ? { label: sortedDays[0].label, avg: sortedDays[0].avg } : null,
    strongestDay:
      sortedDays.length >= 2
        ? { label: sortedDays[sortedDays.length - 1].label, avg: sortedDays[sortedDays.length - 1].avg }
        : null,
    distribution,
    points30,
  };
}

export function computeCorrelations(data: AppData): { ratedDays: number; insights: CorrelationInsight[] } {
  const keys = Object.keys(data.ratings).sort().slice(-90);
  const ratedKeys = keys.filter((k) => data.ratings[k]?.avg != null);
  if (ratedKeys.length < 7) {
    return { ratedDays: ratedKeys.length, insights: [] };
  }

  const focusByDay = buildFocusByDay(data);
  const insights: CorrelationInsight[] = [];

  // 1. Habit -> Focus & Habit -> Other Habits Day Score (excludes self to avoid tautology!)
  for (const card of data.cards) {
    const highFocus: number[] = [];
    const lowFocus: number[] = [];
    const highOthers: number[] = [];
    const lowOthers: number[] = [];

    for (const k of ratedKeys) {
      const r = data.ratings[k];
      const sc = r.scores?.[card.id]?.score;
      if (typeof sc !== 'number') continue;

      const fMin = focusByDay[k] || 0;
      const otherItems = Object.entries(r.scores)
        .filter(([id]) => id !== card.id)
        .map(([, v]) => v);
      const otherAvg = weightedAvg(otherItems);

      if (sc >= 4) {
        highFocus.push(fMin);
        if (otherAvg !== null) highOthers.push(otherAvg);
      } else if (sc <= 2.5) {
        lowFocus.push(fMin);
        if (otherAvg !== null) lowOthers.push(otherAvg);
      }
    }

    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

    if (highFocus.length >= 3 && lowFocus.length >= 2) {
      const diff = Math.round(mean(highFocus) - mean(lowFocus));
      if (Math.abs(diff) >= 12) {
        insights.push({
          id: `hf-${card.id}`,
          kind: diff > 0 ? 'positive' : 'warning',
          category: `${card.name} → Фокус`,
          metric: `${diff > 0 ? '+' : ''}${diff} мин`,
          title:
            diff > 0
              ? `Когда «${card.name}» ≥ 4, твой фокус выше на ${diff} мин`
              : `В дни с «${card.name}» ≥ 4 фокус ниже на ${Math.abs(diff)} мин`,
          detail: `Средний фокус ${Math.round(mean(highFocus))}м против ${Math.round(mean(lowFocus))}м (выборка ${highFocus.length + lowFocus.length} дн.)`,
          strength: Math.abs(diff) / 15,
        });
      }
    }

    if (highOthers.length >= 3 && lowOthers.length >= 2) {
      const diff = round1(mean(highOthers) - mean(lowOthers));
      if (Math.abs(diff) >= 0.4) {
        insights.push({
          id: `ho-${card.id}`,
          kind: diff > 0 ? 'positive' : 'warning',
          category: `${card.name} → Остальной день`,
          metric: `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`,
          title:
            diff > 0
              ? `«${card.name}» ≥ 4 тянет вверх остальные привычки дня (+${diff.toFixed(1)})`
              : `Просадка остальных привычек при высоком «${card.name}» (${diff.toFixed(1)})`,
          detail: `Остальные привычки: ${mean(highOthers).toFixed(1)} против ${mean(lowOthers).toFixed(1)} (без самокорреляции)`,
          strength: Math.abs(diff) * 2.5,
        });
      }
    }
  }

  // 2. Weakest & strongest weekday across overall day score
  const dowBuckets = Array.from({ length: 7 }, () => [] as number[]);
  for (const k of ratedKeys) {
    const avg = data.ratings[k]?.avg;
    if (typeof avg === 'number') {
      const dow = (fromDateKey(k).getDay() + 6) % 7;
      dowBuckets[dow].push(avg);
    }
  }
  const dowMeans = dowBuckets
    .map((arr, idx) => ({
      idx,
      label: WEEKDAYS[idx],
      avg: arr.length >= 2 ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : null,
      count: arr.length,
    }))
    .filter((d): d is { idx: number; label: string; avg: number; count: number } => d.avg !== null);

  if (dowMeans.length >= 3) {
    const sorted = [...dowMeans].sort((a, b) => a.avg - b.avg);
    const worst = sorted[0];
    const best = sorted[sorted.length - 1];
    if (best.avg - worst.avg >= 0.4) {
      insights.push({
        id: 'dow-gap',
        kind: 'warning',
        category: 'Паттерн недели',
        metric: `${worst.label}: ${worst.avg.toFixed(1)}`,
        title: `${worst.label} — самый слабый день недели (${worst.avg.toFixed(1)} против ${best.label}: ${best.avg.toFixed(1)})`,
        detail: `Разрыв ${(best.avg - worst.avg).toFixed(1)} балла по данным за ${ratedKeys.length} дн.`,
        strength: (best.avg - worst.avg) * 2.2,
      });
    }
  }

  // 3. Focus goal hit -> Day rating
  const goalHitScores: number[] = [];
  const goalMissScores: number[] = [];
  const dailyGoal = data.focus.goals[data.focus.goals.length - 1]?.min || 25;
  for (const k of ratedKeys) {
    const avg = data.ratings[k]?.avg;
    if (typeof avg !== 'number') continue;
    if ((focusByDay[k] || 0) >= dailyGoal) goalHitScores.push(avg);
    else goalMissScores.push(avg);
  }
  if (goalHitScores.length >= 3 && goalMissScores.length >= 3) {
    const mHit = goalHitScores.reduce((a, b) => a + b, 0) / goalHitScores.length;
    const mMiss = goalMissScores.reduce((a, b) => a + b, 0) / goalMissScores.length;
    const diff = round1(mHit - mMiss);
    if (Math.abs(diff) >= 0.3) {
      insights.push({
        id: 'focus-day-score',
        kind: diff > 0 ? 'positive' : 'neutral',
        category: 'Фокус → Оценка дня',
        metric: `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`,
        title: `В дни с выполненной целью фокуса балл дня ${diff > 0 ? 'выше' : 'ниже'} на ${Math.abs(diff).toFixed(1)}`,
        detail: `${mHit.toFixed(1)} против ${mMiss.toFixed(1)} в дни без фокуса`,
        strength: Math.abs(diff) * 2.1,
      });
    }
  }

  insights.sort((a, b) => b.strength - a.strength);
  return { ratedDays: ratedKeys.length, insights: insights.slice(0, 6) };
}

export function computePlanVsFact(data: AppData): PlanVsFactStats {
  const today = todayKey();
  const cut7 = toDateKey(addDays(fromDateKey(today), -6));
  const cut30 = toDateKey(addDays(fromDateKey(today), -29));

  const completed7 = data.missions.filter(
    (m) => m.done && m.completedAt && toDateKey(new Date(m.completedAt)) >= cut7
  ).length;
  const completed30 = data.missions.filter(
    (m) => m.done && m.completedAt && toDateKey(new Date(m.completedAt)) >= cut30
  ).length;

  const active = data.missions.filter((m) => !m.done);
  const inboxCount = active.filter((m) => m.sectionId === INBOX_SECTION_ID).length;
  const staleTasks = active.filter((m) => taskStaleDays(m) >= 14 || (m.deferCount || 0) >= 3);
  const overdueTasks = active.filter((m) => m.deadline && m.deadline.slice(0, 10) < today);
  const totalDefers = active.reduce((acc, m) => acc + (m.deferCount || 0), 0);

  const allSteps = active.flatMap((m) => m.steps);
  const stepCompletionRate = allSteps.length
    ? Math.round((allSteps.filter((s) => s.done).length / allSteps.length) * 100)
    : null;

  return {
    completed7,
    completed30,
    avgCompletedPerDay: round1(completed30 / 30),
    activeCount: active.length,
    inboxCount,
    staleTasks,
    overdueTasks,
    totalDefers,
    stepCompletionRate,
  };
}

export function computeWeeklyReviewSummary(data: AppData): WeeklyReviewSummary {
  const today = fromDateKey(todayKey());
  const start = addDays(today, -6);
  const prevStart = addDays(today, -13);
  const prevEnd = addDays(today, -7);

  const weekStart = toDateKey(start);
  const weekEnd = toDateKey(today);
  const prevStartKey = toDateKey(prevStart);
  const prevEndKey = toDateKey(prevEnd);

  const curRatings: number[] = [];
  const prevRatings: number[] = [];
  for (const [k, r] of Object.entries(data.ratings)) {
    if (typeof r.avg !== 'number') continue;
    if (k >= weekStart && k <= weekEnd) curRatings.push(r.avg);
    else if (k >= prevStartKey && k <= prevEndKey) prevRatings.push(r.avg);
  }

  const avgOf = (a: number[]) => (a.length ? round1(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const avgScore = avgOf(curRatings);
  const prevAvgScore = avgOf(prevRatings);

  let focusMin = 0;
  let prevFocusMin = 0;
  for (const s of data.focus.sessions) {
    const k = toDateKey(new Date(s.start));
    if (k >= weekStart && k <= weekEnd) focusMin += sessionMinutes(s);
    else if (k >= prevStartKey && k <= prevEndKey) prevFocusMin += sessionMinutes(s);
  }
  focusMin = Math.round(focusMin);
  prevFocusMin = Math.round(prevFocusMin);

  const completedTasks = data.missions.filter(
    (m) => m.done && m.completedAt && toDateKey(new Date(m.completedAt)) >= weekStart
  );

  // Best & worst habit over last 7 days
  const habitAvgs: Array<{ name: string; avg: number }> = [];
  for (const c of data.cards) {
    const vals: number[] = [];
    for (let i = 0; i < 7; i++) {
      const k = toDateKey(addDays(today, -i));
      const sc = data.ratings[k]?.scores?.[c.id]?.score;
      if (typeof sc === 'number') vals.push(sc);
    }
    if (vals.length > 0) {
      habitAvgs.push({ name: c.name, avg: round1(vals.reduce((a, b) => a + b, 0) / vals.length) });
    }
  }
  habitAvgs.sort((a, b) => b.avg - a.avg);

  const active = data.missions.filter((m) => !m.done);
  const inboxTasks = active.filter((m) => m.sectionId === INBOX_SECTION_ID);
  const staleOrOverdue = active.filter(
    (m) =>
      m.sectionId !== INBOX_SECTION_ID &&
      (taskStaleDays(m) >= 14 || (m.deferCount || 0) >= 3 || (m.deadline && m.deadline.slice(0, 10) < weekEnd))
  );

  return {
    weekStart,
    weekEnd,
    avgScore,
    prevAvgScore,
    scoreDelta: avgScore !== null && prevAvgScore !== null ? round1(avgScore - prevAvgScore) : null,
    ratedDays: curRatings.length,
    focusMin,
    prevFocusMin,
    focusDeltaMin: focusMin - prevFocusMin,
    completedTasks,
    topProjects: computeProjectFocus(data, 7).slice(0, 5),
    bestHabit: habitAvgs[0] || null,
    worstHabit: habitAvgs.length > 1 ? habitAvgs[habitAvgs.length - 1] : null,
    inboxTasks,
    staleOrOverdue,
  };
}

export function shouldShowSundayReviewBanner(data: AppData): boolean {
  const now = new Date();
  if (now.getDay() !== 0) return false; // Sunday only
  const cut = toDateKey(addDays(now, -5));
  return !data.shards.some((s) => s.kind === 'weekly' && (s.entryDate || s.createdAt.slice(0, 10)) >= cut);
}
