import React, { useMemo, useRef, useState } from 'react';
import type { AnalyzedMove } from '../types/chess';
import { CLASSIFICATION_META } from '../lib/theme';
import { formatEval } from '../lib/scoring';

interface EvalGraphProps {
  moves: AnalyzedMove[];
  currentPly: number;
  totalPlies?: number;
  height?: number;
  compact?: boolean;
  onSelectPly: (ply: number) => void;
}

const DOT_CLS = new Set([
  'brilliant',
  'great',
  'tricky',
  'book',
  'best',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);

/**
 * Fritsch-Carlson monotone cubic Hermite spline generator.
 * Produces silky-smooth curves matching Chess.com's advantage graph while
 * strictly preserving monotonicity (never overshoots past 0% or 100%).
 */
function buildMonotoneSpline(
  pts: Array<{ x: number; y: number }>,
  minY: number,
  maxY: number
): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(0.0001, pts[i + 1].x - pts[i].x);
    dx.push(dxi);
    dy.push(pts[i + 1].y - pts[i].y);
    m.push(dy[i] / dxi);
  }

  const tangents: number[] = new Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  // Clamp tangents for strict monotonicity
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = pts[i].x + h / 3;
    const cp1y = clampY(pts[i].y + (tangents[i] * h) / 3);
    const cp2x = pts[i + 1].x - h / 3;
    const cp2y = clampY(pts[i + 1].y - (tangents[i + 1] * h) / 3);
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  moves,
  currentPly,
  totalPlies,
  height = 88,
  compact = false,
  onSelectPly,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 400;
  const padY = 4;
  const plotH = height - padY * 2;
  const maxSteps = Math.max(totalPlies ?? moves.length, moves.length, 1);

  const points = useMemo(() => {
    const arr: Array<{ ply: number; wp: number; x: number; y: number; move?: AnalyzedMove }> = [];
    const startWp = moves[0]?.evalBefore.winProbWhite ?? 50;
    arr.push({
      ply: 0,
      wp: startWp,
      x: 0,
      y: padY + plotH * (1 - startWp / 100),
    });
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const wp = Math.max(0, Math.min(100, m.evalAfter.winProbWhite));
      arr.push({
        ply: m.ply,
        wp,
        x: (m.ply / maxSteps) * width,
        y: padY + plotH * (1 - wp / 100),
        move: m,
      });
    }
    return arr;
  }, [moves, maxSteps, plotH]);

  const smoothLinePath = useMemo(
    () => buildMonotoneSpline(points, padY, height - padY),
    [points, height]
  );

  const smoothWhiteAreaPath = useMemo(() => {
    if (points.length === 0) return '';
    const last = points[points.length - 1];
    return `${smoothLinePath} L ${last.x.toFixed(2)} ${height} L 0 ${height} Z`;
  }, [smoothLinePath, points, height]);

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || moves.length === 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(ratio * maxSteps)));
    setHoverIdx(idx);
  };

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || moves.length === 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetPly = Math.max(0, Math.min(moves.length, Math.round(ratio * maxSteps)));
    onSelectPly(targetPly);
  };

  const activePoint = points.find((p) => p.ply === currentPly) ?? null;
  const activeColor = activePoint?.move
    ? CLASSIFICATION_META[activePoint.move.classification].color
    : 'var(--text-primary)';
  const hoverPoint = hoverIdx !== null ? points[hoverIdx] : null;
  const midY = padY + plotH / 2;

  return (
    <div className={`eval-graph ${compact ? 'is-compact' : ''}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="eval-graph-svg"
        style={{ height }}
        onMouseMove={handlePointerMove}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={handleClick}
        role="img"
        aria-label="Smooth advantage graph"
      >
        {/* Muted warm charcoal background (Black side) */}
        <rect x="0" y="0" width={width} height={height} fill="var(--graph-black-bg)" />
        {/* Smooth crisp white advantage curve fill (White side) */}
        <path d={smoothWhiteAreaPath} fill="var(--graph-white-fill)" />
        {/* Subtle 0.00 midline */}
        <line
          x1="0"
          y1={midY}
          x2={width}
          y2={midY}
          stroke="var(--graph-midline)"
          strokeWidth="1"
        />

        {/* Active playhead line moved to crisp HTML overlay layer */}

        {/* Hover scrub line */}
        {hoverPoint && hoverPoint.ply !== currentPly && (
          <line
            x1={hoverPoint.x}
            y1={0}
            x2={hoverPoint.x}
            y2={height}
            stroke="var(--text-secondary)"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
        )}
      </svg>

      {/* HTML overlay layer so circular dots & playhead stay perfectly round at every width */}
      <div className="eval-graph-dots-layer" aria-hidden="true">
        {activePoint && (
          <span
            className="eval-graph-playhead-line"
            style={{
              left: `${(activePoint.x / width) * 100}%`,
              background: activeColor,
            }}
          />
        )}

        {points.map((pt) => {
          if (!pt.move || !DOT_CLS.has(pt.move.classification)) return null;
          const cls = pt.move.classification;
          const isImportant =
            cls === 'brilliant' ||
            cls === 'great' ||
            cls === 'tricky' ||
            cls === 'blunder' ||
            cls === 'mistake' ||
            cls === 'miss' ||
            cls === 'inaccuracy' ||
            (cls === 'book' && pt.ply <= 12 && pt.ply % 2 === 1) ||
            (cls === 'best' && pt.move.isKeyMoment);
          if (!isImportant || pt.ply === currentPly) return null;
          const meta = CLASSIFICATION_META[cls];
          const dotPx = cls === 'blunder' || cls === 'brilliant' ? 8 : 6.5;
          return (
            <span
              key={pt.ply}
              className="eval-graph-dot"
              style={{
                left: `${(pt.x / width) * 100}%`,
                top: `${(pt.y / height) * 100}%`,
                width: dotPx,
                height: dotPx,
                background: meta.color,
              }}
            />
          );
        })}

        {activePoint && (
          <span
            className="eval-graph-playhead-dot"
            style={{
              left: `${(activePoint.x / width) * 100}%`,
              top: `${(activePoint.y / height) * 100}%`,
              background: activeColor,
            }}
          />
        )}
      </div>

      {/* Hover tooltip */}
      {hoverPoint && hoverPoint.move && (
        <div
          className="eval-graph-tooltip tabular"
          style={{
            left: `${Math.min(82, Math.max(18, (hoverPoint.x / width) * 100))}%`,
          }}
        >
          <span className="eval-graph-tip-move">
            {hoverPoint.move.moveNumber}
            {hoverPoint.move.color === 'w' ? '.' : '…'} {hoverPoint.move.san}
          </span>
          <span className="eval-graph-tip-score">{formatEval(hoverPoint.move.evalAfter)}</span>
          <span
            className="eval-graph-tip-dot"
            style={{ background: CLASSIFICATION_META[hoverPoint.move.classification].color }}
          />
        </div>
      )}
    </div>
  );
};

interface MaterialGraphProps {
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const MaterialGraph: React.FC<MaterialGraphProps> = ({ moves, currentPly, onSelectPly }) => {
  const height = 84;
  const width = 400;
  const maxAbs = Math.max(5, ...moves.map((m) => Math.abs(m.materialDiffAfter)));
  const midY = height / 2;

  const pts = useMemo(() => {
    const arr: Array<{ x: number; y: number }> = [{ x: 0, y: midY }];
    for (const m of moves) {
      const x = (m.ply / Math.max(moves.length, 1)) * width;
      const clamped = Math.max(-maxAbs, Math.min(maxAbs, m.materialDiffAfter));
      arr.push({ x, y: midY - (clamped / maxAbs) * (height * 0.42) });
    }
    return arr;
  }, [moves, maxAbs, midY]);

  const path = useMemo(() => buildMonotoneSpline(pts, 4, height - 4), [pts]);
  const area = path ? `${path} L ${width} ${midY} L 0 ${midY} Z` : '';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="insight-chart-svg"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ply = Math.max(0, Math.min(moves.length, Math.round(((e.clientX - rect.left) / rect.width) * moves.length)));
        onSelectPly(ply);
      }}
    >
      <rect x="0" y="0" width={width} height={height} fill="var(--bg-elevated)" rx="8" />
      <line x1="0" y1={midY} x2={width} y2={midY} stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" />
      <path d={area} fill="var(--text-primary)" fillOpacity="0.14" />
      <path d={path} fill="none" stroke="var(--text-primary)" strokeWidth="1.6" />
      {currentPly > 0 && moves.length > 0 && (
        <line
          x1={(currentPly / moves.length) * width}
          y1={0}
          x2={(currentPly / moves.length) * width}
          y2={height}
          stroke="var(--text-secondary)"
          strokeWidth="1.2"
          strokeOpacity="0.65"
        />
      )}
    </svg>
  );
};

interface TimeChartProps {
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const TimeChart: React.FC<TimeChartProps> = ({ moves, currentPly, onSelectPly }) => {
  const height = 96;
  const width = 400;
  const timed = moves.filter((m) => m.timeSpentSec !== undefined);
  if (timed.length === 0) return null;

  const maxTime = Math.max(10, ...timed.map((m) => m.timeSpentSec || 0));
  const barW = Math.max(2, width / Math.max(moves.length, 1) - 1);
  const midY = height / 2;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="insight-chart-svg">
      <rect x="0" y="0" width={width} height={height} fill="var(--bg-elevated)" rx="8" />
      <line x1="0" y1={midY} x2={width} y2={midY} stroke="var(--border-strong)" strokeWidth="1" />
      {moves.map((m, idx) => {
        const t = m.timeSpentSec;
        if (t === undefined || t <= 0) return null;
        const h = Math.max(2, (t / maxTime) * (midY - 6));
        const x = (idx / Math.max(moves.length, 1)) * width;
        const y = m.color === 'w' ? midY - h : midY + 1;
        const isErr = m.classification === 'blunder' || m.classification === 'mistake';
        return (
          <rect
            key={m.ply}
            x={x}
            y={y}
            width={barW}
            height={h}
            rx="1"
            fill={isErr ? CLASSIFICATION_META[m.classification].color : m.color === 'w' ? 'var(--text-primary)' : 'var(--text-secondary)'}
            opacity={currentPly === m.ply ? 1 : isErr ? 0.9 : 0.68}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelectPly(m.ply)}
          >
            <title>
              {m.moveNumber}
              {m.color === 'w' ? '.' : '…'} {m.san}: {t.toFixed(1)}s
            </title>
          </rect>
        );
      })}
    </svg>
  );
};
