export interface EngineSpec {
  id: string;
  name: string;
  shortName: string;
  version: string;
  sizeBytes: number;
  sizeLabel: string;
  loaderFile: string;        // Tiny local JS loader inside dist/engine/ (MV3 script-src 'self')
  wasmFile?: string;         // Local WASM filename if built-in
  wasmUrl?: string;          // Remote CDN WASM URL for optional on-demand download
  builtin: boolean;
  multiThreaded: boolean;
  hashMb: number;            // Default UCI Hash allocation in MB
  eloHint: string;
  description: string;
}

export const DEFAULT_ENGINE_ID = 'sf19-lite-single';

export const ENGINE_CATALOG: EngineSpec[] = [
  {
    id: 'sf19-lite-single',
    name: 'Stockfish 19 Lite',
    shortName: 'SF19 Lite',
    version: '19.0.2',
    sizeBytes: 1_845_971,
    sizeLabel: '1.8 MB',
    loaderFile: 'engine/stockfish-19-lite-single.js',
    wasmFile: 'engine/stockfish-19-lite-single.wasm',
    builtin: true,
    multiThreaded: false,
    hashMb: 32,
    eloHint: '3000+ Elo',
    description: 'Pre-bundled compact NNUE. Instant startup, works everywhere offline.',
  },
  {
    id: 'sf19-lite-mt',
    name: 'Stockfish 19 Lite MT',
    shortName: 'SF19L MT',
    version: '19.0.2',
    sizeBytes: 1_697_617,
    sizeLabel: '1.6 MB',
    loaderFile: 'engine/stockfish-19-lite.js',
    wasmUrl: 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite.wasm',
    builtin: false,
    multiThreaded: true,
    hashMb: 48,
    eloHint: '3050+ Elo',
    description: 'Compact Stockfish 19 across multiple CPU threads for faster reviews.',
  },
  {
    id: 'sf19-single',
    name: 'Stockfish 19 Full',
    shortName: 'SF19 Full',
    version: '19.0.2',
    sizeBytes: 99_169_054,
    sizeLabel: '94.6 MB',
    loaderFile: 'engine/stockfish-19-single.js',
    wasmUrl: 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-single.wasm',
    builtin: false,
    multiThreaded: false,
    hashMb: 64,
    eloHint: '3600+ Elo',
    description: 'Full NNUE neural network. Peak positional nuance, single-threaded.',
  },
  {
    id: 'sf19-mt',
    name: 'Stockfish 19 Full MT',
    shortName: 'SF19 MT',
    version: '19.0.2',
    sizeBytes: 99_076_105,
    sizeLabel: '94.5 MB',
    loaderFile: 'engine/stockfish-19.js',
    wasmUrl: 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19.wasm',
    builtin: false,
    multiThreaded: true,
    hashMb: 64,
    eloHint: '3650+ Elo',
    description: 'Flagship full Stockfish 19 NNUE running across multiple CPU threads.',
  },
  {
    id: 'sf18-lite-single',
    name: 'Stockfish 18 Lite',
    shortName: 'SF18 Lite',
    version: '18.0.8',
    sizeBytes: 7_295_411,
    sizeLabel: '7.0 MB',
    loaderFile: 'engine/stockfish-18-lite-single.js',
    wasmUrl: 'https://unpkg.com/stockfish@18.0.8/bin/stockfish-18-lite-single.wasm',
    builtin: false,
    multiThreaded: false,
    hashMb: 32,
    eloHint: '3200+ Elo',
    description: 'Mid-size 7 MB Stockfish 18 neural net — strong balance of size & accuracy.',
  },
  {
    id: 'sf18-single',
    name: 'Stockfish 18 Full',
    shortName: 'SF18 Full',
    version: '18.0.8',
    sizeBytes: 112_992_459,
    sizeLabel: '107.8 MB',
    loaderFile: 'engine/stockfish-18-single.js',
    wasmUrl: 'https://unpkg.com/stockfish@18.0.8/bin/stockfish-18-single.wasm',
    builtin: false,
    multiThreaded: false,
    hashMb: 64,
    eloHint: '3550+ Elo',
    description: 'Full Stockfish 18 NNUE for second opinions across engine generations.',
  },
  {
    id: 'sf17-lite-single',
    name: 'Stockfish 17.1 Lite',
    shortName: 'SF17.1 Lite',
    version: '17.1.0',
    sizeBytes: 7_280_741,
    sizeLabel: '6.9 MB',
    loaderFile: 'engine/stockfish-17.1-lite-single.js',
    wasmUrl: 'https://unpkg.com/stockfish@17.1.0/src/stockfish-17.1-lite-single-03e3232.wasm',
    builtin: false,
    multiThreaded: false,
    hashMb: 32,
    eloHint: '3150+ Elo',
    description: 'Classic Stockfish 17.1 lite NNUE for cross-version line comparison.',
  },
];

export function getEngineSpec(id?: string): EngineSpec {
  return ENGINE_CATALOG.find((e) => e.id === id) ?? ENGINE_CATALOG[0];
}

export function isMultiThreadSupported(): boolean {
  return typeof globalThis !== 'undefined' && Boolean(globalThis.crossOriginIsolated);
}

export function getMaxThreads(): number {
  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(8, hw));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
