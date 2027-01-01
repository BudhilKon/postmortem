import { Chess, type Square } from 'chess.js';
import type {
  AnalyzedMove,
  Color,
  EvalScore,
  GameSummary,
  MoveClassification,
  OpeningInfo,
  ReviewHighlight,
  TacticalMotif,
} from '../types/chess';
import {
  PIECE_VALUES,
  buildSideSummary,
  computeMaterial,
  evalToEffectiveCp,
  formatEval,
  isPieceSacrifice,
  winProbForColor,
} from './scoring';

const PIECE_NAME: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function sqCoords(sq: string): [number, number] {
  return [sq.charCodeAt(0) - 97, parseInt(sq[1], 10) - 1];
}

function isPassedPawn(chess: Chess, sq: string, color: Color): boolean {
  const board = chess.board();
  const [file, rank] = sqCoords(sq);
  const opp: Color = color === 'w' ? 'b' : 'w';
  const dir = color === 'w' ? 1 : -1;
  for (let r = rank + dir; r >= 0 && r < 8; r += dir) {
    for (let f = Math.max(0, file - 1); f <= Math.min(7, file + 1); f++) {
      const piece = board[7 - r][f];
      if (piece && piece.type === 'p' && piece.color === opp) return false;
    }
  }
  return true;
}

/** Detects whether the moved piece forks 2+ valuable or undefended opponent pieces. */
function detectForkTargets(after: Chess, toSq: string, color: Color, movedPiece: string): string[] {
  const opp: Color = color === 'w' ? 'b' : 'w';
  const movedVal = PIECE_VALUES[movedPiece] || 0;
  const board = after.board();
  const targets: string[] = [];

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      if (!piece || piece.color !== opp) continue;
      if (piece.type === 'p') continue;
      const sq = `${String.fromCharCode(97 + f)}${8 - r}` as Square;
      const attackers = after.attackers(sq, color);
      if (!attackers.includes(toSq as Square)) continue;
      const targetVal = PIECE_VALUES[piece.type] || 0;
      const defenders = after.attackers(sq, opp);
      if (piece.type === 'k' || targetVal > movedVal || defenders.length === 0) {
        targets.push(`${PIECE_NAME[piece.type]} on ${sq}`);
      }
    }
  }
  return targets;
}

/** Detects hanging piece left by the mover (simplistic tactical scan). */
function detectBlunderedPiece(after: Chess, color: Color): { piece: string; sq: string } | null {
  const opp: Color = color === 'w' ? 'b' : 'w';
  const board = after.board();
  let worst: { piece: string; sq: string; value: number } | null = null;

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.color !== color || p.type === 'k') continue;
      const sq = `${String.fromCharCode(97 + f)}${8 - r}` as Square;
      const attackers = after.attackers(sq, opp);
      if (attackers.length === 0) continue;
      const defenders = after.attackers(sq, color);
      const val = PIECE_VALUES[p.type] || 0;
      const lowerAttacker = attackers.some((aSq) => {
        const att = after.get(aSq);
        return att && (PIECE_VALUES[att.type] || 0) < val;
      });
      if ((defenders.length === 0 && val >= 3) || (lowerAttacker && val >= 3)) {
        if (!worst || val > worst.value) {
          worst = { piece: PIECE_NAME[p.type], sq, value: val };
        }
      }
    }
  }
  return worst ? { piece: worst.piece, sq: worst.sq } : null;
}

/** Detects whether a sliding piece pins an enemy piece against their king. */
function detectPinCreated(after: Chess, toSq: string, color: Color, movedPiece: string): string | null {
  if (!['b', 'r', 'q'].includes(movedPiece)) return null;
  const opp: Color = color === 'w' ? 'b' : 'w';
  let kingSq: string | null = null;
  const board = after.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && p.type === 'k' && p.color === opp) {
        kingSq = `${String.fromCharCode(97 + f)}${8 - r}`;
      }
    }
  }
  if (!kingSq) return null;

  const [tf, tr] = sqCoords(toSq);
  const [kf, kr] = sqCoords(kingSq);
  const df = kf - tf;
  const dr = kr - tr;
  const isDiag = Math.abs(df) === Math.abs(dr) && df !== 0;
  const isLine = (df === 0 && dr !== 0) || (dr === 0 && df !== 0);

  if (movedPiece === 'b' && !isDiag) return null;
  if (movedPiece === 'r' && !isLine) return null;
  if (movedPiece === 'q' && !isDiag && !isLine) return null;

  const stepF = Math.sign(df);
  const stepR = Math.sign(dr);
  let foundOpp: { type: string; sq: string } | null = null;
  let f = tf + stepF;
  let r = tr + stepR;
  while (f !== kf || r !== kr) {
    const p = board[7 - r][f];
    if (p) {
      if (p.color === color) return null;
      if (foundOpp) return null; // Two blockers
      foundOpp = { type: PIECE_NAME[p.type], sq: `${String.fromCharCode(97 + f)}${r + 1}` };
    }
    f += stepF;
    r += stepR;
  }
  return foundOpp ? `${foundOpp.type} on ${foundOpp.sq}` : null;
}

export interface CoachInput {
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: string;
  captured?: string;
  promotion?: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  classification: MoveClassification;
  bestMoveSan: string | null;
  bestLineUci: string[];
  winProbLoss: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  opening?: OpeningInfo;
  clockSec?: number;
  refutationSan?: string[];
  isCheckmate: boolean;
  isCheck: boolean;
}

export function generateCoachNote(input: CoachInput): {
  headline: string;
  body: string;
  motifs: TacticalMotif[];
} {
  const motifs: TacticalMotif[] = [];
  const after = new Chess(input.fenAfter);
  const sideLabel = input.color === 'w' ? 'White' : 'Black';
  const pieceWord = PIECE_NAME[input.piece] || 'piece';
  const bestSan = input.bestMoveSan;
  const evalBeforeMover = evalToEffectiveCp(input.evalBefore) * (input.color === 'w' ? 1 : -1);
  const evalAfterMover = evalToEffectiveCp(input.evalAfter) * (input.color === 'w' ? 1 : -1);
  const wpAfter = winProbForColor(input.evalAfter, input.color);

  const isCastle = input.san === 'O-O' || input.san === 'O-O-O';
  const mateBefore = input.evalBefore.mate !== null ? input.evalBefore.mate * (input.color === 'w' ? 1 : -1) : null;
  const mateAfter = input.evalAfter.mate !== null ? input.evalAfter.mate * (input.color === 'w' ? 1 : -1) : null;

  if (input.isCheckmate) motifs.push({ type: 'checkmate', label: 'Checkmate' });
  else if (input.isCheck) motifs.push({ type: 'check', label: 'Check' });
  if (isCastle) motifs.push({ type: 'castle', label: 'King safety' });
  if (input.promotion) motifs.push({ type: 'promotion', label: 'Promotion' });
  if (input.captured) motifs.push({ type: 'capture', label: `Captures ${PIECE_NAME[input.captured]}` });

  // Tactical checks
  const forkTargets = detectForkTargets(after, input.to, input.color, input.piece);
  if (forkTargets.length >= 2) {
    motifs.push({ type: 'fork', label: 'Fork' });
  }
  const pinTarget = detectPinCreated(after, input.to, input.color, input.piece);
  if (pinTarget) {
    motifs.push({ type: 'pin', label: 'Pin' });
  }
  if (input.piece === 'p' && isPassedPawn(after, input.to, input.color) && !input.captured) {
    const rankNum = parseInt(input.to[1], 10);
    if ((input.color === 'w' && rankNum >= 5) || (input.color === 'b' && rankNum <= 4)) {
      motifs.push({ type: 'passed_pawn', label: 'Passed pawn' });
    }
  }
  const sac = isPieceSacrifice(
    input.fenBefore,
    input.fenAfter,
    input.uci,
    input.piece,
    input.captured,
    input.color,
    input.bestLineUci
  );
  if (sac && (input.classification === 'brilliant' || input.classification === 'great' || input.classification === 'best')) {
    motifs.push({ type: 'sacrifice', label: 'Sacrifice' });
  }
  if (input.clockSec !== undefined && input.clockSec <= 15 && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(input.classification)) {
    motifs.push({ type: 'time_trouble', label: 'Time trouble' });
  }
  if (mateBefore !== null && mateBefore > 0 && (mateAfter === null || mateAfter < 0)) {
    motifs.push({ type: 'missed_mate', label: 'Missed mate' });
  }
  if (mateAfter !== null && mateAfter < 0 && (mateBefore === null || mateBefore >= 0)) {
    motifs.push({ type: 'allowed_mate', label: 'Allows mate' });
  }

  const refMove = input.refutationSan?.[0];
  const matBefore = computeMaterial(input.fenBefore).diff;
  const matAfter = computeMaterial(input.fenAfter).diff;
  const matDrop = input.color === 'w' ? matBefore - matAfter : matAfter - matBefore;
  const hanging = ['blunder', 'mistake', 'miss'].includes(input.classification) ? detectBlunderedPiece(after, input.color) : null;
  if (hanging && ['blunder', 'mistake'].includes(input.classification)) {
    motifs.push({ type: 'hanging', label: `Hanging ${hanging.piece}` });
  }

  // Endgame simplification check
  const prevQueens = (input.fenBefore.split(' ')[0].match(/[Qq]/g) || []).length;
  const nextQueens = (input.fenAfter.split(' ')[0].match(/[Qq]/g) || []).length;
  const queenTrade = prevQueens === 2 && nextQueens < 2 && input.captured === 'q';
  if (queenTrade && input.phase === 'endgame') {
    motifs.push({ type: 'endgame_entry', label: 'Endgame transition' });
  }

  // Build calm, insightful, Apple-tone coach copy
  if (input.isCheckmate) {
    return {
      headline: `${input.san} delivers checkmate.`,
      body: `${sideLabel} closes out the game cleanly with a forcing mating blow on ${input.to}.`,
      motifs,
    };
  }

  switch (input.classification) {
    case 'book': {
      const openingLabel = input.opening ? `${input.opening.name} (${input.opening.eco})` : 'established opening theory';
      return {
        headline: `${input.san} follows theory.`,
        body: `A standard book move in the ${openingLabel}.`,
        motifs,
      };
    }

    case 'forced': {
      return {
        headline: `${input.san} is the only legal move.`,
        body: `${sideLabel} has no alternative response in this position.`,
        motifs,
      };
    }

    case 'brilliant': {
      const detail =
        forkTargets.length >= 2
          ? `creating a decisive fork against the ${forkTargets.slice(0, 2).join(' and ')}`
          : input.isCheck
          ? `forcing the opponent's king into a compromised shell`
          : `opening decisive tactical lines that cannot be safely declined`;
      return {
        headline: `${input.san} is a brilliant sacrifice.`,
        body: `${cap(pieceWord)} sacrifice on ${input.to}, ${detail}. Evaluation stands at ${formatEval(input.evalAfter)}.`,
        motifs,
      };
    }

    case 'great': {
      motifs.push({ type: 'only_move', label: 'Only move' });
      const why =
        forkTargets.length >= 2
          ? `It hits the ${forkTargets.slice(0, 2).join(' and ')} simultaneously.`
          : pinTarget
          ? `It pins the ${pinTarget} to the king.`
          : evalAfterMover >= 150
          ? `Every other option lets the advantage slip away.`
          : `It is the sole resource that holds the balance.`;
      return {
        headline: `${input.san} finds the critical move.`,
        body: `The only strong reply in a sharp position. ${why}`,
        motifs,
      };
    }

    case 'tricky': {
      const compare = bestSan && bestSan !== input.san ? ` Against best play, ${bestSan} was steadier.` : '';
      return {
        headline: `${input.san} is a tricky move.`,
        body: `Sets practical problems that put the opponent under immediate pressure.${compare}`,
        motifs,
      };
    }

    case 'best': {
      if (forkTargets.length >= 2) {
        return {
          headline: `${input.san} is the strongest move.`,
          body: `It forks the ${forkTargets.slice(0, 2).join(' and ')}, putting immediate pressure on the position.`,
          motifs,
        };
      }
      if (pinTarget) {
        return {
          headline: `${input.san} is the engine's top choice.`,
          body: `It clamps down with a pin on the ${pinTarget}.`,
          motifs,
        };
      }
      if (isCastle) {
        return {
          headline: `${input.san} is best — securing the king.`,
          body: `Tucks the king to safety while connecting the rooks.`,
          motifs,
        };
      }
      if (queenTrade && wpAfter >= 65) {
        return {
          headline: `${input.san} simplifies cleanly.`,
          body: `Trading queens consolidates the advantage and removes counterplay.`,
          motifs,
        };
      }
      if (mateAfter !== null && mateAfter > 0) {
        return {
          headline: `${input.san} forces mate in ${Math.abs(mateAfter)}.`,
          body: `Precise conversion leaving no defensive escape.`,
          motifs,
        };
      }
      return {
        headline: `${input.san} is the best move.`,
        body: `Maintains maximum precision at ${formatEval(input.evalAfter)}.`,
        motifs,
      };
    }

    case 'excellent': {
      const compare = bestSan && bestSan !== input.san ? ` ${bestSan} scored marginally higher.` : '';
      return {
        headline: `${input.san} is an excellent choice.`,
        body: `Keeps full control and gives up virtually nothing.${compare}`,
        motifs,
      };
    }

    case 'good': {
      const compare = bestSan && bestSan !== input.san ? ` ${bestSan} was slightly sharper.` : '';
      return {
        headline: `${input.san} is a solid move.`,
        body: `A playable continuation that keeps the position manageable.${compare}`,
        motifs,
      };
    }

    case 'inaccuracy': {
      const alt = bestSan ? ` ${bestSan} would have been more accurate.` : '';
      const timeHint = input.clockSec !== undefined && input.clockSec <= 15 ? ' Made under clock pressure.' : '';
      return {
        headline: `${input.san} is a slight inaccuracy.`,
        body: `Allows the evaluation to drift to ${formatEval(input.evalAfter)}.${alt}${timeHint}`,
        motifs,
      };
    }

    case 'mistake': {
      const alt = bestSan ? ` ${bestSan} kept the position together.` : '';
      const threat = refMove ? ` After ${refMove}, the opponent gains clear momentum.` : '';
      const hangingText = hanging ? ` The ${hanging.piece} on ${hanging.sq} becomes vulnerable.` : '';
      return {
        headline: `${input.san} is a mistake.`,
        body: `Drops significant value (${formatEval(input.evalBefore)} → ${formatEval(input.evalAfter)}).${hangingText}${threat}${alt}`,
        motifs,
      };
    }

    case 'miss': {
      motifs.push({ type: 'missed_win', label: 'Missed chance' });
      const alt = bestSan ? ` ${bestSan} would have capitalized on the error.` : '';
      const mateHint =
        mateBefore !== null && mateBefore > 0 ? ` There was a forced mate in ${Math.abs(mateBefore)}.` : '';
      return {
        headline: `${input.san} misses an opportunity.`,
        body: `The opponent left a tactical opening that went unpunished.${mateHint}${alt}`,
        motifs,
      };
    }

    case 'blunder': {
      if (mateAfter !== null && mateAfter < 0) {
        const alt = bestSan ? ` ${bestSan} prevented the attack.` : '';
        return {
          headline: `${input.san} walks into mate in ${Math.abs(mateAfter)}.`,
          body: `Allows a decisive forcing sequence${refMove ? ` starting with ${refMove}` : ''}.${alt}`,
          motifs,
        };
      }
      if (mateBefore !== null && mateBefore > 0) {
        return {
          headline: `${input.san} throws away a forced mate.`,
          body: `${bestSan || 'The top engine move'} finished the game in ${Math.abs(mateBefore)}.`,
          motifs,
        };
      }
      const hangingNote = hanging
        ? ` Leaves the ${hanging.piece} on ${hanging.sq} hanging.`
        : matDrop >= 2
        ? ` Concedes decisive material.`
        : '';
      const refNote = refMove ? ` The refutation begins with ${refMove}.` : '';
      const alt = bestSan ? ` ${bestSan} was the stronger continuation.` : '';
      return {
        headline: `${input.san} is a blunder.`,
        body: `Swings the evaluation sharply (${formatEval(input.evalBefore)} → ${formatEval(input.evalAfter)}).${hangingNote}${refNote}${alt}`,
        motifs,
      };
    }
  }
}

export function buildGameSummary(
  whiteName: string,
  blackName: string,
  whiteRating: number | undefined,
  blackRating: number | undefined,
  result: string,
  moves: AnalyzedMove[],
  opening: OpeningInfo | null,
  depth: number,
  engineMeta?: { id: string; shortName: string }
): GameSummary {
  const white = buildSideSummary(whiteName, 'w', moves, whiteRating, blackRating);
  const black = buildSideSummary(blackName, 'b', moves, blackRating, whiteRating);

  // Pick up to 8 highest-impact key moments (turning points, brilliancies, decisive blunders/misses)
  const scored = moves
    .map((m) => {
      let score = m.winProbLoss;
      if (m.classification === 'brilliant') score += 28;
      if (m.classification === 'great') score += 16;
      if (m.classification === 'miss') score += 12;
      if (m.classification === 'blunder') score += 18;
      if (m.evalBefore.mate !== null || m.evalAfter.mate !== null) score += 8;
      return { ply: m.ply, score, cls: m.classification };
    })
    .filter((x) => ['brilliant', 'great', 'blunder', 'mistake', 'miss'].includes(x.cls) || x.score >= 12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply);

  const keyMomentPlys = scored.map((x) => x.ply);
  const keySet = new Set(keyMomentPlys);
  for (const m of moves) {
    m.isKeyMoment = keySet.has(m.ply);
  }

  // Determine the user's focal perspective (prefer higher-rated or winner for calm summary framing)
  const whiteBlunders = moves.filter((m) => m.color === 'w' && m.classification === 'blunder').length;
  const blackBlunders = moves.filter((m) => m.color === 'b' && m.classification === 'blunder').length;
  const hadMateSwing = moves.some(
    (m) =>
      m.evalAfter.mate !== null &&
      m.evalAfter.mate !== 0 &&
      (m.classification === 'blunder' || m.classification === 'mistake')
  );
  const peakWhiteWp = Math.max(50, ...moves.map((m) => m.evalAfter.winProbWhite));
  const peakBlackWp = Math.max(50, ...moves.map((m) => 100 - m.evalAfter.winProbWhite));
  const earlyMistake = moves.find(
    (m) => m.ply <= 14 && (m.classification === 'mistake' || m.classification === 'blunder' || m.classification === 'inaccuracy')
  );

  // Build Chess.com-style Coach Narrative Summary
  let coachNarrative = 'Both sides traded accurate moves throughout a balanced contest.';
  if (result === '1-0') {
    if (hadMateSwing) {
      coachNarrative = `${whiteName} found the decisive mating attack after ${blackName} slipped under pressure. Keeping the king safe was the turning point.`;
    } else if (peakBlackWp >= 72) {
      coachNarrative = `${blackName} built a promising advantage early, but ${whiteName} turned the game around in the critical moments.`;
    } else if (white.accuracy >= 88) {
      coachNarrative = `${whiteName} controlled the game cleanly with accurate maneuvering and steady pressure from opening to finish.`;
    } else {
      coachNarrative = `${whiteName} did a good job building an advantage and converting the key tactical chances down the stretch.`;
    }
  } else if (result === '0-1') {
    if (hadMateSwing) {
      coachNarrative = `${blackName} capitalized on a mating attack after the king became exposed. Let’s look closely at where the defense cracked.`;
    } else if (peakWhiteWp >= 72) {
      coachNarrative = `${whiteName} built a strong advantage before letting counterplay take over. Focus on keeping up the pressure.`;
    } else if (black.accuracy >= 88) {
      coachNarrative = `${blackName} navigated every phase with precision and closed out the win smoothly.`;
    } else {
      coachNarrative = `${blackName} held steady in the sharp lines and punished the decisive mistake.`;
    }
  } else {
    coachNarrative =
      (white.accuracy + black.accuracy) / 2 >= 86
        ? 'Both sides played sharply with very few slips, steering the game into a well-earned draw.'
        : 'Both players created real chances in a dynamic fight before splitting the point.';
  }

  // Skills Score (calm +0..+5 indicator echoing Chess.com Skills row)
  const focusSide = result === '0-1' ? black : white;
  let skillsScore = 0;
  if (focusSide.accuracy >= 70) skillsScore++;
  if (focusSide.accuracy >= 84) skillsScore++;
  if (focusSide.counts.brilliant + focusSide.counts.great >= 1) skillsScore++;
  if ((focusSide.phases.opening.accuracy ?? 0) >= 82) skillsScore++;
  if (focusSide.counts.blunder === 0) skillsScore++;
  const skillsLabel =
    skillsScore >= 4 ? 'Strong command' : skillsScore >= 2 ? 'Solid fundamentals' : 'Room to sharpen';

  // Three interactive post-game Review Focus Highlights: Openings / Tactics / Strategy
  const openingErr = earlyMistake;
  const openingAcc = Math.round(
    ((white.phases.opening.accuracy ?? 80) + (black.phases.opening.accuracy ?? 80)) / 2
  );
  const openingHighlight: ReviewHighlight = openingErr
    ? {
        id: 'openings',
        title: 'Openings',
        tone: 'focus',
        targetPly: openingErr.ply,
        headline: `Early slip on ${openingErr.moveNumber}${openingErr.color === 'w' ? '.' : '…'} ${openingErr.san}`,
        body: `${opening ? `In the ${opening.name}, ` : ''}an early ${openingErr.classification} gave up momentum before the middlegame took shape.`,
      }
    : {
        id: 'openings',
        title: 'Openings',
        tone: 'positive',
        targetPly: moves.find((m) => m.phase === 'opening' && m.classification !== 'book')?.ply ?? (moves[0]?.ply ?? 1),
        headline: opening ? `Solid ${opening.name}` : 'Clean opening play',
        body: `Both sides handled the opening cleanly (${openingAcc}% average accuracy) and entered the middlegame on steady footing.`,
      };

  const tacticTarget = moves
    .filter((m) => ['brilliant', 'blunder', 'miss', 'great', 'tricky'].includes(m.classification))
    .sort((a, b) => {
      const rank = (x: AnalyzedMove) =>
        x.classification === 'brilliant' ? 100 : x.classification === 'blunder' ? 90 : x.classification === 'miss' ? 75 : x.classification === 'great' ? 70 : 60;
      return rank(b) + b.winProbLoss - (rank(a) + a.winProbLoss);
    })[0];

  const tacticsHighlight: ReviewHighlight =
    whiteBlunders + blackBlunders > 0 || hadMateSwing
      ? {
          id: 'tactics',
          title: 'Tactics',
          tone: 'focus',
          targetPly: tacticTarget?.ply,
          headline: hadMateSwing ? 'King safety decided it' : 'Decisive tactical swing',
          body: hadMateSwing
            ? 'King safety proved costly once lines opened. Giving the king breathing room earlier prevents sudden mating nets.'
            : `Look at ${tacticTarget ? `${tacticTarget.moveNumber}${tacticTarget.color === 'w' ? '.' : '…'} ${tacticTarget.san}` : 'the turning point'} — spotting checks, captures, and loose pieces before committing saves games.`,
        }
      : {
          id: 'tactics',
          title: 'Tactics',
          tone: 'positive',
          targetPly: tacticTarget?.ply,
          headline: 'Sharp tactical alertness',
          body:
            white.counts.brilliant + black.counts.brilliant > 0
              ? 'Featured strong tactical vision with forcing sacrifices and minimal oversights.'
              : 'Neither side allowed a major blunder or unforced mate throughout the game.',
        };

  const strategyTarget =
    moves.find(
      (m) =>
        m.phase !== 'opening' &&
        (m.classification === 'best' || m.classification === 'excellent') &&
        !m.captured &&
        !m.motifs.some((mt) => mt.type === 'checkmate')
    ) ?? moves.find((m) => m.phase === 'middlegame') ?? moves[Math.floor(moves.length / 2)];

  const bestMidAcc = Math.max(white.phases.middlegame.accuracy ?? 0, black.phases.middlegame.accuracy ?? 0);
  const strategyHighlight: ReviewHighlight =
    bestMidAcc >= 78
      ? {
          id: 'strategy',
          title: 'Strategy',
          tone: 'positive',
          targetPly: strategyTarget?.ply,
          headline: 'Composed positional play',
          body: `Strong piece maneuvering across the middlegame (${bestMidAcc.toFixed(0)}% phase accuracy). Pieces steadily found active squares.`,
        }
      : {
          id: 'strategy',
          title: 'Strategy',
          tone: 'mixed',
          targetPly: strategyTarget?.ply,
          headline: 'Focus on piece coordination',
          body: 'Improving the worst-placed piece and contesting open files will help convert balanced positions more reliably.',
        };

  const highlights: ReviewHighlight[] = [openingHighlight, tacticsHighlight, strategyHighlight];

  let verdictHeadline = 'An evenly contested battle.';
  let verdictSubline = 'Both sides traded accurate play throughout.';

  const diff = white.accuracy - black.accuracy;
  if (result === '1-0') {
    if (diff >= 8) {
      verdictHeadline = `${whiteName} controlled the game.`;
      verdictSubline = `${white.accuracy.toFixed(1)}% accuracy with steady precision from opening to finish.`;
    } else if (diff <= -5) {
      verdictHeadline = `${whiteName} prevailed in a wild finish.`;
      verdictSubline = `A late swing turned the tables despite ${blackName}'s higher overall accuracy.`;
    } else {
      verdictHeadline = `${whiteName} converted the victory.`;
      verdictSubline = `Capitalized on the critical moments when the position sharpened.`;
    }
  } else if (result === '0-1') {
    if (diff <= -8) {
      verdictHeadline = `${blackName} controlled the game.`;
      verdictSubline = `${black.accuracy.toFixed(1)}% accuracy with decisive pressure throughout.`;
    } else if (diff >= 5) {
      verdictHeadline = `${blackName} turned the game around.`;
      verdictSubline = `Found the winning moment after ${whiteName} led earlier on.`;
    } else {
      verdictHeadline = `${blackName} converted the victory.`;
      verdictSubline = `Steadier nerves in the turning points sealed the full point.`;
    }
  } else if (result === '1/2-1/2') {
    const avg = (white.accuracy + black.accuracy) / 2;
    if (avg >= 88) {
      verdictHeadline = 'A high-precision draw.';
      verdictSubline = 'Neither side gave away a decisive opening.';
    } else {
      verdictHeadline = 'A sharp game ending in a draw.';
      verdictSubline = 'Both sides created and missed chances before splitting the point.';
    }
  }

  const totalTimeW = moves.filter((m) => m.color === 'w' && m.timeSpentSec !== undefined).reduce((s, m) => s + (m.timeSpentSec || 0), 0);
  const totalTimeB = moves.filter((m) => m.color === 'b' && m.timeSpentSec !== undefined).reduce((s, m) => s + (m.timeSpentSec || 0), 0);
  const hasClocks = moves.some((m) => m.timeSpentSec !== undefined);

  return {
    white,
    black,
    opening,
    verdictHeadline,
    verdictSubline,
    coachNarrative,
    skillsScore,
    skillsLabel,
    highlights,
    keyMomentPlys,
    totalPlies: moves.length,
    durationSec: hasClocks ? Math.round(totalTimeW + totalTimeB) : undefined,
    analysisDepth: depth,
    engineId: engineMeta?.id,
    engineName: engineMeta?.shortName,
    analyzedAt: Date.now(),
  };
}
