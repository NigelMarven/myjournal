export type Priority = 'p1' | 'p2' | 'p3' | '';
export type RepeatRule = '' | 'daily' | 'weekly' | 'monthly';
export type HabitKind = 'scale5' | 'bool' | 'count';
export type ThemeMode = 'dark' | 'light' | 'auto';
export type TabId = 'today' | 'tasks' | 'focus' | 'journal' | 'analytics';

export interface Section {
  id: string;
  name: string;
  collapsed: boolean;
}

export interface TaskStep {
  id: string;
  text: string;
  optional: boolean;
  done: boolean;
}

export interface Mission {
  id: string;
  sectionId: string;
  title: string;
  priority?: Priority;
  mitDate?: string;       // YYYY-MM-DD when pinned to Today MIT
  scheduledDate?: string; // YYYY-MM-DD when planned to work on
  repeat?: RepeatRule;
  deferCount?: number;
  status?: string;        // legacy preserved for migration/sync
  statusColor?: string;
  alert?: boolean;
  badge?: { shape: string; text: string; color: string };
  steps: TaskStep[];
  image?: string;
  imageCaption?: string;
  description: string;
  deadline: string;
  countdown: boolean;
  done: boolean;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string;
}

export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  tags: string[];
  image?: string;
  images?: string[];
  dayKey?: string;      // YYYY-MM-DD for auto daily summary
  entryDate?: string;   // YYYY-MM-DD editable date
  missionId?: string;
  kind?: 'note' | 'summary' | 'weekly';
  createdAt: string;
  updatedAt: string;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
}

export interface HabitCard {
  id: string;
  name: string;
  kind?: HabitKind;     // defaults to 'scale5'
  target?: number;      // for kind === 'count'
  unit?: string;        // for kind === 'count'
  type: 'habit' | 'once';
  days: number[];       // 0 = Mon .. 6 = Sun
  date: string;         // YYYY-MM-DD for type === 'once'
  weight?: number;      // 0.5 | 1 | 2
  criteria: Record<number, string>;
  maxim?: string;
  icon?: string;        // legacy preserved
  iconColor?: string;
  iconFrame?: string;
  glow?: string;
  trait?: string;
}

export interface DayScoreItem {
  score: number | null; // 1..5 or null (skipped)
  raw?: number | boolean;
  name: string;
  w: number;
  tr?: string;
}

export interface DayRating {
  scores: Record<string, DayScoreItem>;
  note: string;
  avg: number | null;
  at: string;
  miss?: string[];
}

export interface RelapseRecord {
  at: string;
  days: number;
  note?: string;
}

export interface CountdownTimer {
  id: string;
  title: string;
  sub: string;
  mode: 'to' | 'since';
  start: string;
  target: string;
  annual?: boolean;
  bestDays?: number;
  relapses?: RelapseRecord[];
  missionId?: string;
  bg?: string;
  bgUrl?: string;
  font?: string;
  accent?: string;
  layout?: string;
}

export interface FocusSession {
  id: string;
  missionId: string;
  title: string;
  goal: string;
  start: string;
  planMin: number;
  ms: number;
  away: number;
  leaves: number;
  score: number | null;
  completed: boolean;
  goalDone: boolean | null;
  mode?: 'timer' | 'stopwatch' | 'active';
  manual?: boolean;
}

export interface ActiveFocus {
  id: string;
  missionId: string;
  title: string;
  goal: string;
  mode: 'timer' | 'stopwatch';
  planMin: number;
  breakMin: number;
  phase: 'work' | 'break';
  strictScreen: boolean;
  startAt: number;
  endAt: number;
  leaves: number;
  away: number;
  stoppedAt: number;
  pausedAt: number;
  pausedMs: number;
}

export interface FocusState {
  sessions: FocusSession[];
  inbox: unknown[];
  goals: Array<{ from: string; min: number }>;
  lastMin: number;
  breakMin: number;
  strictScreen: boolean;
  bg: string;
  bgDim: string;
  active: ActiveFocus | null;
  lastMode: 'timer' | 'stopwatch';
  checkEvery?: string;
  checkWin?: number;
}

export interface AppSettings {
  theme: ThemeMode;
  tilt3d: boolean;
  winStart: string;
  winEnd: string;
  retro: boolean;
  weekStart: 0 | 1;
  thr: { g: number; l: number; y: number };
  monoAccent: string;
  sound: boolean;
  haptics: boolean;
  notifications: boolean;
  minimizeToTray: boolean;
  avatar: string;
  backupDays: number;
  timerOrder: 'near' | 'manual';
  look: string;
}

export interface AppMeta {
  retroIgnored: string[];
  since: string;
  lastBackupAt: string;
  backupAskedOn: string;
  archiveOpen?: boolean;
}

export interface AppData {
  v: number;
  sections: Section[];
  missions: Mission[];
  shards: JournalEntry[];
  tags: TagItem[];
  cards: HabitCard[];
  ratings: Record<string, DayRating>;
  timers: CountdownTimer[];
  settings: AppSettings;
  persona: { name: string; traits: unknown[] };
  focus: FocusState;
  meta: AppMeta;
}

export interface SyncRuntime {
  ok: boolean;
  on: boolean;
  st: Record<string, unknown> | null;
  status: string;
  err: string;
  pending: number;
  realtime: boolean;
  fileErr: string;
}
