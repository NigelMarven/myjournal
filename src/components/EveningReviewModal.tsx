import React, { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import {
  cardWeight,
  cardsForDate,
  countToScore,
  formatDateRu,
  makeJournalEntry,
  pad2,
  scoreColorVar,
  scoreStatusText,
  uid,
  weightedAvg,
} from '../lib/utils';
import type { DayScoreItem } from '../lib/types';
import { ModalShell, ThinRing } from './Primitives';
import { sfx } from '../lib/audio';

export const EveningReviewModal: React.FC = () => {
  const { data, patchData, eveningModalDate, setEveningModalDate, toast } = useStore();
  if (!eveningModalDate) return null;
  return <EveningReviewInner dateKey={eveningModalDate} onClose={() => setEveningModalDate(null)} data={data} patchData={patchData} toast={toast} />;
};

const EveningReviewInner: React.FC<{
  dateKey: string;
  onClose: () => void;
  data: ReturnType<typeof useStore>['data'];
  patchData: ReturnType<typeof useStore>['patchData'];
  toast: ReturnType<typeof useStore>['toast'];
}> = ({ dateKey, onClose, data, patchData, toast }) => {
  const existing = data.ratings[dateKey];
  const cards = useMemo(() => {
    const scheduled = cardsForDate(data.cards, dateKey);
    const extras = existing
      ? data.cards.filter((c) => existing.scores[c.id] && !scheduled.some((s) => s.id === c.id))
      : [];
    return [...scheduled, ...extras];
  }, [data.cards, dateKey, existing]);

  const [scores, setScores] = useState<Record<string, DayScoreItem>>(() => ({
    ...(existing?.scores || {}),
  }));
  const [note, setNote] = useState(existing?.note || '');
  const [toJournal, setToJournal] = useState(true);

  const avg = useMemo(() => weightedAvg(Object.values(scores)), [scores]);
  const thr = data.settings.thr;

  const setCardScore = (cardId: string, score: number | null, raw?: number | boolean) => {
    const c = cards.find((x) => x.id === cardId);
    if (!c) return;
    sfx('nav');
    setScores((prev) => ({
      ...prev,
      [cardId]: { score, raw, name: c.name, w: cardWeight(c) },
    }));
  };

  const save = () => {
    const computedAvg = weightedAvg(Object.values(scores));
    const nowIso = new Date().toISOString();

    patchData((prev) => {
      const nextRatings = {
        ...prev.ratings,
        [dateKey]: {
          scores,
          note: note.trim(),
          avg: computedAvg,
          at: nowIso,
        },
      };

      let nextTags = prev.tags;
      let nextShards = prev.shards;
      if (toJournal && note.trim()) {
        let sumTag = nextTags.find((t) => t.name === 'итоги');
        if (!sumTag) {
          sumTag = { id: uid('tg'), name: 'итоги', color: '#58D638' };
          nextTags = [...nextTags, sumTag];
        }
        const body = `${note.trim()}\n\n**Средний балл:** ${computedAvg !== null ? computedAvg.toFixed(1) : '—'} / 5`;
        const existsIdx = nextShards.findIndex((s) => s.dayKey === dateKey);
        if (existsIdx >= 0) {
          nextShards = nextShards.map((s, i) => (i === existsIdx ? { ...s, body, updatedAt: nowIso } : s));
        } else {
          nextShards = [
            makeJournalEntry({
              title: `Итог дня — ${formatDateRu(dateKey)}`,
              body,
              tags: [sumTag.id],
              dayKey: dateKey,
              entryDate: dateKey,
              kind: 'summary',
            }),
            ...nextShards,
          ];
        }
      }

      return { ...prev, ratings: nextRatings, tags: nextTags, shards: nextShards };
    });

    sfx('ok');
    toast(`День оценён: ${computedAvg !== null ? computedAvg.toFixed(1) : '—'} / 5`);
    onClose();
  };

  return (
    <ModalShell
      title={`Итоги · ${formatDateRu(dateKey)}`}
      subtitle="Оцени оставшиеся привычки и запиши короткую рефлексию"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn-ghost text-xs" onClick={onClose}>
            Позже
          </button>
          <button type="button" className="btn-amber text-xs" onClick={save}>
            Сохранить итог дня
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-5 pb-5 mb-5" style={{ borderBottom: '1px solid var(--hair)' }}>
        <ThinRing
          pct={avg ? avg / 5 : 0}
          size={92}
          topVal={avg !== null ? avg.toFixed(1) : '—'}
          strokeColor={scoreColorVar(avg, thr)}
          glow
        />
        <div>
          <div className="text-lg font-medium" style={{ color: scoreColorVar(avg, thr) }}>
            {scoreStatusText(avg, thr)}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--fg-2)' }}>
            Оценено {Object.keys(scores).length} из {cards.length} привычек · «Пропустить» исключает из среднего
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {cards.map((c) => {
          const cur = scores[c.id];
          const kind = c.kind || 'scale5';
          const w = cardWeight(c);

          return (
            <div key={c.id} className="p-3.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{c.name}</span>
                  {w !== 1 && (
                    <span className="tnum text-[11px] px-1.5 py-0.5" style={{ background: 'var(--row-hover)', color: 'var(--orange)' }}>
                      ×{w}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCardScore(c.id, null)}
                  className="text-[11px] px-2 py-0.5 border cursor-pointer"
                  style={{
                    borderColor: cur && cur.score === null ? 'var(--orange)' : 'var(--hair)',
                    color: cur && cur.score === null ? 'var(--orange)' : 'var(--fg-2)',
                  }}
                >
                  Пропустить
                </button>
              </div>

              {kind === 'scale5' && (
                <div className="space-y-1">
                  {[5, 4, 3, 2, 1].map((n) => {
                    const selected = cur?.score === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCardScore(c.id, n)}
                        className={`shd-row ${selected ? 'selected' : ''} w-full text-left px-3 py-2 items-center gap-3`}
                      >
                        <div className="sheen" />
                        <span className="tnum text-sm font-semibold w-6">{pad2(n)}</span>
                        <span className="f-read text-xs flex-1">{c.criteria[n] || `Оценка ${n}`}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {kind === 'bool' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCardScore(c.id, 5, true)}
                    className={cur?.raw === true || cur?.score === 5 ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                  >
                    Выполнено (5)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardScore(c.id, 1, false)}
                    className={cur?.raw === false || cur?.score === 1 ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                  >
                    Не выполнено (1)
                  </button>
                </div>
              )}

              {kind === 'count' && (
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    className="shd-inp w-28 tnum"
                    value={typeof cur?.raw === 'number' ? cur.raw : ''}
                    placeholder="0"
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setCardScore(c.id, countToScore(val, c.target || 20), val);
                    }}
                  />
                  <span className="text-xs tnum" style={{ color: 'var(--fg-2)' }}>
                    / {c.target || 20} {c.unit || 'раз'} → балл {cur?.score ?? '—'}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5">
        <label className="block text-xs mb-1.5" style={{ color: 'var(--fg-2)' }}>
          Итог дня (необязательно)
        </label>
        <textarea
          rows={3}
          className="shd-inp"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Что получилось, что просело, что скорректирую завтра…"
        />
        <label className="flex items-center gap-2.5 mt-2.5 text-xs cursor-pointer" style={{ color: 'var(--fg-2)' }}>
          <input
            type="checkbox"
            checked={toJournal}
            onChange={(e) => setToJournal(e.target.checked)}
            className="accent-[#FF8200]"
          />
          Дублировать итог в Дневник (тег #итоги)
        </label>
      </div>
    </ModalShell>
  );
};
