import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, CheckSquare, Flame, Search, Settings, Target } from 'lucide-react';
import { StoreProvider, useStore } from './lib/store';
import type { TabId } from './lib/types';
import { INBOX_SECTION_ID, computeFocusStats, formatClock, pad2 } from './lib/utils';
import { useHorizontalSwipe, useIsMobile } from './lib/mobile';
import { HoloStage } from './components/HoloStage';
import { CommandPalette } from './components/CommandPalette';
import { SettingsModal } from './components/SettingsModal';
import { FocusOverlay } from './components/FocusOverlay';
import { EveningReviewModal } from './components/EveningReviewModal';
import { WeeklyReviewModal } from './components/WeeklyReviewModal';
import { TodayScreen } from './screens/TodayScreen';
import { TasksScreen } from './screens/TasksScreen';
import { FocusScreen } from './screens/FocusScreen';
import { JournalScreen } from './screens/JournalScreen';
import { AnalyticsScreen } from './screens/AnalyticsScreen';
import { sfx } from './lib/audio';
import { syncMinimizeToTray, syncTrayTooltip } from './lib/notifications';

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { id: 'today', label: 'Сегодня', icon: Flame },
  { id: 'tasks', label: 'Задачи', icon: CheckSquare },
  { id: 'focus', label: 'Фокус', icon: Target },
  { id: 'journal', label: 'Дневник', icon: BookOpen },
  { id: 'analytics', label: 'Итоги', icon: BarChart3 },
];

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { err: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { err: null };
  }
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  render() {
    if (this.state.err) {
      return (
        <div className="h-full flex items-center justify-center p-6 bg-[#020203] text-[#F3F3F5]">
          <div className="max-w-md w-full p-6 border border-white/20 bg-[#090A0D]">
            <div className="text-xs uppercase tracking-widest text-[#FF8200]">MYJOURNAL // RECOVERY</div>
            <h1 className="text-xl font-medium mt-2">Экран не открылся</h1>
            <p className="text-xs text-white/60 mt-2">{this.state.err.message}</p>
            <button
              type="button"
              onClick={() => location.reload()}
              className="btn-amber text-xs mt-5 w-full"
            >
              Перезапустить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppShell: React.FC = () => {
  const {
    data,
    tab,
    setTab,
    resolvedTheme,
    sync,
    eveningPromptDate,
    setCmdOpen,
    setSettingsOpen,
    setFocusOverlayOpen,
    cmdOpen,
    settingsOpen,
    focusOverlayOpen,
    eveningModalDate,
    weeklyReviewOpen,
  } = useStore();

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const [slider, setSlider] = useState({ left: 0, width: 0 });
  const [scanKey, setScanKey] = useState(0);
  const [clockText, setClockText] = useState('');
  const isCompactNav = useIsMobile(767);

  // Live HH:MM clock in header + ticking mini focus indicator
  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      setClockText(`${pad2(d.getDate())}.${pad2(d.getMonth() + 1)} · ${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
    };
    updateClock();
    const id = setInterval(updateClock, 15000);
    return () => clearInterval(id);
  }, []);

  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (!data.focus.active) return;
    const id = setInterval(() => setFocusTick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [data.focus.active]);

  // Sync Windows tray close-to-tray preference
  useEffect(() => {
    syncMinimizeToTray(!!data.settings.minimizeToTray);
  }, [data.settings.minimizeToTray]);

  // Register Windows tray menu shortcut ("Перейти в Фокус")
  const activeFocusRef = useRef(data.focus.active);
  activeFocusRef.current = data.focus.active;
  useEffect(() => {
    const win = window as unknown as { __mjOpenFocusTab?: () => void };
    win.__mjOpenFocusTab = () => {
      setTab('focus');
      if (activeFocusRef.current) setFocusOverlayOpen(true);
    };
    return () => {
      delete win.__mjOpenFocusTab;
    };
  }, [setFocusOverlayOpen, setTab]);

  // Keep Windows tray tooltip live during focus session
  const lastTrayTooltipRef = useRef('');
  useEffect(() => {
    void focusTick;
    const af = data.focus.active;
    let nextLabel = 'MyJournal 2.0';
    if (af && !af.stoppedAt) {
      const rem =
        af.mode === 'timer'
          ? Math.max(0, af.endAt - (af.pausedAt || Date.now()))
          : Math.max(0, (af.pausedAt || Date.now()) - af.startAt);
      const tag = af.pausedAt ? 'Пауза' : af.phase === 'break' ? 'Перерыв' : 'Фокус';
      nextLabel = `MyJournal · ${tag} ${formatClock(rem)}`;
    }
    if (nextLabel !== lastTrayTooltipRef.current) {
      lastTrayTooltipRef.current = nextLabel;
      syncTrayTooltip(nextLabel);
    }
  }, [data.focus.active, focusTick]);

  // Sliding volumetric orange tab indicator
  const measureSlider = () => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const btn = bar.querySelector<HTMLButtonElement>(`button[data-tab="${tab}"]`);
    if (btn) {
      setSlider({ left: btn.offsetLeft, width: btn.offsetWidth });
    }
  };

  useLayoutEffect(() => {
    measureSlider();
    window.addEventListener('resize', measureSlider);
    return () => window.removeEventListener('resize', measureSlider);
  }, [tab]);

  const switchTab = (next: TabId) => {
    if (next === tab) return;
    setTab(next);
    setScanKey((k) => k + 1);
    sfx('tab');
  };

  const stepTab = (dir: -1 | 1) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + dir + TABS.length) % TABS.length].id;
    switchTab(next);
  };

  const tabIndex = TABS.findIndex((t) => t.id === tab);
  const { dragOffset: tabSwipeOffset, handlers: tabSwipeHandlers } = useHorizontalSwipe({
    enabled: isCompactNav && !cmdOpen && !settingsOpen && !focusOverlayOpen && !eveningModalDate && !weeklyReviewOpen,
    onSwipeLeft: tabIndex < TABS.length - 1 ? () => switchTab(TABS[tabIndex + 1].id) : undefined,
    onSwipeRight: tabIndex > 0 ? () => switchTab(TABS[tabIndex - 1].id) : undefined,
    threshold: 58,
  });

  // Global Division 2 keyboard controls (Q/E, 1-5, Ctrl+K / K, F)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(!cmdOpen);
        return;
      }
      if (cmdOpen || settingsOpen || focusOverlayOpen || eveningModalDate || weeklyReviewOpen) return;
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      if (k === 'q' || k === 'й') stepTab(-1);
      else if (k === 'e' || k === 'у') stepTab(1);
      else if (k === 'k' || k === 'л') {
        e.preventDefault();
        setCmdOpen(true);
      } else if (k === 'f' || k === 'а') {
        if (data.focus.active) setFocusOverlayOpen(true);
        else switchTab('focus');
      } else if (k >= '1' && k <= '5') {
        switchTab(TABS[Number(k) - 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const inboxCount = data.missions.filter((m) => !m.done && m.sectionId === INBOX_SECTION_ID).length;
  const focusStats = computeFocusStats(data.focus);
  const activeFocus = data.focus.active;
  const activeFocusRemain = activeFocus
    ? activeFocus.mode === 'timer'
      ? Math.max(0, activeFocus.endAt - (activeFocus.pausedAt || Date.now()))
      : Math.max(0, (activeFocus.pausedAt || Date.now()) - activeFocus.startAt)
    : 0;

  return (
    <div className="shd-root" data-theme={resolvedTheme}>
      <HoloStage theme={resolvedTheme} tiltEnabled={data.settings.tilt3d} glitchKey={scanKey}>
        {/* TOP NAVIGATION BAR (Desktop: Q/E Division tabs · Mobile: Compact HUD header) */}
        <header className="z-mid shrink-0 md:pb-2.5">
          {isCompactNav ? (
            <div
              className="flex items-center justify-between px-3 py-2 relative"
              style={{
                background:
                  resolvedTheme === 'dark'
                    ? 'linear-gradient(180deg, rgba(6,7,10,0.88) 0%, rgba(4,5,8,0.68) 100%)'
                    : 'rgba(244,245,249,0.9)',
                backdropFilter: 'blur(18px)',
                borderBottom: '1px solid var(--hair)',
                paddingTop: 'max(8px, var(--native-inset-top, env(safe-area-inset-top, 0px)))',
              }}
            >
              {scanKey > 0 && <div key={scanKey} className="scan-beam fire" />}
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[15px] font-semibold tracking-wide truncate">
                  {TABS[tabIndex]?.label || 'MyJournal'}
                </span>
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  title={sync.on ? 'E2EE Синхронизация' : 'Локально'}
                  style={{
                    background:
                      sync.on && sync.status !== 'error' && sync.status !== 'auth'
                        ? 'var(--bar-green)'
                        : sync.on
                          ? 'var(--bar-red)'
                          : 'var(--fg-3)',
                  }}
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeFocus && (
                  <button
                    type="button"
                    onClick={() => setFocusOverlayOpen(true)}
                    className="px-2.5 py-1 tnum text-[11.5px] font-bold cursor-pointer animate-pulse"
                    style={{ background: 'var(--orange-grad)', color: 'var(--orange-fg)' }}
                  >
                    ● {formatClock(activeFocusRemain)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setCmdOpen(true);
                  }}
                  aria-label="Поиск и быстрые команды"
                  className="p-2 cursor-pointer"
                  style={{ color: 'var(--fg-2)' }}
                >
                  <Search size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setSettingsOpen(true);
                  }}
                  aria-label="Настройки"
                  className="p-2 cursor-pointer"
                  style={{ color: 'var(--fg-2)' }}
                >
                  <Settings size={18} />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-end justify-between relative" style={{ borderBottom: '1px solid var(--hair)' }}>
              {scanKey > 0 && <div key={scanKey} className="scan-beam fire" />}

              {/* Brand & Clock (Desktop) */}
              <div className="hidden md:flex pb-2 items-baseline gap-3">
                <span className="text-[14px] font-semibold tracking-[0.2em]">MYJOURNAL</span>
                <span className="tnum text-[11px]" style={{ color: 'var(--fg-3)' }}>
                  {clockText}
                </span>
              </div>

              {/* Q ... Sliding Orange Tabs ... E */}
              <div className="flex items-stretch flex-1 md:flex-initial justify-center">
                <button
                  type="button"
                  onClick={() => stepTab(-1)}
                  className="hidden md:block px-3 text-sm font-semibold cursor-pointer self-center"
                  style={{ color: 'var(--orange)' }}
                  title="Предыдущая вкладка (Q)"
                >
                  Q
                </button>

                <div ref={tabBarRef} className="tab-bar flex-1 md:flex-initial">
                  <div
                    className="tab-slider"
                    style={{
                      width: slider.width,
                      transform: `translateX(${slider.left}px)`,
                    }}
                  />
                  {TABS.map(({ id, label, icon: Icon }) => {
                    const active = tab === id;
                    const showPip = (id === 'today' && !!eveningPromptDate) || (id === 'tasks' && inboxCount > 0);
                    return (
                      <button
                        key={id}
                        type="button"
                        data-tab={id}
                        onClick={() => switchTab(id)}
                        className={`shd-tab ${active ? 'active' : ''}`}
                      >
                        <Icon size={15} strokeWidth={1.8} />
                        <span className="text-[11px] sm:text-[12.5px]">{label}</span>
                        {showPip && <span className="pip" />}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => stepTab(1)}
                  className="hidden md:block px-3 text-sm font-semibold cursor-pointer self-center"
                  style={{ color: 'var(--orange)' }}
                  title="Следующая вкладка (E)"
                >
                  E
                </button>
              </div>

              {/* Compact Settings Trigger */}
              <div className="pb-1.5 pl-2 flex items-center gap-1.5">
                {activeFocus && (
                  <button
                    type="button"
                    onClick={() => setFocusOverlayOpen(true)}
                    className="px-2.5 py-1 tnum text-[11px] font-bold cursor-pointer animate-pulse"
                    style={{ background: 'var(--orange-grad)', color: 'var(--orange-fg)' }}
                    title="Вернуться в идущую фокус-сессию"
                  >
                    ● {formatClock(activeFocusRemain)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setSettingsOpen(true);
                  }}
                  aria-label="Настройки и синхронизация"
                  title="Настройки, тема, E2EE синхронизация и бэкапы"
                  className="p-2 cursor-pointer hover:bg-[var(--row-hover)] transition"
                  style={{ color: 'var(--fg-2)' }}
                >
                  <Settings size={17} />
                </button>
              </div>
            </div>
          )}
        </header>

        {/* ACTIVE SCREEN (ISAC chromatic materialization on tab change + mobile swipe) */}
        <main
          className="z-base flex-1 min-h-0 overflow-y-auto shd-scroll px-2.5 py-2.5 md:px-0 md:py-1.5"
          style={{
            overflowX: isCompactNav ? 'hidden' : 'visible',
            transform: tabSwipeOffset ? `translateX(${tabSwipeOffset}px)` : undefined,
            transition: tabSwipeOffset ? 'none' : 'transform 220ms cubic-bezier(.16, 1, .3, 1)',
          }}
          {...tabSwipeHandlers}
        >
          <div key={tab} className="lg:h-full isac-view-enter" style={{ transformStyle: 'preserve-3d' }}>
            {tab === 'today' && <TodayScreen />}
            {tab === 'tasks' && <TasksScreen />}
            {tab === 'focus' && <FocusScreen />}
            {tab === 'journal' && <JournalScreen />}
            {tab === 'analytics' && <AnalyticsScreen />}
          </div>
        </main>

        {/* BOTTOM NAVIGATION: Mobile Thumb Dock vs Desktop Telemetry Footer */}
        {isCompactNav ? (
          <nav className="mobile-dock shrink-0" aria-label="Навигация">
            <div
              className="mobile-dock-slider"
              style={{
                width: `${100 / TABS.length}%`,
                transform: `translateX(${tabIndex * 100}%)`,
              }}
            />
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              const showPip = (id === 'today' && !!eveningPromptDate) || (id === 'tasks' && inboxCount > 0);
              return (
                <button
                  key={id}
                  type="button"
                  data-tab={id}
                  onClick={() => switchTab(id)}
                  className={`mobile-dock-btn ${active ? 'active' : ''}`}
                >
                  <Icon size={19} strokeWidth={active ? 2.2 : 1.75} />
                  <span className="text-[10.5px] leading-none mt-0.5 truncate max-w-full px-0.5">{label}</span>
                  {showPip && <span className="dock-pip" />}
                </button>
              );
            })}
          </nav>
        ) : (
          <footer className="z-mid shrink-0 pt-2">
            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[11.5px]"
              style={{ borderTop: '1px solid var(--hair)' }}
            >
              <div className="flex items-center gap-2.5 tnum" style={{ color: 'var(--fg-2)' }}>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-[var(--fg)]"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      background:
                        sync.on && sync.status !== 'error' && sync.status !== 'auth'
                          ? 'var(--bar-green)'
                          : sync.on
                            ? 'var(--bar-red)'
                            : 'var(--fg-3)',
                    }}
                  />
                  <span>
                    {sync.on
                      ? sync.status === 'busy'
                        ? 'Синхронизация…'
                        : sync.realtime
                          ? 'E2EE Realtime'
                          : 'E2EE Sync'
                      : 'Локально'}
                  </span>
                </button>
                <span style={{ color: 'var(--fg-3)' }}>·</span>
                <span>
                  Фокус: {Math.round(focusStats.todayMin)} / {focusStats.goal}м ({focusStats.streak}д)
                </span>
              </div>

              <div className="hidden sm:flex items-center gap-5">
                <button type="button" onClick={() => setCmdOpen(true)} className="cursor-pointer hover:opacity-80">
                  <span className="font-semibold mr-1.5" style={{ color: 'var(--orange)' }}>
                    K
                  </span>
                  Поиск / Добавить
                </button>
                <button
                  type="button"
                  onClick={() => (activeFocus ? setFocusOverlayOpen(true) : switchTab('focus'))}
                  className="cursor-pointer hover:opacity-80"
                >
                  <span className="font-semibold mr-1.5" style={{ color: 'var(--orange)' }}>
                    F
                  </span>
                  Фокус
                </button>
                <button type="button" onClick={() => stepTab(1)} className="cursor-pointer hover:opacity-80">
                  <span className="font-semibold mr-1.5" style={{ color: 'var(--orange)' }}>
                    Q / E
                  </span>
                  Вкладки
                </button>
              </div>
            </div>
          </footer>
        )}
      </HoloStage>

      <CommandPalette />
      <SettingsModal />
      <FocusOverlay />
      <EveningReviewModal />
      <WeeklyReviewModal />
    </div>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  </ErrorBoundary>
);
