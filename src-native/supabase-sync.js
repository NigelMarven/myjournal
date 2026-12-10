/* MyJournal Supabase E2EE Sync Engine
   Works identically on Windows (Tauri WebView2) and Android (Tauri WebView).
   All items and images are encrypted client-side with AES-256-GCM before leaving the device. */
(function () {
  'use strict';

  var DEFAULT_URL = 'https://jhmgexyusmjbhvwdwuhb.supabase.co';
  var DEFAULT_KEY = 'sb_publishable_VrWahL_AFKkGy1T-Qcz_5A_G_u4urWw';

  var ws = null;
  var hbTimer = null;
  var reconnTimer = null;
  var reconnAttempt = 0;
  var msgRef = 1;
  var refreshPromise = null;
  var realtimeConnected = false;
  var connectGen = 0;
  var lastCtx = null;
  var fileSyncError = '';

  async function fetchWithTimeout(url, opts, timeoutMs) {
    var ms = timeoutMs || 25000;
    if (typeof AbortController === 'undefined') {
      return fetch(url, opts);
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      try { ctrl.abort(); } catch (_) {}
    }, ms);
    try {
      return await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  function cleanUrl(u) {
    var c = String(u || DEFAULT_URL).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(c)) c = 'https://' + c;
    return c;
  }

  function cleanKey(k) {
    return String(k || DEFAULT_KEY).trim();
  }

  function mapAuthError(msg, status) {
    var m = String(msg || '').toLowerCase();
    if (m.indexOf('invalid login credentials') >= 0 || m.indexOf('invalid_credentials') >= 0) {
      return 'Неверный email или пароль';
    }
    if (m.indexOf('email not confirmed') >= 0) {
      return 'Email ещё не подтверждён — открой письмо и перейди по ссылке';
    }
    if (m.indexOf('user already registered') >= 0 || m.indexOf('already been registered') >= 0) {
      return 'Этот email уже зарегистрирован — переключись на «Войти»';
    }
    if (m.indexOf('password should be at least') >= 0 || m.indexOf('weak_password') >= 0) {
      return 'Пароль слишком короткий (минимум 6 символов)';
    }
    if (m.indexOf('invalid email') >= 0 || m.indexOf('unable to validate email') >= 0) {
      return 'Проверь корректность email';
    }
    if (m.indexOf('rate limit') >= 0 || status === 429) {
      return 'Слишком много попыток — подожди немного и попробуй снова';
    }
    return msg ? ('Ошибка авторизации: ' + msg) : ('Сервер ответил ошибкой ' + status);
  }

  async function refreshSession(st, ctx) {
    if (!st || !st.refreshToken) {
      var e = new Error('auth');
      e.auth = true;
      throw e;
    }
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async function () {
      var url = cleanUrl(st.url);
      var key = cleanKey(st.anonKey);
      var r = await fetchWithTimeout(url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key
        },
        body: JSON.stringify({ refresh_token: st.refreshToken })
      }, 20000);
      if (!r.ok) {
        if (r.status === 400 || r.status === 401) {
          var err = new Error('auth');
          err.auth = true;
          throw err;
        }
        throw new Error('refresh ' + r.status);
      }
      var data = await r.json();
      st.token = data.access_token;
      if (data.refresh_token) st.refreshToken = data.refresh_token;
      st.tokenAt = Date.now();
      st.expiresAt = Date.now() + Math.max(300, (data.expires_in || 3600) - 90) * 1000;
      if (ctx && ctx.saveSt) ctx.saveSt();
      // Push updated token to active Realtime socket if open
      if (ws && ws.readyState === 1) {
        try {
          ws.send(JSON.stringify({
            topic: 'realtime:public:mj_items',
            event: 'access_token',
            payload: { access_token: st.token },
            ref: String(msgRef++)
          }));
        } catch (_) {}
      }
      return st.token;
    })();
    try {
      return await refreshPromise;
    } finally {
      refreshPromise = null;
    }
  }

  async function sbFetch(path, opts, st, ctx, retried) {
    var state = st || (ctx && ctx.Ia.st);
    if (!state || !state.token) {
      var e0 = new Error('auth');
      e0.auth = true;
      throw e0;
    }
    // Proactively refresh if expiring soon
    if (!retried && state.refreshToken && state.expiresAt && Date.now() >= state.expiresAt) {
      await refreshSession(state, ctx);
    }
    var url = cleanUrl(state.url);
    var key = cleanKey(state.anonKey);
    var headers = Object.assign({
      'apikey': key,
      'Authorization': 'Bearer ' + state.token
    }, (opts && opts.headers) || {});

    if (opts && opts.body && !(opts.body instanceof FormData) && !(opts.body instanceof Blob) && !(opts.body instanceof Uint8Array)) {
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
    }

    var fetchOpts = Object.assign({}, opts || {}, { headers: headers });
    var timeoutMs = fetchOpts.timeoutMs || 25000;
    delete fetchOpts.timeoutMs;
    var resp = await fetchWithTimeout(url + path, fetchOpts, timeoutMs);
    if (resp.status === 401 && !retried && state.refreshToken) {
      await refreshSession(state, ctx);
      return sbFetch(path, opts, state, ctx, true);
    }
    if (resp.status === 401) {
      var e1 = new Error('auth');
      e1.auth = true;
      throw e1;
    }
    return resp;
  }

  async function pull(st, cursor, ctx) {
    var cryptoKey = await ctx.importKey(st.key);
    var since = cursor ? new Date(Math.max(0, cursor - 5000)).toISOString() : null;
    var changes = [];
    var maxTs = cursor || 0;
    var pageSize = 500;

    for (var offset = 0; ; offset += pageSize) {
      var qs = 'select=id,d,updated_at&order=updated_at.asc,id.asc&limit=' + pageSize + '&offset=' + offset;
      if (since) qs += '&updated_at=gte.' + encodeURIComponent(since);
      var r = await sbFetch('/rest/v1/mj_items?' + qs, { method: 'GET' }, st, ctx);
      if (!r.ok) throw new Error('pull ' + r.status);
      var rows = await r.json();
      if (!Array.isArray(rows)) break;
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var ts = Date.parse(String(row.updated_at || ''));
        if (!isNaN(ts) && ts > maxTs) maxTs = ts;
        var parsed = null;
        try {
          parsed = JSON.parse(await ctx.decryptText(cryptoKey, row.d));
        } catch (_) {
          continue;
        }
        if (parsed && parsed.k && parsed.k[0] !== '_') {
          changes.push(parsed);
        }
      }
      if (rows.length < pageSize) break;
    }
    return { changes: changes, max: maxTs };
  }

  async function push(ctx) {
    var st = ctx.Ia.st;
    ctx.markDirty(ctx.Ia.app.get());
    var dirtyKeys = Object.keys(st.dirty);
    if (!dirtyKeys.length) return;

    var cryptoKey = await ctx.importKey(st.key);
    var map = ctx.flatten(ctx.Ia.app.get());
    var delCount = dirtyKeys.filter(function (k) { return !map.has(k); }).length;
    if (!ctx.Ia.okDel && delCount >= ctx.Ea && delCount / (map.size + delCount) >= ctx.va) {
      var holdErr = new Error('hold');
      holdErr.hold = delCount;
      throw holdErr;
    }

    for (var i = 0; i < dirtyKeys.length; i += 50) {
      var slice = dirtyKeys.slice(i, i + 50).map(function (k) {
        return { k: k, t: st.dirty[k] };
      });
      var batch = await Promise.all(slice.map(async function (item) {
        var payload = map.has(item.k)
          ? { k: item.k, t: item.t, v: map.get(item.k) }
          : { k: item.k, t: item.t, x: 1 };
        return {
          user_id: st.uid,
          id: ctx.hashKey(item.k),
          d: await ctx.encryptText(cryptoKey, JSON.stringify(payload))
        };
      }));

      var r = await sbFetch('/rest/v1/mj_items?on_conflict=user_id,id', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Prefer': 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify(batch)
      }, st, ctx);

      if (!r.ok) throw new Error('push ' + r.status);
      for (var j = 0; j < slice.length; j++) {
        if (st.dirty[slice[j].k] === slice[j].t) delete st.dirty[slice[j].k];
      }
      ctx.saveSt();
    }
    ctx.Ia.okDel = false;
  }

  async function syncFiles(ctx) {
    var Ia = ctx.Ia;
    if (Ia.filesBusy || !ctx.isOn()) return;
    Ia.filesBusy = true;
    var downloaded = 0;
    try {
      var st = Ia.st;
      var cryptoKey = await ctx.importKey(st.key);
      var refs = Array.from(new Set(
        ctx.collectImages(Ia.app.get()).filter(ctx.isIdb).map(function (s) { return s.slice(4); })
      ));
      var refSet = new Set(refs);
      var firstErr = null;

      for (var i = 0; i < refs.length; i++) {
        if (!ctx.isOn()) break;
        var imgId = refs[i];
        try {
          var localBlob = await ctx.idbGet(imgId);
          var remoteKey = ctx.hashKey('file:' + imgId);
          var objPath = '/storage/v1/object/mj-files/' + encodeURIComponent(st.uid) + '/' + encodeURIComponent(remoteKey + '.bin');

          if (localBlob) {
            if (st.files[imgId]) continue;
            var mimeBytes = ctx.encodeUtf8(localBlob.type || 'image/webp');
            if (mimeBytes.length > 255) mimeBytes = mimeBytes.subarray(0, 255);
            var rawBytes = new Uint8Array(await localBlob.arrayBuffer());
            var packed = new Uint8Array(1 + mimeBytes.length + rawBytes.length);
            packed[0] = mimeBytes.length;
            packed.set(mimeBytes, 1);
            packed.set(rawBytes, 1 + mimeBytes.length);
            var encBlob = new Blob([await ctx.encryptBytes(cryptoKey, packed)], { type: 'application/octet-stream' });

            var up = await sbFetch(objPath, {
              method: 'POST',
              timeoutMs: 60000,
              headers: {
                'Content-Type': 'application/octet-stream',
                'x-upsert': 'true'
              },
              body: encBlob
            }, st, ctx);
            if (!up.ok && up.status !== 409) throw new Error('file up ' + up.status);
            st.files[imgId] = 1;
            ctx.saveSt();
          } else if (!Ia.miss[imgId] || Date.now() - Ia.miss[imgId] > 600000) {
            var dl = await sbFetch(objPath, { method: 'GET', timeoutMs: 60000 }, st, ctx);
            if (dl.status === 404 || dl.status === 400) {
              Ia.miss[imgId] = Date.now();
              continue;
            }
            if (!dl.ok) throw new Error('file dl ' + dl.status);
            var dec = await ctx.decryptBytes(cryptoKey, new Uint8Array(await dl.arrayBuffer()));
            if (dec.length < 1) throw new Error('file corrupt');
            var mLen = dec[0];
            if (1 + mLen > dec.length) throw new Error('file corrupt');
            var mime = new TextDecoder().decode(dec.subarray(1, 1 + mLen));
            var blob = new Blob([dec.subarray(1 + mLen)], { type: mime || 'image/webp' });
            var thumb = null;
            try {
              thumb = await ctx.makeThumb(await ctx.decodeImg(blob));
            } catch (_) {}
            await ctx.idbPut([[imgId, blob], [imgId + '.t', thumb]]);
            st.files[imgId] = 1;
            ctx.saveSt();
            downloaded++;
          }
        } catch (fileErr) {
          if (fileErr && fileErr.auth) throw fileErr;
          if (!firstErr) firstErr = fileErr;
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[MyJournal] File sync error (' + imgId + '):', fileErr);
          }
        }
      }

      if (firstErr) {
        throw firstErr;
      }

      // Prune stale local tracking keys for deleted images once everything is clean
      if (st.files && !Object.keys(st.dirty || {}).length) {
        var pruned = false;
        var tracked = Object.keys(st.files);
        for (var k = 0; k < tracked.length; k++) {
          if (!refSet.has(tracked[k])) {
            delete st.files[tracked[k]];
            pruned = true;
          }
        }
        if (pruned) ctx.saveSt();
      }
      if (fileSyncError) {
        fileSyncError = '';
        ctx.setStatus(null);
      }
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[MyJournal] File sync error:', e);
      }
      var msg = (e && e.message) ? String(e.message) : '';
      if (msg.indexOf('file up 413') >= 0) {
        fileSyncError = 'Одно из фото слишком большое для загрузки в облако';
      } else if (msg.indexOf('file up') >= 0) {
        fileSyncError = 'Не удалось загрузить фото в облако (' + msg + ')';
      } else if (msg.indexOf('file dl') >= 0) {
        fileSyncError = 'Не удалось скачать фото из облака (' + msg + ')';
      } else if (msg.indexOf('file corrupt') >= 0) {
        fileSyncError = 'Повреждённый файл фото в облаке';
      } else {
        fileSyncError = 'Не удалось синхронизировать часть фото — повтор при следующем обмене';
      }
      ctx.setStatus(null);
    } finally {
      Ia.filesBusy = false;
      if (downloaded > 0) ctx.bumpImages();
    }
  }

  async function syncNow(ctx) {
    var Ia = ctx.Ia;
    if (!ctx.isOn() || !Ia.app) return;
    if (Ia.busy) {
      Ia.again = true;
      return;
    }
    if (navigator.onLine === false) {
      ctx.setStatus('offline', '');
      return;
    }
    Ia.busy = true;
    ctx.setStatus('busy');
    try {
      do {
        Ia.again = false;
        var res = await pull(Ia.st, Ia.st.cursor, ctx);
        if (res.changes.length) Ia.app.apply(res.changes);
        Ia.st.cursor = res.max;
        ctx.saveSt();
        await push(ctx);
      } while (Ia.again);
      Ia.st.last = new Date().toISOString();
      ctx.saveSt();
      Ia.fail = 0;
      ctx.setStatus('idle', '');
      if (!ws && ctx.isOn()) connectRealtime(ctx);
      syncFiles(ctx);
    } catch (e) {
      if (e && e.auth) {
        Ia.st.token = '';
        Ia.st.refreshToken = '';
        ctx.saveSt();
        disconnectRealtime(ctx);
        ctx.setStatus('auth', 'Сессия истекла — войди заново');
      } else if (e && e.hold) {
        Ia.hold = e.hold;
        ctx.setStatus('hold', 'Отправка остановлена: устройство удаляет ' + e.hold + ' ' + ctx.plural(e.hold, 'запись', 'записи', 'записей') + ' сразу');
        Ia.app.hold();
      } else {
        Ia.fail++;
        ctx.setStatus('error', navigator.onLine === false ? 'Нет сети' : 'Нет связи с облаком Supabase');
        clearTimeout(Ia.retry);
        Ia.retry = setTimeout(function () { syncNow(ctx); }, Math.min(300000, 5000 * Math.pow(2, Ia.fail)));
      }
    } finally {
      Ia.busy = false;
    }
  }

  function disconnectRealtime(ctx) {
    connectGen++;
    clearInterval(hbTimer);
    hbTimer = null;
    clearTimeout(reconnTimer);
    reconnTimer = null;
    realtimeConnected = false;
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); } catch (_) {}
      ws = null;
    }
    if (ctx && ctx.Ia) ctx.Ia.es = null;
  }

  function scheduleReconnect(ctx) {
    clearTimeout(reconnTimer);
    reconnTimer = null;
    if (!ctx || !ctx.isOn() || navigator.onLine === false) return;
    reconnAttempt = Math.min(reconnAttempt + 1, 5);
    var delay = Math.min(30000, 3000 * Math.pow(1.8, reconnAttempt - 1));
    reconnTimer = setTimeout(function () { connectRealtime(ctx); }, delay);
  }

  async function connectRealtime(ctx) {
    disconnectRealtime(ctx);
    lastCtx = ctx || lastCtx;
    if (!ctx || !ctx.isOn() || typeof WebSocket === 'undefined') return;
    var gen = connectGen;
    var st = ctx.Ia.st;

    // Ensure JWT is fresh before opening or reconnecting Realtime socket
    if (st.refreshToken && (!st.expiresAt || Date.now() >= st.expiresAt)) {
      try {
        await refreshSession(st, ctx);
      } catch (e) {
        if (gen !== connectGen) return;
        if (e && e.auth) {
          st.token = '';
          st.refreshToken = '';
          ctx.saveSt();
          disconnectRealtime(ctx);
          ctx.setStatus('auth', 'Сессия истекла — войди заново');
          return;
        }
        scheduleReconnect(ctx);
        return;
      }
      if (gen !== connectGen || !ctx.isOn()) return;
    }

    var url = cleanUrl(st.url).replace(/^http/i, 'ws');
    var key = cleanKey(st.anonKey);
    var wsUrl = url + '/realtime/v1/websocket?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0';

    var sock;
    try {
      sock = new WebSocket(wsUrl);
      ws = sock;
      ctx.Ia.es = sock;
    } catch (_) {
      scheduleReconnect(ctx);
      return;
    }

    sock.onopen = function () {
      if (gen !== connectGen) {
        try { sock.close(); } catch (_) {}
        return;
      }
      reconnAttempt = 0;
      var joinPayload = {
        topic: 'realtime:public:mj_items',
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { self: false },
            presence: { key: '' },
            postgres_changes: [
              { event: '*', schema: 'public', table: 'mj_items', filter: 'user_id=eq.' + st.uid }
            ]
          },
          access_token: st.token
        },
        ref: String(msgRef++)
      };
      try { sock.send(JSON.stringify(joinPayload)); } catch (_) {}
      clearInterval(hbTimer);
      hbTimer = setInterval(function () {
        if (ws === sock && sock.readyState === 1) {
          try {
            sock.send(JSON.stringify({
              topic: 'phoenix',
              event: 'heartbeat',
              payload: {},
              ref: String(msgRef++)
            }));
          } catch (_) {}
        }
      }, 25000);
    };

    sock.onmessage = function (ev) {
      if (gen !== connectGen) return;
      try {
        var msg = JSON.parse(ev.data);
        if (msg.event === 'phx_reply' && msg.topic === 'realtime:public:mj_items') {
          if (msg.payload && msg.payload.status === 'ok') {
            realtimeConnected = true;
            ctx.setStatus(null);
            ctx.scheduleSync(300);
          } else if (msg.payload && msg.payload.status === 'error') {
            realtimeConnected = false;
            ctx.setStatus(null);
            // Likely expired JWT or channel error: force token refresh on reconnect
            if (st.expiresAt) st.expiresAt = 0;
            try { sock.close(); } catch (_) {}
          }
        } else if (msg.event === 'postgres_changes') {
          ctx.scheduleSync(350);
        }
      } catch (_) {}
    };

    sock.onerror = function () {
      if (gen !== connectGen) return;
      realtimeConnected = false;
    };

    sock.onclose = function () {
      if (gen !== connectGen) return;
      clearInterval(hbTimer);
      hbTimer = null;
      realtimeConnected = false;
      ws = null;
      ctx.Ia.es = null;
      ctx.setStatus(null);
      scheduleReconnect(ctx);
    };
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', function () {
      if (lastCtx && lastCtx.isOn() && !ws) {
        reconnAttempt = 0;
        connectRealtime(lastCtx);
      }
    });
  }

  async function authenticate(params, ctx) {
    var url = cleanUrl(params.url);
    var key = cleanKey(params.anonKey);
    var email = String(params.email || '').trim().toLowerCase();
    var password = String(params.password || '');
    var phrase = String(params.phrase || '');
    var mode = params.mode === 'signup' ? 'signup' : 'signin';

    var endpoint = mode === 'signup' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password';
    var resp;
    try {
      resp = await fetchWithTimeout(url + endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key
        },
        body: JSON.stringify({ email: email, password: password })
      }, 20000);
    } catch (_) {
      throw new Error('Нет ответа от Supabase. Проверь интернет и адрес проекта');
    }

    var body = {};
    try { body = await resp.json(); } catch (_) {}

    if (!resp.ok) {
      throw new Error(mapAuthError(body.msg || body.error_description || body.error, resp.status));
    }

    // Handle Sign Up where email confirmation is required
    if (mode === 'signup') {
      var userObj = body.user || body;
      if (userObj && Array.isArray(userObj.identities) && userObj.identities.length === 0) {
        throw new Error('Этот email уже зарегистрирован — переключись на «Войти»');
      }
      if (!body.access_token) {
        var confirmErr = new Error('Аккаунт создан! Подтверди email по ссылке из письма, затем нажми «Войти».');
        confirmErr.needConfirm = true;
        throw confirmErr;
      }
    }

    var accessToken = body.access_token;
    var refreshToken = body.refresh_token || '';
    var uid = body.user && body.user.id;
    if (!accessToken || !uid) {
      throw new Error('Не удалось получить сессию от Supabase');
    }

    // Derive E2EE AES-256-GCM key via PBKDF2-SHA256 (310,000 iterations)
    var baseKey = await crypto.subtle.importKey('raw', ctx.encodeUtf8(phrase), 'PBKDF2', false, ['deriveBits']);
    var derived = new Uint8Array(await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt: ctx.encodeUtf8('cj2077:' + uid),
      iterations: 310000,
      hash: 'SHA-256'
    }, baseKey, 256));
    var keyB64 = ctx.toBase64(derived);

    var prev = ctx.Ia.st;
    var same = !!(prev && prev.uid === uid && cleanUrl(prev.url) === url && prev.key === keyB64 && prev.provider === 'supabase');
    var expiresAt = Date.now() + Math.max(300, (body.expires_in || 3600) - 90) * 1000;

    var st = same
      ? Object.assign({}, prev, {
          provider: 'supabase',
          url: url,
          anonKey: key,
          token: accessToken,
          refreshToken: refreshToken || prev.refreshToken || '',
          tokenAt: Date.now(),
          expiresAt: expiresAt
        })
      : {
          provider: 'supabase',
          url: url,
          anonKey: key,
          email: (body.user && body.user.email) || email,
          uid: uid,
          key: keyB64,
          token: accessToken,
          refreshToken: refreshToken,
          tokenAt: Date.now(),
          expiresAt: expiresAt,
          cursor: 0,
          local: {},
          dirty: {},
          files: {},
          last: ''
        };

    var cryptoKey = await ctx.importKey(keyB64);
    var checkId = ctx.hashRaw(uid + '|_check');

    var checkResp = await sbFetch(
      '/rest/v1/mj_items?select=id,d&id=eq.' + encodeURIComponent(checkId) + '&limit=1',
      { method: 'GET' },
      st,
      ctx
    );
    if (!checkResp.ok) throw new Error('Ошибка чтения таблицы mj_items (' + checkResp.status + ')');
    var checkRows = await checkResp.json();

    if (Array.isArray(checkRows) && checkRows.length > 0) {
      var ok = false;
      try {
        ok = (await ctx.decryptText(cryptoKey, checkRows[0].d)) === ctx.CHECK_MAGIC;
      } catch (_) {}
      if (!ok) {
        throw new Error('Неверная фраза шифрования. Она должна совпадать на всех устройствах');
      }
      return { st: st, empty: false, same: same };
    }

    var ins = await sbFetch('/rest/v1/mj_items?on_conflict=user_id,id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify([{
        user_id: uid,
        id: checkId,
        d: await ctx.encryptText(cryptoKey, ctx.CHECK_MAGIC)
      }])
    }, st, ctx);

    if (!ins.ok) throw new Error('Не удалось инициализировать хранилище (' + ins.status + ')');
    return { st: st, empty: true, same: same };
  }

  window.__MJ_SUPABASE = {
    DEFAULT_URL: DEFAULT_URL,
    DEFAULT_KEY: DEFAULT_KEY,
    isRealtimeConnected: function () { return realtimeConnected; },
    getFileSyncError: function () { return fileSyncError; },
    refreshSession: refreshSession,
    sbFetch: sbFetch,
    pull: pull,
    push: push,
    syncNow: syncNow,
    connectRealtime: connectRealtime,
    disconnectRealtime: disconnectRealtime,
    authenticate: authenticate
  };
})();
