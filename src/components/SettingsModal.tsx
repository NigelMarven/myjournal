import React, { useEffect, useRef, useState } from 'react';
import { Cloud, Download, RefreshCw, Shield, Trash2, Upload } from 'lucide-react';
import { useStore } from '../lib/store';
import { ModalShell } from './Primitives';
import { sfx } from '../lib/audio';
import { requestNotifyPermission, sendNotification } from '../lib/notifications';
import {
  authenticateSupabase,
  disconnectSync,
  finishSyncSetup,
  scheduleSync,
} from '../lib/sync';
import {
  dataUrlToBlob,
  exportFullBackupJson,
  idbList,
  idbPut,
  listSnapshots,
  saveSnapshot,
  triggerFileDownload,
  type SnapshotRecord,
} from '../lib/idb';
import {
  createEmptyData,
  formatDateRu,
  formatDateTime,
  sanitizeAndMigrate,
  toDateKey,
} from '../lib/utils';

interface UpdaterGlobal {
  subscribe: (fn: () => void) => () => void;
  getState: () => {
    currentVersion: string;
    platform: string;
    status: string;
    progress: number;
    error: string;
    info: { version: string; notes?: string } | null;
    lastCheckedAt: string;
  };
  checkForUpdate: (repo?: string) => Promise<void>;
  installUpdate: () => Promise<void>;
}

const getUpdater = (): UpdaterGlobal | null =>
  ((window as unknown as { __MJ_UPDATER?: UpdaterGlobal }).__MJ_UPDATER) || null;

export const SettingsModal: React.FC = () => {
  const {
    data,
    update,
    replaceAll,
    undoable,
    ask,
    toast,
    sync,
    settingsOpen,
    setSettingsOpen,
    markBackupDone,
  } = useStore();

  const [section, setSection] = useState<'general' | 'sync' | 'data' | 'updates'>('general');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState(() => String((sync.st?.email as string) || ''));
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authErr, setAuthErr] = useState('');
  const [authInfo, setAuthInfo] = useState('');

  const [snaps, setSnaps] = useState<SnapshotRecord[]>([]);
  const [imgInfo, setImgInfo] = useState<{ n: number; mb: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updater = getUpdater();
  const [updState, setUpdState] = useState(() => updater?.getState() || null);

  useEffect(() => {
    if (!updater) return;
    return updater.subscribe(() => setUpdState({ ...updater.getState() }));
  }, [updater]);

  useEffect(() => {
    if (!settingsOpen) return;
    void listSnapshots().then(setSnaps);
    void idbList()
      .then((list) =>
        setImgInfo({
          n: list.filter((x) => !x.id.endsWith('.t')).length,
          mb: list.reduce((acc, x) => acc + x.size, 0) / 1048576,
        })
      )
      .catch(() => setImgInfo(null));
  }, [settingsOpen, data]);

  if (!settingsOpen) return null;

  const s = data.settings;
  const setSet = (patch: Partial<typeof s>) => update('settings', (cur) => ({ ...cur, ...patch }));

  const doAuth = async () => {
    if (!email.trim() || password.length < 6 || phrase.length < 8 || authBusy) return;
    setAuthBusy(true);
    setAuthErr('');
    setAuthInfo('');
    try {
      const res = await authenticateSupabase({
        email,
        password,
        phrase,
        mode: authMode,
      });
      let strategy: 'resume' | 'push' | 'replace' | 'merge' | null = res.same ? 'resume' : res.empty ? 'push' : null;
      if (!strategy) {
        const ans = await ask({
          title: 'В облаке уже есть данные',
          text: '«Взять из облака» — заменить локальные данные облачными.\n«Объединить» — слить записи с обеих сторон.',
          ok: 'Взять из облака',
          extra: 'Объединить',
        });
        if (ans === true) strategy = 'replace';
        else if (ans === 'extra') strategy = 'merge';
        else {
          setAuthBusy(false);
          return;
        }
      }
      await finishSyncSetup(res.st, strategy);
      sfx('ok');
      setPassword('');
      setPhrase('');
      toast(strategy === 'replace' ? 'Данные загружены из облака' : 'E2EE синхронизация включена');
    } catch (e: unknown) {
      const err = e as { message?: string; needConfirm?: boolean };
      if (err?.needConfirm) {
        setAuthInfo(err.message || 'Подтверди email и войди');
        setAuthMode('signin');
      } else {
        sfx('error');
        setAuthErr(err?.message || 'Ошибка подключения к Supabase');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const doExportJson = async () => {
    const json = await exportFullBackupJson(data, true);
    if (triggerFileDownload(`myjournal-backup-${toDateKey(new Date())}.json`, json)) {
      markBackupDone();
      sfx('ok');
      toast('Бэкап выгружен в .json');
    }
  };

  const doExportMarkdown = () => {
    const lines: string[] = ['# MyJournal — Экспорт дневника и итогов', ''];
    const sorted = [...data.shards].sort((a, b) =>
      String(b.entryDate || b.createdAt).localeCompare(String(a.entryDate || a.createdAt))
    );
    for (const sh of sorted) {
      lines.push(`## ${sh.title || 'Без названия'} (${sh.entryDate || formatDateTime(sh.createdAt)})`);
      lines.push('');
      lines.push(sh.body || '');
      lines.push('');
      lines.push('---');
      lines.push('');
    }
    if (triggerFileDownload(`myjournal-journal-${toDateKey(new Date())}.md`, lines.join('\n'), 'text/markdown')) {
      sfx('ok');
      toast('Дневник экспортирован в Markdown (.md)');
    }
  };

  const doImportFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const payload = parsed?.data || parsed;
      if (!payload || typeof payload !== 'object') throw new Error('bad');
      const next = sanitizeAndMigrate(payload);
      const ok = await ask({
        title: 'Импорт данных',
        text: `Файл: ${file.name}\nЗадач: ${next.missions.length} · записей: ${next.shards.length} · дней: ${Object.keys(next.ratings).length}\n\nТекущие данные будут заменены (автоснимок сохранится).`,
        ok: 'Восстановить',
        danger: true,
      });
      if (ok !== true) return;
      await saveSnapshot('before', JSON.stringify(data), 'Перед импортом');
      if (parsed?.images && typeof parsed.images === 'object') {
        const entries = Object.entries(parsed.images as Record<string, string>)
          .filter(([, v]) => typeof v === 'string' && v.startsWith('data:image/'))
          .map(([k, v]): [string, Blob] => [k, dataUrlToBlob(v)]);
        if (entries.length) await idbPut(entries);
      }
      undoable('Данные восстановлены', null, () => replaceAll(next));
      sfx('ok');
    } catch {
      sfx('error');
      toast('Ошибка: неверный файл бэкапа');
    }
  };

  const restoreSnap = async (snap: SnapshotRecord) => {
    try {
      const next = sanitizeAndMigrate(JSON.parse(await snap.body.text()));
      const ok = await ask({
        title: 'Вернуть снимок?',
        text: `Снимок от ${formatDateTime(snap.at)}. Текущие данные будут сохранены отдельным снимком.`,
        ok: 'Вернуть',
        danger: true,
      });
      if (ok !== true) return;
      await saveSnapshot('before', JSON.stringify(data), 'Перед возвратом снимка');
      undoable('Снимок восстановлен', null, () => replaceAll(next));
      sfx('ok');
    } catch {
      sfx('error');
      toast('Снимок повреждён');
    }
  };

  const clearAll = async () => {
    const ok = await ask({
      title: 'Очистить все данные?',
      text: 'Удалятся все задачи, записи, оценки, фокус-сессии и счётчики. Автоснимок сохранится.',
      ok: 'Стереть всё',
      danger: true,
    });
    if (ok !== true) return;
    await saveSnapshot('before', JSON.stringify(data), 'Перед очисткой данных');
    const clean = createEmptyData();
    clean.settings = data.settings;
    clean.meta.lastBackupAt = data.meta.lastBackupAt;
    undoable('Данные очищены', null, () => replaceAll(clean));
  };

  const appVer = (window as unknown as { MJ_APP_VERSION?: string }).MJ_APP_VERSION || '2.0.0';

  return (
    <ModalShell
      title="Система и настройки"
      subtitle={`MyJournal v${appVer} · Персональная ОС`}
      onClose={() => setSettingsOpen(false)}
      wide
    >
      {/* Internal section tabs */}
      <div className="flex flex-wrap gap-1.5 mb-5 pb-3" style={{ borderBottom: '1px solid var(--hair)' }}>
        {(
          [
            ['general', 'Общие и вид'],
            ['sync', 'Облако E2EE'],
            ['data', 'Бэкапы и снимки'],
            ['updates', 'Обновления'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              sfx('nav');
              setSection(id);
            }}
            className={section === id ? 'btn-amber text-xs py-1.5 px-3.5' : 'btn-ghost text-xs py-1.5 px-3.5'}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'general' && (
        <div className="space-y-5">
          <div>
            <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
              Тема оформления
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['dark', 'Тёмная'],
                  ['light', 'Светлая'],
                  ['auto', 'Авто'],
                ] as const
              ).map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    sfx('nav');
                    setSet({ theme: v });
                  }}
                  className={s.theme === v ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-sm">
              <div>
                <div>3D-эффект глубины (мышь и гироскоп)</div>
                <div className="text-xs" style={{ color: 'var(--fg-3)' }}>
                  Объёмный параллакс голограммы в стиле The Division
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.tilt3d}
                onChange={(e) => setSet({ tilt3d: e.target.checked })}
                className="accent-[#FF8200] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-sm">
              <div>
                <div>Тактильный звук интерфейса</div>
                <div className="text-xs" style={{ color: 'var(--fg-3)' }}>
                  Короткие сухие микро-клики при переключении
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.sound}
                onChange={(e) => setSet({ sound: e.target.checked })}
                className="accent-[#FF8200] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-sm">
              <div>
                <div>Виброотклик (Android)</div>
              </div>
              <input
                type="checkbox"
                checked={s.haptics}
                onChange={(e) => setSet({ haptics: e.target.checked })}
                className="accent-[#FF8200] w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between gap-3 py-1 text-sm">
              <label className="flex-1 cursor-pointer">
                <div>Системные уведомления</div>
                <div className="text-xs" style={{ color: 'var(--fg-3)' }}>
                  Конец фокус-таймера, вечернее окно и дедлайны задач
                </div>
              </label>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  className="btn-ghost text-[11px] py-1 px-2.5"
                  onClick={async () => {
                    await requestNotifyPermission();
                    const ok = await sendNotification(
                      'MyJournal 2.0',
                      'Системные уведомления активны.',
                      true
                    );
                    toast(ok ? 'Тестовое уведомление отправлено' : 'Нет разрешения на уведомления');
                  }}
                >
                  Проверить
                </button>
                <input
                  type="checkbox"
                  checked={s.notifications}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSet({ notifications: checked });
                    if (checked) void requestNotifyPermission();
                  }}
                  className="accent-[#FF8200] w-4 h-4 cursor-pointer"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-sm">
              <div>
                <div>Сворачивать в системный трей (Windows)</div>
                <div className="text-xs" style={{ color: 'var(--fg-3)' }}>
                  Кнопка закрытия прячет окно в трей, таймер и уведомления продолжают работать
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.minimizeToTray}
                onChange={(e) => setSet({ minimizeToTray: e.target.checked })}
                className="accent-[#FF8200] w-4 h-4"
              />
            </label>
          </div>

          <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
              Мягкое вечернее окно оценки дня
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--fg-3)' }}>
                  Начало
                </div>
                <input
                  type="time"
                  className="shd-inp tnum"
                  value={s.winStart}
                  onChange={(e) => e.target.value && setSet({ winStart: e.target.value })}
                />
              </div>
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--fg-3)' }}>
                  Конец
                </div>
                <input
                  type="time"
                  className="shd-inp tnum"
                  value={s.winEnd}
                  onChange={(e) => e.target.value && setSet({ winEnd: e.target.value })}
                />
              </div>
            </div>
            <label className="flex items-center gap-2.5 mt-3 text-xs cursor-pointer" style={{ color: 'var(--fg-2)' }}>
              <input
                type="checkbox"
                checked={s.retro}
                onChange={(e) => setSet({ retro: e.target.checked })}
                className="accent-[#FF8200]"
              />
              Показывать мягкую плашку, если вчерашний день не оценён
            </label>
          </div>

          <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
              Первый день недели
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSet({ weekStart: 1 })}
                className={s.weekStart === 1 ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
              >
                Понедельник
              </button>
              <button
                type="button"
                onClick={() => setSet({ weekStart: 0 })}
                className={s.weekStart === 0 ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
              >
                Воскресенье
              </button>
            </div>
          </div>
        </div>
      )}

      {section === 'sync' && (
        <div className="space-y-4">
          <div className="p-4" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Shield size={16} style={{ color: sync.on ? 'var(--bar-green)' : 'var(--orange)' }} />
                <span>
                  {sync.on
                    ? sync.status === 'busy'
                      ? 'Обмен данными…'
                      : sync.realtime
                        ? 'E2EE Realtime активен'
                        : 'E2EE включена'
                    : 'Синхронизация не подключена'}
                </span>
              </div>
              {sync.on && (
                <button type="button" className="btn-ghost text-xs py-1 px-3" onClick={() => scheduleSync(0)}>
                  <RefreshCw size={13} /> Синхр.
                </button>
              )}
            </div>
            {sync.st && (
              <div className="text-xs mt-2 tnum" style={{ color: 'var(--fg-2)' }}>
                Аккаунт: {String(sync.st.email || '—')} · Последний обмен: {formatDateTime(String(sync.st.last || ''))}
                {sync.pending > 0 ? ` · В очереди: ${sync.pending}` : ''}
              </div>
            )}
            {(sync.err || sync.fileErr) && (
              <div className="text-xs mt-2" style={{ color: 'var(--bar-red)' }}>
                {sync.err || sync.fileErr}
              </div>
            )}
          </div>

          {sync.on ? (
            <button
              type="button"
              className="btn-danger text-xs w-full"
              onClick={async () => {
                const ok = await ask({
                  title: 'Отключить синхронизацию?',
                  text: 'Локальные данные на этом устройстве останутся.',
                  ok: 'Отключить',
                  danger: true,
                });
                if (ok === true) {
                  disconnectSync();
                  toast('Синхронизация отключена');
                }
              }}
            >
              Отключить облачную синхронизацию на этом устройстве
            </button>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={authMode === 'signin' ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                >
                  Войти
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={authMode === 'signup' ? 'btn-amber text-xs py-2' : 'btn-ghost text-xs py-2'}
                >
                  Создать аккаунт
                </button>
              </div>
              <input
                className="shd-inp"
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                className="shd-inp"
                type="password"
                placeholder="Пароль (от 6 символов)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <input
                className="shd-inp"
                placeholder="Фраза шифрования AES-256-GCM (от 8 символов)"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doAuth();
                }}
              />
              <div className="text-xs f-read" style={{ color: 'var(--fg-3)' }}>
                Одна и та же фраза на Windows и Android. Все данные и фото шифруются на устройстве до отправки в Supabase.
              </div>
              {authInfo && (
                <div className="text-xs" style={{ color: 'var(--bar-green)' }}>
                  {authInfo}
                </div>
              )}
              {authErr && (
                <div className="text-xs" style={{ color: 'var(--bar-red)' }}>
                  {authErr}
                </div>
              )}
              <button
                type="button"
                disabled={authBusy || !email.trim() || password.length < 6 || phrase.length < 8}
                className="btn-amber w-full text-xs py-2.5"
                onClick={doAuth}
              >
                <Cloud size={14} /> {authBusy ? 'Подключение…' : authMode === 'signup' ? 'Создать и подключить' : 'Войти и синхронизировать'}
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'data' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
            {[
              ['Задачи', data.missions.length],
              ['Дневник', data.shards.length],
              ['Дни', Object.keys(data.ratings).length],
              ['Фокус', data.focus.sessions.length],
              ['Фото', imgInfo ? `${imgInfo.n} (${imgInfo.mb.toFixed(1)} МБ)` : '—'],
            ].map(([lbl, val]) => (
              <div key={String(lbl)} className="p-2.5" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
                <div className="tnum text-sm font-semibold">{val}</div>
                <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--fg-3)' }}>
                  {lbl}
                </div>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-3 gap-2">
            <button type="button" className="btn-amber text-xs py-2.5" onClick={doExportJson}>
              <Download size={14} /> Бэкап (.json)
            </button>
            <button type="button" className="btn-ghost text-xs py-2.5" onClick={doExportMarkdown}>
              <Download size={14} /> Дневник (.md)
            </button>
            <button type="button" className="btn-ghost text-xs py-2.5" onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> Импорт (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void doImportFile(f);
                e.target.value = '';
              }}
            />
          </div>

          <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <div className="text-xs mb-2" style={{ color: 'var(--fg-2)' }}>
              Автоматические локальные снимки (хранятся 7 дней)
            </div>
            <div className="space-y-1.5 max-h-[190px] overflow-y-auto shd-scroll">
              {snaps.map((sn) => (
                <div
                  key={sn.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}
                >
                  <div className="min-w-0">
                    <div className="tnum font-medium">{formatDateTime(sn.at)}</div>
                    <div className="truncate text-[11px]" style={{ color: 'var(--fg-3)' }}>
                      {sn.label || (sn.stats ? `Задач ${sn.stats.missions} · записей ${sn.stats.shards} · дней ${sn.stats.days}` : 'Снимок')}
                    </div>
                  </div>
                  {sn.kind !== 'broken' && (
                    <button type="button" className="btn-ghost text-[11px] py-1 px-2.5" onClick={() => restoreSnap(sn)}>
                      Вернуть
                    </button>
                  )}
                </div>
              ))}
              {!snaps.length && (
                <div className="text-xs py-2" style={{ color: 'var(--fg-3)' }}>
                  Снимков пока нет — создаются автоматически раз в день.
                </div>
              )}
            </div>
          </div>

          <div className="pt-3" style={{ borderTop: '1px solid var(--hair)' }}>
            <button type="button" className="btn-danger text-xs w-full" onClick={clearAll}>
              <Trash2 size={14} /> Очистить все данные
            </button>
          </div>
        </div>
      )}

      {section === 'updates' && (
        <div className="space-y-4">
          <div className="p-4" style={{ background: 'var(--row-bg)', border: '1px solid var(--hair)' }}>
            <div className="text-sm font-medium">Текущая версия: v{updState?.currentVersion || appVer}</div>
            <div className="text-xs mt-1" style={{ color: 'var(--fg-2)' }}>
              Платформа: {updState?.platform || 'web'} · Статус: {updState?.status || 'idle'}
              {updState?.lastCheckedAt ? ` · Проверка: ${formatDateRu(toDateKey(new Date(updState.lastCheckedAt)))}` : ''}
            </div>
            {updState?.error && (
              <div className="text-xs mt-2" style={{ color: 'var(--bar-red)' }}>
                {updState.error}
              </div>
            )}
            {updState?.status === 'downloading' && (
              <div className="mt-3">
                <div className="h-1.5" style={{ background: 'var(--hair)' }}>
                  <div className="h-full" style={{ width: `${updState.progress}%`, background: 'var(--orange-grad)' }} />
                </div>
                <div className="tnum text-[11px] mt-1">{updState.progress}%</div>
              </div>
            )}
          </div>
          {updater ? (
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-ghost text-xs flex-1"
                onClick={() => void updater.checkForUpdate()}
              >
                <RefreshCw size={14} /> Проверить обновления
              </button>
              {updState?.status === 'available' && (
                <button
                  type="button"
                  className="btn-amber text-xs flex-1"
                  onClick={() => void updater.installUpdate()}
                >
                  Установить v{updState.info?.version}
                </button>
              )}
            </div>
          ) : (
            <div className="text-xs" style={{ color: 'var(--fg-3)' }}>
              Автообновление доступно в нативных сборках Windows и Android.
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
