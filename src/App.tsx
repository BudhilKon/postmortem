import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeftRight,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { GlassSurfaceProvider } from '@/components/liquid-glass/glass-surface';
import { animateEntrance, attachCursorLight, attachSurfaceSpotlight } from './lib/motion';
import {
  DEPTH_PRESET_VALUES,
  type AnalyzedMove,
  type CachedReview,
  type EngineLine,
  type EvalScore,
  type ExtractedGame,
  type GameSummary,
  type MoveClassification,
  type ReviewSettings,
} from './types/chess';
import {
  DEFAULT_SETTINGS,
  consumePendingGame,
  deleteReviewFromHistory,
  fetchChessComPlayerProfile,
  findCachedReview,
  loadHistory,
  loadSettings,
  rememberUsernames,
  saveReviewToHistory,
  saveSettings,
} from './lib/storage';
import { exportAnnotatedPgn, extractMovesFromGame } from './lib/pgn';
import { StockfishEngine, runFullGameReview } from './lib/engine';
import {
  DEFAULT_ENGINE_ID,
  getEngineSpec,
  isMultiThreadSupported,
} from './lib/engineCatalog';
import {
  UPDATE_STATE_KEY,
  checkForGitHubUpdate,
  dismissUpdateVersion,
  loadAutoCheckUpdates,
  loadUpdateRepo,
  loadUpdateState,
  saveAutoCheckUpdates,
  saveUpdateRepo,
  type UpdateState,
} from './lib/updater';
import {
  deleteEngine,
  downloadEngine,
  getInstalledEngineInfo,
  type DownloadProgress,
} from './lib/engineStore';
import { getCapturedPieces, makeEvalScore } from './lib/scoring';
import { CLASSIFICATION_META } from './lib/theme';
import { soundEngine } from './lib/sound';
import { Board, type BoardArrow } from './components/Board';
import { PlayerBar } from './components/PlayerBar';
import { ReviewPanel, type LinePreviewState, type RetryState } from './components/ReviewPanel';
import { AnalysisPanel } from './components/AnalysisPanel';
import { InsightsPanel } from './components/InsightsPanel';
import { HistoryImportView } from './components/HistoryImportView';
import { SettingsModal } from './components/SettingsModal';

type TabKey = 'review' | 'analysis' | 'insights' | 'history';

export default function App() {
  const [settings, setSettings] = useState<ReviewSettings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<TabKey>('review');
  const [game, setGame] = useState<ExtractedGame | null>(null);
  const [initialFen, setInitialFen] = useState<string>(new Chess().fen());
  const [rawMoves, setRawMoves] = useState<ReturnType<typeof extractMovesFromGame>['moves']>([]);
  const [analyzedMoves, setAnalyzedMoves] = useState<AnalyzedMove[]>([]);
  const [summary, setSummary] = useState<GameSummary | null>(null);
  const [history, setHistory] = useState<CachedReview[]>([]);
  const [homeBanner, setHomeBanner] = useState<string | null>(null);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [booting, setBooting] = useState<boolean>(true);

  // Background full-game review state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressSan, setProgressSan] = useState<string>('');
  const reviewAbortRef = useRef<AbortController | null>(null);
  const reviewEngineRef = useRef<StockfishEngine | null>(null);

  // Interactive sideline variation explorer state
  const [variationBasePly, setVariationBasePly] = useState<number | null>(null);
  const [variationBaseFen, setVariationBaseFen] = useState<string | null>(null);
  const [variationMoves, setVariationMoves] = useState<Array<{ san: string; uci: string; from: string; to: string; fen: string }>>([]);

  // Best-line / refutation preview state
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);

  // Retry Mistakes interactive mode
  const [retryState, setRetryState] = useState<RetryState | null>(null);

  // Live Multi-PV analysis engine state
  const liveEngineRef = useRef<StockfishEngine | null>(null);
  const [isLiveRunning, setIsLiveRunning] = useState<boolean>(false);
  const [liveLines, setLiveLines] = useState<EngineLine[]>([]);

  // On-demand engine library state (IndexedDB)
  const [installedEngines, setInstalledEngines] = useState<Record<string, { sizeBytes: number; downloadedAt: number }>>({});
  const [downloadingEngines, setDownloadingEngines] = useState<Record<string, DownloadProgress>>({});
  const [engineError, setEngineError] = useState<string | null>(null);
  const downloadAbortsRef = useRef<Record<string, AbortController>>({});

  // Daily GitHub update check state
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [updateRepo, setUpdateRepo] = useState<string>('');
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);

  // Chess.com player profile pictures (fetched live from PubAPI if not already extracted from DOM)
  const [playerAvatars, setPlayerAvatars] = useState<{ w?: string; b?: string }>({});
  const avatarCacheRef = useRef<Map<string, string | null>>(new Map());

  // Classification jump cycle tracker
  const clsCycleRef = useRef<Record<string, number>>({});

  // Apply theme & interface style attributes to document root
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.setAttribute('data-ui', settings.uiStyle);
  }, [settings.theme, settings.uiStyle]);

  // Cursor-reactive optical lighting (GSAP quickTo) + localized panel sheen
  useEffect(() => {
    const el = rootRef.current;
    if (!el || settings.uiStyle !== 'glass') return;
    const detachGlobal = attachCursorLight(el);
    const detachPanel = attachSurfaceSpotlight(inspectorRef.current);
    return () => {
      detachGlobal();
      detachPanel?.();
    };
  }, [settings.uiStyle, game?.id]);

  // Single calm entrance reveal once a game loads
  useEffect(() => {
    if (!game) return;
    const targets = document.querySelectorAll('.workspace > section, .workspace > aside');
    if (targets.length > 0) animateEntrance(targets);
  }, [game?.id]);

  useEffect(() => {
    soundEngine.enabled = settings.soundEnabled;
  }, [settings.soundEnabled]);

  const updateSettings = useCallback((patch: Partial<ReviewSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  }, []);

  const stopReview = useCallback(() => {
    reviewAbortRef.current?.abort();
    reviewAbortRef.current = null;
    reviewEngineRef.current?.stop();
    setIsAnalyzing(false);
  }, []);

  const startReview = useCallback(
    async (targetGame: ExtractedGame, depth: number, engineIdOverride?: string, threadsOverride?: number) => {
      stopReview();
      setEngineError(null);
      const abort = new AbortController();
      reviewAbortRef.current = abort;
      setIsAnalyzing(true);
      setProgressPct(0);
      setProgressSan('');
      setSummary(null);
      setAnalyzedMoves([]);

      const chosenId = engineIdOverride ?? settings.engineId;
      const chosenThreads = threadsOverride ?? settings.engineThreads;

      // Recreate review worker if engine or thread count changed
      if (
        !reviewEngineRef.current ||
        reviewEngineRef.current.engineId !== chosenId ||
        reviewEngineRef.current.threads !== chosenThreads
      ) {
        reviewEngineRef.current?.dispose();
        reviewEngineRef.current = new StockfishEngine(chosenId, chosenThreads);
      }
      const engine = reviewEngineRef.current;

      try {
        const result = await runFullGameReview(targetGame, depth, {
          signal: abort.signal,
          engine,
          engineId: chosenId,
          threads: chosenThreads,
          onProgress: (p) => {
            if (abort.signal.aborted) return;
            setProgressPct(p.percent);
            setProgressSan(p.currentMoveSan);
            setAnalyzedMoves(p.partialMoves);
          },
        });
        if (abort.signal.aborted) return;
        setAnalyzedMoves(result.moves);
        setSummary(result.summary);
        setIsAnalyzing(false);
        setProgressPct(100);

        const cached: CachedReview = {
          game: targetGame,
          moves: result.moves,
          summary: result.summary,
          depth,
          savedAt: Date.now(),
        };
        await saveReviewToHistory(cached);
        const refreshed = await loadHistory();
        setHistory(refreshed);
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        console.error('Game review failed:', err);
        setIsAnalyzing(false);
        const msg = err instanceof Error ? err.message : 'Stockfish analysis failed.';
        setEngineError(msg);
        setHomeBanner(msg);
      }
    },
    [stopReview, settings.engineId, settings.engineThreads]
  );

  const loadGame = useCallback(
    async (nextGame: ExtractedGame, cached?: CachedReview, forceReanalyze = false) => {
      setHomeBanner(null);
      setRetryState(null);
      setLinePreview(null);
      setVariationBasePly(null);
      setVariationBaseFen(null);
      setVariationMoves([]);
      setIsAutoPlaying(false);
      setCurrentPly(0);
      setTab('review');
      setGame(nextGame);
      setFlipped(Boolean(nextGame.flipped));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      if (nextGame.source === 'chess.com') {
        void rememberUsernames([nextGame.whiteName, nextGame.blackName]);
      }

      const parsed = extractMovesFromGame(nextGame);
      setInitialFen(parsed.initialFen);
      setRawMoves(parsed.moves);

      const targetDepth = DEPTH_PRESET_VALUES[settings.depthPreset].depth;

      // Use cached review if available and depth/schema match (instant load!)
      const existing = cached ?? (forceReanalyze ? null : await findCachedReview(nextGame.id));
      if (
        existing &&
        !forceReanalyze &&
        existing.moves.length === parsed.moves.length &&
        Array.isArray(existing.summary?.highlights) &&
        typeof existing.summary?.coachNarrative === 'string'
      ) {
        stopReview();
        setAnalyzedMoves(existing.moves);
        setSummary(existing.summary);
        setProgressPct(100);
        return;
      }

      // Immediately start analyzing every move in Stockfish 19 WASM
      void startReview(nextGame, targetDepth);
    },
    [settings.depthPreset, startReview, stopReview]
  );

  // Boot sequence: load settings, installed engines, history, and any pending game handed off by clicking the extension icon
  useEffect(() => {
    let alive = true;
    (async () => {
      const [savedSettings, savedHistory, pending, installed, savedUpdateState, savedUpdateRepo, savedAutoCheck] = await Promise.all([
        loadSettings(),
        loadHistory(),
        consumePendingGame(),
        getInstalledEngineInfo().catch(() => ({} as Record<string, { sizeBytes: number; downloadedAt: number }>)),
        loadUpdateState().catch(() => null),
        loadUpdateRepo().catch(() => ''),
        loadAutoCheckUpdates().catch(() => true),
      ]);
      if (!alive) return;
      if (savedUpdateState) setUpdateState(savedUpdateState);
      setUpdateRepo(savedUpdateRepo);

      // Validate active engine is actually installed & supported here; gracefully fall back to built-in
      let effectiveSettings = { ...savedSettings, autoCheckUpdates: savedAutoCheck };
      const spec = getEngineSpec(savedSettings.engineId);
      const unusable =
        (!spec.builtin && !installed[spec.id]) ||
        (spec.multiThreaded && !isMultiThreadSupported());
      if (unusable) {
        effectiveSettings = { ...savedSettings, engineId: DEFAULT_ENGINE_ID };
        void saveSettings(effectiveSettings);
      }

      setInstalledEngines(installed);
      setSettings(effectiveSettings);
      setHistory(savedHistory);
      soundEngine.enabled = effectiveSettings.soundEnabled;

      if (pending.game) {
        const targetDepth = DEPTH_PRESET_VALUES[effectiveSettings.depthPreset].depth;
        const parsed = extractMovesFromGame(pending.game);
        setGame(pending.game);
        setFlipped(Boolean(pending.game.flipped));
        setInitialFen(parsed.initialFen);
        setRawMoves(parsed.moves);
        setBooting(false);

        const existing = savedHistory.find((h) => h.game.id === pending.game!.id);
        if (
          existing &&
          existing.moves.length === parsed.moves.length &&
          Array.isArray(existing.summary?.highlights) &&
          typeof existing.summary?.coachNarrative === 'string'
        ) {
          setAnalyzedMoves(existing.moves);
          setSummary(existing.summary);
          setProgressPct(100);
        } else {
          void startReview(pending.game, targetDepth, effectiveSettings.engineId, effectiveSettings.engineThreads);
        }
        return;
      }

      // Check ?game= query parameter if reopening a cached game directly
      const params = new URLSearchParams(window.location.search);
      const qGameId = params.get('game');
      if (qGameId) {
        const match = savedHistory.find((h) => h.game.id === qGameId);
        if (match) {
          const parsed = extractMovesFromGame(match.game);
          setGame(match.game);
          setFlipped(Boolean(match.game.flipped));
          setInitialFen(parsed.initialFen);
          setRawMoves(parsed.moves);
          setAnalyzedMoves(match.moves);
          setSummary(match.summary);
          setProgressPct(100);
          setBooting(false);
          return;
        }
      }

      if (pending.error) {
        setHomeBanner(pending.error);
      }
      setBooting(false);
    })();

    return () => {
      alive = false;
      reviewAbortRef.current?.abort();
      Object.values(downloadAbortsRef.current).forEach((ac) => ac.abort());
      reviewEngineRef.current?.dispose();
      liveEngineRef.current?.dispose();
    };
  }, []);

  // Active FEN, last move, eval score & classification based on mode (linePreview > variation > main line)
  const displayState = useMemo(() => {
    if (linePreview?.active) {
      const c = new Chess(linePreview.fenStart);
      let last: { from: string; to: string } | null = null;
      for (let i = 0; i < linePreview.step && i < linePreview.uciMoves.length; i++) {
        const u = linePreview.uciMoves[i];
        try {
          const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          if (m) last = { from: m.from, to: m.to };
        } catch {
          break;
        }
      }
      return {
        fen: c.fen(),
        lastMove: last,
        classification: null as MoveClassification | null,
        evalScore: liveLines[0] ? makeEvalScore(liveLines[0].scoreCp, liveLines[0].scoreMate) : null,
      };
    }

    if (variationMoves.length > 0) {
      const lastVar = variationMoves[variationMoves.length - 1];
      return {
        fen: lastVar.fen,
        lastMove: { from: lastVar.from, to: lastVar.to },
        classification: null as MoveClassification | null,
        evalScore: liveLines[0] ? makeEvalScore(liveLines[0].scoreCp, liveLines[0].scoreMate) : null,
      };
    }

    // Retry mode hides the mistake move and shows position right before the mistake
    if (retryState?.active && retryState.status !== 'solved') {
      const target = analyzedMoves.find((m) => m.ply === retryState.targetPly);
      if (target) {
        return {
          fen: target.fenBefore,
          lastMove: target.ply > 1 ? { from: rawMoves[target.ply - 2].from, to: rawMoves[target.ply - 2].to } : null,
          classification: null as MoveClassification | null,
          evalScore: target.evalBefore,
        };
      }
    }

    if (currentPly === 0) {
      return {
        fen: initialFen,
        lastMove: null,
        classification: null as MoveClassification | null,
        evalScore: analyzedMoves[0]?.evalBefore ?? makeEvalScore(20, null),
      };
    }

    const rm = rawMoves[currentPly - 1];
    const am = analyzedMoves.find((m) => m.ply === currentPly);
    return {
      fen: rm?.fenAfter ?? initialFen,
      lastMove: rm ? { from: rm.from, to: rm.to } : null,
      classification: am?.classification ?? null,
      evalScore:
        tab === 'analysis' && isLiveRunning && liveLines[0]
          ? makeEvalScore(liveLines[0].scoreCp, liveLines[0].scoreMate)
          : am?.evalAfter ?? null,
    };
  }, [linePreview, variationMoves, retryState, currentPly, initialFen, rawMoves, analyzedMoves, tab, isLiveRunning, liveLines]);

  // Run live Stockfish Multi-PV whenever Analysis tab is open and active (hot-swaps on engine/thread change!)
  useEffect(() => {
    if (tab !== 'analysis' || !isLiveRunning || !game) {
      liveEngineRef.current?.stop();
      return;
    }
    if (
      !liveEngineRef.current ||
      liveEngineRef.current.engineId !== settings.engineId ||
      liveEngineRef.current.threads !== settings.engineThreads
    ) {
      liveEngineRef.current?.dispose();
      liveEngineRef.current = new StockfishEngine(settings.engineId, settings.engineThreads);
    }
    const engine = liveEngineRef.current;
    let cancelled = false;
    setEngineError(null);
    setLiveLines([]);
    void engine
      .analyze(displayState.fen, {
        depth: 24,
        multiPv: settings.multiPv,
        onUpdate: (lines) => {
          if (!cancelled) setLiveLines(lines);
        },
      })
      .catch((err) => {
        if (cancelled) return;
        setEngineError(err instanceof Error ? err.message : 'Engine failed to start.');
        setIsLiveRunning(false);
      });
    return () => {
      cancelled = true;
      engine.stop();
    };
  }, [tab, isLiveRunning, displayState.fen, settings.multiPv, settings.engineId, settings.engineThreads, game]);

  // Auto-enable live engine when switching to Analysis tab
  useEffect(() => {
    if (tab === 'analysis' && game && !isLiveRunning) {
      setIsLiveRunning(true);
    } else if (tab !== 'analysis' && isLiveRunning) {
      setIsLiveRunning(false);
    }
  }, [tab, game]);

  const playMoveSound = useCallback(
    (ply: number) => {
      if (ply <= 0) return;
      const m = rawMoves[ply - 1];
      if (!m) return;
      if (m.isCheckmate) soundEngine.gameEnd();
      else if (m.isCheck) soundEngine.check();
      else if (m.san === 'O-O' || m.san === 'O-O-O') soundEngine.castle();
      else if (m.captured) soundEngine.capture();
      else soundEngine.move();
    },
    [rawMoves]
  );

  const selectPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(rawMoves.length, ply));
      if (variationMoves.length > 0) {
        setVariationMoves([]);
        setVariationBaseFen(null);
        setVariationBasePly(null);
      }
      if (linePreview?.active) setLinePreview(null);
      if (retryState?.active) setRetryState(null);
      if (clamped !== currentPly) {
        setCurrentPly(clamped);
        if (Math.abs(clamped - currentPly) === 1 && clamped > currentPly) {
          playMoveSound(clamped);
        }
      }
    },
    [rawMoves.length, variationMoves.length, linePreview, retryState, currentPly, playMoveSound]
  );

  // Make `Next` / `→` jump straight from Overview (ply 0) into move 1 cleanly
  // (already handled by `selectPly(currentPly + 1)`; also ensure clicking Transport Next works anytime)
  useEffect(() => {
    if (!isAutoPlaying || !game) return;
    if (currentPly >= rawMoves.length) {
      setIsAutoPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      selectPly(currentPly + 1);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [isAutoPlaying, currentPly, rawMoves.length, game, selectPly]);

  // Keyboard shortcuts (Apple-crisp responsiveness)
  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (linePreview?.active) {
          setLinePreview((lp) => (lp ? { ...lp, step: Math.min(lp.uciMoves.length, lp.step + 1) } : null));
        } else {
          selectPly(currentPly + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (linePreview?.active) {
          setLinePreview((lp) => (lp ? { ...lp, step: Math.max(0, lp.step - 1) } : null));
        } else {
          selectPly(currentPly - 1);
        }
      } else if (e.key === 'Home' || e.key === 'ArrowUp') {
        e.preventDefault();
        selectPly(0);
      } else if (e.key === 'End' || e.key === 'ArrowDown') {
        e.preventDefault();
        selectPly(rawMoves.length);
      } else if (e.key === 'f' || e.key === 'F') {
        setFlipped((v) => !v);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsAutoPlaying((v) => !v);
      } else if (e.key === 'Escape') {
        setSettingsOpen(false);
        setLinePreview(null);
        setRetryState(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, currentPly, rawMoves.length, selectPly, linePreview]);

  // Interactive board move handler (handles BOTH Retry mode validation & free Sideline variation exploration!)
  const handleBoardMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      // Retry Mistake Trainer Mode
      if (retryState?.active && retryState.status !== 'solved') {
        const target = analyzedMoves.find((m) => m.ply === retryState.targetPly);
        if (!target) return false;
        const c = new Chess(target.fenBefore);
        let moved;
        try {
          moved = c.move({ from, to, promotion });
        } catch {
          return false;
        }
        if (!moved) return false;
        const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
        if (uci === target.bestMoveUci) {
          soundEngine.notifyGood();
          setRetryState({
            ...retryState,
            status: 'solved',
            message: `Excellent! ${moved.san} is the engine's top choice.`,
            showHint: false,
          });
          return true;
        }
        if (uci === target.uci) {
          soundEngine.notifyWrong();
          setRetryState({
            ...retryState,
            status: 'wrong',
            message: `That was the move played in the game (${moved.san}). Look for a stronger alternative.`,
          });
          return false;
        }
        // Check if move appears in Top PV2/PV3
        const altGood = target.topLinesBefore.find((l) => l.pvUci[0] === uci && l.multipv > 1);
        if (altGood) {
          soundEngine.notifyGood();
          setRetryState({
            ...retryState,
            status: 'close',
            message: `${moved.san} is playable, though ${target.bestMoveSan} is even stronger.`,
          });
          return false;
        }
        soundEngine.notifyWrong();
        setRetryState({
          ...retryState,
          status: 'wrong',
          message: `${moved.san} isn't the strongest here. Try again or toggle Hint.`,
        });
        return false;
      }

      // Free analysis variation exploration
      const baseFen = displayState.fen;
      const c = new Chess(baseFen);
      let moved;
      try {
        moved = c.move({ from, to, promotion });
      } catch {
        return false;
      }
      if (!moved) return false;

      if (moved.captured) soundEngine.capture();
      else if (moved.san === 'O-O' || moved.san === 'O-O-O') soundEngine.castle();
      else soundEngine.move();

      if (variationMoves.length === 0) {
        setVariationBasePly(currentPly);
        setVariationBaseFen(baseFen);
      }
      setVariationMoves((prev) => [
        ...prev,
        {
          san: moved.san,
          uci: `${moved.from}${moved.to}${moved.promotion || ''}`,
          from: moved.from,
          to: moved.to,
          fen: c.fen(),
        },
      ]);
      setLinePreview(null);
      if (tab !== 'analysis') setTab('analysis');
      return true;
    },
    [retryState, analyzedMoves, displayState.fen, variationMoves.length, currentPly, tab]
  );

  // Compute analysis arrows (Best move & Refutation/Threat arrows)
  const boardArrows = useMemo<BoardArrow[]>(() => {
    const out: BoardArrow[] = [];

    if (retryState?.active && retryState.status !== 'solved') {
      // Only show hint arrow if user asked for hint — keep clean during retry
      return out;
    }

    if (linePreview?.active) {
      const nextUci = linePreview.uciMoves[linePreview.step];
      if (nextUci && nextUci.length >= 4) {
        out.push({
          from: nextUci.slice(0, 2),
          to: nextUci.slice(2, 4),
          color: CLASSIFICATION_META.best.color,
          opacity: 0.85,
        });
      }
      return out;
    }

    if (tab === 'analysis' && isLiveRunning && liveLines[0]?.pvUci[0] && settings.showBestArrow) {
      const u = liveLines[0].pvUci[0];
      out.push({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        color: CLASSIFICATION_META.best.color,
        opacity: 0.82,
      });
      if (liveLines[1]?.pvUci[0]) {
        const u2 = liveLines[1].pvUci[0];
        out.push({
          from: u2.slice(0, 2),
          to: u2.slice(2, 4),
          color: '#A0A0A0',
          opacity: 0.45,
          width: 11,
        });
      }
      return out;
    }

    if (currentPly > 0 && variationMoves.length === 0) {
      const am = analyzedMoves.find((m) => m.ply === currentPly);
      if (am) {
        if (
          settings.showBestArrow &&
          am.bestMoveUci &&
          am.bestMoveUci !== am.uci &&
          ['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'].includes(am.classification)
        ) {
          out.push({
            from: am.bestMoveUci.slice(0, 2),
            to: am.bestMoveUci.slice(2, 4),
            color: CLASSIFICATION_META.best.color,
            opacity: ['blunder', 'mistake', 'miss'].includes(am.classification) ? 0.82 : 0.5,
          });
        }
        if (
          settings.showThreatArrow &&
          am.refutationUci?.[0] &&
          ['blunder', 'mistake'].includes(am.classification)
        ) {
          out.push({
            from: am.refutationUci[0].slice(0, 2),
            to: am.refutationUci[0].slice(2, 4),
            color: CLASSIFICATION_META.blunder.color,
            opacity: 0.65,
            width: 12,
          });
        }
      }
    }
    return out;
  }, [retryState, linePreview, tab, isLiveRunning, liveLines, settings.showBestArrow, settings.showThreatArrow, currentPly, variationMoves.length, analyzedMoves]);

  // Captured pieces & clocks for current displayed position
  const captured = useMemo(() => getCapturedPieces(displayState.fen), [displayState.fen]);
  const lastClockW = useMemo(() => {
    for (let i = currentPly - 1; i >= 0; i--) {
      if (rawMoves[i]?.color === 'w' && rawMoves[i]?.clockSec !== undefined) return rawMoves[i].clockSec;
    }
    return undefined;
  }, [currentPly, rawMoves]);
  const lastClockB = useMemo(() => {
    for (let i = currentPly - 1; i >= 0; i--) {
      if (rawMoves[i]?.color === 'b' && rawMoves[i]?.clockSec !== undefined) return rawMoves[i].clockSec;
    }
    return undefined;
  }, [currentPly, rawMoves]);

  const handleStartRetry = useCallback((ply: number, queue: number[] = []) => {
    const target = analyzedMoves.find((m) => m.ply === ply);
    if (!target) return;
    setTab('review');
    setLinePreview(null);
    setVariationMoves([]);
    setCurrentPly(ply);
    setRetryState({
      active: true,
      targetPly: ply,
      status: 'prompt',
      message: `${target.color === 'w' ? 'White' : 'Black'} played ${target.san} (${CLASSIFICATION_META[target.classification].label.toLowerCase()}). Find a better move on the board.`,
      showHint: false,
      queue,
    });
  }, [analyzedMoves]);

  const handleCycleClassification = useCallback(
    (color: 'w' | 'b', cls: MoveClassification) => {
      const matching = analyzedMoves.filter((m) => m.color === color && m.classification === cls);
      if (matching.length === 0) return;
      const key = `${color}:${cls}`;
      const idx = (clsCycleRef.current[key] ?? 0) % matching.length;
      clsCycleRef.current[key] = idx + 1;
      selectPly(matching[idx].ply);
    },
    [analyzedMoves, selectPly]
  );

  const handleExportAnnotated = () => {
    if (!game) return;
    const content = exportAnnotatedPgn(game, analyzedMoves);
    const blob = new Blob([content], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${game.whiteName}_vs_${game.blackName}_review.pgn`.replace(/\s+/g, '_');
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteHistory = async (gameId: string) => {
    await deleteReviewFromHistory(gameId);
    setHistory(await loadHistory());
  };

  const handleDownloadEngine = useCallback(async (engineId: string) => {
    const spec = getEngineSpec(engineId);
    if (spec.builtin) return;
    setEngineError(null);
    const ac = new AbortController();
    downloadAbortsRef.current[engineId] = ac;
    setDownloadingEngines((prev) => ({
      ...prev,
      [engineId]: { loadedBytes: 0, totalBytes: spec.sizeBytes, percent: 0, speedText: 'Connecting…' },
    }));
    try {
      await downloadEngine(spec, {
        signal: ac.signal,
        onProgress: (p) => {
          setDownloadingEngines((prev) => ({ ...prev, [engineId]: p }));
        },
      });
      const updated = await getInstalledEngineInfo();
      setInstalledEngines(updated);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') {
        setEngineError(err instanceof Error ? err.message : `Failed to download ${spec.name}.`);
      }
    } finally {
      delete downloadAbortsRef.current[engineId];
      setDownloadingEngines((prev) => {
        const next = { ...prev };
        delete next[engineId];
        return next;
      });
    }
  }, []);

  const handleCancelDownload = useCallback((engineId: string) => {
    downloadAbortsRef.current[engineId]?.abort();
  }, []);

  const handleDeleteEngine = useCallback(
    async (engineId: string) => {
      setEngineError(null);
      if (settings.engineId === engineId) {
        updateSettings({ engineId: DEFAULT_ENGINE_ID });
      }
      if (liveEngineRef.current?.engineId === engineId) {
        liveEngineRef.current.dispose();
        liveEngineRef.current = null;
      }
      if (reviewEngineRef.current?.engineId === engineId) {
        reviewEngineRef.current.dispose();
        reviewEngineRef.current = null;
      }
      await deleteEngine(engineId);
      setInstalledEngines(await getInstalledEngineInfo());
    },
    [settings.engineId, updateSettings]
  );

  const activeEngineSpec = getEngineSpec(settings.engineId);

  // Fetch Chess.com profile pictures for White & Black players whenever a game is loaded
  useEffect(() => {
    if (!game) {
      setPlayerAvatars({});
      return;
    }
    let alive = true;
    setPlayerAvatars({ w: game.whiteAvatar, b: game.blackAvatar });

    const fetchSide = async (side: 'w' | 'b', name: string, existing?: string) => {
      if (existing) return;
      const clean = name.trim();
      if (!clean || /\s/.test(clean) || clean === 'White' || clean === 'Black') return;
      const key = clean.toLowerCase();
      if (avatarCacheRef.current.has(key)) {
        const cached = avatarCacheRef.current.get(key) || undefined;
        if (alive && cached) setPlayerAvatars((prev) => ({ ...prev, [side]: cached }));
        return;
      }
      const profile = await fetchChessComPlayerProfile(clean);
      avatarCacheRef.current.set(key, profile?.avatar ?? null);
      if (alive && profile?.avatar) {
        setPlayerAvatars((prev) => ({ ...prev, [side]: profile.avatar }));
      }
    };

    void fetchSide('w', game.whiteName, game.whiteAvatar);
    void fetchSide('b', game.blackName, game.blackAvatar);
    return () => {
      alive = false;
    };
  }, [game?.id, game?.whiteName, game?.blackName, game?.whiteAvatar, game?.blackAvatar]);

  const handleSaveUpdateRepo = useCallback(async (raw: string) => {
    const normalized = await saveUpdateRepo(raw);
    setUpdateRepo(normalized);
    return normalized;
  }, []);

  const handleCheckUpdate = useCallback(
    async (repoOverride?: string) => {
      setCheckingUpdate(true);
      try {
        const targetRepo =
          repoOverride !== undefined ? await handleSaveUpdateRepo(repoOverride) : updateRepo;
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          const resp = (await chrome.runtime.sendMessage({
            type: 'POSTMORTEM_CHECK_UPDATE',
            repo: targetRepo,
          })) as { ok?: boolean; state?: UpdateState } | undefined;
          if (resp?.ok && resp.state) {
            setUpdateState(resp.state);
            return;
          }
        }
        const next = await checkForGitHubUpdate(targetRepo);
        setUpdateState(next);
      } finally {
        setCheckingUpdate(false);
      }
    },
    [handleSaveUpdateRepo, updateRepo]
  );

  const handleDismissUpdate = useCallback(async (version: string) => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const resp = (await chrome.runtime.sendMessage({
        type: 'POSTMORTEM_DISMISS_UPDATE',
        version,
      })) as { ok?: boolean; state?: UpdateState } | undefined;
      if (resp?.ok && resp.state) {
        setUpdateState(resp.state);
        return;
      }
    }
    setUpdateState(await dismissUpdateVersion(version));
  }, []);

  const handleToggleAutoCheck = useCallback(
    async (enabled: boolean) => {
      updateSettings({ autoCheckUpdates: enabled });
      await saveAutoCheckUpdates(enabled);
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          await chrome.runtime.sendMessage({ type: 'POSTMORTEM_SET_AUTO_CHECK', enabled });
        } catch {
          // Alarm syncs on next startup if worker was asleep
        }
      }
    },
    [updateSettings]
  );

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area === 'local' && changes[UPDATE_STATE_KEY]?.newValue) {
        setUpdateState(changes[UPDATE_STATE_KEY].newValue as UpdateState);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  if (booting) {
    return <div className="boot-screen" />;
  }

  const topColor = flipped ? 'w' : 'b';
  const bottomColor = flipped ? 'b' : 'w';
  const turn = displayState.fen.split(' ')[1] === 'b' ? 'b' : 'w';

  const makePlayerProps = (c: 'w' | 'b') => ({
    name: c === 'w' ? game!.whiteName : game!.blackName,
    rating: c === 'w' ? game!.whiteRating : game!.blackRating,
    avatarUrl: c === 'w' ? playerAvatars.w : playerAvatars.b,
    color: c,
    result: game!.result,
    clockSec: c === 'w' ? lastClockW : lastClockB,
    capturedPieces: c === 'w' ? captured.whiteCaptured : captured.blackCaptured,
    materialLead: c === 'w' ? Math.max(0, captured.diff) : Math.max(0, -captured.diff),
    accuracy: summary ? (c === 'w' ? summary.white.accuracy : summary.black.accuracy) : undefined,
    isTurn: turn === c,
    pieceStyle: settings.pieceStyle,
  });

  const isGlass = settings.uiStyle === 'glass';
  const showUpdateBanner = Boolean(
    updateState?.status === 'update-available' &&
      updateState.latestVersion &&
      updateState.dismissedVersion !== updateState.latestVersion
  );

  return (
    <GlassSurfaceProvider surface="hybrid">
      <div className="ambient-field" aria-hidden="true" />
      <div ref={rootRef} className="app-root">
        {/* Top Bar */}
        <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="brand-btn"
            onClick={() => {
              if (game) selectPly(0);
            }}
            title="Postmortem"
          >
            <span className="brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <rect x="3" y="3" width="8.5" height="8.5" rx="2.2" fill="currentColor" />
                <rect x="12.5" y="12.5" width="8.5" height="8.5" rx="2.2" fill="currentColor" />
                <rect x="12.5" y="3" width="8.5" height="8.5" rx="2.2" fill="currentColor" fillOpacity="0.18" />
                <rect x="3" y="12.5" width="8.5" height="8.5" rx="2.2" fill="currentColor" fillOpacity="0.18" />
              </svg>
            </span>
            <span className="brand-name">Postmortem</span>
          </button>

          {game && (summary?.opening || game.openingName) && (
            <>
              <span className="topbar-divider" />
              <span className="topbar-opening">
                {(summary?.opening?.eco || game.eco) && (
                  <span className="opening-eco tabular">{summary?.opening?.eco || game.eco}</span>
                )}
                <span>{summary?.opening?.name || game.openingName}</span>
              </span>
            </>
          )}
        </div>

        {/* Center Segmented Control (Real WebGL2 Liquid GlassTabs in Glass mode) */}
        {game && (
          <div className="topbar-center">
            {isGlass ? (
              <GlassTabs<TabKey>
                aria-label="Workspace view"
                size="sm"
                value={tab}
                onValueChange={setTab}
                options={[
                  { value: 'review', label: 'Review' },
                  { value: 'analysis', label: 'Analysis' },
                  { value: 'insights', label: 'Insights' },
                  { value: 'history', label: 'Library' },
                ]}
              />
            ) : (
              <nav className="segmented-nav" aria-label="Workspace view">
                {([
                  { id: 'review', label: 'Review' },
                  { id: 'analysis', label: 'Analysis' },
                  { id: 'insights', label: 'Insights' },
                  { id: 'history', label: 'Library' },
                ] as Array<{ id: TabKey; label: string }>).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`seg-btn ${tab === t.id ? 'is-active' : ''}`}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>
            )}
          </div>
        )}

        <div className="topbar-right">
          {isGlass ? (
            <>
              {game && (
                <GlassButton
                  size="sm"
                  className="w-8 !px-0"
                  aria-label="Import or switch game"
                  title="Import or switch game"
                  onClick={() => setTab('history')}
                >
                  <Plus size={15} strokeWidth={2.2} />
                </GlassButton>
              )}
              <GlassButton
                size="sm"
                className="w-8 !px-0"
                aria-label="Switch to Classic matte theme"
                title="Switch to Classic matte theme"
                onClick={() => updateSettings({ uiStyle: 'classic' })}
              >
                <Square size={13} strokeWidth={2} />
              </GlassButton>
              <GlassButton
                size="sm"
                className="w-8 !px-0"
                aria-label={settings.theme === 'dark' ? 'Switch to Paper Light' : 'Switch to Dark'}
                title={settings.theme === 'dark' ? 'Switch to Paper Light' : 'Switch to Dark'}
                onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              >
                {settings.theme === 'dark' ? <Sun size={14} strokeWidth={2} /> : <Moon size={14} strokeWidth={2} />}
              </GlassButton>
              <GlassButton
                size="sm"
                className="w-8 !px-0"
                aria-label="Settings"
                title="Settings"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={14} strokeWidth={2} />
              </GlassButton>
            </>
          ) : (
            <>
              {game && (
                <button
                  type="button"
                  className="icon-btn"
                  title="Import or switch game"
                  onClick={() => setTab('history')}
                >
                  <Plus size={17} strokeWidth={2.2} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                title="Switch to Liquid Glass"
                onClick={() => updateSettings({ uiStyle: 'glass' })}
              >
                <Sparkles size={15} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={settings.theme === 'dark' ? 'Switch to Paper Light' : 'Switch to Dark'}
                onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              >
                {settings.theme === 'dark' ? <Sun size={16} strokeWidth={2} /> : <Moon size={16} strokeWidth={2} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Settings"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={16} strokeWidth={2} />
              </button>
            </>
          )}
        </div>
      </header>

      {showUpdateBanner && updateState && (
        <div className="update-banner" role="status">
          <span className="update-banner-text">
            Postmortem <strong className="tabular">v{updateState.latestVersion}</strong> is available
            <span className="update-banner-sub"> · Download the zip and replace your unpacked dist folder, then reload.</span>
          </span>
          <div className="update-banner-actions">
            {updateState.downloadUrl && (
              <a
                href={updateState.downloadUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-primary btn-sm update-link-btn"
              >
                <Download size={12} /> Download
              </a>
            )}
            {updateState.releaseUrl && (
              <a
                href={updateState.releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost btn-sm update-link-btn"
              >
                Notes
              </a>
            )}
            <button
              type="button"
              className="icon-btn-sm"
              aria-label="Dismiss update notification"
              onClick={() => updateState.latestVersion && void handleDismissUpdate(updateState.latestVersion)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {!game ? (
        <main className="home-main">
          <HistoryImportView
            history={history}
            theme={settings.theme}
            uiStyle={settings.uiStyle}
            bannerMessage={homeBanner}
            onLoadGame={(g, cached) => void loadGame(g, cached)}
            onDeleteHistory={(id) => void handleDeleteHistory(id)}
          />
        </main>
      ) : (
        <main className="workspace">
          {/* Left Column: Board & Players */}
          <section
            className="board-column"
            style={
              settings.boardSize > 0
                ? ({ '--board-size': `min(${settings.boardSize}px, calc(100vw - 490px), calc(100vh - 216px))` } as React.CSSProperties)
                : undefined
            }
          >
            <PlayerBar {...makePlayerProps(topColor)} />

            <Board
              fen={displayState.fen}
              initialFen={initialFen}
              trackedMoves={rawMoves}
              currentPly={currentPly}
              useTrackedMotion={!linePreview?.active && variationMoves.length === 0 && !(retryState?.active && retryState.status !== 'solved')}
              flipped={flipped}
              pieceStyle={settings.pieceStyle}
              showCoordinates={settings.showCoordinates}
              showEvalBar={settings.showEvalBar}
              showMoveBadges={settings.showMoveBadges && !linePreview?.active && variationMoves.length === 0 && !(retryState?.active && retryState.status !== 'solved')}
              evalScore={displayState.evalScore}
              lastMove={displayState.lastMove}
              lastMoveClassification={displayState.classification}
              arrows={boardArrows}
              interactive
              onMove={handleBoardMove}
              onResizeBoard={(px) => updateSettings({ boardSize: px })}
              retryPromptActive={Boolean(retryState?.active && retryState.status !== 'solved')}
            />

            <PlayerBar {...makePlayerProps(bottomColor)} />

            {/* Transport Controls: individual circular glass buttons (no single long bar) */}
            <div className="transport-bar">
              {isGlass ? (
                <>
                  <div className="transport-group-pills" role="group" aria-label="Playback">
                    <GlassButton size="md" className="w-10 !px-0" aria-label="First move" onClick={() => selectPly(0)} disabled={currentPly === 0 && variationMoves.length === 0}>
                      <ChevronFirst size={18} strokeWidth={2.4} />
                    </GlassButton>
                    <GlassButton size="md" className="w-10 !px-0" aria-label="Previous move" onClick={() => selectPly(currentPly - 1)} disabled={currentPly === 0 && variationMoves.length === 0}>
                      <ChevronLeft size={19} strokeWidth={2.5} />
                    </GlassButton>
                    <GlassButton size="md" className="w-10 !px-0" aria-label={isAutoPlaying ? 'Pause' : 'Auto-play'} onClick={() => setIsAutoPlaying((v) => !v)}>
                      {isAutoPlaying ? <Pause size={15} fill="currentColor" strokeWidth={2} /> : <Play size={15} fill="currentColor" strokeWidth={2} />}
                    </GlassButton>
                    <GlassButton size="md" className="w-10 !px-0" aria-label="Next move" onClick={() => selectPly(currentPly + 1)} disabled={currentPly >= rawMoves.length}>
                      <ChevronRight size={19} strokeWidth={2.5} />
                    </GlassButton>
                    <GlassButton size="md" className="w-10 !px-0" aria-label="Last move" onClick={() => selectPly(rawMoves.length)} disabled={currentPly >= rawMoves.length}>
                      <ChevronLast size={18} strokeWidth={2.4} />
                    </GlassButton>
                  </div>

                  <div className="transport-group-pills" role="group" aria-label="Board tools">
                    <GlassButton size="md" className="w-10 !px-0" aria-label="Flip board" onClick={() => setFlipped((v) => !v)}>
                      <ArrowLeftRight size={16} strokeWidth={2.3} />
                    </GlassButton>
                    <GlassButton
                      size="md"
                      className="w-10 !px-0"
                      aria-label={settings.soundEnabled ? 'Mute sound' : 'Enable sound'}
                      onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
                    >
                      {settings.soundEnabled ? <Volume2 size={16} strokeWidth={2.3} /> : <VolumeX size={16} strokeWidth={2.3} />}
                    </GlassButton>
                    <GlassButton size="md" className="w-10 !px-0" aria-label="Re-analyze" onClick={() => void loadGame(game, undefined, true)}>
                      <RotateCcw size={16} strokeWidth={2.35} />
                    </GlassButton>
                  </div>
                </>
              ) : (
                <>
                  <div className="transport-cluster">
                    <button type="button" className="transport-btn" onClick={() => selectPly(0)} disabled={currentPly === 0 && variationMoves.length === 0} title="Start (Home)">
                      <ChevronFirst size={19} strokeWidth={2.5} />
                    </button>
                    <button type="button" className="transport-btn" onClick={() => selectPly(currentPly - 1)} disabled={currentPly === 0 && variationMoves.length === 0} title="Previous (←)">
                      <ChevronLeft size={20} strokeWidth={2.6} />
                    </button>
                    <button
                      type="button"
                      className={`transport-btn is-play ${isAutoPlaying ? 'is-active' : ''}`}
                      onClick={() => setIsAutoPlaying((v) => !v)}
                      title="Auto-play (Space)"
                    >
                      {isAutoPlaying ? <Pause size={16} fill="currentColor" strokeWidth={2} /> : <Play size={16} fill="currentColor" strokeWidth={2} />}
                    </button>
                    <button type="button" className="transport-btn" onClick={() => selectPly(currentPly + 1)} disabled={currentPly >= rawMoves.length} title="Next (→)">
                      <ChevronRight size={20} strokeWidth={2.6} />
                    </button>
                    <button type="button" className="transport-btn" onClick={() => selectPly(rawMoves.length)} disabled={currentPly >= rawMoves.length} title="End (End)">
                      <ChevronLast size={19} strokeWidth={2.5} />
                    </button>
                  </div>

                  <div className="transport-utils">
                    <button type="button" className="transport-btn" onClick={() => setFlipped((v) => !v)} title="Flip board (F)">
                      <ArrowLeftRight size={16} strokeWidth={2.4} />
                    </button>
                    <button
                      type="button"
                      className="transport-btn"
                      onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
                      title={settings.soundEnabled ? 'Mute sound' : 'Enable sound'}
                    >
                      {settings.soundEnabled ? <Volume2 size={17} strokeWidth={2.35} /> : <VolumeX size={17} strokeWidth={2.35} />}
                    </button>
                    <button
                      type="button"
                      className="transport-btn"
                      title="Re-analyze"
                      onClick={() => void loadGame(game, undefined, true)}
                    >
                      <RotateCcw size={16} strokeWidth={2.45} />
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Right Column: Inspector Card */}
          <aside ref={inspectorRef} className="inspector-column">
            {tab === 'review' && (
              <ReviewPanel
                game={game}
                uiStyle={settings.uiStyle}
                moves={analyzedMoves}
                summary={summary}
                currentPly={currentPly}
                totalPlies={rawMoves.length}
                isAnalyzing={isAnalyzing}
                activeEngineName={activeEngineSpec.name}
                progressPercent={progressPct}
                progressMoveSan={progressSan}
                onSelectPly={selectPly}
                onStartRetry={handleStartRetry}
                onCancelRetry={() => setRetryState(null)}
                onToggleHint={() =>
                  setRetryState((prev) => (prev ? { ...prev, showHint: !prev.showHint } : null))
                }
                onRevealSolution={() => {
                  const target = retryState ? analyzedMoves.find((m) => m.ply === retryState.targetPly) : null;
                  if (!target) return;
                  setRetryState((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: 'solved',
                          message: `Best move was ${target.bestMoveSan}. ${target.coachBody}`,
                        }
                      : null
                  );
                }}
                retryState={retryState}
                linePreview={linePreview}
                onShowLine={(title, fenStart, uciMoves, sanMoves) =>
                  setLinePreview({ active: true, title, fenStart, uciMoves, sanMoves, step: 0 })
                }
                onStepLine={(delta) =>
                  setLinePreview((prev) =>
                    prev ? { ...prev, step: Math.max(0, Math.min(prev.uciMoves.length, prev.step + delta)) } : null
                  )
                }
                onCloseLine={() => setLinePreview(null)}
                onCycleClassification={handleCycleClassification}
                onOpenInsights={() => setTab('insights')}
              />
            )}

            {tab === 'analysis' && (
              <AnalysisPanel
                fen={displayState.fen}
                uiStyle={settings.uiStyle}
                isLiveRunning={isLiveRunning}
                onToggleLive={() => setIsLiveRunning((v) => !v)}
                liveLines={liveLines}
                multiPv={settings.multiPv}
                onChangeMultiPv={(n) => updateSettings({ multiPv: n })}
                activeEngineId={settings.engineId}
                installedEngines={installedEngines}
                onSelectEngine={(id) => {
                  setEngineError(null);
                  updateSettings({ engineId: id });
                  if (!isLiveRunning) setIsLiveRunning(true);
                }}
                onOpenEngineManager={() => setSettingsOpen(true)}
                engineError={engineError}
                onPlayLineMove={(uci) => {
                  handleBoardMove(uci.slice(0, 2), uci.slice(2, 4), uci[4]);
                }}
                inVariation={variationMoves.length > 0}
                variationMoves={variationMoves.map((v) => v.san)}
                onResetVariation={() => {
                  setVariationMoves([]);
                  setVariationBaseFen(null);
                  if (variationBasePly !== null) setCurrentPly(variationBasePly);
                  setVariationBasePly(null);
                }}
                onStepBackVariation={() => setVariationMoves((prev) => prev.slice(0, -1))}
              />
            )}

            {tab === 'insights' && (
              <InsightsPanel
                moves={analyzedMoves}
                summary={summary}
                currentPly={currentPly}
                onSelectPly={(ply) => {
                  setTab('review');
                  selectPly(ply);
                }}
                onStartRetryAll={(plys) => handleStartRetry(plys[0], plys.slice(1))}
              />
            )}

            {tab === 'history' && (
              <HistoryImportView
                history={history}
                theme={settings.theme}
                uiStyle={settings.uiStyle}
                compact
                onLoadGame={(g, cached) => void loadGame(g, cached)}
                onDeleteHistory={(id) => void handleDeleteHistory(id)}
              />
            )}
          </aside>
        </main>
      )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        hasGame={Boolean(game)}
        installedEngines={installedEngines}
        downloading={downloadingEngines}
        engineError={engineError}
        updateState={updateState}
        updateRepo={updateRepo}
        checkingUpdate={checkingUpdate}
        onSaveUpdateRepo={(repo) => void handleSaveUpdateRepo(repo)}
        onCheckUpdate={(repo) => void handleCheckUpdate(repo)}
        onToggleAutoCheck={(enabled) => void handleToggleAutoCheck(enabled)}
        onClose={() => setSettingsOpen(false)}
        onChange={updateSettings}
        onDownloadEngine={(id) => void handleDownloadEngine(id)}
        onCancelDownload={handleCancelDownload}
        onDeleteEngine={(id) => void handleDeleteEngine(id)}
        onReanalyze={() => game && void loadGame(game, undefined, true)}
        onExportAnnotated={handleExportAnnotated}
        onCopyRawPgn={() => game && void navigator.clipboard.writeText(game.pgn)}
      />
    </div>
    </GlassSurfaceProvider>
  );
}
