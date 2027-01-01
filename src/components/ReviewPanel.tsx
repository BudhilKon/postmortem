import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Lightbulb,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Star,
  Target,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass/glass-button-group';
import { Flip, tweenNumber } from '../lib/motion';
import type {
  AnalyzedMove,
  ExtractedGame,
  GameSummary,
  MoveClassification,
  ReviewHighlight,
  UiStyle,
} from '../types/chess';
import { CLASSIFICATION_META, CLASSIFICATION_ORDER } from '../lib/theme';
import { formatEval } from '../lib/scoring';
import { ClassificationBadge } from './ClassificationBadge';
import { MoveFigurine } from './ChessPieces';
import { EvalGraph } from './EvalGraph';

export interface RetryState {
  active: boolean;
  targetPly: number;
  status: 'prompt' | 'wrong' | 'close' | 'solved';
  message: string;
  showHint: boolean;
  queue: number[];
}

export interface LinePreviewState {
  active: boolean;
  title: string;
  fenStart: string;
  uciMoves: string[];
  sanMoves: string[];
  step: number;
}

interface ReviewPanelProps {
  game: ExtractedGame;
  uiStyle: UiStyle;
  moves: AnalyzedMove[];
  summary: GameSummary | null;
  currentPly: number;
  totalPlies: number;
  isAnalyzing: boolean;
  activeEngineName: string;
  progressPercent: number;
  progressMoveSan: string;
  onSelectPly: (ply: number) => void;
  onStartRetry: (ply: number, queue?: number[]) => void;
  onCancelRetry: () => void;
  onToggleHint: () => void;
  onRevealSolution: () => void;
  retryState: RetryState | null;
  linePreview: LinePreviewState | null;
  onShowLine: (title: string, fenStart: string, uciMoves: string[], sanMoves: string[]) => void;
  onStepLine: (delta: number) => void;
  onCloseLine: () => void;
  onCycleClassification: (color: 'w' | 'b', cls: MoveClassification) => void;
  onOpenInsights: () => void;
}

const NOTABLE_CLS = new Set<MoveClassification>([
  'brilliant',
  'great',
  'tricky',
  'book',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);

function highlightIcon(id: ReviewHighlight['id']): React.ReactNode {
  if (id === 'openings') return <BookOpen size={14} strokeWidth={1.8} />;
  if (id === 'tactics') return <Target size={14} strokeWidth={1.8} />;
  // Strategy knight silhouette
  return <MoveFigurine piece="n" size={15} />;
}

/** Strips leading piece letter so SAN displays cleanly alongside its figurine icon. */
function sanWithoutPiecePrefix(san: string, piece: string): string {
  if (piece === 'p' || san.startsWith('O-O')) return san;
  return san.replace(/^[KQRBN]/, '');
}

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  game,
  uiStyle,
  moves,
  summary,
  currentPly,
  totalPlies,
  isAnalyzing,
  activeEngineName,
  progressPercent,
  progressMoveSan,
  onSelectPly,
  onStartRetry,
  onCancelRetry,
  onToggleHint,
  onRevealSolution,
  retryState,
  linePreview,
  onShowLine,
  onStepLine,
  onCloseLine,
  onCycleClassification,
  onOpenInsights,
}) => {
  const [breakdownExpanded, setBreakdownExpanded] = useState(true);
  const [activeHighlightId, setActiveHighlightId] = useState<ReviewHighlight['id'] | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const wAccRef = React.useRef<HTMLDivElement | null>(null);
  const bAccRef = React.useRef<HTMLDivElement | null>(null);
  const wRatRef = React.useRef<HTMLDivElement | null>(null);
  const bRatRef = React.useRef<HTMLDivElement | null>(null);
  const breakdownRef = React.useRef<HTMLDivElement | null>(null);

  // Smooth GSAP number count-up whenever a review summary settles
  React.useEffect(() => {
    if (!summary) return;
    tweenNumber(wAccRef.current, summary.white.accuracy, 1, 0.6);
    tweenNumber(bAccRef.current, summary.black.accuracy, 1, 0.6);
    tweenNumber(wRatRef.current, summary.white.estimatedRating, 0, 0.65);
    tweenNumber(bRatRef.current, summary.black.estimatedRating, 0, 0.65);
  }, [summary?.white.accuracy, summary?.black.accuracy, summary?.white.estimatedRating, summary?.black.estimatedRating]);

  const toggleBreakdown = () => {
    const state = breakdownRef.current ? Flip.getState(breakdownRef.current.children) : null;
    setBreakdownExpanded((v) => !v);
    if (state) {
      requestAnimationFrame(() => {
        Flip.from(state, { duration: 0.34, ease: 'power2.out', absolute: false });
      });
    }
  };

  const activeMove = currentPly > 0 ? moves.find((m) => m.ply === currentPly) ?? null : null;

  const activeMoveRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    activeMoveRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentPly]);

  const retryablePlys = useMemo(
    () =>
      moves
        .filter((m) => ['mistake', 'blunder', 'miss'].includes(m.classification))
        .map((m) => m.ply),
    [moves]
  );

  const movePairs = useMemo(() => {
    const pairs: Array<{ moveNumber: number; white?: AnalyzedMove; black?: AnalyzedMove }> = [];
    for (const m of moves) {
      let last = pairs[pairs.length - 1];
      if (!last || last.moveNumber !== m.moveNumber) {
        last = { moveNumber: m.moveNumber };
        pairs.push(last);
      }
      if (m.color === 'w') last.white = m;
      else last.black = m;
    }
    return pairs;
  }, [moves]);

  const showOverview = currentPly === 0 && !retryState?.active && !linePreview?.active;

  const activeHighlight =
    activeHighlightId && summary?.highlights
      ? summary.highlights.find((h) => h.id === activeHighlightId) ?? null
      : null;

  const handleSelectHighlight = (h: ReviewHighlight) => {
    setActiveHighlightId(h.id);
    if (h.targetPly) {
      onSelectPly(h.targetPly);
    }
  };

  const handleNextHighlight = () => {
    if (!summary?.highlights?.length) return;
    const order = summary.highlights;
    const idx = order.findIndex((h) => h.id === activeHighlightId);
    if (idx < 0) {
      handleSelectHighlight(order[0]);
    } else if (idx < order.length - 1) {
      handleSelectHighlight(order[idx + 1]);
    } else {
      setActiveHighlightId(null);
      if (summary.keyMomentPlys.length > 0) {
        onSelectPly(summary.keyMomentPlys[0]);
      }
    }
  };

  const handleShare = () => {
    if (!summary) return;
    const lines = [
      `Postmortem — ${game.whiteName} vs ${game.blackName} (${game.result})`,
      summary.opening ? `Opening: ${summary.opening.eco} ${summary.opening.name}` : null,
      `Accuracy: White ${summary.white.accuracy.toFixed(1)}% (Est. ${summary.white.estimatedRating}) · Black ${summary.black.accuracy.toFixed(1)}% (Est. ${summary.black.estimatedRating})`,
      `Summary: ${summary.coachNarrative}`,
      `Engine: ${summary.engineName || activeEngineName} · D${summary.analysisDepth}`,
    ].filter(Boolean);
    void navigator.clipboard.writeText(lines.join('\n'));
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1600);
  };

  const handleStartReviewFlow = () => {
    if (summary?.highlights?.length) {
      handleSelectHighlight(summary.highlights[0]);
    } else if (moves.length > 0) {
      onSelectPly(1);
    }
  };

  return (
    <div className="panel-inner">
      {/* Live Analysis Progress Strip */}
      {isAnalyzing && (
        <div className="progress-banner">
          <div className="progress-banner-top">
            <span className="progress-dot" />
            <span className="progress-text">
              Analyzing with {activeEngineName} · {progressMoveSan || 'Starting'}
            </span>
            <span className="progress-pct tabular">{progressPercent}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      )}

      {/* Interactive Best-Line Preview Bar */}
      {linePreview?.active && (
        <div className="coach-card is-line-preview">
          <div className="coach-card-header">
            <div className="coach-title-row">
              <Sparkles size={14} strokeWidth={1.7} />
              <span className="coach-line-title">{linePreview.title}</span>
            </div>
            <button type="button" className="icon-btn-sm" onClick={onCloseLine} title="Exit line preview">
              <X size={14} />
            </button>
          </div>
          <div className="line-preview-moves tabular">
            {linePreview.sanMoves.map((san, idx) => (
              <span
                key={`${san}-${idx}`}
                className={`line-chip ${idx + 1 === linePreview.step ? 'is-active' : ''}`}
                onClick={() => onStepLine(idx + 1 - linePreview.step)}
              >
                {san}
              </span>
            ))}
          </div>
          <div className="coach-actions">
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={linePreview.step <= 0}
              onClick={() => onStepLine(-1)}
            >
              Prev
            </button>
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={linePreview.step >= linePreview.uciMoves.length}
              onClick={() => onStepLine(1)}
            >
              Next Move
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={onCloseLine}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Interactive Retry Mistake Trainer */}
      {retryState?.active && activeMove && (
        <div className={`coach-card is-retry is-${retryState.status}`}>
          <div className="coach-card-header">
            <div className="coach-title-row">
              <RotateCcw size={14} strokeWidth={1.8} />
              <span className="coach-line-title">
                Retry Move · {activeMove.moveNumber}
                {activeMove.color === 'w' ? '.' : '…'}
              </span>
              {retryState.queue.length > 0 && (
                <span className="muted-tag tabular">{retryState.queue.length} left</span>
              )}
            </div>
            <button type="button" className="icon-btn-sm" onClick={onCancelRetry} title="Exit retry">
              <X size={14} />
            </button>
          </div>
          <p className="coach-body">{retryState.message}</p>
          {retryState.showHint && activeMove.bestMoveUci && (
            <div className="retry-hint-pill">
              <Lightbulb size={13} />
              <span>
                Consider moving the piece on <strong>{activeMove.bestMoveUci.slice(0, 2)}</strong>
              </span>
            </div>
          )}
          <div className="coach-actions">
            {retryState.status !== 'solved' ? (
              <>
                <button type="button" className="btn-secondary btn-sm" onClick={onToggleHint}>
                  <Lightbulb size={13} /> Hint
                </button>
                <button type="button" className="btn-ghost btn-sm" onClick={onRevealSolution}>
                  Show Best ({activeMove.bestMoveSan})
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => {
                  const next = retryState.queue[0];
                  if (next !== undefined) {
                    onStartRetry(next, retryState.queue.slice(1));
                  } else {
                    onCancelRetry();
                  }
                }}
              >
                {retryState.queue.length > 0 ? 'Next Mistake' : 'Finish Review'}
                <ChevronRight size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* ===================== Overview Screen ===================== */}
      {showOverview && (
        <div className="overview-stack">
          {/* Calm Coach Narrative Summary Bubble */}
          <div className="coach-narrative-card">
            <div className="coach-avatar-monogram" aria-hidden="true">
              <Sparkles size={15} strokeWidth={1.8} />
            </div>
            <div className="coach-narrative-bubble">
              {summary?.opening && (
                <div className="verdict-eyebrow tabular">
                  {summary.opening.eco} · {summary.opening.name}
                </div>
              )}
              <p className="coach-narrative-text">
                {summary
                  ? summary.coachNarrative
                  : isAnalyzing
                  ? 'Evaluating every move locally to prepare your game review.'
                  : `${game.whiteName} vs ${game.blackName}`}
              </p>
            </div>
          </div>

          {/* Smooth Advantage Graph */}
          <div className="graph-card">
            <EvalGraph
              moves={moves}
              currentPly={currentPly}
              totalPlies={totalPlies}
              height={88}
              onSelectPly={(ply) => {
                setActiveHighlightId(null);
                onSelectPly(ply);
              }}
            />
          </div>

          {/* Players & Chess.com-style High-Contrast Accuracy Boxes */}
          {summary && (
            <div className="acc-summary-card">
              <div className="acc-summary-header">
                <span className="acc-row-label">Players</span>
                <div className="acc-player-col">
                  <span className="acc-player-name">{summary.white.name}</span>
                </div>
                <div className="acc-player-col">
                  <span className="acc-player-name">{summary.black.name}</span>
                </div>
              </div>

              <div className="acc-score-row">
                <span className="acc-row-label">Accuracy</span>
                <div ref={wAccRef} className="acc-score-box is-white tabular">
                  {summary.white.accuracy.toFixed(1)}
                </div>
                <div ref={bAccRef} className="acc-score-box is-black tabular">
                  {summary.black.accuracy.toFixed(1)}
                </div>
              </div>

              <div className="acc-score-row">
                <span className="acc-row-label">Game Rating</span>
                <div ref={wRatRef} className="acc-score-box is-white tabular">
                  {summary.white.estimatedRating}
                </div>
                <div ref={bRatRef} className="acc-score-box is-black tabular">
                  {summary.black.estimatedRating}
                </div>
              </div>

              <div className="skills-row">
                <span className="acc-row-label">Skills</span>
                <div className="skills-center">
                  <span className="skills-star-badge">
                    <Star size={11} fill="currentColor" strokeWidth={0} />
                  </span>
                  <span className="skills-score tabular">+{summary.skillsScore}</span>
                </div>
                <span className="skills-caption">{summary.skillsLabel}</span>
              </div>
            </div>
          )}

          {/* Full 11-Row Move Quality Breakdown (Collapsible like Chess.com) */}
          {summary && (
            <div className="section-card">
              <div ref={breakdownRef} className="cls-table">
                {(breakdownExpanded ? CLASSIFICATION_ORDER : ['brilliant' as MoveClassification]).map((cls) => {
                  const meta = CLASSIFICATION_META[cls];
                  const wc = summary.white.counts[cls];
                  const bc = summary.black.counts[cls];
                  return (
                    <div key={cls} className="cls-row">
                      <span className="cls-row-label-left">{meta.label}</span>
                      <button
                        type="button"
                        className="cls-count-btn tabular has-val"
                        disabled={wc === 0}
                        onClick={() => {
                          setActiveHighlightId(null);
                          onCycleClassification('w', cls);
                        }}
                        style={{ color: meta.color }}
                      >
                        {wc}
                      </button>
                      <div className="cls-row-center">
                        <ClassificationBadge classification={cls} size={26} />
                      </div>
                      <button
                        type="button"
                        className="cls-count-btn tabular has-val"
                        disabled={bc === 0}
                        onClick={() => {
                          setActiveHighlightId(null);
                          onCycleClassification('b', cls);
                        }}
                        style={{ color: meta.color }}
                      >
                        {bc}
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className="collapse-toggle-btn"
                onClick={toggleBreakdown}
              >
                {breakdownExpanded ? (
                  <>
                    <ChevronUp size={13} /> Hide breakdown
                  </>
                ) : (
                  <>
                    <ChevronDown size={13} /> All 11 classifications
                  </>
                )}
              </button>
            </div>
          )}

          {/* Primary Review CTAs */}
          <div className="overview-cta-row">
            {uiStyle === 'glass' ? (
              <>
                <GlassButton
                  material="tinted"
                  size="md"
                  className="flex-1 bg-white text-neutral-900"
                  disabled={moves.length === 0}
                  onClick={handleStartReviewFlow}
                >
                  <Play size={14} fill="currentColor" /> Start Review
                </GlassButton>
                {retryablePlys.length > 0 && (
                  <GlassButton
                    size="md"
                    className="flex-1"
                    onClick={() => onStartRetry(retryablePlys[0], retryablePlys.slice(1))}
                  >
                    <RotateCcw size={14} /> Retry ({retryablePlys.length})
                  </GlassButton>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={moves.length === 0}
                  onClick={handleStartReviewFlow}
                >
                  <Play size={14} fill="currentColor" /> Start Review
                </button>
                {retryablePlys.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onStartRetry(retryablePlys[0], retryablePlys.slice(1))}
                  >
                    <RotateCcw size={14} /> Retry ({retryablePlys.length})
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ===================== Active Review Flow ===================== */}
      {!showOverview && (
        <div className="review-detail-stack">
          {/* Active Coach Card: either Focus Highlight (Openings / Tactics / Strategy) OR active Move Coach */}
          {!retryState?.active && !linePreview?.active && (
            <>
              {activeHighlight ? (
                <div className="coach-card is-highlight">
                  <div className="coach-narrative-card is-compact">
                    <div className="coach-avatar-monogram" aria-hidden="true">
                      {highlightIcon(activeHighlight.id)}
                    </div>
                    <div className="coach-narrative-bubble">
                      <div className="highlight-bubble-title">
                        <span>{activeHighlight.title}</span>
                        <span className="muted-tag">{activeHighlight.headline}</span>
                      </div>
                      <p className="coach-narrative-text">{activeHighlight.body}</p>
                    </div>
                  </div>
                  <div className="coach-actions">
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      style={{ flex: 1 }}
                      onClick={handleNextHighlight}
                    >
                      Next <ChevronRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => setActiveHighlightId(null)}
                    >
                      Move view
                    </button>
                  </div>
                </div>
              ) : (
                activeMove && (
                  <div className="coach-card">
                    <div className="coach-card-header">
                      <div className="coach-move-head">
                        <ClassificationBadge classification={activeMove.classification} variant="pill" />
                        <span className="coach-san tabular">
                          {activeMove.moveNumber}
                          {activeMove.color === 'w' ? '.' : '…'} {activeMove.san}
                        </span>
                      </div>
                      <span className="coach-eval-pill tabular">
                        {formatEval(activeMove.evalAfter)}
                      </span>
                    </div>

                    <h3 className="coach-headline">{activeMove.coachHeadline}</h3>
                    <p className="coach-body">{activeMove.coachBody}</p>

                    <div className="motif-row">
                      <span className="motif-chip is-muted">{activeMove.phase}</span>
                      {activeMove.winProbLoss >= 1 && (
                        <span className="motif-chip is-muted tabular">
                          −{activeMove.winProbLoss.toFixed(1)}% win
                        </span>
                      )}
                      {activeMove.bestMoveSan && activeMove.bestMoveSan !== activeMove.san && (
                        <span className="motif-chip">Best: {activeMove.bestMoveSan}</span>
                      )}
                      {activeMove.motifs.slice(0, 3).map((mt, i) => (
                        <span key={`${mt.type}-${i}`} className="motif-chip">
                          {mt.label}
                        </span>
                      ))}
                    </div>

                    <div className="coach-actions">
                      {activeMove.bestLineUci.length > 0 && activeMove.classification !== 'best' && activeMove.classification !== 'forced' && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() =>
                            onShowLine(
                              `Best line instead of ${activeMove.san}`,
                              activeMove.fenBefore,
                              activeMove.bestLineUci.slice(0, 8),
                              activeMove.bestLineSan.slice(0, 8)
                            )
                          }
                        >
                          <Sparkles size={13} /> Best Line
                        </button>
                      )}
                      {activeMove.refutationUci && activeMove.refutationUci.length > 0 && ['blunder', 'mistake', 'miss'].includes(activeMove.classification) && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() =>
                            onShowLine(
                              `Why ${activeMove.san} loses`,
                              activeMove.fenAfter,
                              activeMove.refutationUci!.slice(0, 8),
                              (activeMove.refutationSan || []).slice(0, 8)
                            )
                          }
                        >
                          Refutation
                        </button>
                      )}
                      {['inaccuracy', 'mistake', 'miss', 'blunder', 'tricky'].includes(activeMove.classification) && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => onStartRetry(activeMove.ply)}
                        >
                          <RotateCcw size={13} /> Retry
                        </button>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* Interactive Focus Category Selector: Openings / Tactics / Strategy */}
              {summary?.highlights && summary.highlights.length > 0 && (
                <div className="focus-cards-stack">
                  {summary.highlights.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      className={`focus-card-row ${activeHighlightId === h.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectHighlight(h)}
                    >
                      <span className={`focus-icon is-${h.tone}`}>{highlightIcon(h.id)}</span>
                      <span className="focus-title">{h.title}</span>
                      <span className="focus-sub">{h.headline}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Color-Coded Figurine Move Sheet (matching Chess.com Review layout) */}
          <div className="move-sheet-card">
            <div className="move-sheet-scroll">
              {movePairs.map((pair) => (
                <div key={pair.moveNumber} className="move-row">
                  <span className="move-num tabular">{pair.moveNumber}.</span>
                  {[pair.white, pair.black].map((mv, idx) => {
                    if (!mv) return <span key={idx} className="move-cell is-empty" />;
                    const isActive = currentPly === mv.ply;
                    const cls = mv.classification;
                    const showBadge =
                      cls !== 'forced' &&
                      (mv.isKeyMoment ||
                        ['brilliant', 'great', 'tricky', 'book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls));
                    const tintColor = !isActive && NOTABLE_CLS.has(cls)
                      ? CLASSIFICATION_META[cls].color
                      : undefined;
                    return (
                      <button
                        key={mv.ply}
                        ref={isActive ? activeMoveRef : undefined}
                        type="button"
                        className={`move-cell ${isActive ? 'is-active' : ''}`}
                        onClick={() => {
                          setActiveHighlightId(null);
                          onSelectPly(mv.ply);
                        }}
                      >
                        {showBadge && (
                          <ClassificationBadge classification={cls} size={14} />
                        )}
                        <span
                          className="move-san-wrap"
                          style={tintColor && ['brilliant', 'great', 'tricky', 'book', 'best', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls) ? { color: tintColor } : undefined}
                        >
                          <MoveFigurine piece={mv.piece} size={13} color={isActive ? 'var(--accent-fg)' : tintColor || 'var(--text-primary)'} />
                          <span className="move-san">{sanWithoutPiecePrefix(mv.san, mv.piece)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {game.result && game.result !== '*' && (
                <div className="move-list-result tabular">{game.result}</div>
              )}
            </div>
          </div>

          {/* Smooth Advantage Graph pinned beneath move list */}
          <div className="graph-card is-compact">
            <EvalGraph
              moves={moves}
              currentPly={currentPly}
              totalPlies={totalPlies}
              height={72}
              compact
              onSelectPly={(ply) => {
                setActiveHighlightId(null);
                onSelectPly(ply);
              }}
            />
          </div>

          {/* Bottom Review Action Footer: Highlights · Skills · Share */}
          {uiStyle === 'glass' ? (
            <GlassButtonGroup aria-label="Review actions" size="md" className="w-full justify-between">
              <GlassButtonGroupItem
                className="flex-1"
                onClick={() => {
                  setActiveHighlightId(null);
                  onSelectPly(0);
                }}
              >
                <Sparkles size={13} /> Highlights
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem className="flex-1" onClick={onOpenInsights}>
                <Star size={13} /> Skills
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem className="flex-1" onClick={handleShare}>
                {copiedShare ? <Check size={13} /> : <Share2 size={13} />}
                {copiedShare ? 'Copied' : 'Share'}
              </GlassButtonGroupItem>
            </GlassButtonGroup>
          ) : (
            <div className="review-footer-bar">
              <button
                type="button"
                className="review-footer-btn"
                onClick={() => {
                  setActiveHighlightId(null);
                  onSelectPly(0);
                }}
              >
                <Sparkles size={13} /> Highlights
              </button>
              <button type="button" className="review-footer-btn" onClick={onOpenInsights}>
                <Star size={13} /> Skills
              </button>
              <button type="button" className="review-footer-btn" onClick={handleShare}>
                {copiedShare ? <Check size={13} /> : <Share2 size={13} />}
                {copiedShare ? 'Copied' : 'Share'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
