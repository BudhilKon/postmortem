import { Chess } from 'chess.js';
import type {
  AnalyzedMove,
  ClassificationCounts,
  Color,
  EngineLine,
  EvalScore,
  MoveClassification,
  PhaseStats,
  SideSummary,
} from '../types/chess';

export const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

/** Lichess empirically fitted centipawn -> White winning chances (0..100). */
export function cpToWinProb(cp: number): number {
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function evalToWinProbWhite(cp: number | null, mate: number | null): number {
  if (mate !== null) {
    if (mate > 0) return 100;
    if (mate < 0) return 0;
    return 50;
  }
  return cpToWinProb(cp ?? 0);
}

export function makeEvalScore(cp: number | null, mate: number | null): EvalScore {
  return {
    cp,
    mate,
    winProbWhite: evalToWinProbWhite(cp, mate),
  };
}

export function evalToEffectiveCp(score: EvalScore): number {
  if (score.mate !== null) {
    return score.mate > 0 ? 1200 - Math.min(200, Math.abs(score.mate) * 8) : -1200 + Math.min(200, Math.abs(score.mate) * 8);
  }
  return Math.max(-1200, Math.min(1200, score.cp ?? 0));
}

export function winProbForColor(score: EvalScore, color: Color): number {
  return color === 'w' ? score.winProbWhite : 100 - score.winProbWhite;
}

export function formatEval(score: EvalScore | null | undefined, compact = false): string {
  if (!score) return '0.0';
  if (score.mate !== null) {
    const sign = score.mate > 0 ? (compact ? '' : '+') : '-';
    return `${sign}M${Math.abs(score.mate)}`;
  }
  const pawns = (score.cp ?? 0) / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(compact && Math.abs(pawns) >= 10 ? 0 : Math.abs(pawns) >= 10 ? 1 : 2)}`;
}

/** Per-move accuracy (0..100) from win probability loss (0..100). */
export function moveAccuracyFromWinLoss(winLoss: number): number {
  const loss = Math.max(0, Math.min(100, winLoss));
  if (loss <= 0.1) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/** Material balance from White's perspective (White minus Black). */
export function computeMaterial(fen: string): { white: number; black: number; diff: number; totalNonKing: number } {
  const board = fen.split(' ')[0];
  let white = 0;
  let black = 0;
  for (const ch of board) {
    const lower = ch.toLowerCase();
    const val = PIECE_VALUES[lower];
    if (!val) continue;
    if (ch === ch.toUpperCase()) white += val;
    else black += val;
  }
  return { white, black, diff: white - black, totalNonKing: white + black };
}

/** Detect captured piece counts for displaying material trays. */
export function getCapturedPieces(fen: string): { whiteCaptured: string[]; blackCaptured: string[]; diff: number } {
  const initial: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const whiteLeft: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const blackLeft: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const placement = fen.split(' ')[0];
  for (const ch of placement) {
    const lower = ch.toLowerCase();
    if (!(lower in initial)) continue;
    if (ch === ch.toUpperCase()) whiteLeft[lower]++;
    else blackLeft[lower]++;
  }
  const order = ['q', 'r', 'b', 'n', 'p'];
  const whiteCaptured: string[] = []; // Black pieces captured by White
  const blackCaptured: string[] = []; // White pieces captured by Black
  for (const p of order) {
    const bLost = Math.max(0, initial[p] - blackLeft[p]);
    const wLost = Math.max(0, initial[p] - whiteLeft[p]);
    for (let i = 0; i < bLost; i++) whiteCaptured.push(p);
    for (let i = 0; i < wLost; i++) blackCaptured.push(p);
  }
  const mat = computeMaterial(fen);
  return { whiteCaptured, blackCaptured, diff: mat.diff };
}

export function detectGamePhase(fen: string, ply: number, inBook: boolean): 'opening' | 'middlegame' | 'endgame' {
  const { totalNonKing } = computeMaterial(fen);
  const placement = fen.split(' ')[0];
  const whiteQueens = (placement.match(/Q/g) || []).length;
  const blackQueens = (placement.match(/q/g) || []).length;
  const nonPawnMaterial = computeNonPawnMaterial(fen);

  if (nonPawnMaterial <= 26 || (whiteQueens === 0 && blackQueens === 0 && nonPawnMaterial <= 34) || totalNonKing <= 22) {
    return 'endgame';
  }
  if (inBook || ply <= 16) return 'opening';
  return 'middlegame';
}

function computeNonPawnMaterial(fen: string): number {
  const placement = fen.split(' ')[0];
  let sum = 0;
  for (const ch of placement) {
    const lower = ch.toLowerCase();
    if (lower === 'p' || lower === 'k') continue;
    sum += PIECE_VALUES[lower] || 0;
  }
  return sum;
}

/** Checks if the piece moved to `targetSq` by `color` is hanging / sacrificed. */
export function isPieceSacrifice(
  fenBefore: string,
  fenAfter: string,
  uci: string,
  piece: string,
  captured: string | undefined,
  color: Color,
  bestLineUci: string[]
): boolean {
  if (piece === 'k' || piece === 'p') return false;
  const toSq = uci.slice(2, 4);
  const opp: Color = color === 'w' ? 'b' : 'w';
  const movedVal = PIECE_VALUES[piece] || 0;
  const capturedVal = captured ? PIECE_VALUES[captured] || 0 : 0;

  // Did the player immediately capture equal or higher material? Not a sacrifice.
  if (capturedVal >= movedVal) return false;

  const after = new Chess(fenAfter);
  // Check if opponent can capture on `toSq` directly or leave another piece hanging
  const oppMoves = after.moves({ verbose: true });
  const capturesOnTarget = oppMoves.filter((m) => m.to === toSq && m.captured);
  const attackersOfMoved = after.attackers(toSq as never, opp);
  const defendersOfMoved = after.attackers(toSq as never, color);

  const isTargetAttackedForGain =
    capturesOnTarget.length > 0 &&
    attackersOfMoved.some((sq) => {
      const att = after.get(sq as never);
      return att && (PIECE_VALUES[att.type] || 0) < movedVal;
    });

  const isUndefendedOffer = capturesOnTarget.length > 0 && defendersOfMoved.length === 0;

  // Also check if mover intentionally left ANOTHER higher-or-equal piece hanging (exchange / quiet sac)
  let offeredOtherPiece = false;
  if (!isTargetAttackedForGain && !isUndefendedOffer) {
    const before = new Chess(fenBefore);
    const matBefore = computeMaterial(fenBefore);
    const matAfter = computeMaterial(fenAfter);
    const delta = color === 'w' ? matAfter.diff - matBefore.diff : matBefore.diff - matAfter.diff;
    if (delta >= 0) {
      // Check if an opponent reply wins >= 2 points of material in PV
      for (const m of oppMoves) {
        if (!m.captured) continue;
        const cVal = PIECE_VALUES[m.captured] || 0;
        if (cVal < 3) continue;
        const aVal = PIECE_VALUES[m.piece] || 0;
        const defs = after.attackers(m.to as never, color);
        if (aVal < cVal || defs.length === 0) {
          // Verify that piece wasn't simply moving away from capture
          const wasOnBefore = before.get(m.to as never);
          if (wasOnBefore && wasOnBefore.color === color && wasOnBefore.type === m.captured) {
            offeredOtherPiece = true;
            break;
          }
        }
      }
    }
  }

  if (!isTargetAttackedForGain && !isUndefendedOffer && !offeredOtherPiece) return false;

  // Verify the sacrifice actually lasts (if PV captures back immediately for equal value without risk, ignore obvious trades)
  if (bestLineUci.length >= 2) {
    const probe = new Chess(fenAfter);
    try {
      const r1 = probe.move({ from: bestLineUci[1].slice(0, 2), to: bestLineUci[1].slice(2, 4), promotion: bestLineUci[1][4] });
      if (r1 && bestLineUci.length >= 3) {
        const r2 = probe.move({ from: bestLineUci[2].slice(0, 2), to: bestLineUci[2].slice(2, 4), promotion: bestLineUci[2][4] });
        if (r2 && r2.captured && (PIECE_VALUES[r2.captured] || 0) >= movedVal && !isTargetAttackedForGain && !offeredOtherPiece) {
          return false;
        }
      }
    } catch {
      // Ignore PV parse glitches
    }
  }

  return true;
}

export interface ClassifyParams {
  ply: number;
  color: Color;
  uci: string;
  san: string;
  piece: string;
  captured?: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  topLinesBefore: EngineLine[];
  isBook: boolean;
  legalMoveCount: number;
  isCheckmate: boolean;
  prevMove?: { classification: MoveClassification; winProbLoss: number; evalBefore: EvalScore };
}

export function classifyMove(p: ClassifyParams): {
  classification: MoveClassification;
  winProbLoss: number;
  cpLoss: number;
  accuracy: number;
} {
  const wpBefore = winProbForColor(p.evalBefore, p.color);
  const wpAfter = winProbForColor(p.evalAfter, p.color);
  const winProbLoss = Math.max(0, wpBefore - wpAfter);

  const cpBefore = evalToEffectiveCp(p.evalBefore) * (p.color === 'w' ? 1 : -1);
  const cpAfter = evalToEffectiveCp(p.evalAfter) * (p.color === 'w' ? 1 : -1);
  const cpLoss = Math.max(0, cpBefore - cpAfter);
  const accuracy = moveAccuracyFromWinLoss(winProbLoss);

  const bestLine = p.topLinesBefore[0];
  const secondLine = p.topLinesBefore[1];
  const isEngineTop = !!bestLine && bestLine.pvUci[0] === p.uci;

  // Forced move (only legal move)
  if (p.legalMoveCount <= 1) {
    return { classification: 'forced', winProbLoss: 0, cpLoss: 0, accuracy: 100 };
  }

  // Opening theory book move
  if (p.isBook && winProbLoss < 9) {
    return { classification: 'book', winProbLoss, cpLoss, accuracy: Math.max(accuracy, 92) };
  }

  // Checkmate
  if (p.isCheckmate) {
    const sac = isPieceSacrifice(p.fenBefore, p.fenAfter, p.uci, p.piece, p.captured, p.color, bestLine?.pvUci || []);
    return {
      classification: sac && wpBefore < 97 ? 'brilliant' : 'best',
      winProbLoss: 0,
      cpLoss: 0,
      accuracy: 100,
    };
  }

  // Brilliant: genuine piece sacrifice that stays top/near-top, isn't lost, and isn't overkill when already totally winning
  const sac = isPieceSacrifice(p.fenBefore, p.fenAfter, p.uci, p.piece, p.captured, p.color, bestLine?.pvUci || []);
  const gapToSecondWp = (() => {
    if (!bestLine || !secondLine) return 0;
    const wp1 = evalToWinProbWhite(bestLine.scoreCp, bestLine.scoreMate) * (p.color === 'w' ? 1 : -1) + (p.color === 'b' ? 100 : 0);
    const wp2 = evalToWinProbWhite(secondLine.scoreCp, secondLine.scoreMate) * (p.color === 'w' ? 1 : -1) + (p.color === 'b' ? 100 : 0);
    return Math.max(0, wp1 - wp2);
  })();

  if (sac && (isEngineTop || winProbLoss <= 2.4) && wpAfter >= 42 && wpBefore <= 95 && p.ply >= 6) {
    return {
      classification: 'brilliant',
      winProbLoss: isEngineTop ? 0 : winProbLoss,
      cpLoss: isEngineTop ? 0 : cpLoss,
      accuracy: isEngineTop ? 100 : Math.max(accuracy, 96),
    };
  }

  // Great: only move that saves or decisively wins the position (clear gap over PV2)
  if ((isEngineTop || winProbLoss <= 1.2) && gapToSecondWp >= 11 && wpAfter >= 30 && wpBefore <= 92) {
    return {
      classification: 'great',
      winProbLoss: isEngineTop ? 0 : winProbLoss,
      cpLoss: isEngineTop ? 0 : cpLoss,
      accuracy: isEngineTop ? 100 : Math.max(accuracy, 95),
    };
  }

  // Check mate swing errors
  const mateBeforeForMover = p.evalBefore.mate !== null ? p.evalBefore.mate * (p.color === 'w' ? 1 : -1) : null;
  const mateAfterForMover = p.evalAfter.mate !== null ? p.evalAfter.mate * (p.color === 'w' ? 1 : -1) : null;

  const allowedForcedMate = mateAfterForMover !== null && mateAfterForMover < 0 && (mateBeforeForMover === null || mateBeforeForMover >= 0);
  const threwAwayShortMate = mateBeforeForMover !== null && mateBeforeForMover > 0 && mateBeforeForMover <= 6 && (mateAfterForMover === null || mateAfterForMover < 0) && wpAfter < 85;

  if (allowedForcedMate || threwAwayShortMate) {
    return { classification: 'blunder', winProbLoss: Math.max(winProbLoss, 25), cpLoss, accuracy };
  }

  // Miss: opponent made a mistake/blunder leaving a tactical chance, and we failed to punish it
  const oppGiftedChance =
    p.prevMove &&
    (p.prevMove.classification === 'mistake' || p.prevMove.classification === 'blunder' || p.prevMove.classification === 'miss' || p.prevMove.winProbLoss >= 10) &&
    wpBefore >= 55;

  if (oppGiftedChance && winProbLoss >= 9 && !isEngineTop) {
    if (winProbLoss >= 28 && wpAfter < 40) {
      return { classification: 'blunder', winProbLoss, cpLoss, accuracy };
    }
    return { classification: 'miss', winProbLoss, cpLoss, accuracy };
  }

  if (isEngineTop) {
    return {
      classification: 'best',
      winProbLoss: 0,
      cpLoss: 0,
      accuracy: 100,
    };
  }

  // Standard win-prob-loss bands
  if (winProbLoss <= 0.35) {
    return { classification: 'best', winProbLoss: 0, cpLoss: 0, accuracy: 100 };
  }
  if (winProbLoss <= 2.2) {
    return { classification: 'excellent', winProbLoss, cpLoss, accuracy };
  }
  if (winProbLoss <= 5.2) {
    return { classification: 'good', winProbLoss, cpLoss, accuracy };
  }
  if (winProbLoss <= 10.5) {
    return { classification: 'inaccuracy', winProbLoss, cpLoss, accuracy };
  }
  if (winProbLoss <= 20.5) {
    return { classification: 'mistake', winProbLoss, cpLoss, accuracy };
  }
  return { classification: 'blunder', winProbLoss, cpLoss, accuracy };
}

/**
 * Computes game-level CAPS2-inspired accuracy blending volatility-weighted mean
 * and harmonic mean (prevents single garbage-time moves from skewing or masking blunders).
 */
export function computeSideAccuracy(moves: AnalyzedMove[], color: Color): number {
  const sideMoves = moves.filter((m) => m.color === color && m.classification !== 'forced');
  if (sideMoves.length === 0) return 100;

  // Non-book moves carry higher weight, matching Chess.com Game Review behavior
  const weights: number[] = [];
  const accs: number[] = [];
  const windowSize = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));

  for (const m of sideMoves) {
    const startIdx = Math.max(0, m.ply - 1 - windowSize);
    const endIdx = Math.min(moves.length - 1, m.ply - 1 + windowSize);
    const localWps: number[] = [];
    for (let i = startIdx; i <= endIdx; i++) {
      localWps.push(moves[i].evalAfter.winProbWhite);
    }
    const mean = localWps.reduce((a, b) => a + b, 0) / localWps.length;
    const variance = localWps.reduce((a, b) => a + (b - mean) ** 2, 0) / localWps.length;
    const stdDev = Math.sqrt(variance);
    let w = Math.max(0.5, Math.min(12, stdDev));
    if (m.classification === 'book') w *= 0.35;
    weights.push(w);
    accs.push(Math.max(1, m.accuracy));
  }

  const totalW = weights.reduce((a, b) => a + b, 0);
  const weightedMean = accs.reduce((sum, a, i) => sum + a * weights[i], 0) / totalW;
  const harmonicMean = accs.length / accs.reduce((sum, a) => sum + 1 / Math.max(10, a), 0);

  const blended = weightedMean * 0.55 + harmonicMean * 0.45;
  return Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;
}

function phaseLabel(acc: number | null): 'Great' | 'Strong' | 'Solid' | 'Inaccurate' | 'Rough' {
  if (acc === null) return 'Solid';
  if (acc >= 90) return 'Great';
  if (acc >= 80) return 'Strong';
  if (acc >= 68) return 'Solid';
  if (acc >= 55) return 'Inaccurate';
  return 'Rough';
}

export function computePhaseStats(moves: AnalyzedMove[], color: Color): PhaseStats {
  const byPhase = (phase: 'opening' | 'middlegame' | 'endgame') => {
    const pm = moves.filter((m) => m.color === color && m.phase === phase && m.classification !== 'forced');
    if (pm.length === 0) return { accuracy: null, moves: 0, label: 'Solid' as const };
    const avg = Math.round((pm.reduce((s, m) => s + m.accuracy, 0) / pm.length) * 10) / 10;
    return { accuracy: avg, moves: pm.length, label: phaseLabel(avg) };
  };
  return {
    opening: byPhase('opening'),
    middlegame: byPhase('middlegame'),
    endgame: byPhase('endgame'),
  };
}

/**
 * Estimates Game Performance Rating from accuracy, ACPL, and known player/opponent rating.
 * Mirrors Chess.com's calm performance-rating band feel (clamped 100..3200, rounded to 50).
 */
export function estimateGameRating(accuracy: number, acpl: number, ownRating?: number, oppRating?: number): number {
  // Base intrinsic performance rating derived strictly from accuracy & ACPL
  // ~50% acc -> ~650, 70% -> ~1150, 80% -> ~1500, 88% -> ~1900, 93% -> ~2250, 97% -> ~2650
  const accCurve = 250 + Math.pow(Math.max(0, accuracy) / 100, 2.35) * 2650;
  const acplPenalty = Math.min(800, acpl * 2.2);
  let intrinsic = accCurve - acplPenalty * 0.18;

  if (ownRating && ownRating > 100) {
    // Anchor gently toward the game's actual strength band (like Chess.com Game Rating does)
    const anchor = oppRating && oppRating > 100 ? (ownRating + oppRating) / 2 : ownRating;
    intrinsic = intrinsic * 0.58 + anchor * 0.42;
  } else if (oppRating && oppRating > 100) {
    intrinsic = intrinsic * 0.72 + oppRating * 0.28;
  }

  return Math.max(100, Math.min(3200, Math.round(intrinsic / 25) * 25));
}

export function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    tricky: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
    forced: 0,
  };
}

export function buildSideSummary(
  name: string,
  color: Color,
  moves: AnalyzedMove[],
  ownRating?: number,
  oppRating?: number
): SideSummary {
  const counts = emptyCounts();
  const sideMoves = moves.filter((m) => m.color === color);
  let totalCpLoss = 0;
  let cpLossCount = 0;
  let timeSum = 0;
  let timeCount = 0;
  let timeTroubleBlunders = 0;

  for (const m of sideMoves) {
    counts[m.classification]++;
    if (m.classification !== 'forced' && m.classification !== 'book') {
      totalCpLoss += Math.min(1000, m.cpLoss);
      cpLossCount++;
    }
    if (m.timeSpentSec !== undefined && m.timeSpentSec >= 0) {
      timeSum += m.timeSpentSec;
      timeCount++;
    }
    if (
      m.clockSec !== undefined &&
      m.clockSec <= 15 &&
      (m.classification === 'blunder' || m.classification === 'mistake' || m.classification === 'miss')
    ) {
      timeTroubleBlunders++;
    }
  }

  const accuracy = computeSideAccuracy(moves, color);
  const acpl = cpLossCount > 0 ? Math.round(totalCpLoss / cpLossCount) : 0;
  const estimatedRating = estimateGameRating(accuracy, acpl, ownRating, oppRating);
  const phases = computePhaseStats(moves, color);

  return {
    name,
    rating: ownRating,
    accuracy,
    estimatedRating,
    acpl,
    counts,
    phases,
    avgTimePerMove: timeCount > 0 ? Math.round((timeSum / timeCount) * 10) / 10 : undefined,
    timeTroubleBlunders,
  };
}
