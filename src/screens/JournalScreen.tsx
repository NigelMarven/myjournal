import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Edit3, Eye, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { formatDateRu, makeJournalEntry, uid } from '../lib/utils';
import type { JournalEntry } from '../lib/types';
import { IdbImage, MarkdownView, MobileDetailSheet } from '../components/Primitives';
import { useIsMobile } from '../lib/mobile';
import { storeImageFile } from '../lib/idb';
import { sfx } from '../lib/audio';

export const JournalScreen: React.FC = () => {
  const { data, update, ask, undoable, toast, setWeeklyReviewOpen, registerBackHandler } = useStore();
  const isMobile = useIsMobile();
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<'all' | 'note' | 'summary' | 'weekly'>('all');
  const [selId, setSelId] = useState<string>(() => data.shards[0]?.id || '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const photoRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isMobile || !mobileDetailOpen) return;
    return registerBackHandler(() => {
      setMobileDetailOpen(false);
      return true;
    });
  }, [isMobile, mobileDetailOpen, registerBackHandler]);

  const tagById = useMemo(() => Object.fromEntries(data.tags.map((t) => [t.id, t])), [data.tags]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...data.shards]
      .filter((s) => {
        if (kindFilter !== 'all' && (s.kind || 'note') !== kindFilter) return false;
        if (tagFilter && !s.tags.includes(tagFilter)) return false;
        if (q) {
          const hay = [s.title, s.body, ...s.tags.map((id) => tagById[id]?.name || '')].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        String(b.entryDate || b.createdAt).localeCompare(String(a.entryDate || a.createdAt))
      );
  }, [data.shards, kindFilter, search, tagById, tagFilter]);

  const active = useMemo(
    () => data.shards.find((s) => s.id === selId) || filtered[0] || null,
    [data.shards, filtered, selId]
  );

  const patchEntry = (id: string, patch: Partial<JournalEntry>) => {
    update('shards', (prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s))
    );
  };

  const createEntry = () => {
    const entry = makeJournalEntry({ title: '' });
    update('shards', (prev) => [entry, ...prev]);
    setSelId(entry.id);
    setEditing(true);
    if (isMobile) setMobileDetailOpen(true);
    sfx('ok');
  };

  const deleteEntry = async (entry: JournalEntry) => {
    const ok = await ask({
      title: 'Удалить запись?',
      text: `«${entry.title || 'Без названия'}» будет удалена из дневника.`,
      ok: 'Удалить',
      danger: true,
    });
    if (ok !== true) return;
    undoable('Запись удалена', ['shards'], () => {
      update('shards', (prev) => prev.filter((s) => s.id !== entry.id));
    });
    setEditing(false);
    setMobileDetailOpen(false);
  };

  const addNewTag = async () => {
    const name = await ask({ title: 'Новый тег', input: true, placeholder: 'например: идеи', ok: 'Создать' });
    if (typeof name !== 'string' || !name.trim()) return;
    const palette = ['#FF8200', '#3688FF', '#58D638', '#FFD600', '#FF3B47', '#B98CF0'];
    const tg = {
      id: uid('tg'),
      name: name.trim().replace(/^#+/, '').toLowerCase(),
      color: palette[data.tags.length % palette.length],
    };
    update('tags', (prev) => [...prev, tg]);
    if (active) patchEntry(active.id, { tags: [...active.tags, tg.id] });
    sfx('ok');
  };

  const addPhoto = async (files: FileList) => {
    if (!active) return;
    const added: string[] = [];
    for (const file of Array.from(files)) {
      try {
        added.push(await storeImageFile(file));
      } catch {
        /* ignore */
      }
    }
    if (added.length) {
      const cur = active.images || (active.image ? [active.image] : []);
      patchEntry(active.id, { images: [...cur, ...added] });
      sfx('ok');
      toast(`Добавлено фото: ${added.length}`);
    }
  };

  const activeImages = active ? active.images || (active.image ? [active.image] : []) : [];

  const renderEntryWorkspace = () => {
    if (!active) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-6" style={{ color: 'var(--fg-3)' }}>
          <div className="text-sm">Выбери запись или создай первую</div>
          <button type="button" onClick={createEntry} className="btn-amber text-xs mt-4">
            <Plus size={14} /> Новая запись
          </button>
        </div>
      );
    }

    return (
      <div className="max-w-[70ch] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3" style={{ borderBottom: '1px solid var(--hair)' }}>
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <input
              type="date"
              value={active.entryDate || active.createdAt.slice(0, 10)}
              onChange={(e) => e.target.value && patchEntry(active.id, { entryDate: e.target.value })}
              className="bg-transparent outline-none tnum cursor-pointer"
              style={{ color: 'var(--orange)' }}
              title="Дата записи (можно менять, чтобы дописать за прошлый день)"
            />
            <span style={{ color: 'var(--fg-3)' }}>· {formatDateRu(active.entryDate || active.createdAt.slice(0, 10))}</span>
          </div>

          {!isMobile && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  sfx('nav');
                  setEditing((v) => !v);
                }}
                className={editing ? 'btn-amber text-xs py-1 px-3' : 'btn-ghost text-xs py-1 px-3'}
              >
                {editing ? (
                  <>
                    <Eye size={13} /> Просмотр
                  </>
                ) : (
                  <>
                    <Edit3 size={13} /> Редактировать
                  </>
                )}
              </button>
              <button type="button" onClick={() => deleteEntry(active)} className="btn-danger text-xs py-1 px-2.5">
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>

        {editing ? (
          <div className="space-y-3.5">
            <input
              value={active.title}
              onChange={(e) => patchEntry(active.id, { title: e.target.value })}
              placeholder="Заголовок записи…"
              className="w-full bg-transparent outline-none text-2xl font-normal pb-1"
              style={{ borderBottom: '1px solid var(--hair)', color: 'var(--fg)' }}
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {data.tags.map((t) => {
                const on = active.tags.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      patchEntry(active.id, {
                        tags: on ? active.tags.filter((x) => x !== t.id) : [...active.tags, t.id],
                      })
                    }
                    className="px-2.5 py-1 text-xs border cursor-pointer"
                    style={{
                      borderColor: on ? t.color : 'var(--hair)',
                      background: on ? 'var(--row-hover)' : 'transparent',
                      color: on ? t.color : 'var(--fg-2)',
                    }}
                  >
                    #{t.name}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={addNewTag}
                className="px-2.5 py-1 text-xs border cursor-pointer"
                style={{ borderColor: 'var(--hair)', color: 'var(--fg-2)' }}
              >
                + тег
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                className="shd-inp text-xs py-1.5 flex-1 min-w-[180px]"
                value={active.missionId || ''}
                onChange={(e) => patchEntry(active.id, { missionId: e.target.value })}
              >
                <option value="">Без привязки к задаче</option>
                {data.missions.map((m) => (
                  <option key={m.id} value={m.id}>
                    Задача: {m.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => photoRef.current?.click()}
                className="btn-ghost text-xs py-1.5 px-3"
              >
                <ImagePlus size={13} /> Фото
              </button>
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files?.length) void addPhoto(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            <textarea
              rows={12}
              value={active.body}
              onChange={(e) => patchEntry(active.id, { body: e.target.value })}
              placeholder="Поддерживается Markdown: **жирный**, # заголовки, > цитаты, - списки, - [ ] чеклист…"
              className="shd-inp text-[15px] leading-[1.7] min-h-[34vh]"
            />
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="text-2xl font-normal leading-snug">{active.title || 'Без названия'}</h2>
            {(active.tags.length > 0 || active.missionId) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {active.tags.map((id) =>
                  tagById[id] ? (
                    <span key={id} style={{ color: tagById[id].color }}>
                      #{tagById[id].name}
                    </span>
                  ) : null
                )}
                {active.missionId && (
                  <span className="px-2 py-0.5" style={{ background: 'var(--row-bg)', color: 'var(--fg-2)' }}>
                    Задача: {data.missions.find((m) => m.id === active.missionId)?.title || '—'}
                  </span>
                )}
              </div>
            )}
            <MarkdownView text={active.body} />
          </div>
        )}

        {activeImages.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3">
            {activeImages.map((img, i) => (
              <div key={`${img}-${i}`} className="relative">
                <IdbImage src={img} className="w-full h-36 object-cover block" />
                {editing && (
                  <button
                    type="button"
                    onClick={() =>
                      patchEntry(active.id, {
                        image: '',
                        images: activeImages.filter((_, idx) => idx !== i),
                      })
                    }
                    className="absolute top-1.5 right-1.5 p-1.5 cursor-pointer"
                    style={{ background: 'rgba(0,0,0,0.75)', color: '#fff' }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="grid lg:h-full gap-3.5 grid-cols-1 lg:grid-cols-[330px_1fr] pb-3 lg:pb-0"
      style={{ transformStyle: 'preserve-3d' }}
    >
      {/* LEFT: LIST & FILTERS */}
      <section className="col-pane p-3.5 sm:p-4 flex flex-col lg:min-h-0 holo-in">
        <div className="flex gap-2 mb-3 shrink-0">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по дневнику…"
            className="shd-inp text-xs py-2 flex-1"
          />
          <button type="button" onClick={createEntry} className="btn-amber text-xs py-2 px-3.5 shrink-0">
            <Plus size={15} /> Новая
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            sfx('tab');
            setWeeklyReviewOpen(true);
          }}
          className="w-full py-2.5 lg:py-2 px-3 text-xs font-semibold text-left mb-2.5 border cursor-pointer hover:bg-[var(--row-hover)] flex justify-between items-center shrink-0"
          style={{ borderColor: 'var(--orange)', color: 'var(--orange)' }}
        >
          <span>Провести Weekly Review (5 мин)</span>
          <span>→</span>
        </button>

        {/* Single-line scrollable kind filters */}
        <div className="flex items-center gap-1.5 mb-2 shrink-0 overflow-x-auto no-scrollbar">
          {(
            [
              ['all', 'Все'],
              ['note', 'Записи'],
              ['summary', 'Итоги дня'],
              ['weekly', 'Недели'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className="px-3 py-1.5 lg:px-2 lg:py-1 text-xs lg:text-[11px] cursor-pointer shrink-0 whitespace-nowrap"
              style={{
                background: kindFilter === k ? 'var(--orange-grad)' : 'var(--row-bg)',
                color: kindFilter === k ? 'var(--orange-fg)' : 'var(--fg-2)',
                fontWeight: kindFilter === k ? 600 : 400,
              }}
            >
              {l}
            </button>
          ))}
        </div>

        {/* Single-line scrollable tags */}
        <div className="flex items-center gap-1.5 mb-3 pb-2.5 shrink-0 overflow-x-auto no-scrollbar" style={{ borderBottom: '1px solid var(--hair)' }}>
          <button
            type="button"
            onClick={() => setTagFilter('')}
            className="px-2.5 py-1 lg:px-2 lg:py-0.5 text-xs lg:text-[11px] border cursor-pointer shrink-0 whitespace-nowrap"
            style={{
              borderColor: !tagFilter ? 'var(--orange)' : 'var(--hair)',
              color: !tagFilter ? 'var(--orange)' : 'var(--fg-2)',
            }}
          >
            Все теги
          </button>
          {data.tags.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTagFilter(tagFilter === t.id ? '' : t.id)}
              className="px-2.5 py-1 lg:px-2 lg:py-0.5 text-xs lg:text-[11px] border cursor-pointer shrink-0 whitespace-nowrap"
              style={{
                borderColor: tagFilter === t.id ? t.color : 'var(--hair)',
                color: tagFilter === t.id ? t.color : 'var(--fg-2)',
              }}
            >
              #{t.name}
            </button>
          ))}
        </div>

        {/* Unified scroll on mobile · independent scroll on desktop */}
        <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto shd-scroll space-y-1.5" style={{ overflowX: 'visible' }}>
          {filtered.map((s) => {
            const sel = !isMobile && active?.id === s.id;
            return (
              <div
                key={s.id}
                onClick={() => {
                  setSelId(s.id);
                  setEditing(false);
                  if (isMobile) setMobileDetailOpen(true);
                  sfx('nav');
                }}
                className={`shd-row ${sel ? 'selected' : ''} px-3.5 py-3 flex-col`}
              >
                <div className="sheen" />
                <div className="flex justify-between text-[11px] muted tnum" style={{ color: 'var(--fg-2)' }}>
                  <span>{s.entryDate || s.createdAt.slice(0, 10)}</span>
                  <span>{s.kind === 'summary' ? 'Итог дня' : s.kind === 'weekly' ? 'Неделя' : 'Запись'}</span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <div className="text-[14.5px] lg:text-[14px] font-medium truncate">{s.title || 'Без названия'}</div>
                  {isMobile && <ChevronRight size={15} className="shrink-0" style={{ color: 'var(--fg-3)' }} />}
                </div>
                {s.tags.length > 0 && (
                  <div className="text-[11px] lg:text-[10.5px] muted mt-1 truncate" style={{ color: 'var(--fg-3)' }}>
                    {s.tags.map((id) => (tagById[id] ? `#${tagById[id].name}` : '')).filter(Boolean).join(' ')}
                  </div>
                )}
              </div>
            );
          })}
          {!filtered.length && (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--fg-3)' }}>
              Записей нет. Нажми «Новая», чтобы зафиксировать мысли дня.
            </div>
          )}
        </div>
      </section>

      {/* RIGHT: MARKDOWN READING & EDITING WORKSPACE (Desktop inline · Mobile sheet) */}
      {!isMobile && (
        <article className="col-pane p-5 sm:p-7 overflow-y-auto shd-scroll holo-in hd1">
          {renderEntryWorkspace()}
        </article>
      )}

      {isMobile && mobileDetailOpen && active && (
        <MobileDetailSheet
          title={editing ? 'Редактирование' : 'Запись'}
          subtitle={formatDateRu(active.entryDate || active.createdAt.slice(0, 10))}
          onBack={() => setMobileDetailOpen(false)}
          rightSlot={
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  sfx('nav');
                  setEditing((v) => !v);
                }}
                aria-label={editing ? 'Просмотр' : 'Редактировать'}
                className="p-2 cursor-pointer"
                style={{ color: editing ? 'var(--orange)' : 'var(--fg)' }}
              >
                {editing ? <Eye size={18} /> : <Edit3 size={18} />}
              </button>
              <button
                type="button"
                onClick={() => deleteEntry(active)}
                aria-label="Удалить запись"
                className="p-2 cursor-pointer"
                style={{ color: 'var(--bar-red)' }}
              >
                <Trash2 size={17} />
              </button>
            </div>
          }
        >
          {renderEntryWorkspace()}
        </MobileDetailSheet>
      )}
    </div>
  );
};
