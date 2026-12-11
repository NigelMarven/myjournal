/* MyJournal GitHub Releases Updater (Windows portable .exe + Android .apk) */
(function () {
  'use strict';

  var REPO_KEY = 'myjournal.updater.repo';
  var LAST_CHECK_KEY = 'myjournal.updater.lastCheck';
  var DEFAULT_REPO = 'NigelMarven/myjournal';

  var subs = new Set();
  var state = {
    repo: loadRepo(),
    currentVersion: window.MJ_APP_VERSION || '1.0.0',
    platform: detectPlatform(),
    status: 'idle', // idle | checking | available | up-to-date | downloading | installing | error
    progress: 0,
    downloaded: 0,
    total: 0,
    info: null,
    error: '',
    lastCheckedAt: loadLastCheck()
  };

  function detectPlatform() {
    if (window.MyJournalAndroid || /Android/i.test(navigator.userAgent || '')) return 'android';
    if (window.__TAURI_INTERNALS__) return 'windows';
    return 'web';
  }

  function loadRepo() {
    try { return localStorage.getItem(REPO_KEY) || DEFAULT_REPO; } catch (_) { return DEFAULT_REPO; }
  }

  function loadLastCheck() {
    try { return localStorage.getItem(LAST_CHECK_KEY) || ''; } catch (_) { return ''; }
  }

  function normalizeRepo(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, '');
    s = s.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    var parts = s.split('/').filter(Boolean);
    if (parts.length < 2) return '';
    return parts[0] + '/' + parts[1];
  }

  function parseSemver(v) {
    var clean = String(v || '0.0.0').trim().replace(/^v/i, '').split('-')[0];
    var parts = clean.split('.').map(function (x) { return parseInt(x, 10) || 0; });
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }

  function isNewer(remote, local) {
    var a = parseSemver(remote);
    var b = parseSemver(local);
    for (var i = 0; i < 3; i++) {
      if (a[i] > b[i]) return true;
      if (a[i] < b[i]) return false;
    }
    return false;
  }

  function notify() {
    subs.forEach(function (fn) {
      try { fn(); } catch (_) {}
    });
  }

  function setState(patch) {
    Object.assign(state, patch);
    notify();
  }

  function setRepo(raw) {
    var norm = normalizeRepo(raw);
    try {
      if (norm) localStorage.setItem(REPO_KEY, norm);
      else localStorage.removeItem(REPO_KEY);
    } catch (_) {}
    setState({ repo: norm, error: '' });
    return norm;
  }

  // Native progress & status callbacks from Rust (Windows) or Kotlin (Android)
  window.__myjournalUpdateProgress = function (pct, downloaded, total) {
    setState({
      status: 'downloading',
      progress: Math.max(0, Math.min(100, Number(pct) || 0)),
      downloaded: Number(downloaded) || 0,
      total: Number(total) || 0
    });
  };

  window.__myjournalUpdateStatus = function (st, msg) {
    if (st === 'error') {
      setState({ status: 'error', error: msg || 'Ошибка установки обновления' });
    } else if (st === 'installing') {
      setState({ status: 'installing', progress: 100, error: '' });
    } else if (st === 'permission') {
      setState({ status: 'available', error: msg || 'Разреши установку из этого источника в настройках Android — после возврата установка продолжится автоматически' });
    } else if (st === 'done') {
      setState({ status: 'idle', progress: 0, error: '' });
    }
  };

  function isAllowedDownloadUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      var u = new URL(rawUrl);
      if (u.protocol !== 'https:') return false;
      var host = u.hostname.toLowerCase();
      return host === 'github.com' || host.endsWith('.githubusercontent.com');
    } catch (_) {
      return false;
    }
  }

  function parseSha256ForAsset(text, assetName) {
    if (!text || !assetName) return '';
    var target = assetName.toLowerCase();
    var lines = String(text).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
      if (m) {
        var name = m[2].trim().replace(/^.*[\\/]/, '').toLowerCase();
        if (name === target) return m[1].toLowerCase();
      }
    }
    return '';
  }

  async function fetchJsonWithTimeout(url, opts, timeoutMs) {
    var ms = timeoutMs || 15000;
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctrl = new AbortController();
    var t = setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, ms);
    try {
      return await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
    } finally {
      clearTimeout(t);
    }
  }

  async function checkForUpdate(repoOverride) {
    var repo = repoOverride !== undefined ? normalizeRepo(repoOverride) : state.repo;
    if (!repo) {
      setState({ status: 'error', error: 'Укажи GitHub-репозиторий в формате owner/repo' });
      return null;
    }
    if (repo !== state.repo) setRepo(repo);
    setState({ status: 'checking', error: '' });

    try {
      var resp = await fetchJsonWithTimeout('https://api.github.com/repos/' + repo + '/releases/latest', {
        headers: { 'Accept': 'application/vnd.github+json' }
      }, 15000);
      if (resp.status === 404) {
        throw new Error('Релизы не найдены — проверь имя репозитория (' + repo + ') и наличие опубликованного Release');
      }
      if (!resp.ok) {
        throw new Error('GitHub ответил ошибкой ' + resp.status);
      }
      var rel = await resp.json();
      var latestTag = String(rel.tag_name || rel.name || '').trim();
      var latestVer = latestTag.replace(/^v/i, '');
      var assets = Array.isArray(rel.assets) ? rel.assets : [];

      var asset = null;
      if (state.platform === 'android') {
        asset = assets.find(function (a) { return /^myjournal.*\.apk$/i.test(a.name || ''); })
          || assets.find(function (a) { return /\.apk$/i.test(a.name || ''); });
      } else {
        asset = assets.find(function (a) { return /^myjournal.*\.exe$/i.test(a.name || ''); })
          || assets.find(function (a) { return /\.exe$/i.test(a.name || ''); });
      }

      var downloadUrl = (asset && isAllowedDownloadUrl(asset.browser_download_url)) ? asset.browser_download_url : '';
      var sha256 = '';
      if (asset && downloadUrl) {
        var sumsAsset = assets.find(function (a) { return /^sha256sums(\.txt)?$/i.test(a.name || ''); });
        if (sumsAsset && isAllowedDownloadUrl(sumsAsset.browser_download_url)) {
          try {
            var sumsResp = await fetchJsonWithTimeout(sumsAsset.browser_download_url, {}, 10000);
            if (sumsResp.ok) {
              sha256 = parseSha256ForAsset(await sumsResp.text(), asset.name);
            }
          } catch (_) {}
        }
      }

      var hasUpdate = isNewer(latestVer, state.currentVersion);
      var nowIso = new Date().toISOString();
      try { localStorage.setItem(LAST_CHECK_KEY, nowIso); } catch (_) {}

      var info = {
        currentVersion: state.currentVersion,
        latestVersion: latestVer || latestTag,
        tag: latestTag,
        notes: String(rel.body || '').trim(),
        publishedAt: rel.published_at || '',
        htmlUrl: rel.html_url || ('https://github.com/' + repo + '/releases/latest'),
        assetName: asset ? asset.name : '',
        assetSize: asset ? asset.size : 0,
        downloadUrl: downloadUrl,
        sha256: sha256
      };

      setState({
        status: hasUpdate ? 'available' : 'up-to-date',
        info: info,
        lastCheckedAt: nowIso,
        error: ''
      });
      return info;
    } catch (e) {
      setState({
        status: 'error',
        error: (e && e.message) ? e.message : 'Не удалось проверить обновления'
      });
      return null;
    }
  }

  async function installUpdate() {
    var info = state.info;
    if (!info || !info.downloadUrl) {
      setState({
        status: 'error',
        error: state.platform === 'android'
          ? 'В релизе не найден файл .apk'
          : 'В релизе не найден файл .exe'
      });
      return false;
    }

    if (!isAllowedDownloadUrl(info.downloadUrl)) {
      setState({
        status: 'error',
        error: 'Ссылка на обновление должна вести на github.com по HTTPS'
      });
      return false;
    }

    setState({ status: 'downloading', progress: 0, downloaded: 0, total: info.assetSize || 0, error: '' });

    try {
      if (state.platform === 'android' && window.MyJournalAndroid && typeof window.MyJournalAndroid.downloadAndInstallApk === 'function') {
        var started = window.MyJournalAndroid.downloadAndInstallApk(
          info.downloadUrl,
          info.assetName || 'MyJournal.apk',
          info.sha256 || ''
        );
        if (!started) throw new Error('Не удалось запустить загрузку APK');
        return true;
      }

      if (state.platform === 'windows' && window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
        await window.__TAURI_INTERNALS__.invoke('install_windows_update', {
          url: info.downloadUrl,
          expectedSha256: info.sha256 || null
        });
        setState({ status: 'installing', progress: 100 });
        return true;
      }

      window.open(info.downloadUrl, '_blank');
      setState({ status: 'available' });
      return true;
    } catch (e) {
      setState({
        status: 'error',
        error: (e && e.message) ? String(e.message) : 'Не удалось установить обновление'
      });
      return false;
    }
  }

  function formatSize(bytes) {
    if (!bytes) return '';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' МБ';
    return Math.round(bytes / 1024) + ' КБ';
  }

  // Silent auto-check on launch for native Windows/Android builds if repo is configured
  setTimeout(function () {
    if (state.platform !== 'web' && state.repo && navigator.onLine !== false && state.status === 'idle') {
      checkForUpdate(state.repo).catch(function () {});
    }
  }, 4500);

  window.__MJ_UPDATER = {
    getState: function () { return Object.assign({}, state); },
    subscribe: function (fn) {
      subs.add(fn);
      return function () { subs.delete(fn); };
    },
    setRepo: setRepo,
    normalizeRepo: normalizeRepo,
    checkForUpdate: checkForUpdate,
    installUpdate: installUpdate,
    formatSize: formatSize
  };
})();
