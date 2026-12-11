import React, { useEffect, useRef } from 'react';

interface HoloStageProps {
  theme: 'dark' | 'light';
  tiltEnabled: boolean;
  children: React.ReactNode;
}

interface DustMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
}

export const HoloStage: React.FC<HoloStageProps> = ({ theme, tiltEnabled, children }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef(theme);
  const tiltRef = useRef(tiltEnabled);
  themeRef.current = theme;
  tiltRef.current = tiltEnabled;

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

    const phys = {
      targetX: -1.6,
      targetY: 0.4,
      curX: -1.6,
      curY: 0.4,
      gyroBaseG: null as number | null,
      gyroBaseB: null as number | null,
      usingGyro: false,
      usingNativeGyro: false,
      t: 0,
    };

    const dust: DustMote[] = Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.2 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 0.00016,
      vy: -0.00007 - Math.random() * 0.00014,
      r: 0.7 + Math.random() * 1.3,
      a: 0.14 + Math.random() * 0.42,
    }));

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const onPointerMove = (e: PointerEvent) => {
      // Optical cursor spotlight on interactive rows & tiles
      const target = e.target as HTMLElement | null;
      const hit = target?.closest?.('.shd-row, .shd-tile') as HTMLElement | null;
      if (hit) {
        const rect = hit.getBoundingClientRect();
        hit.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        hit.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }

      if (e.pointerType !== 'mouse' || phys.usingGyro || !tiltRef.current || prefersReduced) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      phys.targetX = -1.2 + nx * 3.8;
      phys.targetY = -ny * 2.4;
    };

    const onPointerLeave = () => {
      if (!phys.usingGyro) {
        phys.targetX = -1.4;
        phys.targetY = 0.4;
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
        // Gentle baseline recentering so changing posture naturally stays centered
        phys.gyroBaseG += (rollDeg - phys.gyroBaseG) * 0.008;
        phys.gyroBaseB += (pitchDeg - phys.gyroBaseB) * 0.008;
      }
      const dg = Math.max(-22, Math.min(22, rollDeg - phys.gyroBaseG));
      const db = Math.max(-22, Math.min(22, pitchDeg - phys.gyroBaseB));
      phys.targetX = dg * 0.38;
      phys.targetY = -db * 0.28;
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
      const activeTilt = tiltRef.current && !prefersReduced;

      if (!activeTilt) {
        phys.targetX = 0;
        phys.targetY = 0;
      }

      phys.curX += (phys.targetX - phys.curX) * 0.085;
      phys.curY += (phys.targetY - phys.curY) * 0.085;

      if (activeTilt && (Math.abs(phys.curX) > 0.01 || Math.abs(phys.curY) > 0.01)) {
        const isNarrow = window.innerWidth < 768;
        const sc = isNarrow ? 0.99 : 0.982;
        rig.style.transform = `rotateY(${phys.curX.toFixed(3)}deg) rotateX(${phys.curY.toFixed(3)}deg) scale(${sc})`;
      } else {
        rig.style.transform = 'none';
      }

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      const isDark = themeRef.current === 'dark';
      const camShiftX = -phys.curX * 15;
      const camShiftY = phys.curY * 7;
      const horizon = h * 0.56 + camShiftY * 0.55;
      const cols = w < 640 ? 18 : 28;
      const rows = 14;

      for (let r = 1; r <= rows; r++) {
        const t = r / rows;
        const y = horizon + (h - horizon + 36) * Math.pow(t, 1.72);
        const spread = 0.52 + t * 1.5;
        const alpha = (isDark ? 0.38 : 0.22) * Math.pow(t, 1.25);
        const wave = prefersReduced ? 0 : Math.sin(phys.t * 0.75 - r * 0.45) * 0.06;

        for (let i = -cols / 2; i <= cols / 2; i++) {
          const x = w * 0.5 + camShiftX * (0.25 + t * 0.85) + (i / (cols / 2)) * (w * 0.68) * spread;
          if (x < -12 || x > w + 12) continue;
          const a = Math.max(0.02, alpha + wave * t);
          ctx.fillStyle = isDark
            ? `rgba(255, 134, 10, ${a.toFixed(3)})`
            : `rgba(195, 92, 0, ${a.toFixed(3)})`;
          const sz = 1 + t * 1.3;
          ctx.fillRect(x, y, sz, sz);
          if (r % 3 === 0 && i % 2 === 0) {
            ctx.fillStyle = isDark
              ? `rgba(255, 134, 10, ${(a * 0.4).toFixed(3)})`
              : `rgba(195, 92, 0, ${(a * 0.22).toFixed(3)})`;
            ctx.fillRect(x, y - 5.5 * t, 1, 2.2 * t);
          }
        }
      }

      if (!prefersReduced) {
        for (const p of dust) {
          p.x = (p.x + p.vx + 1) % 1;
          p.y = (p.y + p.vy + 1) % 1;
          const px = p.x * w + camShiftX * p.z * 0.65;
          const py = p.y * h + camShiftY * p.z * 0.65;
          const flicker = 0.72 + 0.28 * Math.sin(phys.t * 2 + p.x * 18);
          ctx.beginPath();
          ctx.arc(px, py, p.r, 0, Math.PI * 2);
          ctx.fillStyle = isDark
            ? `rgba(255, 150, 44, ${(p.a * flicker * 0.48).toFixed(3)})`
            : `rgba(215, 96, 0, ${(p.a * flicker * 0.24).toFixed(3)})`;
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
    <>
      <div className="bg-haze" />
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none z-0" />
      <div className="holo-viewport">
        <div ref={rigRef} className="holo-rig">
          {children}
        </div>
      </div>
    </>
  );
};
