import { Chess } from 'chess.js';
import type {
  AnalyzedMove,
  EngineLine,
  EvalScore,
  ExtractedGame,
  GameSummary,
} from '../types/chess';
import { uciLineToSan, extractMovesFromGame } from './pgn';
import { detectGameOpenings } from './openings';
import { classifyMove, computeMaterial, detectGamePhase, makeEvalScore } from './scoring';
import { buildGameSummary, generateCoachNote } from './coach';
import {
  DEFAULT_ENGINE_ID,
  getEngineSpec,
  isMultiThreadSupported,
} from './engineCatalog';
import { getEngineWasmBlobUrl } from './engineStore';

function getResourceUrl(relativePath: string): string {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(relativePath);
  }
  return `./${relativePath}`;
}

interface ActiveSearch {
  fen: string;
  turn: 'w' | 'b';
  lines: Map<number, EngineLine>;
  bestMove: string | null;
  onUpdate?: (lines: EngineLine[]) => void;
  resolve: (result: { bestMove: string | null; lines: EngineLine[] }) => void;
  done: boolean;
}

function parseInfoLine(line: string, fen: string, turn: 'w' | 'b'): EngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ') || !line.includes(' pv ')) return null;
  const depthM = line.match(/\bdepth (\d+)/);
  const mpvM = line.match(/\bmultipv (\d+)/);
  const cpM = line.match(/\bscore cp (-?\d+)/);
  const mateM = line.match(/\bscore mate (-?\d+)/);
  const nodesM = line.match(/\bnodes (\d+)/);
  const npsM = line.match(/\bnps (\d+)/);
  const pvM = line.match(/\bpv (.+)$/);
  if (!depthM || !pvM) return null;

  const mult = turn === 'w' ? 1 : -1;
  const scoreCp = cpM ? parseInt(cpM[1], 10) * mult : null;
  const scoreMate = mateM ? parseInt(mateM[1], 10) * mult : null;
  const pvUci = pvM[1].trim().split(/\s+/).filter((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t));

  return {
    multipv: mpvM ? parseInt(mpvM[1], 10) : 1,
    depth: parseInt(depthM[1], 10),
    scoreCp,
    scoreMate,
    pvUci,
    pvSan: uciLineToSan(fen, pvUci, 10),
    nodes: nodesM ? parseInt(nodesM[1], 10) : undefined,
    nps: npsM ? parseInt(npsM[1], 10) : undefined,
  };
}

export class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private currentSearch: ActiveSearch | null = null;
  private readyWaiters: Array<() => void> = [];
  private disposed = false;
  public readonly engineId: string;
  public readonly threads: number;

  constructor(engineId: string = DEFAULT_ENGINE_ID, threads = 2) {
    this.engineId = engineId;
    this.threads = Math.max(1, threads);
  }

  public async init(hashMb?: number): Promise<void> {
    if (this.disposed) throw new Error('Engine disposed');
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = (async () => {
      let spec = getEngineSpec(this.engineId);
      let workerUrl = getResourceUrl(spec.loaderFile);

      // Multi-threaded builds require cross-origin isolation (SharedArrayBuffer).
      if (spec.multiThreaded && !isMultiThreadSupported()) {
        throw new Error(
          `${spec.name} requires multi-threading (SharedArrayBuffer), which is only active inside the installed Chromium extension.`
        );
      }

      if (!spec.builtin) {
        const blobUrl = await getEngineWasmBlobUrl(spec.id);
        if (!blobUrl) {
          throw new Error(`${spec.name} is not downloaded yet. Download it in Preferences → Engines.`);
        }
        workerUrl = `${workerUrl}#${encodeURIComponent(blobUrl)}`;
      }

      const targetHash = hashMb ?? spec.hashMb;

      await new Promise<void>((resolve, reject) => {
        try {
          const worker = new Worker(workerUrl);
          this.worker = worker;

          let uciOk = false;
          const onMsg = (ev: MessageEvent) => {
            const raw = typeof ev.data === 'string' ? ev.data : '';
            if (!raw) return;
            const lines = raw.split(/\r?\n/);
            for (const text of lines) {
              if (!text) continue;
              if (text === 'uciok') {
                uciOk = true;
                worker.postMessage(`setoption name Hash value ${targetHash}`);
                if (spec.multiThreaded && this.threads > 1) {
                  worker.postMessage(`setoption name Threads value ${this.threads}`);
                }
                worker.postMessage('isready');
              } else if (text === 'readyok') {
                const waiters = this.readyWaiters.splice(0, this.readyWaiters.length);
                waiters.forEach((w) => w());
                if (uciOk) resolve();
              } else if (this.currentSearch && !this.currentSearch.done) {
                if (text.startsWith('info ')) {
                  const parsed = parseInfoLine(text, this.currentSearch.fen, this.currentSearch.turn);
                  if (parsed) {
                    this.currentSearch.lines.set(parsed.multipv, parsed);
                    if (this.currentSearch.onUpdate) {
                      this.currentSearch.onUpdate(this.sortedLines(this.currentSearch.lines));
                    }
                  }
                } else if (text.startsWith('bestmove ')) {
                  const bm = text.split(/\s+/)[1];
                  const search = this.currentSearch;
                  search.done = true;
                  search.bestMove = bm && bm !== '(none)' ? bm : null;
                  this.currentSearch = null;
                  search.resolve({
                    bestMove: search.bestMove,
                    lines: this.sortedLines(search.lines),
                  });
                }
              }
            }
          };

          worker.addEventListener('message', onMsg);
          worker.addEventListener('error', (err) => {
            console.error(`Stockfish (${spec.id}) worker error:`, err);
            if (!uciOk) reject(new Error(err.message || `${spec.name} WASM worker failed to load.`));
          });

          worker.postMessage('uci');
        } catch (err) {
          reject(err);
        }
      });
    })();

    return this.readyPromise;
  }

  private sortedLines(map: Map<number, EngineLine>): EngineLine[] {
    return Array.from(map.values()).sort((a, b) => a.multipv - b.multipv);
  }

  public stop(): void {
    if (this.worker && this.currentSearch && !this.currentSearch.done) {
      this.worker.postMessage('stop');
    }
  }

  public waitReady(): Promise<void> {
    if (!this.worker) return Promise.resolve();
    return new Promise((resolve) => {
      this.readyWaiters.push(resolve);
      this.worker!.postMessage('isready');
    });
  }

  public async analyze(
    fen: string,
    opts: {
      depth: number;
      multiPv?: number;
      movetimeMs?: number;
      onUpdate?: (lines: EngineLine[]) => void;
    }
  ): Promise<{ bestMove: string | null; lines: EngineLine[] }> {
    await this.init();
    if (!this.worker || this.disposed) return { bestMove: null, lines: [] };

    // Cancel any ongoing search cleanly
    if (this.currentSearch && !this.currentSearch.done) {
      const prev = this.currentSearch;
      this.worker.postMessage('stop');
      await new Promise<void>((res) => {
        const timer = setTimeout(res, 250);
        const orig = prev.resolve;
        prev.resolve = (v) => {
          clearTimeout(timer);
          orig(v);
          res();
        };
      });
    }

    const multiPv = Math.max(1, Math.min(5, opts.multiPv ?? 1));
    this.worker.postMessage(`setoption name MultiPV value ${multiPv}`);
    this.worker.postMessage(`position fen ${fen}`);

    const turn = (fen.split(' ')[1] === 'b' ? 'b' : 'w') as 'w' | 'b';

    return new Promise((resolve) => {
      this.currentSearch = {
        fen,
        turn,
        lines: new Map(),
        bestMove: null,
        onUpdate: opts.onUpdate,
        resolve,
        done: false,
      };
      if (opts.movetimeMs) {
        this.worker!.postMessage(`go depth ${opts.depth} movetime ${opts.movetimeMs}`);
      } else {
        this.worker!.postMessage(`go depth ${opts.depth}`);
      }
    });
  }

  public newGame(): void {
    if (this.worker) {
      this.worker.postMessage('ucinewgame');
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.currentSearch && !this.currentSearch.done) {
      const s = this.currentSearch;
      s.done = true;
      s.resolve({ bestMove: null, lines: [] });
      this.currentSearch = null;
    }
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
        this.worker.terminate();
      } catch {
        // Ignore cleanup errors
      }
      this.worker = null;
    }
  }
}

export interface ReviewProgress {
  completedPlies: number;
  totalPlies: number;
  percent: number;
  currentMoveSan: string;
  partialMoves: AnalyzedMove[];
}

export interface FullReviewResult {
  moves: AnalyzedMove[];
  summary: GameSummary;
}

/**
 * Runs a full Chess.com-style game review across every ply of the game using Stockfish 19 WASM.
 * Evaluates each unique position once (reusing evalAfter[i] as evalBefore[i+1]), streams partial
 * results move-by-move for instant UX feedback, and supports graceful cancellation via AbortSignal.
 */
export async function runFullGameReview(
  game: ExtractedGame,
  depth: number,
  options: {
    signal?: AbortSignal;
    onProgress?: (p: ReviewProgress) => void;
    engine?: StockfishEngine;
    engineId?: string;
    threads?: number;
  } = {}
): Promise<FullReviewResult> {
  const { initialFen, moves: parsedMoves } = extractMovesFromGame(game);
  if (parsedMoves.length === 0) {
    throw new Error('This game has no legal chess moves to analyze.');
  }

  const targetEngineId = options.engine?.engineId ?? options.engineId ?? DEFAULT_ENGINE_ID;
  const spec = getEngineSpec(targetEngineId);
  const ownsEngine = !options.engine;
  const engine = options.engine ?? new StockfishEngine(targetEngineId, options.threads ?? 2);
  await engine.init(spec.hashMb);
  engine.newGame();

  try {
    const fensAfter = parsedMoves.map((m) => m.fenAfter);
    const { opening, bookPlies, plyOpenings } = detectGameOpenings(fensAfter);
    const multiPv = depth >= 16 ? 3 : 2;

    // Position evaluations cache: index 0 = initialFen, index k = fenAfter of ply k
    const posCache: Array<{ evalScore: EvalScore; lines: EngineLine[]; bestMove: string | null }> = [];

    const evaluateFen = async (fen: string, isTerminalCheckmate: boolean, terminalLoser?: 'w' | 'b', isDraw = false) => {
      if (isTerminalCheckmate) {
        // Represent checkmate cleanly as 0 / mate achieved
        const mateVal = terminalLoser === 'w' ? -1 : 1;
        return {
          evalScore: { cp: null, mate: 0, winProbWhite: terminalLoser === 'w' ? 0 : 100 },
          lines: [{ multipv: 1, depth: 0, scoreCp: null, scoreMate: mateVal, pvUci: [], pvSan: [] }],
          bestMove: null,
        };
      }
      if (isDraw) {
        return {
          evalScore: makeEvalScore(0, null),
          lines: [{ multipv: 1, depth: 0, scoreCp: 0, scoreMate: null, pvUci: [], pvSan: [] }],
          bestMove: null,
        };
      }
      // Keep movetime bounded for ultra-sharp positions so a single ply never stalls the review
      const movetimeMs = depth <= 10 ? 900 : depth <= 14 ? 2200 : depth <= 17 ? 4200 : 7500;
      const res = await engine.analyze(fen, { depth, multiPv, movetimeMs });
      const top = res.lines[0];
      const evalScore = top ? makeEvalScore(top.scoreCp, top.scoreMate) : makeEvalScore(0, null);
      return { evalScore, lines: res.lines, bestMove: res.bestMove };
    };

    // Start position
    if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    posCache[0] = await evaluateFen(initialFen, false);

    const analyzed: AnalyzedMove[] = [];
    const total = parsedMoves.length;

    for (let i = 0; i < total; i++) {
      if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const pm = parsedMoves[i];

      // Determine terminal state after pm
      let isFinalDraw = false;
      if (!pm.isCheckmate) {
        const isLast = i === total - 1;
        if (isLast && game.result === '1/2-1/2') {
          // Only mark exact draw eval on stalemate / threefold / insufficient; otherwise let Stockfish score final position
          const chk = new Chess(pm.fenAfter);
          if (chk.isDraw() || chk.isStalemate()) isFinalDraw = true;
        }
      }

      const nextLoser: 'w' | 'b' | undefined = pm.isCheckmate ? (pm.color === 'w' ? 'b' : 'w') : undefined;
      const afterEval = await evaluateFen(pm.fenAfter, pm.isCheckmate, nextLoser, isFinalDraw);
      posCache[i + 1] = afterEval;

      const beforeEval = posCache[i];
      const prevAnalyzed = i > 0 ? analyzed[i - 1] : undefined;
      const isBook = bookPlies.has(pm.ply);
      const openingInfo = plyOpenings[pm.ply] || (isBook ? opening || undefined : undefined);

      // Preserve best move eval when ply itself matched engine mate
      const evalAfter = pm.isCheckmate
        ? { cp: null, mate: 0, winProbWhite: pm.color === 'w' ? 100 : 0 }
        : afterEval.evalScore;

      const cls = classifyMove({
        ply: pm.ply,
        color: pm.color,
        uci: pm.uci,
        san: pm.san,
        piece: pm.piece,
        captured: pm.captured,
        fenBefore: pm.fenBefore,
        fenAfter: pm.fenAfter,
        evalBefore: beforeEval.evalScore,
        evalAfter,
        topLinesBefore: beforeEval.lines,
        isBook,
        legalMoveCount: pm.legalMoveCount,
        isCheckmate: pm.isCheckmate,
        prevMove: prevAnalyzed
          ? {
              classification: prevAnalyzed.classification,
              winProbLoss: prevAnalyzed.winProbLoss,
              evalBefore: prevAnalyzed.evalBefore,
            }
          : undefined,
      });

      const phase = detectGamePhase(pm.fenAfter, pm.ply, isBook);
      const bestLine = beforeEval.lines[0];
      const bestMoveUci = beforeEval.bestMove || bestLine?.pvUci[0] || null;
      const bestMoveSan =
        bestLine?.pvSan[0] || (bestMoveUci ? uciLineToSan(pm.fenBefore, [bestMoveUci], 1)[0] || null : null);

      const refutationLine = afterEval.lines[0];
      const coach = generateCoachNote({
        san: pm.san,
        uci: pm.uci,
        from: pm.from,
        to: pm.to,
        piece: pm.piece,
        captured: pm.captured,
        promotion: pm.promotion,
        color: pm.color,
        fenBefore: pm.fenBefore,
        fenAfter: pm.fenAfter,
        evalBefore: beforeEval.evalScore,
        evalAfter,
        classification: cls.classification,
        bestMoveSan,
        bestLineUci: bestLine?.pvUci || [],
        winProbLoss: cls.winProbLoss,
        phase,
        opening: openingInfo,
        clockSec: pm.clockSec,
        refutationSan: refutationLine?.pvSan,
        isCheckmate: pm.isCheckmate,
        isCheck: pm.isCheck,
      });

      const moveResult: AnalyzedMove = {
        ply: pm.ply,
        moveNumber: pm.moveNumber,
        color: pm.color,
        san: pm.san,
        uci: pm.uci,
        from: pm.from,
        to: pm.to,
        promotion: pm.promotion,
        captured: pm.captured,
        piece: pm.piece,
        fenBefore: pm.fenBefore,
        fenAfter: pm.fenAfter,
        evalBefore: beforeEval.evalScore,
        evalAfter,
        bestMoveUci,
        bestMoveSan,
        bestLineSan: bestLine?.pvSan || [],
        bestLineUci: bestLine?.pvUci || [],
        topLinesBefore: beforeEval.lines,
        classification: cls.classification,
        winProbLoss: cls.winProbLoss,
        cpLoss: cls.cpLoss,
        accuracy: cls.accuracy,
        coachHeadline: coach.headline,
        coachBody: coach.body,
        motifs: coach.motifs,
        clockSec: pm.clockSec,
        timeSpentSec: pm.timeSpentSec,
        materialDiffAfter: computeMaterial(pm.fenAfter).diff,
        phase,
        opening: openingInfo,
        isKeyMoment: false,
        depth: beforeEval.lines[0]?.depth || depth,
        refutationSan: ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(cls.classification)
          ? refutationLine?.pvSan
          : undefined,
        refutationUci: ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(cls.classification)
          ? refutationLine?.pvUci
          : undefined,
      };

      analyzed.push(moveResult);

      options.onProgress?.({
        completedPlies: i + 1,
        totalPlies: total,
        percent: Math.round(((i + 1) / total) * 100),
        currentMoveSan: pm.san,
        partialMoves: [...analyzed],
      });
    }

    // Post-pass: detect Chess.com-style "Tricky" (!?) moves — sharp practical tries
    // (slightly dubious or forcing, no forced mate allowed) where the opponent stumbled next move.
    for (let i = 0; i < analyzed.length - 1; i++) {
      const m = analyzed[i];
      const reply = analyzed[i + 1];
      if (!['good', 'inaccuracy', 'mistake'].includes(m.classification)) continue;
      const isSharp =
        m.motifs.some((mt) => ['check', 'fork', 'pin', 'sacrifice', 'capture'].includes(mt.type)) ||
        m.san.includes('+') ||
        m.san.includes('x');
      const opponentFellForIt = reply.winProbLoss >= 8.5 || ['mistake', 'blunder', 'miss'].includes(reply.classification);
      const allowsMate = m.evalAfter.mate !== null && ((m.color === 'w' && m.evalAfter.mate < 0) || (m.color === 'b' && m.evalAfter.mate > 0));
      if (isSharp && opponentFellForIt && !allowsMate && m.winProbLoss >= 3 && m.winProbLoss <= 16) {
        m.classification = 'tricky';
        m.coachHeadline = `${m.san} is a tricky move.`;
        m.coachBody = `A sharp practical try that posed tough problems — the opponent responded inaccurately with ${reply.san}.`;
      }
    }

    const summary = buildGameSummary(
      game.whiteName,
      game.blackName,
      game.whiteRating,
      game.blackRating,
      game.result,
      analyzed,
      opening,
      depth,
      { id: spec.id, shortName: spec.shortName }
    );

    return { moves: analyzed, summary };
  } finally {
    if (ownsEngine) engine.dispose();
  }
}
