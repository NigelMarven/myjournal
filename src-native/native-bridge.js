/* Native bridge for MyJournal (Tauri v2: Windows + Android)
   Does NOT define window.claude so E2EE Supabase sync stays enabled. */
(function () {
  'use strict';

  var isTauri = !!(window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function');
  var invoke = isTauri
    ? function (cmd, args) { return window.__TAURI_INTERNALS__.invoke(cmd, args || {}); }
    : null;
  var android = window.MyJournalAndroid || null;
  var isAndroid = !!android || /Android/i.test(navigator.userAgent || '');

  // 1. Safe-area insets injected from Android native WindowInsets
  window.__myjournalSetInsets = function (topPx, bottomPx) {
    var root = document.documentElement;
    if (typeof topPx === 'number' && topPx >= 0) {
      root.style.setProperty('--native-inset-top', topPx + 'px');
    }
    if (typeof bottomPx === 'number' && bottomPx >= 0) {
      root.style.setProperty('--native-inset-bottom', bottomPx + 'px');
    }
  };

  // 2. Native WakeLock bridge for Android Focus Timer
  if (android && typeof android.setKeepScreenOn === 'function') {
    var activeLocks = 0;
    var nativeWakeLock = {
      request: function (type) {
        if (type && type !== 'screen') {
          return Promise.reject(new DOMException('Unsupported wake lock type', 'NotSupportedError'));
        }
        activeLocks++;
        try { android.setKeepScreenOn(true); } catch (e) {}
        var released = false;
        var sentinel = {
          released: false,
          type: 'screen',
          release: function () {
            if (released) return Promise.resolve();
            released = true;
            sentinel.released = true;
            activeLocks = Math.max(0, activeLocks - 1);
            if (activeLocks === 0) {
              try { android.setKeepScreenOn(false); } catch (e) {}
            }
            return Promise.resolve();
          },
          addEventListener: function () {},
          removeEventListener: function () {}
        };
        return Promise.resolve(sentinel);
      }
    };
    try {
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        get: function () { return nativeWakeLock; }
      });
    } catch (e) {}
  }

  // 3. Native Android Share bridge for MyJournal backup export (navigator.canShare / navigator.share)
  if (android && typeof android.shareFile === 'function') {
    var origCanShare = navigator.canShare ? navigator.canShare.bind(navigator) : null;
    var origShare = navigator.share ? navigator.share.bind(navigator) : null;

    navigator.canShare = function (data) {
      if (data && Array.isArray(data.files) && data.files.length > 0) return true;
      return origCanShare ? origCanShare(data) : false;
    };

    navigator.share = async function (data) {
      if (data && Array.isArray(data.files) && data.files.length > 0) {
        var file = data.files[0];
        var text = await file.text();
        var ok = android.shareFile(file.name || 'myjournal-backup.json', text, data.title || 'MyJournal · бэкап');
        if (!ok) {
          var err = new Error('Share cancelled');
          err.name = 'AbortError';
          throw err;
        }
        return;
      }
      if (origShare) return origShare(data);
    };
  }

  // 4. Intercept <a download="..."> blob downloads for native Save As (Windows) or Share (Android)
  if (isTauri || android) {
    var origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      var downloadName = this.getAttribute('download') || this.download;
      var href = this.getAttribute('href') || this.href || '';
      if (downloadName && href.indexOf('blob:') === 0) {
        var fname = downloadName;
        fetch(href)
          .then(function (r) { return r.text(); })
          .then(function (content) {
            if (android && typeof android.shareFile === 'function') {
              android.shareFile(fname, content, 'MyJournal · бэкап');
            } else if (invoke) {
              return invoke('save_backup_file', { filename: fname, content: content });
            }
          })
          .catch(function () {});
        return;
      }
      return origClick.apply(this, arguments);
    };
  }

  // 5. Android hardware/gesture Back button handler
  var lastBackAt = 0;
  var toastEl = null;
  var toastTimer = null;

  function showBackToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = [
        'position:fixed',
        'left:50%',
        'bottom:calc(28px + var(--native-inset-bottom, env(safe-area-inset-bottom, 0px)))',
        'transform:translateX(-50%)',
        'background:rgba(28,28,30,0.95)',
        'color:#fff',
        'border:1px solid rgba(255,255,255,0.14)',
        'padding:10px 16px',
        'border-radius:12px',
        'font:500 13px/1.3 Inter,system-ui,sans-serif',
        'z-index:2147483647',
        'pointer-events:none',
        'box-shadow:0 8px 24px rgba(0,0,0,0.55)',
        'transition:opacity .18s ease'
      ].join(';');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.style.opacity = '0';
    }, 1800);
  }

  window.__myjournalHandleBack = function () {
    // 0. Allow v2 React app to handle modals / overlays / tab navigation directly
    if (typeof window.__mjAppHandleBack === 'function' && window.__mjAppHandleBack()) {
      lastBackAt = 0;
      return true;
    }

    // 1. Close topmost modal if open (app.js listens for Escape on .modal-bg)
    var modals = document.querySelectorAll('.modal-bg');
    if (modals.length > 0) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }

    // 2. If user is on a secondary tab and bottom nav is unobstructed, navigate back to the home tab
    var homeBtn = document.querySelector('nav.nav .nav-b');
    if (homeBtn && !homeBtn.classList.contains('on') && homeBtn.offsetParent !== null) {
      var rect = homeBtn.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        var topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (topEl && (topEl === homeBtn || homeBtn.contains(topEl))) {
          lastBackAt = 0;
          homeBtn.click();
          return true;
        }
      }
    }

    // 3. Double-press back to minimize/background the app cleanly
    var now = Date.now();
    if (now - lastBackAt < 2000) {
      lastBackAt = 0;
      if (toastEl) toastEl.style.opacity = '0';
      if (android && typeof android.moveToBackground === 'function') {
        android.moveToBackground();
        return true;
      }
      return false;
    }
    lastBackAt = now;
    showBackToast('Нажмите ещё раз, чтобы свернуть');
    return true;
  };

  // 6. Desktop keyboard shortcuts (F11 fullscreen)
  if (isTauri && !isAndroid) {
    window.addEventListener('keydown', function (e) {
      if (e.key === 'F11') {
        e.preventDefault();
        invoke('toggle_fullscreen').catch(function () {});
      }
    });
  }

  // 7. Native 60 FPS Android Gyroscope receiver -> forwards to HoloStage callback
  window.__myjournalGyro = function (rollDeg, pitchDeg) {
    if (typeof window.__mjOnNativeGyro === 'function') {
      try {
        window.__mjOnNativeGyro(rollDeg, pitchDeg);
      } catch (e) {}
    }
  };

  // 8. Unified Native API surface (Notifications, Windows Tray, Platform Info)
  var isWindows = isTauri && !isAndroid;
  window.__mjNative = {
    isTauri: isTauri,
    isAndroid: isAndroid,
    isWindows: isWindows,
    requestNotifyPermission: function () {
      if (android && typeof android.requestNotificationPermission === 'function') {
        try {
          return Promise.resolve(!!android.requestNotificationPermission());
        } catch (e) {
          return Promise.resolve(false);
        }
      }
      if (isWindows) {
        return Promise.resolve(true);
      }
      if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
        if (Notification.permission === 'granted') return Promise.resolve(true);
        if (Notification.permission === 'denied') return Promise.resolve(false);
        return Notification.requestPermission()
          .then(function (p) { return p === 'granted'; })
          .catch(function () { return false; });
      }
      return Promise.resolve(false);
    },
    notify: function (title, body) {
      var t = String(title || 'MyJournal');
      var b = String(body || '');
      if (android && typeof android.showNotification === 'function') {
        try {
          return Promise.resolve(!!android.showNotification(t, b));
        } catch (e) {
          return Promise.resolve(false);
        }
      }
      if (isWindows && invoke) {
        return invoke('send_native_notification', { title: t, body: b })
          .then(function (ok) { return !!ok; })
          .catch(function () { return false; });
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(t, { body: b });
          return Promise.resolve(true);
        } catch (e) {
          return Promise.resolve(false);
        }
      }
      return Promise.resolve(false);
    },
    setTrayTooltip: function (text) {
      if (isWindows && invoke) {
        return invoke('set_tray_tooltip', { text: String(text || 'MyJournal 2.0') }).catch(function () {});
      }
      return Promise.resolve();
    },
    setMinimizeToTray: function (enabled) {
      if (isWindows && invoke) {
        return invoke('set_minimize_to_tray', { enabled: !!enabled }).catch(function () {});
      }
      return Promise.resolve();
    }
  };
})();
