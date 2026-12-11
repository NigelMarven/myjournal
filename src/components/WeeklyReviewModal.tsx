import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { computeWeeklyReviewSummary } from '../lib/analytics';
import {
  INBOX_SECTION_ID,
  addDays,
  formatDateRu,
  formatDurationMin,
  fromDateKey,
  makeJournalEntry,
  makeMission,
  pad2,
  scoreColorVar,
  taskStaleDays,
  toDateKey,
  todayKey,
  uid,
} from '../lib/utils';
import type { Mission } from '../lib/types';
import { ModalShell } from './Primitives';
import { sfx } from '../lib/audio';

const STEPS = ['1. Факты недели', '2. Чистка хвостов', '3. Рефлексия', '4. Приоритеты'];

export const WeeklyReviewModal: React.FC = () => {
  const { data, patchData, update, toast, weeklyReviewOpen, setWeeklyReviewOpen, setTab } = useStore();
  if (!weeklyReviewOpen) return null;
  return (
    <WeeklyReviewInner
      data={data}
      patchData={patchData}
      update={update}
      toast={toast}
      onClose={() => setWeeklyReviewOpen(false)}
      onSaved={() => {
        setWeeklyReviewOpen(false);
        setTab('journal');
      }}
    />
  );
};

const WeeklyReviewInner: React.FC<{
  data: ReturnType<typeof useStore>['data'];
  patchData: ReturnType<typeof useStore>['patchData'];
  update: ReturnType<typeof useStore>['update'];
  toast: ReturnType<typeof useStore>['toast'];
  onClose: () => void;
  onSaved: () => void;
}> = ({ data, patchData, update, toast, onClose, onSaved }) => {
  const [step, setStep] = useState(0);
  const [winText, setWinText] = useState('');
  const [blockerText, setBlockerText] = useState('');
  const [changeText, setChangeText] = useState('');
  const [nextPriorities, setNextPriorities] = useState<[string, string, string]>(['', '', '']);
  const [createAsTasks, setCreateAsTasks] = useState(true);

  const summary = useMemo(() => computeWeeklyReviewSummary(data), [data]);
  const thr = data.settings.thr;
  const tomorrow = toDateKey(addDays(fromDateKey(todayKey()), 1));
  const defaultProjectId =
    data.sections.find((s) => s.id !== INBOX_SECTION_ID)?.id || INBOX_SECTION_ID;

  const moveToTomorrow = (m: Mission) => {
    update('missions', (prev) =>
      prev.map((x) =>
        x.id === m.id
          ? {
              ...x,
              sectionId: x.sectionId === INBOX_SECTION_ID ? defaultProjectId : x.sectionId,
              scheduledDate: tomorrow,
              updatedAt: new Date().toISOString(),
            }
          : x
      )
    );
    sfx('ok');
    toast(`«${m.title}» → на завтра`);
  };

  const completeTail = (m: Mission) => {
    update('missions', (prev) =>
      prev.map((x) =>
        x.id === m.id
          ? { ...x, done: true, completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
          : x
      )
    );
    sfx('ok');
  };

  const deleteTail = (m: Mission) => {
    update('missions', (prev) => prev.filter((x) => x.id !== m.id));
    sfx('nav');
  };

  const finishReview = () => {
    const cleanPrios = nextPriorities.map((p) => p.trim()).filter(Boolean);
    const lines: string[] = [
      `## Факты недели (${summary.weekStart} — ${summary.weekEnd})`,
      `- **Средний балл:** ${summary.avgScore !== null ? summary.avgScore.toFixed(1) : '—'} / 5${summary.scoreDelta !== null ? ` (${summary.scoreDelta > 0 ? '+' : ''}${summary.scoreDelta.toFixed(1)} к прошлой)` : ''}`,
      `- **Фокус:** ${formatDurationMin(summary.focusMin)}${summary.focusDeltaMin !== 0 ? ` (${summary.focusDeltaMin > 0 ? '+' : ''}${formatDurationMin(Math.abs(summary.focusDeltaMin))} к прошлой)` : ''}`,
      `- **Закрыто задач:** ${summary.completedTasks.length}`,
    ];
    if (summary.bestHabit) lines.push(`- **Лучшая привычка:** ${summary.bestHabit.name} (${summary.bestHabit.avg.toFixed(1)})`);
    if (summary.worstHabit) lines.push(`- **Просевшая привычка:** ${summary.worstHabit.name} (${summary.worstHabit.avg.toFixed(1)})`);

    if (winText.trim() || blockerText.trim() || changeText.trim()) {
      lines.push('', '## Рефлексия');
      if (winText.trim()) lines.push(`- **Главная победа:** ${winText.trim()}`);
      if (blockerText.trim()) lines.push(`- **Главный тормоз:** ${blockerText.trim()}`);
      if (changeText.trim()) lines.push(`- **Что меняю:** ${changeText.trim()}`);
    }

    if (cleanPrios.length) {
      lines.push('', '## 3 приоритета на следующую неделю');
      cleanPrios.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
    }

    patchData((prev) => {
      let nextTags = prev.tags;
      let wkTag = nextTags.find((t) => t.name === 'неделя');
      if (!wkTag) {
        wkTag = { id: uid('tg'), name: 'неделя', color: '#FFD600' };
        nextTags = [...nextTags, wkTag];
      }

      const entry = makeJournalEntry({
        title: `Weekly Review · ${formatDateRu(summary.weekEnd)}`,
        body: lines.join('\n'),
        tags: [wkTag.id],
        entryDate: summary.weekEnd,
        kind: 'weekly',
      });

      let nextMissions = prev.missions;
      if (createAsTasks && cleanPrios.length) {
        const added = cleanPrios.map((title) =>
          makeMission(defaultProjectId, title, {
            priority: 'p1',
            scheduledDate: tomorrow,
          })
        );
        nextMissions = [...added, ...nextMissions];
      }

      return {
        ...prev,
        tags: nextTags,
        shards: [entry, ...prev.shards],
        missions: nextMissions,
      };
    });

    sfx('ok');
    toast('Weekly Review сохранён в Дневник (#неделя)');
    onSaved();
  };

  const tails = [...summary.inboxTasks, ...summary.staleOrOverdue];

  return (
    <ModalShell
      title="Weekly Review · Разбор недели"
      subtitle={`${summary.weekStart} — ${summary.weekEnd} · шаг ${step + 1} из ${STEPS.length}`}
      onClose={onClose}
      wide
      footer={
        <>
          {step > 0 ? (
            <button type="button" className="btn-ghost text-xs mr-auto" onClick={() => setStep((s) => s - 1)}>
              <ChevronLeft size={14} /> Назад
            </button>
          ) : (
            <button type="button" className="btn-ghost text-xs mr-auto" onClick={onClose}>
              Закрыть
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              className="btn-amber text-xs px-5"
              onClick={() => {
                sfx('nav');
                setStep((s) => s + 1);
              }}
            >
              Дальше <ArrowRight size={14} />
            </button>
          ) : (
            <button type="button" className="btn-amber text-xs px-6" onClick={finishReview}>
              <Check size={14} /> Сохранить в Дневник
            </button>
          )}
        </>
      }
    >
      {/* Progress step strip */}
      <div className="grid grid-cols-4 gap-1.5 mb-5">
        {STEPS.map((lbl, idx) => (
          <button
            key={lbl}
            type="button"
            onClick={() => setStep(idx)}
            className="text-left px-2.5 py-2 text-[11px] cursor-pointer transition"
            style={{
              background: idx === step ? 'var(--orange-grad)' : idx < step ? 'var(--row-hover)' : 'var(--row-bg)',
              color: idx === step ? 'var(--orange-fg)' : 'var(--fg-2)',
              fontWeight: idx === step ? 600 : 400,
            }}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* STEP 1: FACTS */}
      {step === 0 && (
        <div className="space-y-4 holo-in">
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
              <div className="tnum text-2xl font-light" style={{ color: scoreColorVar(summary.avgScore, thr) }}>
                {summary.avgScore !== null ? summary.avgScore.toFixed(1) : '—'}
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--fg-3)' }}>
                Средний балл
                {summary.scoreDelta !== null && (
                  <span style={{ color: summary.scoreDelta >= 0 ? 'var(--bar-green)' : 'var(--bar-red)' }}>
                    {' '}
                    ({summary.scoreDelta > 0 ? '+' : ''}
                    {summary.scoreDelta.toFixed(1)})
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
              <div className="tnum text-2xl font-light" style={{ color: 'var(--orange)' }}>
                {formatDurationMin(summary.focusMin)}
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--fg-3)' }}>
                Глубокий фокус ({summary.focusDeltaMin >= 0 ? '+' : '−'}
                {formatDurationMin(Math.abs(summary.focusDeltaMin))})
              </div>
            </div>

            <div className="p-3.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
              <div className="tnum text-2xl font-light" style={{ color: 'var(--bar-green)' }}>
                {pad2(summary.completedTasks.length)}
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--fg-3)' }}>
                Закрыто задач
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5" style={{ background: 'var(--row-bg)', borderLeft: '3px solid var(--bar-green)' }}>
              <div style={{ color: 'var(--fg-3)' }}>Сильная привычка недели</div>
              <div className="text-sm font-medium mt-1">
                {summary.bestHabit ? `${summary.bestHabit.name} · ${summary.bestHabit.avg.toFixed(1)}` : 'Нет данных'}
              </div>
            </div>
            <div className="p-3.5" style={{ background: 'var(--row-bg)', borderLeft: '3px solid var(--bar-red)' }}>
              <div style={{ color: 'var(--fg-3)' }}>Просевшая привычка недели</div>
              <div className="text-sm font-medium mt-1">
                {summary.worstHabit ? `${summary.worstHabit.name} · ${summary.worstHabit.avg.toFixed(1)}` : 'Нет данных'}
              </div>
            </div>
          </div>

          {summary.topProjects.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="text-xs" style={{ color: 'var(--fg-2)' }}>
                Куда ушло время фокуса за неделю
              </div>
              {summary.topProjects.map((p) => (
                <div key={p.id} className="text-xs">
                  <div className="flex justify-between mb-1">
                    <span>{p.name}</span>
                    <span className="tnum" style={{ color: 'var(--fg-2)' }}>
                      {formatDurationMin(p.minutes)} · {p.pct}%
                    </span>
                  </div>
                  <div className="h-1" style={{ background: 'var(--hair)' }}>
                    <div className="h-full" style={{ width: `${p.pct}%`, background: 'var(--orange-grad)' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STEP 2: CLEANUP INBOX & STALE TASKS */}
      {step === 1 && (
        <div className="space-y-3 holo-in">
          <div className="text-xs" style={{ color: 'var(--fg-2)' }}>
            Неразобранные во Входящих ({summary.inboxTasks.length}) и зависшие / просроченные (
            {summary.staleOrOverdue.length}). Разбери сейчас, чтобы не тащить мусор в новую неделю:
          </div>

          {tails.length > 0 ? (
            <div className="space-y-1.5 max-h-[300px] overflow-y-auto shd-scroll">
              {tails.map((m) => {
                const isInbox = m.sectionId === INBOX_SECTION_ID;
                const stale = taskStaleDays(m);
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium truncate">{m.title || 'Без названия'}</div>
                      <div className="text-[11px] tnum" style={{ color: 'var(--fg-3)' }}>
                        {isInbox ? 'Входящие' : `Висит ${stale} дн.`}
                        {m.deadline ? ` · срок ${m.deadline.slice(0, 10)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveToTomorrow(m)}
                        className="btn-ghost text-[11px] py-1 px-2"
                      >
                        На завтра
                      </button>
                      <button
                        type="button"
                        onClick={() => completeTail(m)}
                        className="btn-ghost text-[11px] py-1 px-2"
                        title="Отметить выполненной"
                      >
                        <Check size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTail(m)}
                        className="btn-danger text-[11px] py-1 px-2"
                        title="Удалить"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-6 text-center text-xs" style={{ background: 'var(--row-bg)', color: 'var(--bar-green)' }}>
              Чисто! Входящие пусты, зависших хвостов нет.
            </div>
          )}
        </div>
      )}

      {/* STEP 3: 3 HONEST QUESTIONS */}
      {step === 2 && (
        <div className="space-y-4 holo-in">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
              1. Главная победа этой недели
            </label>
            <textarea
              rows={2}
              className="shd-inp"
              value={winText}
              onChange={(e) => setWinText(e.target.value)}
              placeholder="Что реально сдвинулось с места и чем ты доволен?"
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
              2. Главный тормоз или причина срыва
            </label>
            <textarea
              rows={2}
              className="shd-inp"
              value={blockerText}
              onChange={(e) => setBlockerText(e.target.value)}
              placeholder="Где ты врал себе, распылялся или проседал?"
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
              3. Одно конкретное изменение на следующую неделю
            </label>
            <textarea
              rows={2}
              className="shd-inp"
              value={changeText}
              onChange={(e) => setChangeText(e.target.value)}
              placeholder="Не «стать лучше», а конкретное правило или ограничение"
            />
          </div>
        </div>
      )}

      {/* STEP 4: NEXT WEEK PRIORITIES */}
      {step === 3 && (
        <div className="space-y-4 holo-in">
          <div className="text-xs" style={{ color: 'var(--fg-2)' }}>
            Зафиксируй до 3 главных приоритетов следующей недели. Всё остальное — вторично.
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2.5">
              <span className="tnum text-sm font-semibold w-6" style={{ color: 'var(--orange)' }}>
                0{i + 1}
              </span>
              <input
                className="shd-inp"
                value={nextPriorities[i]}
                onChange={(e) => {
                  const next = [...nextPriorities] as [string, string, string];
                  next[i] = e.target.value;
                  setNextPriorities(next);
                }}
                placeholder={`Приоритет #${i + 1}`}
              />
            </div>
          ))}
          <label className="flex items-center gap-2.5 pt-2 text-xs cursor-pointer" style={{ color: 'var(--fg-2)' }}>
            <input
              type="checkbox"
              checked={createAsTasks}
              onChange={(e) => setCreateAsTasks(e.target.checked)}
              className="accent-[#FF8200]"
            />
            Сразу создать их как задачи P1 в плане на завтра
          </label>
        </div>
      )}
    </ModalShell>
  );
};
