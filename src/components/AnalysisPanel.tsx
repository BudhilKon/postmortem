import React from 'react';
import { Check, Copy, Pause, Play, RotateCcw, Settings } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import type { EngineLine, UiStyle } from '../types/chess';
import { formatEval, makeEvalScore } from '../lib/scoring';
import { lookupOpening } from '../lib/openings';
import {
  ENGINE_CATALOG,
  getEngineSpec,
  isMultiThreadSupported,
} from '../lib/engineCatalog';

interface AnalysisPanelProps {
  fen: string;
  uiStyle: UiStyle;
  isLiveRunning: boolean;
  onToggleLive: () => void;
  liveLines: EngineLine[];
  multiPv: number;
  onChangeMultiPv: (val: number) => void;
  activeEngineId: string;
  installedEngines: Record<string, { sizeBytes: number; downloadedAt: number }>;
  onSelectEngine: (engineId: string) => void;
  onOpenEngineManager: () => void;
  engineError?: string | null;
  onPlayLineMove: (uci: string) => void;
  inVariation: boolean;
  variationMoves: string[];
  onResetVariation: () => void;
  onStepBackVariation: () => void;
}

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
  fen,
  uiStyle,
  isLiveRunning,
  onToggleLive,
  liveLines,
  multiPv,
  onChangeMultiPv,
  activeEngineId,
  installedEngines,
  onSelectEngine,
  onOpenEngineManager,
  engineError,
  onPlayLineMove,
  inVariation,
  variationMoves,
  onResetVariation,
  onStepBackVariation,
}) => {
  const [copiedFen, setCopiedFen] = React.useState(false);
  const top = liveLines[0];
  const opening = lookupOpening(fen);
  const turn = fen.split(' ')[1] === 'b' ? 'Black to move' : 'White to move';
  const activeSpec = getEngineSpec(activeEngineId);
  const mtSupported = isMultiThreadSupported();

  const availableEngines = ENGINE_CATALOG.filter(
    (e) => (e.builtin || Boolean(installedEngines[e.id])) && (!e.multiThreaded || mtSupported)
  );

  const npsLabel = top?.nps
    ? top.nps >= 1_000_000
      ? `${(top.nps / 1_000_000).toFixed(2)}M n/s`
      : `${Math.round(top.nps / 1000)}k n/s`
    : '—';

  const copyFen = () => {
    void navigator.clipboard.writeText(fen);
    setCopiedFen(true);
    setTimeout(() => setCopiedFen(false), 1400);
  };

  return (
    <div className="panel-inner analysis-stack">
      {/* Live Engine Control Header */}
      <div className="section-card">
        <div className="engine-head">
          <div>
            <div className="engine-title-row">
              <span className={`engine-status-dot ${isLiveRunning ? 'is-running' : ''}`} />
              <span className="engine-title">{activeSpec.name}</span>
              <span className="muted-tag tabular">D{top?.depth ?? 0}</span>
            </div>
            <div className="engine-sub tabular">
              {isLiveRunning ? `Searching · ${npsLabel}` : 'Paused'} · {turn}
            </div>
          </div>

          {uiStyle === 'glass' ? (
            <GlassButton
              size="sm"
              material={isLiveRunning ? 'clear' : 'tinted'}
              className={isLiveRunning ? '' : 'bg-white text-neutral-900'}
              onClick={onToggleLive}
            >
              {isLiveRunning ? (
                <>
                  <Pause size={13} /> Pause
                </>
              ) : (
                <>
                  <Play size={13} fill="currentColor" /> Evaluate
                </>
              )}
            </GlassButton>
          ) : (
            <button
              type="button"
              className={`btn-sm ${isLiveRunning ? 'btn-secondary' : 'btn-primary'}`}
              onClick={onToggleLive}
            >
              {isLiveRunning ? (
                <>
                  <Pause size={13} /> Pause
                </>
              ) : (
                <>
                  <Play size={13} fill="currentColor" /> Evaluate
                </>
              )}
            </button>
          )}
        </div>

        {/* Engine Switcher */}
        <div className={uiStyle === 'glass' ? 'engine-select-glass-row' : 'multipv-row'}>
          {uiStyle === 'glass' ? (
            <>
              <GlassSelect
                label="Engine"
                value={activeEngineId}
                onValueChange={(v) => v && onSelectEngine(v)}
                className="min-w-0 flex-1"
                options={availableEngines.map((e) => ({
                  value: e.id,
                  label: `${e.name} (${e.sizeLabel})`,
                }))}
              />
              <GlassButton
                size="lg"
                className="w-12 !px-0 shrink-0"
                aria-label="Download or manage engines"
                title="Download or manage engines"
                onClick={onOpenEngineManager}
              >
                <Settings size={16} />
              </GlassButton>
            </>
          ) : (
            <>
              <span className="multipv-label">Engine</span>
              <div className="engine-select-wrap">
                <select
                  className="engine-select"
                  value={activeEngineId}
                  aria-label="Choose chess engine"
                  onChange={(e) => onSelectEngine(e.target.value)}
                >
                  {availableEngines.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.sizeLabel})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-btn-sm"
                  title="Download or manage engines"
                  onClick={onOpenEngineManager}
                >
                  <Settings size={14} />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Multi-PV Selector */}
        <div className="multipv-row">
          <span className="multipv-label">Engine lines</span>
          <div className="seg-mini">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={`seg-mini-btn tabular ${multiPv === n ? 'is-active' : ''}`}
                onClick={() => onChangeMultiPv(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {engineError && <div className="engine-error-banner" style={{ marginTop: 10 }}>{engineError}</div>}
      </div>

      {/* Variation Explorer Banner */}
      {inVariation && (
        <div className="variation-card">
          <div className="variation-top">
            <span className="variation-badge">Variation</span>
            <div className="variation-btns">
              <button type="button" className="btn-ghost btn-sm" onClick={onStepBackVariation}>
                Undo
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={onResetVariation}>
                <RotateCcw size={12} /> Main line
              </button>
            </div>
          </div>
          <div className="variation-moves tabular">
            {variationMoves.map((san, idx) => (
              <span key={`${san}-${idx}`} className="variation-chip">
                {san}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Multi-PV Lines */}
      <div className="section-card">
        <div className="section-head">
          <span>Top Lines</span>
          <span className="section-hint">Click any move to explore</span>
        </div>
        {liveLines.length === 0 ? (
          <div className="empty-mini">
            {isLiveRunning ? 'Calculating candidate moves…' : 'Press Evaluate to start live Stockfish analysis.'}
          </div>
        ) : (
          <div className="pv-list">
            {liveLines.map((line) => {
              const scoreObj = makeEvalScore(line.scoreCp, line.scoreMate);
              const whiteLeads = (line.scoreMate !== null ? line.scoreMate > 0 : (line.scoreCp ?? 0) >= 0);
              return (
                <div key={line.multipv} className="pv-row">
                  <span className={`pv-eval tabular ${whiteLeads ? 'is-white' : 'is-black'}`}>
                    {formatEval(scoreObj, true)}
                  </span>
                  <div className="pv-moves tabular">
                    {line.pvSan.slice(0, 9).map((san, idx) => (
                      <button
                        key={`${line.multipv}-${idx}`}
                        type="button"
                        className="pv-move-btn"
                        disabled={idx > 0}
                        title={idx === 0 ? `Play ${san}` : undefined}
                        onClick={() => idx === 0 && line.pvUci[0] && onPlayLineMove(line.pvUci[0])}
                      >
                        {san}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Position Inspector */}
      <div className="section-card">
        <div className="section-head">
          <span>Position</span>
          {opening && (
            <span className="section-hint tabular">
              {opening.eco} · {opening.name}
            </span>
          )}
        </div>
        <div className="fen-box">
          <code className="fen-code mono">{fen}</code>
          <button type="button" className="icon-btn-sm" onClick={copyFen} title="Copy FEN">
            {copiedFen ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
        <p className="analysis-tip">
          Drag or click pieces on the board to explore sidelines. Right-click drag to draw arrows (Shift for red, Alt for blue).
        </p>
      </div>
    </div>
  );
};
