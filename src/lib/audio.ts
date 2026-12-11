const state = { sound: true, haptics: true, ctx: null as AudioContext | null };

const VIB: Record<string, number | number[]> = {
  nav: 8,
  tab: 10,
  ok: [14, 36, 20],
  error: [55, 40, 55],
};

export function setAudioPrefs(sound: boolean, haptics: boolean) {
  state.sound = sound;
  state.haptics = haptics;
}

export function sfx(type: 'nav' | 'tab' | 'ok' | 'error' = 'nav') {
  if (state.haptics) {
    try {
      const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
      if ((!ua || ua.isActive) && navigator.vibrate) {
        navigator.vibrate(VIB[type] || 8);
      }
    } catch {
      /* ignore */
    }
  }

  if (!state.sound) return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!state.ctx) state.ctx = new AC();
    if (state.ctx.state === 'suspended') void state.ctx.resume();
    const ctx = state.ctx;
    const now = ctx.currentTime;

    const hit = (
      f1: number,
      f2: number,
      dur: number,
      vol: number,
      delay = 0,
      wave: OscillatorType = 'sine'
    ) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = wave;
      o.frequency.setValueAtTime(f1, now + delay);
      o.frequency.exponentialRampToValueAtTime(f2, now + delay + dur);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.exponentialRampToValueAtTime(vol, now + delay + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + delay);
      o.stop(now + delay + dur + 0.012);
    };

    if (type === 'tab') {
      hit(680, 420, 0.04, 0.028, 0, 'triangle');
      hit(1240, 980, 0.035, 0.022, 0.025, 'sine');
    } else if (type === 'ok') {
      hit(580, 880, 0.045, 0.03, 0, 'sine');
      hit(880, 1320, 0.065, 0.026, 0.045, 'sine');
    } else if (type === 'error') {
      hit(320, 190, 0.14, 0.045, 0, 'triangle');
    } else {
      hit(960, 520, 0.024, 0.02, 0, 'triangle');
    }
  } catch {
    /* ignore */
  }
}
