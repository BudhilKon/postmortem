import React, { useMemo } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import type { AnalyzedMove, GameSummary } from '../types/chess';
import { MaterialGraph, TimeChart } from './EvalGraph';
import { ClassificationBadge } from './ClassificationBadge';
import { CLASSIFICATION_META } from '../lib/theme';
import { formatEval } from '../lib/scoring';

interface InsightsPanelProps {
  moves: AnalyzedMove[];
  summary: GameSummary | null;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onStartRetryAll: (plys: number[]) => void;
}

export const InsightsPanel: React.FC<InsightsPanelProps> = ({
  moves,
  summary,
  currentPly,
  onSelectPly,
  onStartRetryAll,
}) => {
  const hasClocks = useMemo(() => moves.some((m) => m.timeSpentSec !== undefined), [moves]);
  const mistakePlys = useMemo(
    () => moves.filter((m) => ['mistake', 'blunder', 'miss'].includes(m.classification)).map((m) => m.ply),
    [moves]
  );

  if (!summary) {
    return (
      <div className="panel-inner">
        <div className="section-card">
          <div className="empty-mini">Insights appear once game review completes.</div>
        </div>
      </div>
    );
  }

  const phases: Array<{ key: 'opening' | 'middlegame' | 'endgame'; label: string }> = [
    { key: 'opening', label: 'Opening' },
    { key: 'middlegame', label: 'Middlegame' },
    { key: 'endgame', label: 'Endgame' },
  ];

  const whiteBuckets = {
    good:
      summary.white.counts.brilliant +
      summary.white.counts.great +
      summary.white.counts.best +
      summary.white.counts.excellent +
      summary.white.counts.good +
      summary.white.counts.book,
    inacc: summary.white.counts.inaccuracy,
    bad: summary.white.counts.mistake + summary.white.counts.miss + summary.white.counts.blunder,
  };
  const blackBuckets = {
    good:
      summary.black.counts.brilliant +
      summary.black.counts.great +
      summary.black.counts.best +
      summary.black.counts.excellent +
      summary.black.counts.good +
      summary.black.counts.book,
    inacc: summary.black.counts.inaccuracy,
    bad: summary.black.counts.mistake + summary.black.counts.miss + summary.black.counts.blunder,
  };

  return (
    <div className="panel-inner insights-stack">
      {/* Retry All Critical Moments CTA */}
      {mistakePlys.length > 0 && (
        <div className="section-card trainer-card">
          <div>
            <div className="trainer-title">Mistake Trainer</div>
            <div className="trainer-sub">
              Practice all {mistakePlys.length} mistakes, misses &amp; blunders directly on the board.
            </div>
          </div>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => onStartRetryAll(mistakePlys)}
          >
            <RotateCcw size={13} /> Practice
          </button>
        </div>
      )}

      {/* Phase Accuracy Breakdown */}
      <div className="section-card">
        <div className="section-head">
          <span>Phase Accuracy</span>
          <span className="section-hint">White / Black</span>
        </div>
        <div className="phase-grid">
          {phases.map(({ key, label }) => {
            const w = summary.white.phases[key];
            const b = summary.black.phases[key];
            return (
              <div key={key} className="phase-item">
                <div className="phase-item-head">
                  <span className="phase-name">{label}</span>
                  <span className="phase-label-pair tabular">
                    {w.accuracy !== null ? `${w.accuracy.toFixed(0)}%` : '—'}
                    {' · '}
                    {b.accuracy !== null ? `${b.accuracy.toFixed(0)}%` : '—'}
                  </span>
                </div>
                <div className="phase-bars">
                  <div className="phase-bar-track">
                    <div
                      className="phase-bar-fill is-white"
                      style={{ width: `${w.accuracy ?? 0}%` }}
                    />
                  </div>
                  <div className="phase-bar-track">
                    <div
                      className="phase-bar-fill is-black"
                      style={{ width: `${b.accuracy ?? 0}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Move Quality Distribution */}
      <div className="section-card">
        <div className="section-head">
          <span>Consistency</span>
          <span className="section-hint">Solid · Inacc · Errors</span>
        </div>
        <div className="dist-stack">
          {[
            { name: summary.white.name, b: whiteBuckets },
            { name: summary.black.name, b: blackBuckets },
          ].map(({ name, b }) => {
            const total = Math.max(1, b.good + b.inacc + b.bad);
            return (
              <div key={name} className="dist-row">
                <div className="dist-top">
                  <span className="dist-name">{name}</span>
                  <span className="dist-nums tabular">
                    {b.good} / {b.inacc} / {b.bad}
                  </span>
                </div>
                <div className="dist-bar">
                  <span style={{ width: `${(b.good / total) * 100}%`, background: 'var(--text-primary)' }} />
                  <span style={{ width: `${(b.inacc / total) * 100}%`, background: CLASSIFICATION_META.inaccuracy.color }} />
                  <span style={{ width: `${(b.bad / total) * 100}%`, background: CLASSIFICATION_META.blunder.color }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Material Balance */}
      <div className="section-card">
        <div className="section-head">
          <span>Material Balance</span>
          <span className="section-hint">Click to jump</span>
        </div>
        <MaterialGraph moves={moves} currentPly={currentPly} onSelectPly={onSelectPly} />
      </div>

      {/* Clock / Time Management */}
      {hasClocks && (
        <div className="section-card">
          <div className="section-head">
            <span className="inline-icon-head">
              <Clock size={13} /> Time Spent per Move
            </span>
            <span className="section-hint tabular">
              {summary.white.avgTimePerMove ?? 0}s / {summary.black.avgTimePerMove ?? 0}s avg
            </span>
          </div>
          <TimeChart moves={moves} currentPly={currentPly} onSelectPly={onSelectPly} />
          <div className="time-stats-row tabular">
            <div>
              <span className="time-stat-label">White time-trouble errors</span>
              <span className="time-stat-val">{summary.white.timeTroubleBlunders}</span>
            </div>
            <div>
              <span className="time-stat-label">Black time-trouble errors</span>
              <span className="time-stat-val">{summary.black.timeTroubleBlunders}</span>
            </div>
          </div>
        </div>
      )}

      {/* Critical Turning Points */}
      {summary.keyMomentPlys.length > 0 && (
        <div className="section-card">
          <div className="section-head">
            <span>Turning Points</span>
            <span className="section-hint tabular">{summary.keyMomentPlys.length}</span>
          </div>
          <div className="key-moments-list">
            {summary.keyMomentPlys.map((ply) => {
              const m = moves.find((x) => x.ply === ply);
              if (!m) return null;
              return (
                <button key={ply} type="button" className="key-moment-row" onClick={() => onSelectPly(ply)}>
                  <ClassificationBadge classification={m.classification} size={18} />
                  <span className="km-move tabular">
                    {m.moveNumber}
                    {m.color === 'w' ? '.' : '…'} {m.san}
                  </span>
                  <span className="km-desc">{m.coachHeadline}</span>
                  <span className="km-eval tabular">{formatEval(m.evalAfter, true)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
