import React, { useEffect, useRef } from 'react';

interface HoloStageProps {
  theme: 'dark' | 'light';
  tiltEnabled: boolean;
  glitchKey?: number;
  children: React.ReactNode;
}

interface DustMote {
  x: number;
  y: number;
  z: number; // 0.15 (far) .. 1.0 (near)
  vx: number;
  vy: number;
  r: number;
  a: number;
  phase: number;
}

export const HoloStage: React.FC<HoloStageProps> = ({
  theme,
  tiltEnabled,
  glitchKey = 0,
  children,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const rootWrapRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef(theme);
  const tiltRef = useRef(tiltEnabled);
  themeRef.current = theme;
  tiltRef.current = tiltEnabled;

  // Trigger brief ISAC projector pulse on canvas when tab switches
  const pulseRef = useRef(0);
  useEffect(() => {
    if (glitchKey > 0) pulseRef.current = 1;
  }, [glitchKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const rig = rigRef.current;
    if (!canvas || !rig) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Division 2 resting diegetic angle: subtly pitched toward the viewer from the right
    const REST_X_DESKTOP = -2.2;
    const REST_Y_DESKTOP = 0.55;

    const phys = {
      targetX: window.innerWidth < 768 ? 0 : REST_X_DESKTOP,
      targetY: window.innerWidth < 768 ? 0 : REST_Y_DESKTOP,
      curX: window.innerWidth < 768 ? 0 : REST_X_DESKTOP,
      curY: window.innerWidth < 768 ? 0 : REST_Y_DESKTOP,
      gyroBaseG: null as number | null,
      gyroBaseB: null as number | null,
      usingGyro: false,
      usingNativeGyro: false,
      t: 0,
    };

    const dust: DustMote[] = Array.from({ length: 64 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.15 + Math.random() * 0.85,
      vx: (Math.random() - 0.5) * 0.00018,
      vy: -0.00006 - Math.random() * 0.00016,
      r: 0.6 + Math.random() * 1.45,
      a: 0.14 + Math.random() * 0.52,
      phase: Math.random() * Math.PI * 2,
    }));

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const onPointerMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const hit = target?.closest?.('.shd-row, .shd-tile, .col-pane') as HTMLElement | null;
      if (hit) {
        const rect = hit.getBoundingClientRect();
        hit.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        hit.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }

      if (e.pointerType !== 'mouse' || phys.usingGyro || !tiltRef.current || prefersReduced) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      phys.targetX = REST_X_DESKTOP + nx * 4.4;
      phys.targetY = REST_Y_DESKTOP - ny * 2.8;
    };

    const onPointerLeave = () => {
      if (!phys.usingGyro) {
        phys.targetX = window.innerWidth < 768 ? 0 : REST_X_DESKTOP;
        phys.targetY = window.innerWidth < 768 ? 0 : REST_Y_DESKTOP;
      }
    };

    const applyGyroAngles = (rollDeg: number, pitchDeg: number) => {
      if (!tiltRef.current || prefersReduced) return;
      if (!Number.isFinite(rollDeg) || !Number.isFinite(pitchDeg)) return;
      phys.usingGyro = true;
      if (phys.gyroBaseG === null || phys.gyroBaseB === null) {
        phys.gyroBaseG = rollDeg;
        phys.gyroBaseB = pitchDeg;
      } else {
        // Soft posture tracking so holding the phone at any angle smoothly recenters
        phys.gyroBaseG += (rollDeg - phys.gyroBaseG) * 0.007;
        phys.gyroBaseB += (pitchDeg - phys.gyroBaseB) * 0.007;
      }
      const dg = Math.max(-24, Math.min(24, rollDeg - phys.gyroBaseG));
      const db = Math.max(-24, Math.min(24, pitchDeg - phys.gyroBaseB));
      phys.targetX = dg * 0.44;
      phys.targetY = -db * 0.34;
    };

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (phys.usingNativeGyro) return;
      if (e.gamma == null || e.beta == null) return;
      applyGyroAngles(e.gamma, e.beta);
    };

    const winWithGyro = window as unknown as {
      __mjOnNativeGyro?: (rollDeg: number, pitchDeg: number) => void;
    };
    winWithGyro.__mjOnNativeGyro = (rollDeg: number, pitchDeg: number) => {
      phys.usingNativeGyro = true;
      applyGyroAngles(rollDeg, pitchDeg);
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('deviceorientation', onOrientation);

    let raf = 0;
    const renderFrame = () => {
      phys.t += 0.016;
      pulseRef.current *= 0.88;
      const activeTilt = tiltRef.current && !prefersReduced;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isNarrow = w < 768;

      if (!activeTilt) {
        phys.targetX = 0;
        phys.targetY = 0;
      }

      // Snappy spring-damped motion
      phys.curX += (phys.targetX - phys.curX) * 0.095;
      phys.curY += (phys.targetY - phys.curY) * 0.095;

      // Feed normalized gyro/mouse specular coordinates to CSS for live holographic reflections!
      const gxPct = 50 + Math.max(-45, Math.min(45, phys.curX * 8.5));
      const gyPct = 50 - Math.max(-45, Math.min(45, phys.curY * 11));
      const rootEl = rootWrapRef.current?.parentElement;
      if (rootEl) {
        rootEl.style.setProperty('--gx', `${gxPct.toFixed(1)}%`);
        rootEl.style.setProperty('--gy', `${gyPct.toFixed(1)}%`);
        rootEl.style.setProperty('--tilt-x', `${phys.curX.toFixed(2)}`);
        rootEl.style.setProperty('--tilt-y', `${phys.curY.toFixed(2)}`);
      }

      if (activeTilt && (Math.abs(phys.curX) > 0.01 || Math.abs(phys.curY) > 0.01)) {
        if (isNarrow) {
          // On phones: perceptible 3D plane tilt driven by gyroscope while keeping touch/scroll rock-solid
          const clampedX = Math.max(-5.5, Math.min(5.5, phys.curX * 0.72));
          const clampedY = Math.max(-4.2, Math.min(4.2, phys.curY * 0.72));
          rig.style.transform = `rotateY(${clampedX.toFixed(3)}deg) rotateX(${clampedY.toFixed(3)}deg) scale(0.992)`;
        } else {
          rig.style.transform = `rotateY(${phys.curX.toFixed(3)}deg) rotateX(${phys.curY.toFixed(3)}deg) scale(0.978)`;
        }
      } else {
        rig.style.transform = 'none';
      }

      ctx.clearRect(0, 0, w, h);

      const isDark = themeRef.current === 'dark';
      const camShiftX = -phys.curX * (isNarrow ? 26 : 19);
      const camShiftY = phys.curY * (isNarrow ? 16 : 9);
      const horizon = h * (isNarrow ? 0.62 : 0.56) + camShiftY * 0.7;

      // 1. Subtle perspective radial projection rays on floor (Division 2 ISAC floor plane)
      const cols = isNarrow ? 14 : 26;
      const rows = isNarrow ? 12 : 16;
      const pulseBoost = pulseRef.current * 0.35;

      // Subtle floor horizon glow line
      const horGrad = ctx.createLinearGradient(0, horizon, w, horizon);
      if (isDark) {
        horGrad.addColorStop(0, 'rgba(255, 136, 16, 0.22)');
        horGrad.addColorStop(0.35, `rgba(255, 128, 0, ${(0.08 + pulseBoost * 0.2).toFixed(3)})`);
        horGrad.addColorStop(1, 'rgba(255, 128, 0, 0)');
      } else {
        horGrad.addColorStop(0, 'rgba(210, 95, 0, 0.14)');
        horGrad.addColorStop(0.5, 'rgba(210, 95, 0, 0.04)');
        horGrad.addColorStop(1, 'rgba(210, 95, 0, 0)');
      }
      ctx.fillStyle = horGrad;
      ctx.fillRect(0, horizon - 1, w, 1.5);

      // 2. Signature Division 2 double-beacon holographic dot floor (paired vertical amber markers!)
      for (let r = 1; r <= rows; r++) {
        const t = r / rows;
        const y = horizon + (h - horizon + 44) * Math.pow(t, 1.78);
        const spread = 0.46 + t * 1.62;
        const baseAlpha = (isDark ? 0.52 : 0.28) * Math.pow(t, 1.18);
        const scanWave = prefersReduced
          ? 0
          : Math.max(0, Math.sin(phys.t * 1.15 - r * 0.52)) * 0.22 + pulseBoost * Math.exp(-Math.abs(t - (1 - pulseRef.current)) * 5);

        for (let i = -cols / 2; i <= cols / 2; i++) {
          const x =
            w * 0.52 +
            camShiftX * (0.28 + t * 0.95) +
            (i / (cols / 2)) * (w * 0.72) * spread;
          if (x < -16 || x > w + 16) continue;

          // Fade slightly toward far edges for cinematic depth
          const edgeFade = 1 - Math.min(1, Math.abs(i / (cols / 2)) * 0.48);
          const a = Math.min(0.95, Math.max(0.03, (baseAlpha + scanWave * t) * edgeFade));

          const sz = 1.1 + t * 1.5;
          // Lower anchor dot
          ctx.fillStyle = isDark
            ? `rgba(255, 136, 12, ${a.toFixed(3)})`
            : `rgba(198, 86, 0, ${a.toFixed(3)})`;
          ctx.fillRect(x, y, sz, sz);

          // Upper paired micro-beacon (authentic Division 2 double-dot floor signature!)
          const pairGap = 3.2 + t * 5.8;
          ctx.fillStyle = isDark
            ? `rgba(255, 168, 66, ${(a * 0.62).toFixed(3)})`
            : `rgba(198, 86, 0, ${(a * 0.4).toFixed(3)})`;
          ctx.fillRect(x, y - pairGap, Math.max(1, sz * 0.8), Math.max(1, sz * 0.8));

          // Vertical faint holographic stem connecting every 2nd column in foreground
          if (r > 5 && i % 2 === 0) {
            ctx.fillStyle = isDark
              ? `rgba(255, 134, 10, ${(a * 0.18).toFixed(3)})`
              : `rgba(198, 86, 0, ${(a * 0.12).toFixed(3)})`;
            ctx.fillRect(x + sz * 0.3, y - pairGap, 0.8, pairGap);
          }
        }
      }

      // 3. Multi-depth floating golden embers / ISAC dust particles
      if (!prefersReduced) {
        for (const p of dust) {
          p.x = (p.x + p.vx + 1) % 1;
          p.y = (p.y + p.vy + 1) % 1;
          const px = p.x * w + camShiftX * p.z * 0.95;
          const py = p.y * h + camShiftY * p.z * 0.95;
          const flicker = 0.65 + 0.35 * Math.sin(phys.t * 2.4 + p.phase);
          const alpha = p.a * flicker * (isDark ? 0.58 : 0.28);

          // Soft outer amber halo on foreground motes
          if (p.z > 0.72 && isDark) {
            ctx.beginPath();
            ctx.arc(px, py, p.r * 2.8, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 130, 0, ${(alpha * 0.18).toFixed(3)})`;
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(px, py, p.r, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(255, 162, 54, ${alpha.toFixed(3)})`
            : `rgba(212, 92, 0, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
      }

      raf = requestAnimationFrame(renderFrame);
    };

    raf = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(raf);
      delete winWithGyro.__mjOnNativeGyro;
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, []);

  return (
    <div ref={rootWrapRef} className="contents">
      <div className="bg-haze" />
      <div className="bg-scanlines" />
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none z-0" />
      <div className="holo-viewport">
        <div ref={rigRef} className="holo-rig">
          {children}
        </div>
      </div>
    </div>
  );
};
