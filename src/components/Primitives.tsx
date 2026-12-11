import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  getCachedImageUrl,
  getImageGen,
  isIdbRef,
  resolveImageUrl,
  subscribeImages,
} from '../lib/idb';

export const ThinRing: React.FC<{
  pct: number;
  size: number;
  topVal?: string;
  subVal?: string;
  strokeColor?: string;
  glow?: boolean;
}> = ({ pct, size, topVal, subVal, strokeColor, glow = false }) => {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, pct));
  const off = c * (1 - clamped);

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full h-full"
        style={glow ? { filter: 'drop-shadow(0 0 10px rgba(255,255,255,0.18))' } : undefined}
      >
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
          height={size > 60 ? 6.5 : 3.5}
          fill="var(--orange)"
        />
      </svg>
      {topVal !== undefined && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="tnum text-[26px] font-light leading-none">{topVal}</div>
          {subVal && (
            <div className="text-[11px] mt-1 muted" style={{ color: 'var(--fg-2)' }}>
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

export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, footer, wide = false, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-bg fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(2,2,4,0.82)', backdropFilter: 'blur(10px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${wide ? 'max-w-[740px]' : 'max-w-[540px]'} max-h-[90vh] flex flex-col holo-in`}
        style={{
          background: 'var(--bg-solid)',
          border: '1px solid var(--hair-hi)',
          boxShadow: '0 30px 90px rgba(0,0,0,0.86)',
        }}
      >
        <div className="h-[2px] shrink-0" style={{ background: 'var(--orange-grad)', boxShadow: '0 0 12px var(--orange)' }} />
        <div className="flex items-start justify-between gap-3 px-5 py-4 shrink-0" style={{ borderBottom: '1px solid var(--hair)' }}>
          <div className="min-w-0">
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
            className="p-1.5 cursor-pointer hover:bg-[var(--row-hover)] transition"
            style={{ color: 'var(--fg-2)' }}
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto shd-scroll p-5">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 shrink-0 flex flex-wrap items-center justify-end gap-2" style={{ borderTop: '1px solid var(--hair)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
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
