import React from 'react';
import type { MoveClassification } from '../types/chess';
import { CLASSIFICATION_META } from '../lib/theme';

interface Props {
  classification: MoveClassification;
  size?: number;
  variant?: 'solid' | 'pill' | 'dot';
  className?: string;
}

export const ClassificationBadge: React.FC<Props> = ({
  classification,
  size = 24,
  variant = 'solid',
  className = '',
}) => {
  const meta = CLASSIFICATION_META[classification];

  if (variant === 'dot') {
    return (
      <span
        className={className}
        title={meta.label}
        style={{
          display: 'inline-block',
          width: size,
          height: size,
          borderRadius: '999px',
          background: meta.color,
          flexShrink: 0,
        }}
      />
    );
  }

  if (variant === 'pill') {
    return (
      <span
        className={`cls-pill ${className}`}
        style={{
          color: meta.color,
          background: meta.colorMutedBg,
          borderColor: `${meta.color}40`,
        }}
      >
        <span className="cls-pill-glyph" style={{ background: meta.color, color: '#FFFFFF' }}>
          {renderGlyph(classification, 10)}
        </span>
        <span>{meta.label}</span>
      </span>
    );
  }

  return (
    <span
      className={`cls-badge ${className}`}
      title={meta.label}
      style={{
        width: size,
        height: size,
        background: meta.color,
        color: '#FFFFFF',
        fontSize: Math.max(9, Math.round(size * 0.52)),
      }}
    >
      {renderGlyph(classification, Math.round(size * 0.62))}
    </span>
  );
};

function renderGlyph(cls: MoveClassification, iconSize: number): React.ReactNode {
  switch (cls) {
    case 'best':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="#FFFFFF" aria-hidden="true">
          <path d="M8 1.5l1.95 4 4.45.62-3.25 3.12.78 4.46L8 11.55 4.07 13.7l.78-4.46L1.6 6.12l4.45-.62L8 1.5z" />
        </svg>
      );
    case 'excellent':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="#FFFFFF" aria-hidden="true">
          <path d="M6.2 6.8V13H3.2a.8.8 0 0 1-.8-.8V7.6a.8.8 0 0 1 .8-.8h3Zm1.3 6.2V6.3L9.7 2.5c.2-.36.7-.44 1-.16.43.38.54 1 .32 1.55L10.3 6.2h2.9c.78 0 1.36.74 1.18 1.5l-.95 4.1a1.5 1.5 0 0 1-1.46 1.2H7.5Z" />
        </svg>
      );
    case 'good':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.1 8.4l3.1 3.2 6.7-7" />
        </svg>
      );
    case 'book':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="#FFFFFF" aria-hidden="true">
          <path d="M2.2 3.3c1.85-.6 3.75-.3 5.45.85V13c-1.7-1.1-3.6-1.35-5.45-.8V3.3Zm11.6 0c-1.85-.6-3.75-.3-5.45.85V13c1.7-1.1 3.6-1.35 5.45-.8V3.3Z" />
        </svg>
      );
    case 'miss':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" />
        </svg>
      );
    case 'forced':
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8h10M9.2 4.2L13 8l-3.8 3.8" />
        </svg>
      );
    default:
      return (
        <span style={{ fontWeight: 900, letterSpacing: '-0.07em', lineHeight: 1, color: '#FFFFFF' }}>
          {CLASSIFICATION_META[cls].glyph}
        </span>
      );
  }
}
