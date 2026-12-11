import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { INBOX_SECTION_ID, makeMission, todayKey } from '../lib/utils';
import { sfx } from '../lib/audio';

interface CmdItem {
  id: string;
  label: string;
  meta: string;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    data,
    update,
    cmdOpen,
    setCmdOpen,
    setTab,
    startFocusForMission,
    setSettingsOpen,
    setEveningModalDate,
    setWeeklyReviewOpen,
    toast,
    resolvedTheme,
  } = useStore();
  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (cmdOpen) {
      setQuery('');
      setIdx(0);
    }
  }, [cmdOpen]);

  const items = useMemo<CmdItem[]>(() => {
    const q = query.trim();
    const ql = q.toLowerCase();
    const list: CmdItem[] = [];

    if (q) {
      list.push({
        id: 'quick-inbox',
        label: `+ Добавить «${q}» во Входящие`,
        meta: 'INBOX',
        run: () => {
          update('missions', (prev) => [makeMission(INBOX_SECTION_ID, q), ...prev]);
          sfx('ok');
          toast('Добавлено во Входящие');
          setCmdOpen(false);
        },
      });
      list.push({
        id: 'quick-mit',
        label: `+ Добавить «${q}» в MIT на сегодня`,
        meta: 'СЕГОДНЯ',
        run: () => {
          const t = todayKey();
          update('missions', (prev) => [
            makeMission(INBOX_SECTION_ID, q, { mitDate: t, scheduledDate: t, priority: 'p1' }),
            ...prev,
          ]);
          sfx('ok');
          toast('Добавлено в MIT дня');
          setTab('today');
          setCmdOpen(false);
        },
      });
    }

    const actions: CmdItem[] = [
      {
        id: 'act-focus',
        label: 'Запустить фокус-сессию',
        meta: 'F · ФОКУС',
        run: () => {
          setCmdOpen(false);
          startFocusForMission('');
        },
      },
      {
        id: 'act-weekly',
        label: 'Запустить Weekly Review (разбор недели)',
        meta: 'НЕДЕЛЯ',
        run: () => {
          setCmdOpen(false);
          setWeeklyReviewOpen(true);
        },
      },
      {
        id: 'act-evening',
        label: 'Подвести итог дня',
        meta: 'ИТОГ',
        run: () => {
          setCmdOpen(false);
          setEveningModalDate(todayKey());
        },
      },
      {
        id: 'act-theme',
        label: `Переключить тему (${resolvedTheme === 'dark' ? 'Светлая' : 'Тёмная'})`,
        meta: 'ТЕМА',
        run: () => {
          update('settings', (s) => ({ ...s, theme: resolvedTheme === 'dark' ? 'light' : 'dark' }));
          sfx('ok');
          setCmdOpen(false);
        },
      },
      {
        id: 'act-settings',
        label: 'Открыть настройки и синхронизацию E2EE',
        meta: 'СИСТЕМА',
        run: () => {
          setCmdOpen(false);
          setSettingsOpen(true);
        },
      },
    ];

    const taskHits: CmdItem[] = data.missions
      .filter((m) => !m.done)
      .filter((m) => !ql || m.title.toLowerCase().includes(ql) || m.description.toLowerCase().includes(ql))
      .slice(0, 8)
      .map((m) => ({
        id: `m-${m.id}`,
        label: m.title || 'Без названия',
        meta: 'ЗАДАЧА',
        run: () => {
          setCmdOpen(false);
          setTab('tasks');
        },
      }));

    const journalHits: CmdItem[] = data.shards
      .filter((s) => !ql || s.title.toLowerCase().includes(ql) || s.body.toLowerCase().includes(ql))
      .slice(0, 5)
      .map((s) => ({
        id: `sh-${s.id}`,
        label: s.title || 'Запись без заголовка',
        meta: 'ДНЕВНИК',
        run: () => {
          setCmdOpen(false);
          setTab('journal');
        },
      }));

    const filteredActions = actions.filter(
      (a) => !ql || a.label.toLowerCase().includes(ql) || a.meta.toLowerCase().includes(ql)
    );

    return [...list, ...filteredActions, ...taskHits, ...journalHits];
  }, [data.missions, data.shards, query, resolvedTheme, setCmdOpen, setEveningModalDate, setSettingsOpen, setTab, setWeeklyReviewOpen, startFocusForMission, toast, update]);

  if (!cmdOpen) return null;

  const safeIdx = Math.min(idx, Math.max(0, items.length - 1));

  return (
    <div
      className="modal-bg fixed inset-0 z-[230] flex items-start justify-center pt-[11vh] px-3"
      style={{ background: 'rgba(2,2,4,0.8)', backdropFilter: 'blur(10px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCmdOpen(false);
      }}
    >
      <div
        className="w-full max-w-[560px] holo-in"
        style={{
          background: 'var(--bg-solid)',
          border: '1px solid var(--hair-hi)',
          boxShadow: '0 28px 80px rgba(0,0,0,0.86), 0 0 36px rgba(255,128,0,0.14)',
        }}
      >
        <div className="h-[2px]" style={{ background: 'var(--orange-grad)', boxShadow: '0 0 12px var(--orange)' }} />
        <div className="flex items-center px-4 py-3.5" style={{ borderBottom: '1px solid var(--hair)' }}>
          <span className="tnum text-xs font-semibold mr-3" style={{ color: 'var(--orange)' }}>
            K
          </span>
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setCmdOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((v) => Math.min(items.length - 1, v + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((v) => Math.max(0, v - 1));
              } else if (e.key === 'Enter' && items[safeIdx]) {
                e.preventDefault();
                items[safeIdx].run();
              }
            }}
            placeholder="Поиск по задачам, дневнику или ввод новой задачи…"
            className="flex-1 bg-transparent outline-none text-sm f-read"
            style={{ color: 'var(--fg)' }}
          />
          <span className="tnum text-[11px]" style={{ color: 'var(--fg-3)' }}>
            ESC
          </span>
        </div>
        <div className="max-h-[340px] overflow-y-auto shd-scroll">
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              onClick={item.run}
              onMouseEnter={() => setIdx(i)}
              className={`shd-row ${i === safeIdx ? 'selected' : ''} w-full text-left px-4 py-2.5 justify-between items-center text-[13.5px]`}
            >
              <div className="sheen" />
              <span className="truncate pr-3">{item.label}</span>
              <span className="tnum text-[11px] muted shrink-0" style={{ color: 'var(--fg-2)' }}>
                {item.meta}
              </span>
            </button>
          ))}
          {!items.length && (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--fg-3)' }}>
              Ничего не найдено
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
