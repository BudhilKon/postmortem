import React, { useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { EvalScore, MoveClassification, PieceStyle } from '../types/chess';
import { ChessPiece } from './ChessPieces';
import { ClassificationBadge } from './ClassificationBadge';
import { CLASSIFICATION_META } from '../lib/theme';
import { formatEval } from '../lib/scoring';
import { getTrackedPiecesAtPly } from '../lib/pieceTracker';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
  width?: number;
}

interface BoardProps {
  fen: string;
  initialFen?: string;
  trackedMoves?: Array<{ from: string; to: string; color: 'w' | 'b'; san: string; promotion?: string; captured?: string }>;
  currentPly?: number;
  useTrackedMotion?: boolean;
  flipped: boolean;
  pieceStyle: PieceStyle;
  showCoordinates: boolean;
  showEvalBar: boolean;
  showMoveBadges: boolean;
  evalScore: EvalScore | null;
  lastMove?: { from: string; to: string } | null;
  lastMoveClassification?: MoveClassification | null;
  arrows?: BoardArrow[];
  interactive?: boolean;
  onMove?: (from: string, to: string, promotion?: string) => boolean | void;
  onResizeBoard?: (sizePx: number) => void;
  retryPromptActive?: boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function sqToGrid(sq: string, flipped: boolean): { col: number; row: number } {
  const f = sq.charCodeAt(0) - 97;
  const r = parseInt(sq[1], 10) - 1;
  return flipped ? { col: 7 - f, row: r } : { col: f, row: 7 - r };
}

function sqCenter(sq: string, flipped: boolean): { x: number; y: number } {
  const { col, row } = sqToGrid(sq, flipped);
  return { x: (col + 0.5) * 100, y: (row + 0.5) * 100 };
}

function getSquareAtPoint(rect: DOMRect, clientX: number, clientY: number, flipped: boolean): Square | null {
  const rx = (clientX - rect.left) / rect.width;
  const ry = (clientY - rect.top) / rect.height;
  if (rx < 0 || rx >= 1 || ry < 0 || ry >= 1) return null;
  const col = Math.floor(rx * 8);
  const row = Math.floor(ry * 8);
  const fileIdx = flipped ? 7 - col : col;
  const rankIdx = flipped ? row : 7 - row;
  return `${FILES[fileIdx]}${rankIdx + 1}` as Square;
}

export const Board: React.FC<BoardProps> = ({
  fen,
  initialFen,
  trackedMoves,
  currentPly = 0,
  useTrackedMotion = false,
  flipped,
  pieceStyle,
  showCoordinates,
  showEvalBar,
  showMoveBadges,
  evalScore,
  lastMove,
  lastMoveClassification,
  arrows = [],
  interactive = true,
  onMove,
  onResizeBoard,
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<{
    from: Square;
    piece: string;
    x: number;
    y: number;
  } | null>(null);
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const [userHighlights, setUserHighlights] = useState<Set<string>>(new Set());
  const rightDragFrom = useRef<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: 'w' | 'b';
  } | null>(null);
  const [resizing, setResizing] = useState(false);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  // Persistent piece IDs during main-line playback enable smooth live gliding on Next/Prev!
  const pieces = useMemo(() => {
    if (useTrackedMotion && initialFen && trackedMoves) {
      return getTrackedPiecesAtPly(initialFen, trackedMoves, currentPly);
    }
    const out: Array<{ id: string; sq: string; piece: string }> = [];
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (!p) continue;
        const sq = `${FILES[f]}${8 - r}`;
        out.push({ id: `${sq}-${p.color}${p.type}`, sq, piece: `${p.color}${p.type.toUpperCase()}` });
      }
    }
    return out;
  }, [useTrackedMotion, initialFen, trackedMoves, currentPly, chess]);

  const inCheckKingSq = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p && p.type === 'k' && p.color === turn) {
          return `${FILES[f]}${8 - r}`;
        }
      }
    }
    return null;
  }, [chess]);

  const legalTargets = useMemo(() => {
    if (!selectedSq) return new Set<string>();
    const moves = chess.moves({ square: selectedSq, verbose: true });
    return new Set(moves.map((m) => m.to));
  }, [chess, selectedSq]);

  const attemptMove = (from: Square, to: Square) => {
    if (!interactive || !onMove || from === to) return false;
    const legal = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (legal.length === 0) return false;
    if (legal.some((m) => m.promotion)) {
      const movingPiece = chess.get(from);
      if (movingPiece) {
        setPendingPromotion({ from, to, color: movingPiece.color });
        setSelectedSq(null);
        return true;
      }
    }
    setUserArrows([]);
    setUserHighlights(new Set());
    setSelectedSq(null);
    return onMove(from, to) !== false;
  };

  const handleSquareMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sq = getSquareAtPoint(rect, e.clientX, e.clientY, flipped);
    if (!sq) return;

    if (e.button === 2) {
      rightDragFrom.current = sq;
      return;
    }

    if (e.button !== 0) return;

    if (userArrows.length > 0 || userHighlights.size > 0) {
      setUserArrows([]);
      setUserHighlights(new Set());
    }

    if (!interactive) return;

    const p = chess.get(sq);
    if (selectedSq && legalTargets.has(sq)) {
      attemptMove(selectedSq, sq);
      return;
    }

    if (p && p.color === chess.turn()) {
      setSelectedSq(sq);
      setDragState({
        from: sq,
        piece: `${p.color}${p.type.toUpperCase()}`,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    } else {
      setSelectedSq(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    setDragState({
      ...dragState,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sq = getSquareAtPoint(rect, e.clientX, e.clientY, flipped);

    if (e.button === 2 && rightDragFrom.current) {
      const from = rightDragFrom.current;
      rightDragFrom.current = null;
      if (!sq) return;
      if (sq === from) {
        setUserHighlights((prev) => {
          const next = new Set(prev);
          if (next.has(sq)) next.delete(sq);
          else next.add(sq);
          return next;
        });
      } else {
        const color = e.shiftKey ? '#CE4A44' : e.altKey ? '#6BA0CE' : '#D9B24C';
        setUserArrows((prev) => {
          const exists = prev.findIndex((a) => a.from === from && a.to === sq);
          if (exists >= 0) return prev.filter((_, i) => i !== exists);
          return [...prev, { from, to: sq, color, opacity: 0.78 }];
        });
      }
      return;
    }

    if (dragState) {
      const from = dragState.from;
      setDragState(null);
      if (sq && sq !== from) {
        attemptMove(from, sq);
      }
    }
  };

  // Drag-resize handle at bottom-right corner of the chessboard
  const handleResizePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onResizeBoard || !boardRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const startRect = boardRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startSize = startRect.width;
    setResizing(true);

    const onMoveWin = (ev: MouseEvent) => {
      const delta = Math.max(ev.clientX - startX, ev.clientY - startY);
      const maxAllowed = Math.max(380, Math.min(920, window.innerWidth - 360));
      const next = Math.round(Math.max(320, Math.min(maxAllowed, startSize + delta)));
      onResizeBoard(next);
    };

    const onUpWin = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMoveWin);
      window.removeEventListener('mouseup', onUpWin);
    };

    window.addEventListener('mousemove', onMoveWin);
    window.addEventListener('mouseup', onUpWin);
  };

  // Eval bar calculation
  const whitePct = useMemo(() => {
    if (!evalScore) return 50;
    if (evalScore.mate !== null) {
      if (evalScore.mate === 0) return evalScore.winProbWhite >= 50 ? 100 : 0;
      return evalScore.mate > 0 ? 100 : 0;
    }
    return Math.max(4, Math.min(96, evalScore.winProbWhite));
  }, [evalScore]);

  const evalLabel = formatEval(evalScore, true);
  const whiteLeads = evalScore?.mate !== null ? (evalScore?.winProbWhite ?? 50) >= 50 : (evalScore?.cp ?? 0) >= 0;

  const clsMeta = lastMoveClassification ? CLASSIFICATION_META[lastMoveClassification] : null;
  const displaySquares = useMemo(() => {
    const arr: Array<{ sq: Square; light: boolean; fileLabel?: string; rankLabel?: string }> = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const fIdx = flipped ? 7 - col : col;
        const rIdx = flipped ? row : 7 - row;
        const sq = `${FILES[fIdx]}${rIdx + 1}` as Square;
        const light = (fIdx + rIdx) % 2 === 1;
        arr.push({
          sq,
          light,
          fileLabel: row === 7 ? FILES[fIdx] : undefined,
          rankLabel: col === 0 ? String(rIdx + 1) : undefined,
        });
      }
    }
    return arr;
  }, [flipped]);

  const allArrows = [...arrows, ...userArrows];

  return (
    <div className={`board-stage ${resizing ? 'is-resizing' : ''}`}>
      {showEvalBar && (
        <div className="eval-bar" aria-label={`Evaluation ${evalLabel}`}>
          {/* White segment ALWAYS sits on the White player's side (bottom normally, top when flipped!) */}
          <div
            className="eval-bar-fill"
            style={{
              height: `${whitePct}%`,
              top: flipped ? 0 : undefined,
              bottom: flipped ? undefined : 0,
              background: 'var(--eval-white)',
            }}
          />
          <div
            className={`eval-bar-label tabular ${whiteLeads ? 'is-white-lead' : 'is-black-lead'} ${flipped ? 'is-flipped' : ''}`}
          >
            {evalLabel}
          </div>
        </div>
      )}

      <div
        ref={boardRef}
        className="board-frame"
        onMouseDown={handleSquareMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setDragState(null);
          rightDragFrom.current = null;
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="board-grid">
          {displaySquares.map(({ sq, light, fileLabel, rankLabel }) => {
            const isFrom = lastMove?.from === sq;
            const isTo = lastMove?.to === sq;
            const isSel = selectedSq === sq;
            const isLegal = legalTargets.has(sq);
            const hasPiece = !!chess.get(sq);
            const isCheck = inCheckKingSq === sq;
            const isUserHl = userHighlights.has(sq);

            const hasAnalysisColor =
              clsMeta && ['brilliant', 'great', 'tricky', 'blunder', 'mistake', 'miss', 'inaccuracy'].includes(clsMeta.key);
            const toTint =
              isTo && hasAnalysisColor
                ? `${clsMeta!.color}42`
                : isFrom && hasAnalysisColor
                ? `${clsMeta!.color}22`
                : isTo || isFrom
                ? light
                  ? 'rgba(255, 255, 255, 0.24)'
                  : 'rgba(255, 255, 255, 0.16)'
                : undefined;

            return (
              <div
                key={sq}
                data-square={sq}
                className={`board-sq ${light ? 'is-light' : 'is-dark'} ${isSel ? 'is-selected' : ''}`}
              >
                {toTint && <span className="sq-tint" style={{ background: toTint }} />}
                {isUserHl && <span className="sq-tint" style={{ background: 'rgba(217, 178, 76, 0.42)' }} />}
                {isCheck && <span className="sq-check-glow" />}
                {isSel && <span className="sq-selected-ring" />}
                {isLegal && !hasPiece && <span className="sq-legal-dot" />}
                {isLegal && hasPiece && <span className="sq-legal-capture" />}
                {showCoordinates && rankLabel && <span className="sq-coord sq-rank tabular">{rankLabel}</span>}
                {showCoordinates && fileLabel && <span className="sq-coord sq-file">{fileLabel}</span>}
              </div>
            );
          })}
        </div>

        {/* Positioned Pieces Layer — stable IDs drive smooth live glide motion */}
        <div className="board-pieces">
          {pieces.map(({ id, sq, piece }) => {
            const { col, row } = sqToGrid(sq, flipped);
            const isDraggingThis = dragState?.from === sq;
            const isMovingTarget = lastMove?.to === sq;
            const isWhitePiece = piece.startsWith('w');
            return (
              <div
                key={id}
                className={`board-piece style-${pieceStyle} ${isWhitePiece ? 'is-white-piece' : 'is-black-piece'} ${isDraggingThis ? 'is-dragging-origin' : ''}`}
                style={{
                  transform: `translate(${col * 100}%, ${row * 100}%)`,
                  zIndex: isMovingTarget ? 6 : 2,
                }}
              >
                <ChessPiece piece={piece} style={pieceStyle} className="piece-svg" />
              </div>
            );
          })}
        </div>

        {/* SVG Arrows Layer */}
        {allArrows.length > 0 && (
          <svg className="board-arrows" viewBox="0 0 800 800" aria-hidden="true">
            {allArrows.map((a, idx) => {
              const s = sqCenter(a.from, flipped);
              const e = sqCenter(a.to, flipped);
              const dx = e.x - s.x;
              const dy = e.y - s.y;
              const len = Math.hypot(dx, dy);
              if (len < 10) return null;
              const ux = dx / len;
              const uy = dy / len;
              const headLen = 30;
              const headW = 24;
              const startX = s.x + ux * 16;
              const startY = s.y + uy * 16;
              const tipX = e.x - ux * 10;
              const tipY = e.y - uy * 10;
              const baseX = tipX - ux * headLen;
              const baseY = tipY - uy * headLen;
              const nx = -uy;
              const ny = ux;
              const strokeW = a.width ?? 15;
              return (
                <g key={`${a.from}-${a.to}-${idx}`} opacity={a.opacity ?? 0.82}>
                  <line
                    x1={startX}
                    y1={startY}
                    x2={baseX}
                    y2={baseY}
                    stroke={a.color}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                  />
                  <polygon
                    points={`${tipX},${tipY} ${baseX + nx * headW},${baseY + ny * headW} ${baseX - nx * headW},${baseY - ny * headW}`}
                    fill={a.color}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Classification Badge on destination square */}
        {showMoveBadges && lastMove && lastMoveClassification && (() => {
          const { col, row } = sqToGrid(lastMove.to, flipped);
          return (
            <div
              className="board-badge-anchor"
              style={{
                left: `${(col + 1) * 12.5}%`,
                top: `${row * 12.5}%`,
              }}
            >
              <ClassificationBadge classification={lastMoveClassification} size={24} />
            </div>
          );
        })()}

        {/* Active Drag Ghost */}
        {dragState && (
          <div
            className="board-drag-ghost"
            style={{
              left: dragState.x,
              top: dragState.y,
            }}
          >
            <ChessPiece piece={dragState.piece} style={pieceStyle} className="piece-svg" />
          </div>
        )}

        {/* Promotion Picker Overlay */}
        {pendingPromotion && (
          <div className="promo-backdrop" onClick={() => setPendingPromotion(null)}>
            <div className="promo-modal" onClick={(e) => e.stopPropagation()}>
              {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  className="promo-btn"
                  onClick={() => {
                    onMove?.(pendingPromotion.from, pendingPromotion.to, promo);
                    setPendingPromotion(null);
                  }}
                >
                  <ChessPiece
                    piece={`${pendingPromotion.color}${promo.toUpperCase()}`}
                    style={pieceStyle}
                    className="piece-svg"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Subtle bottom-right corner drag-resize handle */}
        {onResizeBoard && (
          <div
            className="board-resize-handle"
            title="Drag to resize chessboard"
            onMouseDown={handleResizePointerDown}
            onClick={(e) => e.stopPropagation()}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M12.5 4.5L4.5 12.5M12.5 8.5L8.5 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
};
