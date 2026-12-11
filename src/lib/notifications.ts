export interface NativeBridgeApi {
  isTauri: boolean;
  isAndroid: boolean;
  isWindows: boolean;
  requestNotifyPermission: () => Promise<boolean>;
  notify: (title: string, body: string) => Promise<boolean>;
  setTrayTooltip: (text: string) => Promise<void>;
  setMinimizeToTray: (enabled: boolean) => Promise<void>;
}

export function getNativeBridge(): NativeBridgeApi | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { __mjNative?: NativeBridgeApi }).__mjNative || null;
}

export function sendNotification(title: string, body: string, enabled = true): Promise<boolean> {
  if (!enabled) return Promise.resolve(false);
  const api = getNativeBridge();
  if (api) return api.notify(title, body);
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }
  return Promise.resolve(false);
}

export function requestNotifyPermission(): Promise<boolean> {
  const api = getNativeBridge();
  if (api) return api.requestNotifyPermission();
  if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
    if (Notification.permission === 'granted') return Promise.resolve(true);
    if (Notification.permission === 'denied') return Promise.resolve(false);
    return Notification.requestPermission()
      .then((p) => p === 'granted')
      .catch(() => false);
  }
  return Promise.resolve(false);
}

export function syncTrayTooltip(text: string): void {
  const api = getNativeBridge();
  if (api) void api.setTrayTooltip(text);
}

export function syncMinimizeToTray(enabled: boolean): void {
  const api = getNativeBridge();
  if (api) void api.setMinimizeToTray(enabled);
}
