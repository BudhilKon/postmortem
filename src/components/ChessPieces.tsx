import React from 'react';
import { CBURNETT_INNER } from '../data/cburnett';
import type { PieceStyle } from '../types/chess';

interface ChessPieceProps {
  piece: string; // 'wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', ...
  style?: PieceStyle;
  className?: string;
}

function getLightPieceUrl(piece: string): string {
  const rel = `pieces/light/${piece}.png`;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(rel);
  }
  return `./${rel}`;
}

// Bespoke Apple / Dieter Rams minimalist geometric silhouettes (optional alternative set)
const MINIMAL_PATHS: Record<string, (isWhite: boolean) => React.ReactNode> = {
  P: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="22.5" cy="14" r="5.5" />
      <path d="M17 22.5h11l-1.5 11h-8z" />
      <rect x="12.5" y="33.5" width="20" height="4.5" rx="2.25" />
    </g>
  ),
  R: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M12.5 9h5v4h2.5V9h5v4h2.5V9h5v8l-3 3.5H15.5l-3-3.5z" />
      <path d="M16 20.5h13l2 13H14z" />
      <rect x="10.5" y="33.5" width="24" height="4.5" rx="2.25" />
    </g>
  ),
  N: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M14 33.5l2.5-10.5c-2.5-.5-4.5-1.5-5-3.5l7.5-9.5 1.5-2.5 2 2.5c5.5.5 10.5 4.5 10.5 11.5v12z" />
      <circle cx="19" cy="14.5" r="1.2" fill="#20201D" stroke="none" />
      <rect x="10.5" y="33.5" width="24" height="4.5" rx="2.25" />
    </g>
  ),
  B: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="22.5" cy="8.2" r="2.2" />
      <path d="M22.5 10.5c5.5 5 6.8 11.5 4 17h-8c-2.8-5.5-1.5-12 4-17z" />
      <path d="M19.5 19.5h6M22.5 16.5v6" stroke="#20201D" strokeWidth="1.4" />
      <path d="M15.5 27.5h14l1 6h-16z" />
      <rect x="11" y="33.5" width="23" height="4.5" rx="2.25" />
    </g>
  ),
  Q: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M11 33.5L7.5 16l7.5 7 7.5-12 7.5 12 7.5-7L34 33.5z" />
      <circle cx="7.5" cy="13.5" r="2" />
      <circle cx="22.5" cy="8.5" r="2.2" />
      <circle cx="37.5" cy="13.5" r="2" />
      <rect x="10" y="33.5" width="25" height="4.5" rx="2.25" />
    </g>
  ),
  K: (w) => (
    <g fill={w ? '#F2F2F0' : '#4E4E4B'} stroke="#20201D" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M22.5 6v7M19 9.5h7" strokeWidth="2.1" />
      <path d="M12.5 33.5l-2-11c-.5-4.5 3.5-8 7.5-6.5 2 .8 3.5 2.5 4.5 4.5 1-2 2.5-3.7 4.5-4.5 4-1.5 8 2 7.5 6.5l-2 11z" />
      <path d="M14.5 28h16" stroke="#20201D" strokeWidth="1.35" />
      <rect x="10" y="33.5" width="25" height="4.5" rx="2.25" />
    </g>
  ),
};

function recolorCburnett(inner: string, piece: string, style: 'staunton' | 'outline'): string {
  const isWhite = piece.startsWith('w');
  if (style === 'outline') {
    if (isWhite) {
      return inner
        .replace(/#fff/gi, '#F4F4F2')
        .replace(/#000/gi, '#202020')
        .replace(/stroke-width="1\.5"/g, 'stroke-width="1.35"');
    }
    return inner
      .replace(/#ececec/gi, '#DCDCD8')
      .replace(/#000/gi, '#121212')
      .replace(/stroke="#121212"/g, 'stroke="#B4B4B0"')
      .replace(/fill="#121212"/g, 'fill="#181818"');
  }
  if (isWhite) {
    return inner.replace(/#fff/gi, '#F7F7F5').replace(/#000/gi, '#20201E');
  }
  return inner.replace(/#000/gi, '#22211E').replace(/#ececec/gi, '#BFBFBA');
}

export const ChessPiece: React.FC<ChessPieceProps> = React.memo(
  ({ piece, style = 'light', className }) => {
    const isWhite = piece.startsWith('w');
    const type = piece[1]?.toUpperCase() || 'P';

    if (style === 'light') {
      return (
        <img
          src={getLightPieceUrl(piece)}
          alt=""
          className={className}
          draggable={false}
          aria-hidden="true"
        />
      );
    }

    if (style === 'minimal') {
      const render = MINIMAL_PATHS[type];
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          {render ? render(isWhite) : null}
        </svg>
      );
    }

    const inner = CBURNETT_INNER[piece] || '';
    const themed = recolorCburnett(inner, piece, style);
    return (
      <svg
        viewBox="0 0 45 45"
        className={className}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: themed }}
      />
    );
  }
);

ChessPiece.displayName = 'ChessPiece';

/** Compact crisp monochrome figurine icon for the Move List (omitted for pawns). */
export const MoveFigurine: React.FC<{ piece: string; size?: number; color?: string }> = React.memo(
  ({ piece, size = 13, color = 'currentColor' }) => {
    const p = piece.toLowerCase();
    if (p === 'p') return null;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={color}
        aria-hidden="true"
        style={{ flexShrink: 0, display: 'inline-block', verticalAlign: '-2px' }}
      >
        {p === 'n' && (
          <path d="M6.2 19.6a1.4 1.4 0 0 1-1.4-1.4c0-1.1.7-2 1.8-2.3 1.1-.3 2.1-1.4 2.5-3 .1-.5-.1-.9-.5-1-.6-.2-1.4.4-2.1.7-.8.4-1.7.1-2.1-.6-.4-.7-.3-1.6.3-2.3l2.9-3.3-.4-1.9c-.1-.5.3-.9.8-.7.8.2 1.5.7 2 1.2 3.5.3 6.2 2.8 6.6 7 .2 2-.1 3.7-.6 4.8.6.4 1 .9 1 1.6 0 .8-.6 1.3-1.4 1.3H6.2Z" />
        )}
        {p === 'b' && (
          <path d="M12 3a1.7 1.7 0 1 1 0 3.4A1.7 1.7 0 0 1 12 3Zm0 3.8c2.9 2.3 4.4 5 4 7.7-.2 1.5-1.1 2.5-2.3 2.9h-3.4c-1.2-.4-2.1-1.4-2.3-2.9-.4-2.7 1.1-5.4 4-7.7Zm1.6 3.5-2.6 2.6a.65.65 0 0 0 .92.92l2.6-2.6a.65.65 0 0 0-.92-.92ZM6.2 18.2h11.6a1 1 0 0 1 0 2H6.2a1 1 0 0 1 0-2Z" />
        )}
        {p === 'r' && (
          <path d="M5.5 4.8c0-.5.4-.8.8-.8h1.8c.5 0 .8.4.8.8v1.3h1.6V4.8c0-.5.4-.8.8-.8h1.4c.5 0 .8.4.8.8v1.3h1.6V4.8c0-.5.4-.8.8-.8h1.8c.5 0 .8.4.8.8v3.6c0 .7-.4 1.3-1 1.5l-.8.3.7 6.5 1.3.9c.5.4.8.9.8 1.5 0 .6-.5 1.1-1.1 1.1H6.6c-.6 0-1.1-.5-1.1-1.1 0-.6.3-1.1.8-1.5l1.3-.9.7-6.5-.8-.3c-.6-.2-1-.8-1-1.5V4.8Z" />
        )}
        {p === 'q' && (
          <path d="M3.8 7.5a1.6 1.6 0 1 1 2.6 1.3l2.9 2.3 2.1-4.3a1.65 1.65 0 1 1 1.2 0l2.1 4.3 2.9-2.3a1.6 1.6 0 1 1 2.6-1.3c0 .8-.5 1.4-1.2 1.6l-2.4 8.2H7.4L5 9.1c-.7-.2-1.2-.8-1.2-1.6ZM6.6 18.2h10.8a1 1 0 0 1 0 2H6.6a1 1 0 0 1 0-2Z" />
        )}
        {p === 'k' && (
          <path d="M11.2 3h1.6v2.1H15v1.6h-2.2v1.8c.7-.8 1.5-1.3 2.5-1.5 2.5-.6 5 1 5.4 3.5.3 2.2-.9 4.5-2.3 6.3H5.6c-1.4-1.8-2.6-4.1-2.3-6.3.4-2.5 2.9-4.1 5.4-3.5 1 .2 1.8.7 2.5 1.5V6.7H9V5.1h2.2V3ZM6.6 18.2h10.8a1 1 0 0 1 0 2H6.6a1 1 0 0 1 0-2Z" />
        )}
      </svg>
    );
  }
);

MoveFigurine.displayName = 'MoveFigurine';
