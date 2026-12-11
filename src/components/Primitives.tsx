import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, X } from 'lucide-react';
import { useHorizontalSwipe } from '../lib/mobile';
import {
  getCachedImageUrl,
  getImageGen,
  isIdbRef,
  resolveImageUrl,
  subscribeImages,
} from '../lib/idb';

/** Division 2 dual-opacity 2-digit number: leading zero is dimmed (e.g. "02", "00") */
export const DimNum: React.FC<{ value: number; className?: string }> = ({ value, className = '' }) => {
  const n = Math.max(0, Math.floor(Math.abs(value)));
  if (n < 10) {
    return (
      <span className={`tnum ${className}`}>
        <span className="dim-zero">0</span>
        {n}
      </span>
    );
  }
  return <span className={`tnum ${className}`}>{n}</span>;
};

export const ThinRing: React.FC<{
  pct: number;
  size: number;
  topVal?: string;
  subVal?: string;
  strokeColor?: string;
  glow?: boolean;
}> = ({ pct, size, topVal, subVal, strokeColor, glow = false }) => {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, pct));
  const off = c * (1 - clamped);
  const showTicks = size >= 84;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full h-full"
        style={
          glow
            ? {
                filter: `drop-shadow(0 0 12px ${strokeColor ? 'rgba(255,140,20,0.28)' : 'rgba(255,255,255,0.22)'})`,
              }
            : undefined
        }
      >
        {showTicks &&
          Array.from({ length: 24 }, (_, i) => {
            const a = ((i * 15 - 90) * Math.PI) / 180;
            const maj = i % 6 === 0;
            const r1 = size / 2 - (maj ? 3.5 : 2.2);
            const r2 = size / 2 - 0.8;
            return (
              <line
                key={i}
                x1={size / 2 + r1 * Math.cos(a)}
                y1={size / 2 + r1 * Math.sin(a)}
                x2={size / 2 + r2 * Math.cos(a)}
                y2={size / 2 + r2 * Math.sin(a)}
                stroke="var(--hair-hi)"
                strokeOpacity={maj ? 0.65 : 0.25}
                strokeWidth={maj ? 1.1 : 0.7}
              />
            );
          })}
        <circle
          className="ring-bg"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--hair-hi)"
          strokeWidth={1}
        />
        <circle
          className="ring-fg"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor || 'var(--fg)'}
          strokeWidth={size > 60 ? 2.2 : 1.8}
          strokeDasharray={c}
          strokeDashoffset={off}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 420ms cubic-bezier(.16, 1, .3, 1), stroke 250ms ease' }}
        />
        <rect
          x={size / 2 - 1.2}
          y={1.5}
          width={2.4}
          height={size > 60 ? 7 : 3.5}
          fill="var(--orange)"
        />
      </svg>
      {topVal !== undefined && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="tnum text-[24px] sm:text-[26px] font-light leading-none">{topVal}</div>
          {subVal && (
            <div className="text-[10.5px] sm:text-[11px] mt-1 muted" style={{ color: 'var(--fg-2)' }}>
              {subVal}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const IdbImage: React.FC<{
  src?: string;
  thumb?: boolean;
  className?: string;
  alt?: string;
}> = ({ src, thumb = false, className = '', alt = '' }) => {
  const isRef = isIdbRef(src);
  const id = isRef ? src.slice(4) : '';
  const cached = getCachedImageUrl(src, thumb);
  const [url, setUrl] = useState<string>(cached || '');
  const [gen, setGen] = useState(getImageGen);

  useEffect(() => {
    if (!isRef) return;
    return subscribeImages(() => setGen(getImageGen()));
  }, [isRef]);

  useEffect(() => {
    if (!isRef) {
      setUrl(src || '');
      return;
    }
    const c = getCachedImageUrl(src, thumb);
    if (c) {
      setUrl(c);
      return;
    }
    let alive = true;
    void resolveImageUrl(id, thumb).then((resolved) => {
      if (alive) setUrl(resolved);
    });
    return () => {
      alive = false;
    };
  }, [id, isRef, src, thumb, gen]);

  if (!url) {
    return <div className={className} style={{ background: 'var(--row-bg)' }} />;
  }
  return <img src={url} alt={alt} className={className} loading="lazy" />;
};

export const MobileDetailSheet: React.FC<{
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, onBack, rightSlot, footer, children }) => {
  const { dragOffset, handlers } = useHorizontalSwipe({
    onSwipeRight: onBack,
    threshold: 60,
  });

  const sheet = (
    <div
      className="fixed inset-0 z-[180] flex flex-col mobile-sheet-in"
      style={{
        background: 'var(--bg)',
        transform: dragOffset > 0 ? `translateX(${dragOffset}px)` : undefined,
        transition: dragOffset > 0 ? 'none' : 'transform 200ms cubic-bezier(.16, 1, .3, 1)',
      }}
      {...handlers}
    >
      <div
        className="h-[2px] shrink-0"
        style={{ background: 'var(--orange-grad)', boxShadow: '0 0 12px var(--orange)' }}
      />
      <header
        className="flex items-center justify-between gap-2 px-2.5 py-2.5 shrink-0"
        style={{
          background: 'var(--bg-solid)',
          borderBottom: '1px solid var(--hair)',
          paddingTop: 'max(10px, var(--native-inset-top, env(safe-area-inset-top, 0px)))',
        }}
      >
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1 px-2 py-1.5 text-sm font-semibold cursor-pointer shrink-0"
          style={{ color: 'var(--orange)' }}
        >
          <ChevronLeft size={20} /> Назад
        </button>
        <div className="min-w-0 flex-1 text-center px-1">
          <div className="text-sm font-medium truncate">{title}</div>
          {subtitle && (
            <div className="text-[11px] truncate" style={{ color: 'var(--fg-3)' }}>
              {subtitle}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0 min-w-[60px] justify-end">
          {rightSlot}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto shd-scroll px-4 py-4">
        {children}
      </div>

      {footer && (
        <div
          className="px-4 py-3 shrink-0 flex items-center gap-2"
          style={{
            background: 'var(--bg-solid)',
            borderTop: '1px solid var(--hair)',
            paddingBottom: 'max(12px, var(--native-inset-bottom, env(safe-area-inset-bottom, 0px)))',
          }}
        >
          {footer}
        </div>
      )}
    </div>
  );

  const portalTarget = typeof document !== 'undefined' ? document.querySelector('.shd-root') || document.body : null;
  return portalTarget ? createPortal(sheet, portalTarget) : sheet;
};

export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, footer, wide = false, children }) => {
  const dragYRef = useRef<number | null>(null);
  const [sheetY, setSheetY] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onHeaderTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    dragYRef.current = e.touches[0].clientY;
  };
  const onHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragYRef.current;
    if (dy > 0) setSheetY(Math.min(200, dy));
  };
  const onHeaderTouchEnd = () => {
    if (sheetY > 75) {
      setSheetY(0);
      dragYRef.current = null;
      onClose();
      return;
    }
    setSheetY(0);
    dragYRef.current = null;
  };

  const modal = (
    <div
      className="modal-bg fixed inset-0 z-[210] flex items-end sm:items-center justify-center p-0 sm:p-6"
      style={{ background: 'rgba(2,2,4,0.82)', backdropFilter: 'blur(10px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${wide ? 'sm:max-w-[740px]' : 'sm:max-w-[540px]'} max-h-[92dvh] sm:max-h-[90vh] flex flex-col holo-in`}
        style={{
          background: 'var(--bg-solid)',
          border: '1px solid var(--hair-hi)',
          boxShadow: '0 30px 90px rgba(0,0,0,0.86)',
          transform: sheetY ? `translateY(${sheetY}px)` : undefined,
          transition: sheetY ? 'none' : 'transform 200ms cubic-bezier(.16, 1, .3, 1)',
        }}
      >
        <div className="h-[2px] shrink-0" style={{ background: 'var(--orange-grad)', boxShadow: '0 0 12px var(--orange)' }} />
        <div
          className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 shrink-0 touch-none"
          style={{ borderBottom: '1px solid var(--hair)' }}
          onTouchStart={onHeaderTouchStart}
          onTouchMove={onHeaderTouchMove}
          onTouchEnd={onHeaderTouchEnd}
        >
          <div className="min-w-0">
            <div className="sm:hidden w-9 h-1 mb-2.5 mx-auto opacity-40" style={{ background: 'var(--fg-2)' }} />
            <h2 className="text-lg font-medium leading-tight">{title}</h2>
            {subtitle && (
              <div className="text-xs mt-1" style={{ color: 'var(--fg-2)' }}>
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-2 cursor-pointer hover:bg-[var(--row-hover)] transition"
            style={{ color: 'var(--fg-2)' }}
          >
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto shd-scroll p-4 sm:p-5">{children}</div>
        {footer && (
          <div
            className="px-4 sm:px-5 py-3.5 shrink-0 flex flex-wrap items-center justify-end gap-2"
            style={{
              borderTop: '1px solid var(--hair)',
              paddingBottom: 'max(14px, var(--native-inset-bottom, env(safe-area-inset-bottom, 0px)))',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  const portalTarget = typeof document !== 'undefined' ? document.querySelector('.shd-root') || document.body : null;
  return portalTarget ? createPortal(modal, portalTarget) : modal;
};

// Lightweight safe Markdown renderer for Journal & Task descriptions
function renderInline(line: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) {
      return (
        <strong key={i} style={{ color: 'var(--fg)', fontWeight: 600 }}>
          {p.slice(2, -2)}
        </strong>
      );
    }
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) {
      return <em key={i}>{p.slice(1, -1)}</em>;
    }
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
      return (
        <code
          key={i}
          className="tnum px-1.5 py-0.5 text-[12.5px]"
          style={{ background: 'var(--row-bg)', color: 'var(--orange)' }}
        >
          {p.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

export const MarkdownView: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  if (!text.trim()) {
    return (
      <div className="f-read text-sm" style={{ color: 'var(--fg-3)' }}>
        Пусто
      </div>
    );
  }
  const lines = text.split('\n');
  return (
    <div className={`f-read text-[15px] leading-[1.75] space-y-2 break-words ${className}`} style={{ color: 'var(--fg-2)' }}>
      {lines.map((raw, idx) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={idx} className="h-2" />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-[15.5px] font-semibold pt-2" style={{ color: 'var(--fg)' }}>
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-[17px] font-semibold pt-2" style={{ color: 'var(--fg)' }}>
              {renderInline(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h2 key={idx} className="text-[19px] font-semibold pt-2" style={{ color: 'var(--fg)' }}>
              {renderInline(line.slice(2))}
            </h2>
          );
        }
        if (line.startsWith('> ')) {
          return (
            <blockquote
              key={idx}
              className="pl-3.5 py-1 italic"
              style={{ borderLeft: '2.5px solid var(--orange)', color: 'var(--fg)' }}
            >
              {renderInline(line.slice(2))}
            </blockquote>
          );
        }
        const chk = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
        if (chk) {
          const done = chk[1].toLowerCase() === 'x';
          return (
            <div key={idx} className="flex items-start gap-2.5">
              <span className="tnum text-xs mt-1" style={{ color: done ? 'var(--bar-green)' : 'var(--orange)' }}>
                {done ? '■' : '□'}
              </span>
              <span className={done ? 'line-through opacity-60' : ''}>{renderInline(chk[2])}</span>
            </div>
          );
        }
        const ul = line.match(/^[-*•]\s+(.*)$/);
        if (ul) {
          return (
            <div key={idx} className="flex items-start gap-2.5">
              <span style={{ color: 'var(--orange)' }}>—</span>
              <span>{renderInline(ul[1])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
};
