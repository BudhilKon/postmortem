import React from 'react';

interface AccuracyRingProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  side: 'w' | 'b';
  label?: string;
  sublabel?: string;
}

export const AccuracyRing: React.FC<AccuracyRingProps> = ({
  value,
  size = 76,
  strokeWidth = 5,
  side,
  label,
  sublabel,
}) => {
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const offset = circ * (1 - pct / 100);

  return (
    <div className="acc-ring-wrap">
      <div className="acc-ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--ring-track)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={side === 'w' ? 'var(--text-primary)' : 'var(--text-secondary)'}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 680ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <div className="acc-ring-value tabular">
          {pct.toFixed(1)}
          <span className="acc-ring-pct">%</span>
        </div>
      </div>
      {label && <div className="acc-ring-label">{label}</div>}
      {sublabel && <div className="acc-ring-sub tabular">{sublabel}</div>}
    </div>
  );
};
