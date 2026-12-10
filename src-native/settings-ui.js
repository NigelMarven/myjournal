/* Unified Settings UI components for MyJournal:
   - Section 05: Supabase E2EE Cloud Sync (Sign In / Sign Up + Realtime status)
   - Section 06: App Updates via GitHub Releases (1-click Windows/Android updater) */
(function () {
  'use strict';

  window.__MJ_UI = {
    createComponents: function (deps) {
      var React = window.React;
      var useState = React.useState;
      var useEffect = React.useEffect;
      var h = React.createElement;

      var sl = deps.sl;
      var sn = deps.sn;
      var un = deps.un;
      var pn = deps.pn;
      var nn = deps.nn;
      var Ta = deps.Ta;
      var Ia = deps.Ia;
      var Xa = deps.Xa;
      var Qa = deps.Qa;
      var Ya = deps.Ya;
      var Ja = deps.Ja;
      var Oa = deps.Oa;
      var Ba = deps.Ba;
      var rt = deps.rt;
      var He = deps.He;
      var icons = deps.icons; // { ce, oe, le, warn, dl }

      var SB = window.__MJ_SUPABASE;

      function SupabaseSyncModal(props) {
        var onClose = props.onClose;
        var ctx = nn();
        var ask = ctx.ask;
        var toast = ctx.toast;
        var prev = Ia.st;

        var modeState = useState('signin');
        var mode = modeState[0], setMode = modeState[1];

        var formState = useState({
          url: (prev && prev.provider === 'supabase' && prev.url) ? prev.url : SB.DEFAULT_URL,
          anonKey: (prev && prev.provider === 'supabase' && prev.anonKey) ? prev.anonKey : SB.DEFAULT_KEY,
          email: prev ? (prev.email || '') : '',
          password: '',
          phrase: ''
        });
        var form = formState[0], setForm = formState[1];

        var advState = useState(false);
        var showAdv = advState[0], setShowAdv = advState[1];

        var busyState = useState(false);
        var busy = busyState[0], setBusy = busyState[1];

        var errState = useState('');
        var errMsg = errState[0], setErrMsg = errState[1];

        var infoState = useState('');
        var infoMsg = infoState[0], setInfoMsg = infoState[1];

        var patch = function (p) { setForm(function (cur) { return Object.assign({}, cur, p); }); };
        var canSubmit = form.email.trim() && form.password.length >= 6 && form.phrase.length >= 8 && form.url.trim() && form.anonKey.trim();

        var submit = async function () {
          if (!canSubmit || busy) return;
          setBusy(true);
          setErrMsg('');
          setInfoMsg('');
          try {
            var res = await Xa({
              url: form.url,
              anonKey: form.anonKey,
              email: form.email,
              password: form.password,
              phrase: form.phrase,
              mode: mode
            });
            var strategy = res.same ? 'resume' : (res.empty ? 'push' : null);
            if (!strategy) {
              var ans = await ask({
                title: 'В облаке уже есть данные',
                text: 'Это устройство подключается к аккаунту впервые.\n\n«Взять из облака» — данные на этом устройстве заменятся облачными (удобно для нового устройства).\n\n«Объединить» — записи с обеих сторон сольются, при совпадении приоритет у облака.',
                ok: 'Взять из облака',
                extra: 'Объединить'
              });
              if (ans === true) strategy = 'replace';
              else if (ans === 'extra') strategy = 'merge';
              else { setBusy(false); return; }
            }
            await Qa(res.st, strategy);
            rt('save');
            toast(strategy === 'replace' ? 'Данные загружены из облака' : 'Облачная синхронизация включена');
            onClose();
          } catch (e) {
            if (e && e.needConfirm) {
              rt('save');
              setInfoMsg(e.message);
              setMode('signin');
              setBusy(false);
              return;
            }
            rt('error');
            setErrMsg((e && e.message && /[а-я]/i.test(e.message)) ? e.message : 'Не удалось подключиться к Supabase');
            setBusy(false);
          }
        };

        var tabStyle = function (active) {
          return {
            flex: 1,
            padding: '8px 10px',
            borderRadius: '10px',
            fontSize: '12.5px',
            fontWeight: 600,
            background: active ? 'rgba(255,255,255,0.12)' : 'transparent',
            color: active ? '#fff' : 'rgba(255,255,255,0.52)',
            border: active ? '1px solid rgba(255,255,255,0.18)' : '1px solid transparent',
            cursor: 'pointer'
          };
        };

        return h(
          un,
          {
            onClose: busy ? null : onClose,
            title: 'Облачная синхронизация',
            footer: h(
              sn,
              { className: 'w-full', icon: icons.oe, disabled: !canSubmit || busy, onClick: submit, snd: 'none' },
              busy ? (mode === 'signup' ? 'Создание аккаунта…' : 'Подключение…') : (mode === 'signup' ? 'Создать аккаунт' : 'Войти и синхронизировать')
            )
          },
          h(
            'div',
            { style: { display: 'flex', gap: '6px', padding: '4px', borderRadius: '12px', background: 'rgba(255,255,255,0.04)', marginBottom: '12px' } },
            h('button', { type: 'button', style: tabStyle(mode === 'signin'), onClick: function () { rt('tab'); setMode('signin'); setErrMsg(''); } }, 'Войти'),
            h('button', { type: 'button', style: tabStyle(mode === 'signup'), onClick: function () { rt('tab'); setMode('signup'); setErrMsg(''); } }, 'Создать аккаунт')
          ),
          h(
            pn,
            { label: 'Email' },
            h('input', {
              className: 'inp',
              type: 'email',
              name: 'email',
              autoComplete: 'username',
              autoCapitalize: 'off',
              placeholder: 'you@example.com',
              value: form.email,
              onChange: function (e) { patch({ email: e.target.value }); }
            })
          ),
          h(
            pn,
            { label: 'Пароль (от 6 символов)' },
            h('input', {
              className: 'inp',
              type: 'password',
              name: 'password',
              autoComplete: mode === 'signup' ? 'new-password' : 'current-password',
              value: form.password,
              onChange: function (e) { patch({ password: e.target.value }); }
            })
          ),
          h(
            pn,
            { label: 'Фраза шифрования (E2EE)' },
            h('input', {
              className: 'inp',
              autoComplete: 'off',
              autoCapitalize: 'off',
              autoCorrect: 'off',
              spellCheck: false,
              placeholder: 'Минимум 8 символов',
              value: form.phrase,
              onChange: function (e) { patch({ phrase: e.target.value }); },
              onKeyDown: function (e) { if (e.key === 'Enter') submit(); }
            }),
            h(
              'div',
              { className: 'text-[12px] text-white/45 f-read mt-1.5 leading-snug' },
              'Одна и та же фраза на Windows и Android. Все данные и фото шифруются на устройстве (AES-256-GCM) до отправки в Supabase. Запиши её: восстановить забытую фразу невозможно.'
            )
          ),
          h(
            'div',
            { className: 'mt-2 mb-2' },
            h(
              'button',
              {
                type: 'button',
                onClick: function () { setShowAdv(function (v) { return !v; }); },
                style: { background: 'none', border: 'none', padding: 0, color: 'rgba(255,255,255,0.45)', fontSize: '11.5px', cursor: 'pointer', textDecoration: 'underline' }
              },
              showAdv ? 'Скрыть параметры сервера Supabase' : 'Свой проект Supabase (по умолчанию уже настроен)'
            )
          ),
          showAdv && h(
            React.Fragment,
            null,
            h(
              pn,
              { label: 'Supabase URL' },
              h('input', {
                className: 'inp',
                inputMode: 'url',
                autoCapitalize: 'off',
                autoCorrect: 'off',
                spellCheck: false,
                value: form.url,
                onChange: function (e) { patch({ url: e.target.value }); }
              })
            ),
            h(
              pn,
              { label: 'Publishable / Anon Key' },
              h('input', {
                className: 'inp',
                autoCapitalize: 'off',
                autoCorrect: 'off',
                spellCheck: false,
                value: form.anonKey,
                onChange: function (e) { patch({ anonKey: e.target.value }); }
              })
            )
          ),
          infoMsg && h('div', { className: 'text-[13px] f-read leading-snug mt-2', style: { color: '#59FF00' } }, infoMsg),
          errMsg && h('div', { className: 'text-[13px] f-read leading-snug mt-2', style: { color: '#FF4D4D' } }, errMsg)
        );
      }

      function SupabaseSyncCard(props) {
        var n = props.n;
        var ctx = nn();
        var ask = ctx.ask;
        var toast = ctx.toast;
        var r = Ta();
        var modalState = useState(false);
        var open = modalState[0], setOpen = modalState[1];

        if (!r.ok) return null;
        var st = r.st;
        var fileErr = (r.on && SB && typeof SB.getFileSyncError === 'function') ? SB.getFileSyncError() : '';
        var isWarn = r.status === 'error' || r.status === 'auth' || r.status === 'hold' || !!fileErr || (st && !r.on);
        var color = st ? (isWarn ? 'var(--warn)' : '#59FF00') : 'rgba(255,255,255,.5)';
        var rtLive = r.on && SB && SB.isRealtimeConnected();

        var label = st
          ? (r.on
              ? (r.status === 'busy'
                  ? 'ОБМЕН ДАННЫМИ…'
                  : r.status === 'error'
                    ? 'ОШИБКА СВЯЗИ'
                    : r.status === 'hold'
                      ? 'ОСТАНОВЛЕНА'
                      : r.status === 'offline'
                        ? 'НЕТ СЕТИ'
                        : (rtLive ? 'ОНЛАЙН · REALTIME' : 'ПОДКЛЮЧЕНА'))
              : 'НУЖЕН ВХОД')
          : 'ОТКЛЮЧЕНА';

        return h(
          React.Fragment,
          null,
          h(
            sl,
            { n: n, title: 'Облачная синхронизация', icon: icons.ce },
            h('div', { className: 'f-mono text-[11px] tracking-wider mb-1', style: { color: color } }, '● SUPABASE E2EE: ', label),
            st && h('div', { className: 'f-mono text-[11px] text-white/55 mb-1 truncate' }, 'АККАУНТ: ', st.email || '—'),
            st && h(
              'div',
              { className: 'f-mono text-[11px] text-white/45 mb-2' },
              'ПОСЛЕДНИЙ ОБМЕН: ',
              st.last ? He(st.last) : '—',
              r.pending ? (' · В ОЧЕРЕДИ: ' + r.pending) : ''
            ),
            r.err && h('div', { className: 'text-[12.5px] f-read mb-2', style: { color: 'var(--warn)' } }, r.err),
            !r.err && fileErr && h('div', { className: 'text-[12.5px] f-read mb-2', style: { color: 'var(--warn)' } }, 'Фото: ', fileErr),
            h(
              'div',
              { className: 'text-[12px] text-white/45 f-read mt-1 mb-3 leading-snug' },
              st
                ? 'Миссии, дневник, оценки, фокус, таймеры, настройки и фото синхронизируются между Windows и Android в реальном времени. В облаке хранится только шифр.'
                : 'Войди или создай аккаунт — данные и фото будут автоматически синхронизироваться между Windows и Android через Supabase со сквозным шифрованием.'
            ),
            h(
              'div',
              { className: 'grid gap-2' },
              r.status === 'hold' && h(sn, { icon: icons.warn, onClick: function () { Ia.holdAsked = false; Ia.app.hold(); } }, 'Решить, что делать'),
              r.on
                ? h(sn, { icon: icons.ce, onClick: function () { Ya(0); } }, 'Синхронизировать сейчас')
                : h(sn, { icon: icons.oe, onClick: function () { setOpen(true); } }, st ? 'Войти заново' : 'Подключить облако'),
              st && h(
                sn,
                {
                  variant: 'dark',
                  icon: icons.le,
                  onClick: async function () {
                    var confirmed = await ask({
                      title: 'Отключить синхронизацию?',
                      text: 'Данные на этом устройстве останутся, но перестанут обмениваться с облаком.' +
                        (r.pending ? ('\n\nНе отправлено изменений: ' + r.pending + '. Они останутся только здесь.') : ''),
                      ok: 'Отключить',
                      danger: !!r.pending
                    });
                    if (confirmed === true) {
                      Ja();
                      clearTimeout(Ia.timer);
                      clearTimeout(Ia.retry);
                      Ia.st = null;
                      Oa();
                      Ba('off', '');
                      toast('Синхронизация отключена');
                    }
                  }
                },
                'Отключить на этом устройстве'
              )
            )
          ),
          open && h(SupabaseSyncModal, { onClose: function () { setOpen(false); } })
        );
      }

      function UpdatesCard(props) {
        var n = props.n;
        var UPD = window.__MJ_UPDATER;
        var tickState = useState(0);
        var setTick = tickState[1];
        var repoInputState = useState(UPD ? UPD.getState().repo : '');
        var repoInput = repoInputState[0], setRepoInput = repoInputState[1];

        useEffect(function () {
          if (!UPD) return;
          return UPD.subscribe(function () { setTick(function (x) { return x + 1; }); });
        }, []);

        if (!UPD) return null;
        var st = UPD.getState();
        var platLabel = st.platform === 'android' ? 'Android APK' : (st.platform === 'windows' ? 'Windows Portable' : 'Web');
        var isBusy = st.status === 'checking' || st.status === 'downloading' || st.status === 'installing';

        var statusColor = st.status === 'available'
          ? '#59FF00'
          : st.status === 'error'
            ? 'var(--warn)'
            : st.status === 'downloading' || st.status === 'installing'
              ? '#4CB3FF'
              : 'rgba(255,255,255,.55)';

        var statusText = st.status === 'checking'
          ? 'ПРОВЕРКА GITHUB RELEASES…'
          : st.status === 'available' && st.info
            ? ('ДОСТУПНА ВЕРСИЯ v' + st.info.latestVersion)
            : st.status === 'up-to-date'
              ? ('АКТУАЛЬНАЯ ВЕРСИЯ · v' + st.currentVersion)
              : st.status === 'downloading'
                ? ('ЗАГРУЗКА ОБНОВЛЕНИЯ · ' + st.progress + '%')
                : st.status === 'installing'
                  ? (st.platform === 'windows' ? 'ПЕРЕЗАПУСК И УСТАНОВКА…' : 'ОТКРЫТИЕ УСТАНОВЩИКА ANDROID…')
                  : st.status === 'error'
                    ? 'ОШИБКА ПРОВЕРКИ'
                    : ('ТЕКУЩАЯ ВЕРСИЯ · v' + st.currentVersion);

        var handleCheck = function () {
          rt('click');
          UPD.checkForUpdate(repoInput);
        };

        var handleInstall = function () {
          rt('save');
          UPD.installUpdate();
        };

        return h(
          sl,
          { n: n, title: 'Обновления приложения', icon: icons.dl },
          h('div', { className: 'f-mono text-[11px] tracking-wider mb-1', style: { color: statusColor } }, '● ', statusText),
          h(
            'div',
            { className: 'f-mono text-[11px] text-white/45 mb-3' },
            'ПЛАТФОРМА: ', platLabel,
            st.lastCheckedAt ? (' · ПРОВЕРЕНО: ' + He(st.lastCheckedAt)) : ''
          ),
          h(
            pn,
            { label: 'GitHub репозиторий (owner/repo)' },
            h('input', {
              className: 'inp',
              autoCapitalize: 'off',
              autoCorrect: 'off',
              spellCheck: false,
              placeholder: 'NigelMarven/myjournal',
              value: repoInput,
              onChange: function (e) { setRepoInput(e.target.value); },
              onBlur: function () {
                var norm = UPD.setRepo(repoInput);
                if (norm) setRepoInput(norm);
              },
              onKeyDown: function (e) { if (e.key === 'Enter') handleCheck(); }
            }),
            h(
              'div',
              { className: 'text-[12px] text-white/45 f-read mt-1.5 leading-snug' },
              'При публикации нового релиза с файлами MyJournal.exe и MyJournal.apk приложение автоматически найдёт его и обновится без потери данных.'
            )
          ),
          st.info && st.status === 'available' && h(
            'div',
            {
              className: 'mt-3 mb-3 p-3 rounded-xl',
              style: { background: 'rgba(89,255,0,0.06)', border: '1px solid rgba(89,255,0,0.22)' }
            },
            h(
              'div',
              { className: 'f-mono text-[11px] mb-1', style: { color: '#59FF00' } },
              'НОВАЯ ВЕРСИЯ v', st.info.latestVersion,
              st.info.assetSize ? (' · ' + UPD.formatSize(st.info.assetSize)) : ''
            ),
            st.info.notes && h(
              'div',
              { className: 'text-[12.5px] text-white/75 f-read whitespace-pre-wrap leading-snug mt-1', style: { maxHeight: '140px', overflowY: 'auto' } },
              st.info.notes
            )
          ),
          (st.status === 'downloading' || st.status === 'installing') && h(
            'div',
            { className: 'mt-3 mb-3' },
            h(
              'div',
              { style: { width: '100%', height: '6px', borderRadius: '99px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' } },
              h('div', {
                style: {
                  width: st.progress + '%',
                  height: '100%',
                  borderRadius: '99px',
                  background: '#59FF00',
                  transition: 'width .15s ease'
                }
              })
            ),
            st.total > 0 && h(
              'div',
              { className: 'f-mono text-[10.5px] text-white/50 mt-1.5' },
              UPD.formatSize(st.downloaded), ' / ', UPD.formatSize(st.total)
            )
          ),
          st.error && h('div', { className: 'text-[12.5px] f-read mt-2 mb-2 leading-snug', style: { color: 'var(--warn)' } }, st.error),
          h(
            'div',
            { className: 'grid gap-2 mt-3' },
            st.status === 'available' && st.info && st.info.downloadUrl && h(
              sn,
              { icon: icons.dl, disabled: isBusy, onClick: handleInstall },
              'Скачать и установить v' + st.info.latestVersion
            ),
            h(
              sn,
              { variant: st.status === 'available' ? 'dark' : undefined, icon: icons.ce, disabled: isBusy, onClick: handleCheck },
              st.status === 'checking' ? 'Проверка…' : 'Проверить обновления'
            )
          )
        );
      }

      return {
        SupabaseSyncModal: SupabaseSyncModal,
        SupabaseSyncCard: SupabaseSyncCard,
        UpdatesCard: UpdatesCard
      };
    }
  };
})();
