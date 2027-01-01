import { Chess } from 'chess.js';
import type { AnalyzedMove, ExtractedGame } from '../types/chess';
import { CLASSIFICATION_META } from './theme';
import { formatEval } from './scoring';

export function parseClockTag(comment: string): number | undefined {
  const m = comment.match(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/);
  if (m) {
    return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
  }
  const m2 = comment.match(/\[%clk\s+(\d+):(\d{1,2}(?:\.\d+)?)\]/);
  if (m2) {
    return parseInt(m2[1], 10) * 60 + parseFloat(m2[2]);
  }
  return undefined;
}

export function formatClock(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '';
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  if (clamped < 20 && !Number.isInteger(clamped)) {
    return `${m}:${String(s).padStart(2, '0')}.${Math.floor((clamped % 1) * 10)}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface ParsedGameMove {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  piece: string;
  fenBefore: string;
  fenAfter: string;
  legalMoveCount: number;
  isCheckmate: boolean;
  isCheck: boolean;
  clockSec?: number;
  timeSpentSec?: number;
}

export function parseTimeControlIncrement(tc?: string): { baseSec: number; incSec: number } | null {
  if (!tc) return null;
  const m = tc.match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return null;
  return { baseSec: parseInt(m[1], 10), incSec: m[2] ? parseInt(m[2], 10) : 0 };
}

export function parseHeadersFromPgn(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const re = /^\[(\w+)\s+"([^"]*)"\]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn)) !== null) headers[m[1]] = m[2];
  return headers;
}

/**
 * Extracts move list + exact FENs + clock times from an ExtractedGame.
 * Handles PGN headers, comments, [%clk], FEN starting positions, and fallback SAN lists.
 */
export function extractMovesFromGame(game: ExtractedGame): {
  initialFen: string;
  moves: ParsedGameMove[];
  headers: Record<string, string>;
} {
  const headers = { ...parseHeadersFromPgn(game.pgn || ''), ...game.headers };
  const initialFen = headers.FEN && headers.SetUp === '1' ? headers.FEN : new Chess().fen();

  const chess = new Chess(initialFen);
  let loaded = false;

  if (game.pgn && game.pgn.trim().length > 0) {
    try {
      // chess.js v1.4 supports loadPgn including comments!
      chess.loadPgn(game.pgn.trim());
      loaded = chess.history().length > 0;
    } catch {
      // Try stripping nested braces/comments and loading moves only
      try {
        const cleaned = game.pgn
          .replace(/\{[^}]*\}/g, '')
          .replace(/\([^)]*\)/g, '')
          .replace(/\$\d+/g, '')
          .replace(/\s+/g, ' ');
        chess.loadPgn(cleaned);
        loaded = chess.history().length > 0;
      } catch {
        loaded = false;
      }
    }
  }

  // Build comment lookup keyed by FEN after move from chess.js
  const clockByFen = new Map<string, number>();
  if (loaded) {
    try {
      const comments = chess.getComments();
      for (const c of comments) {
        const sec = parseClockTag(c.comment);
        if (sec !== undefined) clockByFen.set(c.fen, sec);
      }
    } catch {
      // Ignore comment extraction issues
    }
  }

  // Fallback: manually extract [%clk ...] tokens in order of moves
  const sequentialClocks: (number | undefined)[] = [];
  if (game.pgn) {
    const movetext = game.pgn.replace(/^\[.*\]\s*$/gm, '');
    const clkMatches = Array.from(movetext.matchAll(/\[%clk\s+([\d:.]+)\]/g));
    for (const cm of clkMatches) {
      const parsed = parseClockTag(cm[0]);
      sequentialClocks.push(parsed);
    }
  }

  const rawHistory = loaded ? chess.history({ verbose: true }) : [];
  const replay = new Chess(initialFen);
  const moves: ParsedGameMove[] = [];

  const tc = parseTimeControlIncrement(headers.TimeControl || game.timeControl);
  let lastClockW: number | undefined = tc?.baseSec;
  let lastClockB: number | undefined = tc?.baseSec;

  const sourceSans = loaded ? rawHistory.map((h) => h.san) : game.sans || [];

  for (let i = 0; i < sourceSans.length; i++) {
    const san = sourceSans[i];
    const fenBefore = replay.fen();
    const legalMoveCount = replay.moves().length;
    let m;
    try {
      m = replay.move(san);
    } catch {
      try {
        m = replay.move(san, { strict: false });
      } catch {
        break;
      }
    }
    if (!m) break;
    const fenAfter = replay.fen();

    const clockSec =
      clockByFen.get(fenAfter) ??
      sequentialClocks[i] ??
      game.clocks?.[i];

    let timeSpentSec: number | undefined;
    if (clockSec !== undefined) {
      const prev = m.color === 'w' ? lastClockW : lastClockB;
      if (prev !== undefined) {
        timeSpentSec = Math.max(0, Math.round((prev - clockSec + (tc?.incSec ?? 0)) * 10) / 10);
      }
      if (m.color === 'w') lastClockW = clockSec;
      else lastClockB = clockSec;
    }

    moves.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: m.color,
      san: m.san,
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      from: m.from,
      to: m.to,
      promotion: m.promotion,
      captured: m.captured,
      piece: m.piece,
      fenBefore,
      fenAfter,
      legalMoveCount,
      isCheckmate: replay.isCheckmate(),
      isCheck: replay.isCheck(),
      clockSec,
      timeSpentSec,
    });
  }

  return { initialFen, moves, headers };
}

export function buildGameFromPgnText(pgn: string): ExtractedGame {
  const trimmed = pgn.trim();
  const headers = parseHeadersFromPgn(trimmed);
  const whiteRating = headers.WhiteElo ? parseInt(headers.WhiteElo, 10) : undefined;
  const blackRating = headers.BlackElo ? parseInt(headers.BlackElo, 10) : undefined;
  const hash = hashString(trimmed);
  return {
    id: `pgn:${hash}`,
    source: 'pgn',
    url: headers.Link || headers.Site,
    pgn: trimmed,
    headers,
    whiteName: headers.White || 'White',
    blackName: headers.Black || 'Black',
    whiteRating: Number.isFinite(whiteRating) ? whiteRating : undefined,
    blackRating: Number.isFinite(blackRating) ? blackRating : undefined,
    result: headers.Result || '*',
    termination: headers.Termination,
    timeControl: headers.TimeControl,
    date: headers.UTCDate || headers.Date,
    eco: headers.ECO,
    openingName: headers.Opening,
    extractedAt: Date.now(),
  };
}

export function hashString(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Generates a full annotated PGN export containing evals, clocks, glyphs, and coach comments. */
export function exportAnnotatedPgn(game: ExtractedGame, analyzed: AnalyzedMove[]): string {
  const headers: Record<string, string> = {
    Event: game.headers.Event || 'Postmortem Review',
    Site: game.headers.Site || game.url || 'Postmortem',
    Date: game.date || new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    White: game.whiteName,
    Black: game.blackName,
    Result: game.result || '*',
  };
  if (game.whiteRating) headers.WhiteElo = String(game.whiteRating);
  if (game.blackRating) headers.BlackElo = String(game.blackRating);
  if (game.eco) headers.ECO = game.eco;
  if (game.openingName) headers.Opening = game.openingName;
  if (game.timeControl) headers.TimeControl = game.timeControl;

  const headerLines = Object.entries(headers).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`);

  const nags: Partial<Record<string, string>> = {
    brilliant: '!!',
    great: '!',
    inaccuracy: '?!',
    mistake: '?',
    miss: '?',
    blunder: '??',
  };

  const parts: string[] = [];
  for (const m of analyzed) {
    const glyph = nags[m.classification] || '';
    const evalStr = formatEval(m.evalAfter, false);
    const clk = m.clockSec !== undefined ? `[%clk ${formatClock(m.clockSec)}] ` : '';
    const label = CLASSIFICATION_META[m.classification].label;
    const comment = `{${clk}[%eval ${evalStr}] ${label}: ${m.coachHeadline.replace(/[{}]/g, '')}}`;
    if (m.color === 'w') {
      parts.push(`${m.moveNumber}. ${m.san}${glyph} ${comment}`);
    } else {
      parts.push(`${m.san}${glyph} ${comment}`);
    }
  }
  parts.push(game.result || '*');

  return `${headerLines.join('\n')}\n\n${parts.join(' ')}\n`;
}

/** Converts a UCI PV array into readable SAN moves starting from a given FEN. */
export function uciLineToSan(fen: string, uciMoves: string[], maxLen = 10): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (let i = 0; i < Math.min(uciMoves.length, maxLen); i++) {
    const u = uciMoves[i];
    if (!u || u.length < 4) break;
    try {
      const m = chess.move({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        promotion: u[4] || undefined,
      });
      if (!m) break;
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out;
}
