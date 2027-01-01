// Downloads CC0 chess-openings TSV files from lichess-org/chess-openings
// and compiles a compact FEN-keyed JSON lookup table for instant O(1) book detection
// including transpositions.
import { writeFile, mkdir } from 'fs/promises';
import { resolve } from 'path';
import { Chess } from 'chess.js';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
const FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv'];

function normFen(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

async function main() {
  const map = {};
  let total = 0;

  for (const file of FILES) {
    const res = await fetch(`${BASE}/${file}`);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${file}: ${res.status}`);
    }
    const text = await res.text();
    const lines = text.split(/\r?\n/).slice(1); // skip header
    for (const line of lines) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const [eco, name, pgn] = parts;
      const chess = new Chess();
      const tokens = pgn
        .replace(/\d+\.(\.\.)?/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      let ok = true;
      for (const san of tokens) {
        try {
          chess.move(san);
        } catch {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const key = normFen(chess.fen());
      // Keep the shortest/most canonical name if duplicate transposition exists
      if (!map[key] || name.length < map[key][1].length) {
        map[key] = [eco.trim(), name.trim()];
      }
      total++;
    }
    console.log(`Processed ${file} (running entries: ${Object.keys(map).length})`);
  }

  const outDir = resolve(process.cwd(), 'src/data');
  await mkdir(outDir, { recursive: true });
  const outPath = resolve(outDir, 'openings.json');
  await writeFile(outPath, JSON.stringify(map), 'utf8');
  console.log(`Saved ${Object.keys(map).length} unique opening positions (from ${total} lines) -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
