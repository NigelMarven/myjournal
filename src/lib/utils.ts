import type {
  AppData,
  AppSettings,
  CountdownTimer,
  DayScoreItem,
  FocusSession,
  FocusState,
  HabitCard,
  JournalEntry,
  Mission,
  Priority,
  Section,
  TaskStep,
} from './types';

export const STORAGE_KEY = 'cyberjournal2077.v1';
export const SYNC_STORAGE_KEY = `${STORAGE_KEY}.sync`;
export const FOCUS_LEFT_KEY = `${STORAGE_KEY}.focusLeft`;
export const CHECK_MAGIC = 'cj2077-ok';
export const INBOX_SECTION_ID = 'sec_inbox';

export const uid = (prefix = 'id'): string =>
  `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

export const pad2 = (n: number): string => String(Math.floor(Math.abs(n))).padStart(2, '0');

export const toDateKey = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const todayKey = (): string => toDateKey(new Date());

export const fromDateKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const addDays = (d: Date, delta: number): Date => {
  const out = new Date(d);
  out.setDate(out.getDate() + delta);
  return out;
};

export const toLocalDateTime = (d: Date): string =>
  `${toDateKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export const parseDateSafe = (s?: string): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const round1 = (v: number): number => Math.round(v * 10) / 10;

export const plural = (n: number, one: string, few: string, many: string): string => {
  const r = Math.abs(Math.floor(n)) % 100;
  const c = r % 10;
  if (r > 10 && r < 20) return many;
  if (c > 1 && c < 5) return few;
  if (c === 1) return one;
  return many;
};

export const MONTHS_NOM = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
export const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export const formatDateRu = (key: string): string => {
  const d = fromDateKey(key);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`;
};

export const formatShortDate = (key: string): string => {
  const d = fromDateKey(key);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
};

export const formatDateTime = (iso?: string | number | Date): string => {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} · ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const formatDurationMin = (min: number): string => {
  const t = Math.max(0, Math.round(min));
  if (t >= 60) {
    const h = Math.floor(t / 60);
    const m = t % 60;
    return m ? `${h}ч ${m}м` : `${h}ч`;
  }
  return `${t} мин`;
};

export const formatClock = (ms: number): string => {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
};

export const parseHHMM = (s?: string): number => {
  const [h, m] = String(s || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export const inEveningWindow = (now: Date, start: string, end: string): boolean => {
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = parseHHMM(start);
  const e = parseHHMM(end);
  return s <= e ? cur >= s && cur <= e : cur >= s || cur <= e;
};

export const eveningDateKey = (now: Date, start: string, end: string): string => {
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = parseHHMM(start);
  const e = parseHHMM(end);
  return toDateKey(s > e && cur <= e ? addDays(now, -1) : now);
};

// Legacy section & label cleaner (strips Cyberpunk 2077 remnants cleanly)
const LEGACY_NAMES: Record<string, string> = {
  'MAIN JOBS': 'Главные',
  'SIDE JOBS': 'Побочные',
  'GIGS': 'Бытовые',
  'CYBERPSYCHO SIGHTING': 'Другое',
};

export const cleanLabel = (s?: string): string => {
  if (!s) return '';
  if (LEGACY_NAMES[s]) return LEGACY_NAMES[s];
  return s;
};

export const mapLegacyPriority = (m: Partial<Mission>): Priority => {
  if (m.priority === 'p1' || m.priority === 'p2' || m.priority === 'p3' || m.priority === '') {
    return m.priority;
  }
  const st = String(m.status || '').toUpperCase();
  if (m.alert || st.includes('VERY HIGH') || st.includes('HIGH')) return 'p1';
  if (st.includes('MODERATE')) return 'p2';
  if (st.includes('LOW')) return 'p3';
  return '';
};

export const priorityColorVar = (p?: Priority): string => {
  if (p === 'p1') return 'var(--bar-red)';
  if (p === 'p2') return 'var(--bar-orange)';
  if (p === 'p3') return 'var(--bar-blue)';
  return 'var(--bar-gray)';
};

export const priorityLabel = (p?: Priority): string => {
  if (p === 'p1') return 'P1';
  if (p === 'p2') return 'P2';
  if (p === 'p3') return 'P3';
  return '—';
};

export const scoreColorVar = (avg: number | null, thr = { g: 4.5, l: 3.5, y: 2.5 }): string => {
  if (avg === null) return 'var(--fg-3)';
  if (avg >= thr.g) return 'var(--bar-green)';
  if (avg >= thr.l) return 'var(--bar-lime)';
  if (avg >= thr.y) return 'var(--bar-yellow)';
  return 'var(--bar-red)';
};

export const scoreStatusText = (avg: number | null, thr = { g: 4.5, l: 3.5, y: 2.5 }): string => {
  if (avg === null) return 'Нет данных';
  if (avg >= thr.g) return 'Оптимально';
  if (avg >= thr.l) return 'Стабильно';
  if (avg >= thr.y) return 'Нестабильно';
  return 'Критично';
};

export const cardWeight = (c?: { weight?: number }): number => {
  const w = c?.weight;
  return w === 0.5 || w === 1 || w === 2 ? w : 1;
};

export const cardsForDate = (cards: HabitCard[], dateKey: string): HabitCard[] => {
  const dow = (fromDateKey(dateKey).getDay() + 6) % 7; // 0=Mon .. 6=Sun
  return cards.filter((c) => (c.type === 'once' ? c.date === dateKey : (c.days || []).includes(dow)));
};

export const weightedAvg = (items: Array<{ score: number | null; w?: number }>): number | null => {
  const valid = items.filter((i): i is { score: number; w?: number } => typeof i.score === 'number');
  const den = valid.reduce((acc, i) => acc + (typeof i.w === 'number' ? i.w : 1), 0);
  if (!den) return null;
  const num = valid.reduce((acc, i) => acc + i.score * (typeof i.w === 'number' ? i.w : 1), 0);
  return round1(num / den);
};

export const countToScore = (val: number, target: number): number => {
  const ratio = clamp(val / Math.max(1, target), 0, 1);
  return round1(1 + 4 * ratio);
};

export const sessionMinutes = (s: FocusSession): number =>
  Math.max(0, ((s.ms || 0) - (s.away || 0)) / 60000);

export interface FocusStats {
  streak: number;
  best: number;
  freezes: number;
  frozen: Set<string>;
  minsByDay: Record<string, number>;
  goalOf: (dayKey: string) => number;
  todayDone: boolean;
  todayMin: number;
  goal: number;
}

export const computeFocusStats = (focus: FocusState, refDay = todayKey()): FocusStats => {
  const goals = [...(focus.goals || [])].sort((a, b) => String(a.from).localeCompare(String(b.from)));
  const goalOf = (day: string): number => {
    let min = 25;
    for (const g of goals) {
      if (g.from > day) break;
      min = g.min;
    }
    return min;
  };
  const minsByDay: Record<string, number> = {};
  for (const s of focus.sessions || []) {
    const k = toDateKey(new Date(s.start));
    minsByDay[k] = (minsByDay[k] || 0) + sessionMinutes(s);
  }
  const doneDay = (k: string) => Math.round(minsByDay[k] || 0) >= goalOf(k);
  const firstDay = Object.keys(minsByDay).sort()[0];
  let streak = 0;
  let best = 0;
  let freezes = 0;
  const frozen = new Set<string>();
  const bump = () => {
    streak += 1;
    if (streak % 7 === 0) freezes = Math.min(2, freezes + 1);
    best = Math.max(best, streak);
  };
  if (firstDay) {
    for (let d = fromDateKey(firstDay); toDateKey(d) < refDay; d = addDays(d, 1)) {
      const k = toDateKey(d);
      if (doneDay(k)) bump();
      else if (streak > 0 && freezes > 0) {
        freezes -= 1;
        frozen.add(k);
      } else {
        streak = 0;
      }
    }
  }
  const todayDone = doneDay(refDay);
  if (todayDone) bump();
  return {
    streak,
    best,
    freezes,
    frozen,
    minsByDay,
    goalOf,
    todayDone,
    todayMin: minsByDay[refDay] || 0,
    goal: goalOf(refDay),
  };
};

export const taskStaleDays = (m: Mission): number => {
  if (m.done) return 0;
  const ref = Date.parse(m.updatedAt || m.createdAt);
  if (Number.isNaN(ref)) return 0;
  return Math.max(0, Math.floor((Date.now() - ref) / 86400000));
};

export const countdownInfo = (t: CountdownTimer, nowMs = Date.now()) => {
  const targetDate = parseDateSafe(t.target) || new Date(nowMs);
  if (t.mode === 'since') {
    const diff = Math.max(0, nowMs - targetDate.getTime());
    const days = Math.floor(diff / 86400000);
    const best = Math.max(days, t.bestDays || 0);
    return { days, best, done: false, pct: clamp((days % 30) / 30, 0, 1) };
  }
  let targetMs = targetDate.getTime();
  if (t.annual && targetMs < nowMs) {
    const next = new Date(targetDate);
    while (next.getTime() < nowMs) next.setFullYear(next.getFullYear() + 1);
    targetMs = next.getTime();
  }
  const startDate = parseDateSafe(t.start) || new Date(targetMs - 86400000 * 30);
  const diff = targetMs - nowMs;
  const done = diff <= 0;
  const days = Math.max(0, Math.ceil(diff / 86400000));
  const span = Math.max(1, targetMs - startDate.getTime());
  const pct = clamp((nowMs - startDate.getTime()) / span, 0, 1);
  return { days, best: 0, done, pct };
};

export const defaultSettings = (): AppSettings => ({
  theme: 'dark',
  tilt3d: true,
  winStart: '21:00',
  winEnd: '23:59',
  retro: true,
  weekStart: 1,
  thr: { g: 4.5, l: 3.5, y: 2.5 },
  monoAccent: 'orange',
  sound: true,
  haptics: true,
  notifications: true,
  minimizeToTray: true,
  avatar: 'preset:m',
  backupDays: 14,
  timerOrder: 'near',
  look: 'plain',
});

export const defaultFocus = (): FocusState => ({
  sessions: [],
  inbox: [],
  goals: [{ from: '2000-01-01', min: 45 }],
  lastMin: 25,
  breakMin: 5,
  strictScreen: false,
  bg: '',
  bgDim: 'mid',
  active: null,
  lastMode: 'timer',
});

export const createEmptyData = (): AppData => ({
  v: 2,
  sections: [
    { id: INBOX_SECTION_ID, name: 'Входящие', collapsed: false },
    { id: 'sec_main', name: 'Главные', collapsed: false },
    { id: 'sec_side', name: 'Проекты', collapsed: false },
  ],
  missions: [],
  shards: [],
  tags: [
    { id: 'tg_diary', name: 'дневник', color: '#FF8200' },
    { id: 'tg_thoughts', name: 'мысли', color: '#3688FF' },
    { id: 'tg_summary', name: 'итоги', color: '#58D638' },
    { id: 'tg_weekly', name: 'неделя', color: '#FFD600' },
  ],
  cards: [
    {
      id: 'card_sleep',
      name: 'Режим сна',
      kind: 'scale5',
      type: 'habit',
      days: [0, 1, 2, 3, 4, 5, 6],
      date: todayKey(),
      weight: 2,
      criteria: {
        5: 'Спал ≥8 часов и встал вовремя',
        4: 'Спал ≥8 часов, но встал позже',
        3: 'Спал 6–8 часов, встал вовремя',
        2: 'Спал 6–8 часов, встал позже',
        1: 'Спал меньше 6 часов',
      },
    },
    {
      id: 'card_food',
      name: 'Питание',
      kind: 'scale5',
      type: 'habit',
      days: [0, 1, 2, 3, 4, 5, 6],
      date: todayKey(),
      weight: 1,
      criteria: {
        5: 'Чистое питание без сахара и переедания',
        4: 'Здоровое питание, небольшие отклонения',
        3: 'Сладкое или фастфуд без переедания',
        2: 'Переедание',
        1: 'Срыв: фастфуд, сладкое, переедание',
      },
    },
    {
      id: 'card_train',
      name: 'Тренировка',
      kind: 'scale5',
      type: 'habit',
      days: [0, 2, 4],
      date: todayKey(),
      weight: 2,
      criteria: {
        5: 'Полная тренировка 60+ минут',
        4: 'Тренировка 40–60 минут',
        3: 'Лёгкая активность 20–40 минут',
        2: 'Только разминка или прогулка',
        1: 'Пропущено',
      },
    },
  ],
  ratings: {},
  timers: [],
  settings: defaultSettings(),
  persona: { name: '', traits: [] },
  focus: defaultFocus(),
  meta: {
    retroIgnored: [],
    since: new Date().toISOString(),
    lastBackupAt: '',
    backupAskedOn: '',
  },
});

/**
 * Lossless v1.1.3 -> v2.0 migration & sanitizer.
 * Keeps every existing user mission, shard, card, rating, timer, focus session and image intact.
 */
export const sanitizeAndMigrate = (raw: unknown): AppData => {
  const base = createEmptyData();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const src = raw as Partial<AppData>;

  const rawSections = Array.isArray(src.sections) ? src.sections : base.sections;
  const sections: Section[] = rawSections
    .filter((s): s is Section => !!s && typeof s.id === 'string')
    .map((s) => ({
      id: s.id,
      name: cleanLabel(s.name) || 'Раздел',
      collapsed: !!s.collapsed,
    }));

  if (!sections.some((s) => s.id === INBOX_SECTION_ID)) {
    sections.unshift({ id: INBOX_SECTION_ID, name: 'Входящие', collapsed: false });
  }

  const missions: Mission[] = (Array.isArray(src.missions) ? src.missions : [])
    .filter((m): m is Mission => !!m && typeof m.id === 'string')
    .map((m) => ({
      ...m,
      sectionId: sections.some((s) => s.id === m.sectionId) ? m.sectionId : sections[0].id,
      title: String(m.title || '').trim(),
      priority: mapLegacyPriority(m),
      steps: Array.isArray(m.steps) ? m.steps : [],
      description: String(m.description || ''),
      deadline: String(m.deadline || ''),
      countdown: !!m.countdown,
      done: !!m.done,
      createdAt: m.createdAt || new Date().toISOString(),
      updatedAt: m.updatedAt || m.createdAt || new Date().toISOString(),
      repeat: m.repeat || '',
      deferCount: typeof m.deferCount === 'number' ? m.deferCount : 0,
    }));

  const shards: JournalEntry[] = (Array.isArray(src.shards) ? src.shards : [])
    .filter((s): s is JournalEntry => !!s && typeof s.id === 'string')
    .map((s) => ({
      ...s,
      title: String(s.title || ''),
      body: String(s.body || ''),
      tags: Array.isArray(s.tags) ? s.tags : [],
      images: Array.isArray(s.images) ? s.images : s.image ? [s.image] : [],
      entryDate: s.entryDate || s.dayKey || toDateKey(parseDateSafe(s.createdAt) || new Date()),
      kind: s.kind || (s.dayKey ? 'summary' : 'note'),
      createdAt: s.createdAt || new Date().toISOString(),
      updatedAt: s.updatedAt || s.createdAt || new Date().toISOString(),
    }));

  const tags = Array.isArray(src.tags) && src.tags.length ? src.tags : base.tags;

  const cards: HabitCard[] = (Array.isArray(src.cards) ? src.cards : base.cards)
    .filter((c): c is HabitCard => !!c && typeof c.id === 'string')
    .map((c) => ({
      ...c,
      kind: c.kind === 'bool' || c.kind === 'count' ? c.kind : 'scale5',
      target: typeof c.target === 'number' && c.target > 0 ? c.target : 20,
      unit: c.unit || 'раз',
      type: c.type === 'once' ? 'once' : 'habit',
      days: Array.isArray(c.days) ? c.days : [0, 1, 2, 3, 4, 5, 6],
      date: c.date || todayKey(),
      weight: cardWeight(c),
      criteria: { 5: '', 4: '', 3: '', 2: '', 1: '', ...(c.criteria || {}) },
    }));

  const ratings =
    src.ratings && typeof src.ratings === 'object' && !Array.isArray(src.ratings)
      ? src.ratings
      : {};

  const timers: CountdownTimer[] = (Array.isArray(src.timers) ? src.timers : [])
    .filter((t): t is CountdownTimer => !!t && typeof t.id === 'string')
    .map((t) => ({
      ...t,
      mode: t.mode === 'since' ? 'since' : 'to',
      relapses: Array.isArray(t.relapses) ? t.relapses : [],
      bestDays: typeof t.bestDays === 'number' ? t.bestDays : 0,
      annual: !!t.annual,
    }));

  const rawFocus = (src.focus && typeof src.focus === 'object' ? src.focus : {}) as Partial<FocusState>;
  const rawActive = rawFocus.active as Record<string, unknown> | null | undefined;
  const active =
    rawActive && typeof rawActive === 'object' && typeof rawActive.startAt === 'number'
      ? {
          id: String(rawActive.id || uid('fs')),
          missionId: String(rawActive.missionId || ''),
          title: String(rawActive.title || ''),
          goal: String(rawActive.goal || ''),
          mode: (rawActive.mode === 'stopwatch' || rawActive.mode === 'active' ? 'stopwatch' : 'timer') as
            | 'timer'
            | 'stopwatch',
          planMin: Number(rawActive.planMin) || 25,
          breakMin: Number(rawActive.breakMin) || 0,
          phase: (rawActive.phase === 'break' ? 'break' : 'work') as 'work' | 'break',
          strictScreen: !!rawActive.strictScreen,
          startAt: Number(rawActive.startAt),
          endAt: Number(rawActive.endAt) || Number(rawActive.startAt) + 25 * 60000,
          leaves: Number(rawActive.leaves) || 0,
          away: Number(rawActive.away) || 0,
          stoppedAt: Number(rawActive.stoppedAt) || 0,
          pausedAt: Number(rawActive.pausedAt) || 0,
          pausedMs: Number(rawActive.pausedMs) || 0,
        }
      : null;

  const focus: FocusState = {
    ...defaultFocus(),
    ...rawFocus,
    sessions: Array.isArray(rawFocus.sessions) ? rawFocus.sessions : [],
    inbox: Array.isArray(rawFocus.inbox) ? rawFocus.inbox : [],
    goals:
      Array.isArray(rawFocus.goals) && rawFocus.goals.length
        ? rawFocus.goals
        : defaultFocus().goals,
    lastMode: rawFocus.lastMode === 'stopwatch' ? 'stopwatch' : 'timer',
    breakMin: typeof rawFocus.breakMin === 'number' ? rawFocus.breakMin : 5,
    strictScreen: !!rawFocus.strictScreen,
    active,
  };

  const settings: AppSettings = {
    ...defaultSettings(),
    ...(src.settings || {}),
    thr: { ...defaultSettings().thr, ...(src.settings?.thr || {}) },
    theme:
      src.settings?.theme === 'light' || src.settings?.theme === 'auto'
        ? src.settings.theme
        : 'dark',
    tilt3d: typeof src.settings?.tilt3d === 'boolean' ? src.settings.tilt3d : true,
    notifications: typeof src.settings?.notifications === 'boolean' ? src.settings.notifications : true,
    minimizeToTray: typeof src.settings?.minimizeToTray === 'boolean' ? src.settings.minimizeToTray : true,
  };

  const meta = {
    ...base.meta,
    ...(src.meta || {}),
    retroIgnored: Array.isArray(src.meta?.retroIgnored) ? src.meta.retroIgnored : [],
  };

  return {
    v: 2,
    sections,
    missions,
    shards,
    tags,
    cards,
    ratings,
    timers,
    settings,
    persona:
      src.persona && typeof src.persona === 'object'
        ? { name: String(src.persona.name || ''), traits: Array.isArray(src.persona.traits) ? src.persona.traits : [] }
        : { name: '', traits: [] },
    focus,
    meta,
  };
};

export const makeStep = (text = '', optional = false, done = false): TaskStep => ({
  id: uid('st'),
  text,
  optional,
  done,
});

export const makeMission = (sectionId: string, title = '', extra: Partial<Mission> = {}): Mission => {
  const now = new Date().toISOString();
  return {
    id: uid('m'),
    sectionId,
    title,
    priority: '',
    steps: [],
    description: '',
    deadline: '',
    countdown: false,
    done: false,
    createdAt: now,
    updatedAt: now,
    repeat: '',
    deferCount: 0,
    ...extra,
  };
};

export const makeJournalEntry = (extra: Partial<JournalEntry> = {}): JournalEntry => {
  const now = new Date().toISOString();
  return {
    id: uid('sh'),
    title: '',
    body: '',
    tags: [],
    images: [],
    entryDate: todayKey(),
    kind: 'note',
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
};

export const makeHabitCard = (): HabitCard => ({
  id: uid('c'),
  name: '',
  kind: 'scale5',
  target: 20,
  unit: 'стр.',
  type: 'habit',
  days: [0, 1, 2, 3, 4, 5, 6],
  date: todayKey(),
  weight: 1,
  criteria: { 5: '', 4: '', 3: '', 2: '', 1: '' },
  maxim: '',
});

export const makeTimer = (extra: Partial<CountdownTimer> = {}): CountdownTimer => {
  const now = new Date();
  now.setSeconds(0, 0);
  const tgt = addDays(now, 14);
  tgt.setHours(12, 0, 0, 0);
  return {
    id: uid('t'),
    title: '',
    sub: '',
    mode: 'to',
    start: toLocalDateTime(now),
    target: toLocalDateTime(tgt),
    annual: false,
    bestDays: 0,
    relapses: [],
    ...extra,
  };
};
