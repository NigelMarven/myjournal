import React, { useState } from 'react';
import type { TrendPoint, WeeklyFocusBucket } from '../lib/analytics';
import { formatDurationMin, formatShortDate, scoreColorVar } from '../lib/utils';

export const TrendLineChart: React.FC<{
  points: TrendPoint[];
  thr: { g: number; l: number; y: number };
}> = ({ points, thr }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 640;
  const h = 190;
  const padL = 28;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xOf = (i: number) => padL + (points.length <= 1 ? 0 : (i / (points.length - 1)) * plotW);
  const yOf = (val: number) => padT + ((5 - val) / 4) * plotH;

  // Build polyline segments for daily dots and 7-day moving average
  const maSegments: string[] = [];
  let curSeg: string[] = [];
  points.forEach((p, i) => {
    if (p.ma7 !== null) {
      curSeg.push(`${xOf(i).toFixed(1)},${yOf(p.ma7).toFixed(1)}`);
    } else if (curSeg.length) {
      maSegments.push(curSeg.join(' '));
      curSeg = [];
    }
  });
  if (curSeg.length) maSegments.push(curSeg.join(' '));

  const dailySegments: string[] = [];
  let dSeg: string[] = [];
  points.forEach((p, i) => {
    if (p.avg !== null) {
      dSeg.push(`${xOf(i).toFixed(1)},${yOf(p.avg).toFixed(1)}`);
    } else if (dSeg.length) {
      dailySegments.push(dSeg.join(' '));
      dSeg = [];
    }
  });
  if (dSeg.length) dailySegments.push(dSeg.join(' '));

  const ratedCount = points.filter((p) => p.avg !== null).length;
  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  if (!ratedCount) {
    return (
      <div className="h-[190px] flex items-center justify-center text-xs" style={{ color: 'var(--fg-3)' }}>
        За этот период ещё нет оценённых дней — оцени хотя бы пару дней, и график оживёт.
      </div>
    );
  }

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[190px] block select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
          const t = Math.max(0, Math.min(1, (relX - padL) / plotW));
          setHoverIdx(Math.round(t * (points.length - 1)));
        }}
      >
        {/* Horizontal hairlines 1..5 */}
        {[5, 4, 3, 2, 1].map((v) => {
          const y = yOf(v);
          return (
            <g key={v}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--hair)" strokeWidth="1" strokeDasharray={v === 3 ? '3 4' : undefined} />
              <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="var(--fg-3)" className="tnum">
                {v}
              </text>
            </g>
          );
        })}

        {/* Daily subtle trace */}
        {dailySegments.map((pts, i) => (
          <polyline
            key={`d-${i}`}
            fill="none"
            stroke="var(--fg-3)"
            strokeWidth="1.2"
            points={pts}
            opacity="0.55"
          />
        ))}

        {/* 7-day moving average luminous orange line */}
        {maSegments.map((pts, i) => (
          <polyline
            key={`m-${i}`}
            fill="none"
            stroke="var(--orange)"
            strokeWidth="2.4"
            points={pts}
            style={{ filter: 'drop-shadow(0 0 6px rgba(255,130,0,0.45))' }}
          />
        ))}

        {/* Daily points (only show dots cleanly when <= 90 days) */}
        {points.length <= 90 &&
          points.map((p, i) =>
            p.avg !== null ? (
              <circle
                key={p.date}
                cx={xOf(i)}
                cy={yOf(p.avg)}
                r={hoverIdx === i ? 4 : points.length <= 35 ? 2.6 : 1.7}
                fill={scoreColorVar(p.avg, thr)}
              />
            ) : null
          )}

        {/* Hover crosshair */}
        {hoverIdx !== null && (
          <line
            x1={xOf(hoverIdx)}
            y1={padT}
            x2={xOf(hoverIdx)}
            y2={h - padB}
            stroke="var(--orange)"
            strokeWidth="1"
            strokeDasharray="2 3"
            opacity="0.7"
          />
        )}

        {/* Start / Middle / End date ticks */}
        {[0, Math.floor(points.length / 2), points.length - 1].map((idx) => {
          const p = points[idx];
          if (!p) return null;
          return (
            <text
              key={idx}
              x={xOf(idx)}
              y={h - 6}
              textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
              fontSize="10"
              fill="var(--fg-3)"
              className="tnum"
            >
              {p.date.slice(5)}
            </text>
          );
        })}
      </svg>

      {hovered && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 mt-1 text-[11.5px] tnum"
          style={{ background: 'var(--row-bg)', borderLeft: '2px solid var(--orange)' }}
        >
          <span>{formatShortDate(hovered.date)}</span>
          <span>
            День:{' '}
            <b style={{ color: scoreColorVar(hovered.avg, thr) }}>
              {hovered.avg !== null ? hovered.avg.toFixed(1) : '—'}
            </b>
            {hovered.ma7 !== null && (
              <>
                {' · '}Скольз. 7д: <b style={{ color: 'var(--orange)' }}>{hovered.ma7.toFixed(1)}</b>
              </>
            )}
            {hovered.focusMin > 0 && <> · Фокус: {formatDurationMin(hovered.focusMin)}</>}
          </span>
        </div>
      )}
    </div>
  );
};

export const WeeklyFocusBarChart: React.FC<{ buckets: WeeklyFocusBucket[] }> = ({ buckets }) => {
  const maxMin = Math.max(60, ...buckets.map((b) => b.minutes));
  const total = buckets.reduce((a, b) => a + b.minutes, 0);

  if (total === 0) {
    return (
      <div className="h-[140px] flex items-center justify-center text-xs" style={{ color: 'var(--fg-3)' }}>
        За последние 8 недель фокус-сессий пока нет.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-8 gap-2 items-end h-[146px] pt-4">
      {buckets.map((b, i) => {
        const pct = Math.max(4, Math.round((b.minutes / maxMin) * 100));
        const isCurrent = i === buckets.length - 1;
        return (
          <div key={b.startDate} className="h-full flex flex-col justify-end items-center gap-1.5">
            <div className="tnum text-[10px]" style={{ color: isCurrent ? 'var(--orange)' : 'var(--fg-2)' }}>
              {b.minutes > 0 ? (b.minutes >= 60 ? `${(b.minutes / 60).toFixed(1)}ч` : `${b.minutes}м`) : '0'}
            </div>
            <div className="w-full flex-1 flex items-end" style={{ background: 'var(--row-bg)' }}>
              <div
                className="w-full transition-all duration-300"
                style={{
                  height: `${b.minutes > 0 ? pct : 0}%`,
                  background: isCurrent ? 'var(--orange-grad)' : 'var(--fg-2)',
                  boxShadow: isCurrent ? 'var(--orange-soft-glow)' : 'none',
                }}
              />
            </div>
            <div className="tnum text-[9.5px]" style={{ color: 'var(--fg-3)' }}>
              {b.label}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const HabitWeekdayBars: React.FC<{
  weekdayAvgs: Array<{ dayIdx: number; label: string; avg: number | null; count: number }>;
  thr: { g: number; l: number; y: number };
}> = ({ weekdayAvgs, thr }) => {
  const valid = weekdayAvgs.filter((w) => w.avg !== null).map((w) => w.avg!);
  const minVal = valid.length >= 2 ? Math.min(...valid) : -1;
  const maxVal = valid.length >= 2 ? Math.max(...valid) : -1;

  return (
    <div className="grid grid-cols-7 gap-2 items-end h-[136px] pt-3">
      {weekdayAvgs.map((w) => {
        const pct = w.avg !== null ? Math.max(12, Math.round((w.avg / 5) * 100)) : 0;
        const isWorst = w.avg !== null && w.avg === minVal && maxVal - minVal >= 0.3;
        const isBest = w.avg !== null && w.avg === maxVal && maxVal - minVal >= 0.3;
        const col = isWorst
          ? 'var(--bar-red)'
          : isBest
            ? 'var(--bar-green)'
            : scoreColorVar(w.avg, thr);
        return (
          <div key={w.dayIdx} className="h-full flex flex-col justify-end items-center gap-1.5">
            <div className="tnum text-[11px] font-semibold" style={{ color: w.avg !== null ? col : 'var(--fg-3)' }}>
              {w.avg !== null ? w.avg.toFixed(1) : '—'}
            </div>
            <div className="w-full flex-1 flex items-end" style={{ background: 'var(--row-bg)' }}>
              <div
                className="w-full transition-all duration-300"
                style={{
                  height: `${pct}%`,
                  background: col,
                  boxShadow: isWorst || isBest ? `0 0 10px ${col}` : 'none',
                }}
              />
            </div>
            <div className="tnum text-[10.5px]" style={{ color: isWorst ? 'var(--bar-red)' : 'var(--fg-2)' }}>
              {w.label}
            </div>
          </div>
        );
      })}
    </div>
  );
};
