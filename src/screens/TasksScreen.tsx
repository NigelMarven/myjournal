import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  ChevronRight,
  FolderPlus,
  ImagePlus,
  Play,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../lib/store';
import {
  INBOX_SECTION_ID,
  addDays,
  fromDateKey,
  makeMission,
  makeStep,
  makeTimer,
  pad2,
  priorityColorVar,
  priorityLabel,
  taskStaleDays,
  toDateKey,
  todayKey,
} from '../lib/utils';
import type { Mission, Priority, RepeatRule } from '../lib/types';
import { IdbImage, MobileDetailSheet } from '../components/Primitives';
import { SwipeableTaskRow, useIsMobile } from '../lib/mobile';
import { storeImageFile } from '../lib/idb';
import { sfx } from '../lib/audio';

type FilterMode = 'active' | 'today' | 'overdue' | 'stale' | 'archive';

function nextRepeatDate(rule: RepeatRule, fromKey: string): string {
  const base = fromDateKey(fromKey || todayKey());
  if (rule === 'daily') return toDateKey(addDays(base, 1));
  if (rule === 'weekly') return toDateKey(addDays(base, 7));
  if (rule === 'monthly') {
    const d = new Date(base);
    d.setMonth(d.getMonth() + 1);
    return toDateKey(d);
  }
  return '';
}

export const TasksScreen: React.FC = () => {
  const { data, update, patchData, ask, undoable, toast, startFocusForMission, registerBackHandler } = useStore();
  const today = todayKey();
  const isMobile = useIsMobile();

  const [filter, setFilter] = useState<FilterMode>('active');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'manual' | 'priority' | 'deadline'>('manual');
  const [search, setSearch] = useState('');
  const [quickText, setQuickText] = useState('');
  const [selId, setSelId] = useState<string>(() => data.missions.find((m) => !m.done)?.id || data.missions[0]?.id || '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [newStepText, setNewStepText] = useState('');
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isMobile || !mobileDetailOpen) return;
    return registerBackHandler(() => {
      setMobileDetailOpen(false);
      return true;
    });
  }, [isMobile, mobileDetailOpen, registerBackHandler]);

  const sectionById = useMemo(
    () => Object.fromEntries(data.sections.map((s) => [s.id, s.name])),
    [data.sections]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data.missions.filter((m) => {
      if (filter === 'archive') {
        if (!m.done) return false;
      } else {
        if (m.done) return false;
      }
      if (filter === 'today' && m.scheduledDate !== today && m.mitDate !== today) return false;
      if (filter === 'overdue' && !(m.deadline && m.deadline.slice(0, 10) < today)) return false;
      if (filter === 'stale' && taskStaleDays(m) < 14 && (m.deferCount || 0) < 3) return false;
      if (sectionFilter !== 'all' && m.sectionId !== sectionFilter) return false;
      if (q) {
        const hay = [m.title, m.description, ...m.steps.map((s) => s.text)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filter === 'archive') {
      return [...list].sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));
    }
    if (sortBy === 'priority') {
      const rank: Record<string, number> = { p1: 1, p2: 2, p3: 3, '': 4 };
      return [...list].sort((a, b) => (rank[a.priority || ''] || 4) - (rank[b.priority || ''] || 4));
    }
    if (sortBy === 'deadline') {
      return [...list].sort((a, b) => {
        if (!a.deadline && !b.deadline) return 0;
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return a.deadline.localeCompare(b.deadline);
      });
    }
    return list;
  }, [data.missions, filter, search, sectionFilter, sortBy, today]);

  const active = useMemo(
    () => data.missions.find((m) => m.id === selId) || filtered[0] || null,
    [data.missions, filtered, selId]
  );

  const patchMission = (id: string, patch: Partial<Mission>) => {
    patchData((prev) => {
      const nextMissions = prev.missions.map((m) =>
        m.id === id ? { ...m, ...patch, updatedAt: new Date().toISOString() } : m
      );
      const updated = nextMissions.find((m) => m.id === id);
      let nextTimers = prev.timers;
      if (updated && ('countdown' in patch || 'deadline' in patch || 'title' in patch)) {
        const linked = prev.timers.find((t) => t.missionId === id);
        if (updated.countdown && updated.deadline) {
          if (linked) {
            nextTimers = prev.timers.map((t) =>
              t.missionId === id ? { ...t, title: updated.title, target: updated.deadline } : t
            );
          } else {
            nextTimers = [
              ...prev.timers,
              makeTimer({
                title: updated.title,
                sub: 'Дедлайн задачи',
                target: updated.deadline,
                missionId: id,
              }),
            ];
          }
        } else if (linked && !updated.countdown) {
          nextTimers = prev.timers.filter((t) => t.missionId !== id);
        }
      }
      return { ...prev, missions: nextMissions, timers: nextTimers };
    });
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const t = quickText.trim();
    if (!t) return;
    const targetSec = sectionFilter !== 'all' ? sectionFilter : INBOX_SECTION_ID;
    const m = makeMission(targetSec, t, {
      scheduledDate: filter === 'today' ? today : undefined,
    });
    update('missions', (prev) => [m, ...prev]);
    setQuickText('');
    setSelId(m.id);
    if (filter === 'archive') setFilter('active');
    sfx('ok');
    toast(`Добавлено в «${sectionById[targetSec] || 'Входящие'}»`);
  };

  const toggleDone = (m: Mission) => {
    const nextDone = !m.done;
    patchData((prev) => {
      let nextMissions = prev.missions.map((x) =>
        x.id === m.id
          ? {
              ...x,
              done: nextDone,
              completedAt: nextDone ? new Date().toISOString() : '',
              updatedAt: new Date().toISOString(),
            }
          : x
      );
      // Spawn next occurrence automatically for repeating tasks!
      if (nextDone && m.repeat) {
        const nextDate = nextRepeatDate(m.repeat, m.scheduledDate || today);
        const clone = makeMission(m.sectionId, m.title, {
          priority: m.priority,
          scheduledDate: nextDate,
          repeat: m.repeat,
          description: m.description,
          steps: m.steps.map((s) => makeStep(s.text, s.optional, false)),
        });
        nextMissions = [clone, ...nextMissions];
      }
      return { ...prev, missions: nextMissions };
    });
    sfx('ok');
    toast(nextDone ? (m.repeat ? 'Выполнена · создан следующий повтор' : 'Задача завершена') : 'Возвращена в работу');
  };

  const deleteMission = async (m: Mission) => {
    const ok = await ask({
      title: 'Удалить задачу?',
      text: `«${m.title}» будет удалена вместе с привязанным отсчётом.`,
      ok: 'Удалить',
      danger: true,
    });
    if (ok !== true) return;
    undoable('Задача удалена', ['missions', 'timers'], () => {
      patchData((prev) => ({
        ...prev,
        missions: prev.missions.filter((x) => x.id !== m.id),
        timers: prev.timers.filter((t) => t.missionId !== m.id),
      }));
    });
    setMobileDetailOpen(false);
  };

  const addProject = async () => {
    const name = await ask({
      title: 'Новый проект / раздел',
      input: true,
      placeholder: 'Например: Работа, Здоровье, Учёба',
      ok: 'Создать',
    });
    if (typeof name === 'string' && name.trim()) {
      const id = `sec_${Date.now().toString(36)}`;
      update('sections', (prev) => [...prev, { id, name: name.trim(), collapsed: false }]);
      setSectionFilter(id);
      sfx('ok');
    }
  };

  const deleteProject = async (secId: string) => {
    if (secId === INBOX_SECTION_ID) return;
    const sec = data.sections.find((s) => s.id === secId);
    if (!sec) return;
    const ok = await ask({
      title: `Удалить раздел «${sec.name}»?`,
      text: 'Все задачи из него перенесутся во «Входящие».',
      ok: 'Удалить',
      danger: true,
    });
    if (ok !== true) return;
    undoable('Раздел удалён', ['sections', 'missions'], () => {
      patchData((prev) => ({
        ...prev,
        missions: prev.missions.map((m) => (m.sectionId === secId ? { ...m, sectionId: INBOX_SECTION_ID } : m)),
        sections: prev.sections.filter((s) => s.id !== secId),
      }));
      setSectionFilter('all');
    });
  };

  const addStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !newStepText.trim()) return;
    patchMission(active.id, { steps: [...active.steps, makeStep(newStepText.trim())] });
    setNewStepText('');
    sfx('nav');
  };

  const uploadImage = async (file: File) => {
    if (!active) return;
    try {
      const ref = await storeImageFile(file);
      patchMission(active.id, { image: ref });
      sfx('ok');
      toast('Фото прикреплено');
    } catch {
      sfx('error');
      toast('Не удалось загрузить фото');
    }
  };

  const staleCount = data.missions.filter((m) => !m.done && (taskStaleDays(m) >= 14 || (m.deferCount || 0) >= 3)).length;
  const mitCountToday = data.missions.filter((m) => m.mitDate === today).length;

  const renderTaskEditor = () => {
    if (!active) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-6" style={{ color: 'var(--fg-3)' }}>
          <Archive size={24} className="mb-2 opacity-50" />
          <div className="text-sm">Выбери задачу слева или создай новую строкой сверху</div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2">
          <input
            value={active.title}
            onChange={(e) => patchMission(active.id, { title: e.target.value })}
            placeholder="Название задачи"
            className="flex-1 bg-transparent outline-none text-[20px] font-normal pb-1"
            style={{ borderBottom: '1px solid var(--hair)', color: 'var(--fg)' }}
          />
          {!active.done && (
            <button
              type="button"
              title={active.mitDate === today ? 'Убрать из MIT дня' : 'Закрепить в MIT дня'}
              onClick={() => {
                const isPin = active.mitDate === today;
                if (!isPin && mitCountToday >= 3) {
                  sfx('error');
                  toast('В MIT максимум 3 задачи');
                  return;
                }
                patchMission(active.id, {
                  mitDate: isPin ? undefined : today,
                  scheduledDate: active.scheduledDate || today,
                });
                sfx('nav');
              }}
              className="p-2 cursor-pointer"
              style={{ color: active.mitDate === today ? 'var(--orange)' : 'var(--fg-3)' }}
            >
              <Star size={18} fill={active.mitDate === today ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>

        {/* Clean Attributes Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="mb-1" style={{ color: 'var(--fg-3)' }}>
              Проект / Раздел
            </div>
            <select
              className="shd-inp text-xs py-2"
              value={active.sectionId}
              onChange={(e) => patchMission(active.id, { sectionId: e.target.value })}
            >
              {data.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1" style={{ color: 'var(--fg-3)' }}>
              Приоритет
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(['p1', 'p2', 'p3', ''] as Priority[]).map((p) => (
                <button
                  key={p || 'none'}
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    patchMission(active.id, { priority: p });
                  }}
                  className="py-2.5 sm:py-2 tnum text-xs font-semibold cursor-pointer"
                  style={{
                    background: active.priority === p ? 'var(--orange-grad)' : 'var(--row-bg)',
                    color: active.priority === p ? 'var(--orange-fg)' : 'var(--fg-2)',
                  }}
                >
                  {priorityLabel(p)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1" style={{ color: 'var(--fg-3)' }}>
              Когда делать (план)
            </div>
            <div className="flex gap-1">
              <input
                type="date"
                className="shd-inp text-xs py-1.5 tnum flex-1 min-w-0"
                value={active.scheduledDate || ''}
                onChange={(e) => {
                  const prev = active.scheduledDate;
                  const next = e.target.value;
                  const deferred = prev && next && next > prev ? (active.deferCount || 0) + 1 : active.deferCount || 0;
                  patchMission(active.id, { scheduledDate: next, deferCount: deferred });
                }}
              />
              {active.scheduledDate && (
                <button
                  type="button"
                  className="px-2.5 border cursor-pointer"
                  style={{ borderColor: 'var(--hair)' }}
                  onClick={() => patchMission(active.id, { scheduledDate: '' })}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1" style={{ color: 'var(--fg-3)' }}>
              Повтор
            </div>
            <select
              className="shd-inp text-xs py-2"
              value={active.repeat || ''}
              onChange={(e) => patchMission(active.id, { repeat: e.target.value as RepeatRule })}
            >
              <option value="">Без повтора</option>
              <option value="daily">Каждый день</option>
              <option value="weekly">Каждую неделю</option>
              <option value="monthly">Каждый месяц</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <div className="mb-1" style={{ color: 'var(--fg-3)' }}>
              Дедлайн (крайний срок)
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              <input
                type="datetime-local"
                className="shd-inp text-xs py-1.5 tnum flex-1 min-w-[180px]"
                value={active.deadline || ''}
                onChange={(e) =>
                  patchMission(active.id, {
                    deadline: e.target.value,
                    countdown: e.target.value ? active.countdown : false,
                  })
                }
              />
              {active.deadline && (
                <button
                  type="button"
                  onClick={() => patchMission(active.id, { countdown: !active.countdown })}
                  className={active.countdown ? 'btn-amber text-[11px] py-1.5 px-2.5' : 'btn-ghost text-[11px] py-1.5 px-2.5'}
                  title="Показывать в компактных отсчётах"
                >
                  Отсчёт
                </button>
              )}
              {active.deadline && (
                <button
                  type="button"
                  className="p-2 border cursor-pointer"
                  style={{ borderColor: 'var(--hair)' }}
                  onClick={() => patchMission(active.id, { deadline: '', countdown: false })}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Steps Checklist */}
        <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
          <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
            Шаги задачи
          </div>
          <div className="space-y-1.5">
            {active.steps.map((st) => (
              <div key={st.id} className="flex items-center gap-2.5 px-3 py-2" style={{ background: 'var(--row-bg)' }}>
                <input
                  type="checkbox"
                  checked={st.done}
                  onChange={() => {
                    sfx('ok');
                    patchMission(active.id, {
                      steps: active.steps.map((x) => (x.id === st.id ? { ...x, done: !x.done } : x)),
                    });
                  }}
                  className="accent-[#FF8200] w-4 h-4"
                />
                <input
                  value={st.text}
                  onChange={(e) =>
                    patchMission(active.id, {
                      steps: active.steps.map((x) => (x.id === st.id ? { ...x, text: e.target.value } : x)),
                    })
                  }
                  className={`flex-1 bg-transparent outline-none text-[14px] lg:text-[13px] f-read ${st.done ? 'line-through opacity-55' : ''}`}
                  style={{ color: 'var(--fg)' }}
                />
                <button
                  type="button"
                  onClick={() =>
                    patchMission(active.id, { steps: active.steps.filter((x) => x.id !== st.id) })
                  }
                  className="p-1.5 cursor-pointer opacity-55 hover:opacity-100"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={addStep} className="flex gap-1.5 mt-2">
            <input
              value={newStepText}
              onChange={(e) => setNewStepText(e.target.value)}
              placeholder="Добавить шаг → Enter"
              className="shd-inp text-xs py-2 flex-1"
            />
            <button type="submit" className="btn-ghost text-xs py-2 px-3.5">
              +
            </button>
          </form>
        </div>

        {/* Description & Photo */}
        <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
          <div className="flex items-center justify-between text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
            <span>Описание (Markdown)</span>
            <button
              type="button"
              onClick={() => imgInputRef.current?.click()}
              className="flex items-center gap-1 py-1 cursor-pointer hover:text-[var(--orange)]"
            >
              <ImagePlus size={14} /> Фото
            </button>
            <input
              ref={imgInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadImage(f);
                e.target.value = '';
              }}
            />
          </div>
          <textarea
            rows={4}
            className="shd-inp text-xs"
            value={active.description}
            onChange={(e) => patchMission(active.id, { description: e.target.value })}
            placeholder="Заметки, ссылки, контекст задачи…"
          />
          {active.image && (
            <div className="relative mt-2.5">
              <IdbImage src={active.image} className="w-full max-h-48 object-cover block" />
              <button
                type="button"
                onClick={() => patchMission(active.id, { image: '' })}
                className="absolute top-2 right-2 px-2.5 py-1 text-xs cursor-pointer"
                style={{ background: 'rgba(0,0,0,0.75)', color: '#fff' }}
              >
                Убрать
              </button>
            </div>
          )}
        </div>

        {/* Desktop Bottom Actions (on mobile rendered in sticky MobileDetailSheet footer) */}
        {!isMobile && (
          <div className="flex flex-wrap gap-2 pt-4" style={{ borderTop: '1px solid var(--hair)' }}>
            {!active.done && (
              <button
                type="button"
                onClick={() => startFocusForMission(active.id)}
                className="btn-amber text-xs flex-1"
              >
                <Play size={13} /> Фокус
              </button>
            )}
            <button type="button" onClick={() => toggleDone(active)} className="btn-ghost text-xs">
              {active.done ? (
                <>
                  <RotateCcw size={13} /> Вернуть
                </>
              ) : (
                <>
                  <Check size={14} /> Завершить
                </>
              )}
            </button>
            <button type="button" onClick={() => deleteMission(active)} className="btn-danger text-xs">
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="grid lg:h-full gap-3.5 grid-cols-1 lg:grid-cols-[1.18fr_0.95fr] pb-3 lg:pb-0"
      style={{ transformStyle: 'preserve-3d' }}
    >
      {/* LEFT: QUICK ADD + FILTERS + LIST */}
      <section className="col-pane p-3.5 sm:p-5 flex flex-col lg:min-h-0 holo-in">
        {/* 1-line Quick Add */}
        <form onSubmit={handleQuickAdd} className="flex items-center mb-3 shrink-0" style={{ border: '1px solid var(--hair-hi)', background: 'var(--inp-bg)' }}>
          <input
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder={`Новая задача в «${sectionFilter === 'all' ? 'Входящие' : sectionById[sectionFilter]}»…`}
            className="flex-1 min-w-0 bg-transparent outline-none px-3 py-2.5 text-[15px] lg:text-[13.5px] f-read"
            style={{ color: 'var(--fg)' }}
          />
          <button type="submit" className="btn-amber py-2.5 px-3.5 lg:px-4 text-xs shrink-0">
            <Plus size={15} /> <span className="hidden sm:inline">Добавить</span>
          </button>
        </form>

        {/* Filter & Sort Strip (Single horizontal scrollable ribbon on mobile!) */}
        <div className="flex items-center gap-1.5 mb-2.5 shrink-0 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              ['active', 'Активные'],
              ['today', 'Сегодня'],
              ['overdue', 'Просроченные'],
              ['stale', staleCount ? `Зависшие (${staleCount})` : 'Зависшие'],
              ['archive', 'Архив'],
            ] as Array<[FilterMode, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                sfx('nav');
                setFilter(id);
              }}
              className="px-3 py-1.5 lg:px-2.5 lg:py-1 text-xs lg:text-[11.5px] cursor-pointer transition shrink-0 whitespace-nowrap"
              style={{
                background: filter === id ? 'var(--orange-grad)' : 'var(--row-bg)',
                color: filter === id ? 'var(--orange-fg)' : 'var(--fg-2)',
                fontWeight: filter === id ? 600 : 400,
              }}
            >
              {label}
            </button>
          ))}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="ml-auto text-xs lg:text-[11.5px] px-2.5 py-1.5 lg:py-1 outline-none cursor-pointer shrink-0"
            style={{ background: 'var(--row-bg)', color: 'var(--fg-2)', border: '1px solid var(--hair)' }}
          >
            <option value="manual">Обычный</option>
            <option value="priority">Приоритет</option>
            <option value="deadline">Дедлайн</option>
          </select>
        </div>

        {/* Projects / Sections Strip (Single scrollable ribbon) + Compact Search */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3 pb-3 shrink-0" style={{ borderBottom: '1px solid var(--hair)' }}>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSectionFilter('all')}
              className="px-2.5 py-1.5 lg:py-1 text-xs lg:text-[11px] border cursor-pointer shrink-0 whitespace-nowrap"
              style={{
                borderColor: sectionFilter === 'all' ? 'var(--orange)' : 'var(--hair)',
                color: sectionFilter === 'all' ? 'var(--orange)' : 'var(--fg-2)',
              }}
            >
              Все проекты
            </button>
            {data.sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSectionFilter(sec.id)}
                className="px-2.5 py-1.5 lg:py-1 text-xs lg:text-[11px] border cursor-pointer shrink-0 whitespace-nowrap"
                style={{
                  borderColor: sectionFilter === sec.id ? 'var(--orange)' : 'var(--hair)',
                  color: sectionFilter === sec.id ? 'var(--orange)' : 'var(--fg-2)',
                }}
              >
                {sec.name}
              </button>
            ))}
            <button
              type="button"
              onClick={addProject}
              title="Новый проект"
              className="px-2.5 py-1.5 lg:py-1 text-xs border cursor-pointer hover:border-[var(--orange)] shrink-0"
              style={{ borderColor: 'var(--hair)', color: 'var(--fg-2)' }}
            >
              <FolderPlus size={14} />
            </button>
            {sectionFilter !== 'all' && sectionFilter !== INBOX_SECTION_ID && (
              <button
                type="button"
                onClick={() => deleteProject(sectionFilter)}
                title="Удалить выбранный раздел"
                className="px-2.5 py-1.5 lg:py-1 text-xs border cursor-pointer shrink-0"
                style={{ borderColor: 'rgba(255,59,71,0.4)', color: 'var(--bar-red)' }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по задачам…"
            className="w-full sm:w-44 px-3 py-1.5 lg:py-1 text-[14px] lg:text-xs outline-none f-read shrink-0"
            style={{ background: 'var(--inp-bg)', border: '1px solid var(--hair)', color: 'var(--fg)' }}
          />
        </div>

        {/* Tasks List (Unified page scroll on mobile · Independent scroll on desktop) */}
        <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto shd-scroll space-y-1.5" style={{ overflowX: 'visible' }}>
          {filtered.map((m) => {
            const selected = !isMobile && active?.id === m.id;
            const stale = taskStaleDays(m);
            const isStale = !m.done && (stale >= 14 || (m.deferCount || 0) >= 3);
            const dSt = m.steps.filter((s) => s.done).length;
            return (
              <SwipeableTaskRow
                key={m.id}
                done={m.done}
                onToggleDone={() => toggleDone(m)}
                onStartFocus={!m.done ? () => startFocusForMission(m.id) : undefined}
              >
                <div
                  onClick={() => {
                    setSelId(m.id);
                    if (isMobile) setMobileDetailOpen(true);
                    sfx('nav');
                  }}
                  className={`shd-row ${selected ? 'selected' : ''}`}
                  style={{ '--row-accent': priorityColorVar(m.priority) } as React.CSSProperties}
                >
                  <div className="sheen" />
                  <div
                    className="w-[4.5px] shrink-0"
                    style={{ background: selected ? '#09090B' : priorityColorVar(m.priority) }}
                  />
                  {isMobile && (
                    <button
                      type="button"
                      aria-label={m.done ? 'Вернуть задачу' : 'Выполнить задачу'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleDone(m);
                      }}
                      className="pl-3 pr-1.5 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <span
                        className="w-5 h-5 flex items-center justify-center border"
                        style={{
                          borderColor: m.done ? 'var(--bar-green)' : 'var(--hair-hi)',
                          background: m.done ? 'var(--bar-green)' : 'transparent',
                          color: '#09090B',
                        }}
                      >
                        {m.done && <Check size={13} strokeWidth={3} />}
                      </span>
                    </button>
                  )}
                  <div className="flex-1 min-w-0 px-3 py-3 lg:px-3.5 lg:py-2.5 flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className={`text-[14.5px] lg:text-[14px] font-medium truncate ${m.done ? 'line-through opacity-55' : ''}`}>
                        {m.mitDate === today && !m.done ? '★ ' : ''}
                        {m.title || 'Без названия'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] lg:text-[11px] muted mt-0.5" style={{ color: 'var(--fg-2)' }}>
                        <span>{sectionById[m.sectionId] || 'Проект'}</span>
                        {m.scheduledDate && <span className="tnum">План: {m.scheduledDate}</span>}
                        {m.deadline && <span className="tnum">Срок: {m.deadline.slice(0, 10)}</span>}
                        {m.repeat && <span>↻ {m.repeat}</span>}
                        {isStale && (
                          <span style={{ color: selected ? '#09090B' : 'var(--bar-red)', fontWeight: 600 }}>
                            Висит {stale}д
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <div className="tnum text-xs font-semibold">{priorityLabel(m.priority)}</div>
                        {m.steps.length > 0 && (
                          <div className="tnum text-[10.5px] muted" style={{ color: 'var(--fg-2)' }}>
                            {pad2(dSt)}/{pad2(m.steps.length)}
                          </div>
                        )}
                      </div>
                      {isMobile && <ChevronRight size={15} style={{ color: 'var(--fg-3)' }} />}
                    </div>
                  </div>
                </div>
              </SwipeableTaskRow>
            );
          })}
          {!filtered.length && (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--fg-3)' }}>
              {filter === 'archive' ? 'Архив завершённых задач пуст' : 'Задач по фильтру нет'}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT: CLEAN INLINE TASK EDITOR (Desktop) · FULLSCREEN SHEET (Mobile) */}
      {!isMobile && (
        <section className="col-pane p-5 overflow-y-auto shd-scroll holo-in hd1">
          {renderTaskEditor()}
        </section>
      )}

      {isMobile && mobileDetailOpen && active && (
        <MobileDetailSheet
          title="Редактор задачи"
          subtitle={sectionById[active.sectionId] || 'Проект'}
          onBack={() => setMobileDetailOpen(false)}
          rightSlot={
            <button
              type="button"
              onClick={() => deleteMission(active)}
              aria-label="Удалить задачу"
              className="p-2 cursor-pointer"
              style={{ color: 'var(--bar-red)' }}
            >
              <Trash2 size={17} />
            </button>
          }
          footer={
            <>
              {!active.done && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileDetailOpen(false);
                    startFocusForMission(active.id);
                  }}
                  className="btn-amber text-xs flex-1"
                >
                  <Play size={14} /> В фокус
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleDone(active)}
                className="btn-ghost text-xs flex-1"
              >
                {active.done ? (
                  <>
                    <RotateCcw size={14} /> Вернуть
                  </>
                ) : (
                  <>
                    <Check size={15} /> Завершить
                  </>
                )}
              </button>
            </>
          }
        >
          {renderTaskEditor()}
        </MobileDetailSheet>
      )}
    </div>
  );
};
