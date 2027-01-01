import openingsRaw from '../data/openings.json';
import type { OpeningInfo } from '../types/chess';

const OPENINGS_MAP = openingsRaw as unknown as Record<string, [string, string]>;

export function normalizeFenKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function lookupOpening(fen: string): OpeningInfo | null {
  const entry = OPENINGS_MAP[normalizeFenKey(fen)];
  if (!entry) return null;
  return { eco: entry[0], name: entry[1] };
}

/**
 * Given the FEN after each ply (index 0 = after ply 1), determines which plies
 * are book theory and the deepest recognized opening name.
 */
export function detectGameOpenings(fensAfter: string[]): {
  opening: OpeningInfo | null;
  bookPlies: Set<number>;
  plyOpenings: Record<number, OpeningInfo>;
} {
  const bookPlies = new Set<number>();
  const plyOpenings: Record<number, OpeningInfo> = {};
  let opening: OpeningInfo | null = null;
  let lastBookPly = 0;

  // Track exact book matches up to ply 24
  const maxScan = Math.min(fensAfter.length, 24);
  for (let i = 0; i < maxScan; i++) {
    const info = lookupOpening(fensAfter[i]);
    if (info) {
      plyOpenings[i + 1] = info;
      opening = info;
      lastBookPly = i + 1;
    }
  }

  // Mark continuous book prefix up to lastBookPly (allows brief unnamed transpositions before a known ECO)
  if (lastBookPly > 0) {
    for (let ply = 1; ply <= lastBookPly; ply++) {
      bookPlies.add(ply);
    }
  }

  return { opening, bookPlies, plyOpenings };
}
