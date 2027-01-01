import { Chess } from 'chess.js';

export interface TrackedPiece {
  id: string;
  sq: string;
  piece: string; // 'wK', 'bP', etc.
}

interface InternalTrackedPiece extends TrackedPiece {
  alive: boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function initialTrackedFromFen(fen: string): InternalTrackedPiece[] {
  const chess = new Chess(fen);
  const board = chess.board();
  const out: InternalTrackedPiece[] = [];
  let seq = 1;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      out.push({
        id: `p${seq++}`,
        sq: `${FILES[f]}${8 - r}`,
        piece: `${p.color}${p.type.toUpperCase()}`,
        alive: true,
      });
    }
  }
  return out;
}

/**
 * Replays moves from `initialFen` up to `targetPly` while preserving BOTH
 * stable piece IDs AND stable array/DOM order across moves.
 * CRITICAL: Never reorder surviving DOM elements when updating squares, because
 * DOM re-insertion cancels running CSS transform transitions in Chromium!
 */
export function getTrackedPiecesAtPly(
  initialFen: string,
  moves: Array<{ from: string; to: string; color: 'w' | 'b'; san: string; promotion?: string; captured?: string }>,
  targetPly: number
): TrackedPiece[] {
  const list = initialTrackedFromFen(initialFen);
  const bySq = new Map<string, InternalTrackedPiece>();
  for (const tp of list) bySq.set(tp.sq, tp);

  const count = Math.max(0, Math.min(moves.length, targetPly));
  for (let i = 0; i < count; i++) {
    const m = moves[i];
    const moving = bySq.get(m.from);
    if (!moving) continue;

    // Mark captured piece dead (keeps all surviving pieces in fixed DOM order!)
    const occupant = bySq.get(m.to);
    if (occupant) {
      occupant.alive = false;
      bySq.delete(m.to);
    } else if (m.captured && moving.piece[1] === 'P' && m.from[0] !== m.to[0]) {
      const epSq = `${m.to[0]}${m.from[1]}`;
      const epPawn = bySq.get(epSq);
      if (epPawn) {
        epPawn.alive = false;
        bySq.delete(epSq);
      }
    }

    bySq.delete(m.from);
    moving.sq = m.to;
    if (m.promotion) {
      moving.piece = `${m.color}${m.promotion.toUpperCase()}`;
    }
    bySq.set(m.to, moving);

    // Move rook simultaneously on castling
    if (m.san.startsWith('O-O-O')) {
      const rank = m.color === 'w' ? '1' : '8';
      const rook = bySq.get(`a${rank}`);
      if (rook) {
        bySq.delete(`a${rank}`);
        rook.sq = `d${rank}`;
        bySq.set(`d${rank}`, rook);
      }
    } else if (m.san.startsWith('O-O')) {
      const rank = m.color === 'w' ? '1' : '8';
      const rook = bySq.get(`h${rank}`);
      if (rook) {
        bySq.delete(`h${rank}`);
        rook.sq = `f${rank}`;
        bySq.set(`f${rank}`, rook);
      }
    }
  }

  // Return surviving pieces strictly in their original creation order!
  return list
    .filter((p) => p.alive)
    .map(({ id, sq, piece }) => ({ id, sq, piece }));
}
