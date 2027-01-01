export type Color = 'w' | 'b';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'tricky'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'forced';

export interface EngineLine {
  multipv: number;
  depth: number;
  scoreCp: number | null;     // From White's perspective, null if mate
  scoreMate: number | null;   // From White's perspective (+N = White mates in N, -N = Black mates in N)
  pvUci: string[];
  pvSan: string[];
  nps?: number;
  nodes?: number;
}

export interface EvalScore {
  cp: number | null;          // White perspective centipawns
  mate: number | null;        // White perspective mate in N
  winProbWhite: number;       // 0..100
}

export interface OpeningInfo {
  eco: string;
  name: string;
}

export interface TacticalMotif {
  type:
    | 'checkmate'
    | 'check'
    | 'fork'
    | 'pin'
    | 'skewer'
    | 'discovered'
    | 'hanging'
    | 'sacrifice'
    | 'promotion'
    | 'castle'
    | 'capture'
    | 'back_rank'
    | 'passed_pawn'
    | 'equalizer'
    | 'winning_advantage'
    | 'endgame_entry'
    | 'time_trouble'
    | 'only_move'
    | 'missed_mate'
    | 'allowed_mate'
    | 'missed_win'
    | 'blunder_piece';
  label: string;
}

export interface AnalyzedMove {
  ply: number;                // 1-indexed half-move
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  piece: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  bestLineSan: string[];
  bestLineUci: string[];
  topLinesBefore: EngineLine[];
  classification: MoveClassification;
  winProbLoss: number;        // 0..100 from mover's perspective
  cpLoss: number;             // Clamped centipawn loss from mover's perspective
  accuracy: number;           // 0..100 per-move accuracy
  coachHeadline: string;
  coachBody: string;
  motifs: TacticalMotif[];
  clockSec?: number;          // Remaining clock in seconds after move
  timeSpentSec?: number;      // Seconds spent on this move
  materialDiffAfter: number;  // White - Black standard piece values
  phase: 'opening' | 'middlegame' | 'endgame';
  opening?: OpeningInfo;
  isKeyMoment: boolean;
  depth: number;
  // Alternative line info if player missed a tactic / blundered
  refutationSan?: string[];
  refutationUci?: string[];
}

export interface ClassificationCounts {
  brilliant: number;
  great: number;
  tricky: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  inaccuracy: number;
  mistake: number;
  miss: number;
  blunder: number;
  forced: number;
}

export interface PhaseStats {
  opening: { accuracy: number | null; moves: number; label: 'Great' | 'Strong' | 'Solid' | 'Inaccurate' | 'Rough' };
  middlegame: { accuracy: number | null; moves: number; label: 'Great' | 'Strong' | 'Solid' | 'Inaccurate' | 'Rough' };
  endgame: { accuracy: number | null; moves: number; label: 'Great' | 'Strong' | 'Solid' | 'Inaccurate' | 'Rough' };
}

export interface SideSummary {
  name: string;
  rating?: number;
  accuracy: number;
  estimatedRating: number;
  acpl: number;               // Average centipawn loss
  counts: ClassificationCounts;
  phases: PhaseStats;
  avgTimePerMove?: number;
  timeTroubleBlunders: number;
}

export interface ReviewHighlight {
  id: 'openings' | 'tactics' | 'strategy';
  title: string;
  headline: string;
  body: string;
  tone: 'positive' | 'mixed' | 'focus';
  targetPly?: number;
}

export interface GameSummary {
  white: SideSummary;
  black: SideSummary;
  opening: OpeningInfo | null;
  verdictHeadline: string;
  verdictSubline: string;
  coachNarrative: string;
  skillsScore: number;         // Calm Chess.com-style Skills delta (+0..+5)
  skillsLabel: string;
  highlights: ReviewHighlight[];
  keyMomentPlys: number[];
  totalPlies: number;
  durationSec?: number;
  analysisDepth: number;
  engineId?: string;
  engineName?: string;
  analyzedAt: number;
}

export interface ExtractedGame {
  id: string;
  source: 'chess.com' | 'lichess' | 'pgn' | 'demo';
  url?: string;
  pgn: string;
  headers: Record<string, string>;
  whiteName: string;
  blackName: string;
  whiteAvatar?: string;
  blackAvatar?: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;             // '1-0' | '0-1' | '1/2-1/2' | '*'
  termination?: string;
  timeControl?: string;
  timeClass?: string;
  date?: string;
  eco?: string;
  openingName?: string;
  flipped?: boolean;          // Perspective of the player viewing the game
  clocks?: (number | undefined)[]; // Parallel array to plies if parsed from DOM
  extractedAt: number;
  sans?: string[];            // Optional fallback SAN list if PGN reconstruction needed
}

export interface CachedReview {
  game: ExtractedGame;
  moves: AnalyzedMove[];
  summary: GameSummary;
  depth: number;
  savedAt: number;
}

export interface VariationNode {
  id: string;
  parentId: string | null;
  ply: number;
  san: string;
  uci: string;
  from: string;
  to: string;
  color: Color;
  fen: string;
  children: VariationNode[];
  evalScore?: EvalScore;
}

export type ThemeMode = 'dark' | 'light';
export type UiStyle = 'glass' | 'classic';
export type PieceStyle = 'light' | 'staunton' | 'minimal' | 'outline';
export type DepthPreset = 'fast' | 'standard' | 'deep' | 'ultra';

export interface ReviewSettings {
  theme: ThemeMode;
  uiStyle: UiStyle;
  pieceStyle: PieceStyle;
  depthPreset: DepthPreset;
  soundEnabled: boolean;
  showBestArrow: boolean;
  showThreatArrow: boolean;
  showCoordinates: boolean;
  showMoveBadges: boolean;
  showEvalBar: boolean;
  multiPv: number;
  boardSize: number;
  engineId: string;
  engineThreads: number;
  autoCheckUpdates: boolean;
}

export const DEPTH_PRESET_VALUES: Record<DepthPreset, { depth: number; label: string; desc: string }> = {
  fast: { depth: 10, label: 'Fast', desc: 'Depth 10 · Instant overview' },
  standard: { depth: 14, label: 'Standard', desc: 'Depth 14 · Balanced precision' },
  deep: { depth: 17, label: 'Deep', desc: 'Depth 17 · Tournament depth' },
  ultra: { depth: 20, label: 'Ultra', desc: 'Depth 20 · Maximum accuracy' },
};

export interface ExtractionResponse {
  ok: boolean;
  game?: ExtractedGame;
  error?: string;
}

export interface ChessComRecentGame {
  url: string;
  pgn: string;
  time_control: string;
  time_class: string;
  end_time: number;
  rated: boolean;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
  accuracies?: { white: number; black: number };
  eco?: string;
}
