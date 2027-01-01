// Generates minimal black-and-white Postmortem PNG icons (16, 32, 48, 128).
// Simple geometric 2x2 chess tile mark (pure white diagonal tiles on near-black squircle).
import { writeFile, mkdir } from 'fs/promises';
import { deflateSync } from 'zlib';
import { resolve } from 'path';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      const di = y * (width * 4 + 1) + 1 + x * 4;
      raw[di] = rgba[si];
      raw[di + 1] = rgba[si + 1];
      raw[di + 2] = rgba[si + 2];
      raw[di + 3] = rgba[si + 3];
    }
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function sdRoundBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderIcon(size) {
  const rgba = new Uint8Array(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const v = ((y + (sy + 0.5) / ss) / size) * 2 - 1;

          // Pure black outer squircle
          const dOuter = sdRoundBox(u, v, 0.94, 0.94, 0.44);
          const bgMask = smoothstep(0.025, -0.025, dOuter);
          if (bgMask <= 0) continue;

          let r = 10, g = 10, b = 10;

          // Subtle crisp outer border ring
          const ring = Math.abs(dOuter + 0.035) < 0.026
            ? smoothstep(0.026, 0.004, Math.abs(dOuter + 0.035)) * 0.4
            : 0;
          r = r * (1 - ring) + 95 * ring;
          g = g * (1 - ring) + 95 * ring;
          b = b * (1 - ring) + 95 * ring;

          // Simple geometric 2x2 chess tile mark (pure white top-left & bottom-right)
          const tileHalf = 0.255;
          const offset = 0.285;
          const rad = 0.065;
          const tl = sdRoundBox(u + offset, v + offset, tileHalf, tileHalf, rad);
          const br = sdRoundBox(u - offset, v - offset, tileHalf, tileHalf, rad);
          const tr = sdRoundBox(u - offset, v + offset, tileHalf, tileHalf, rad);
          const bl = sdRoundBox(u + offset, v - offset, tileHalf, tileHalf, rad);

          const whiteMask = smoothstep(0.02, -0.02, Math.min(tl, br));
          const darkTileMask = smoothstep(0.02, -0.02, Math.min(tr, bl));

          // Faint graphite opposite squares for clear 2x2 grid reading
          r = r * (1 - darkTileMask) + 46 * darkTileMask;
          g = g * (1 - darkTileMask) + 46 * darkTileMask;
          b = b * (1 - darkTileMask) + 46 * darkTileMask;

          // Pure white focal tiles
          r = r * (1 - whiteMask) + 245 * whiteMask;
          g = g * (1 - whiteMask) + 245 * whiteMask;
          b = b * (1 - whiteMask) + 245 * whiteMask;

          rAcc += r * bgMask;
          gAcc += g * bgMask;
          bAcc += b * bgMask;
          aAcc += bgMask;
        }
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      const a = aAcc / n;
      if (a > 0) {
        rgba[i] = Math.round(clamp(rAcc / aAcc, 0, 255));
        rgba[i + 1] = Math.round(clamp(gAcc / aAcc, 0, 255));
        rgba[i + 2] = Math.round(clamp(bAcc / aAcc, 0, 255));
        rgba[i + 3] = Math.round(clamp(a * 255, 0, 255));
      }
    }
  }
  return encodePNG(size, size, rgba);
}

async function main() {
  const outDir = resolve(process.cwd(), 'public/icons');
  await mkdir(outDir, { recursive: true });
  for (const s of [16, 32, 48, 128]) {
    await writeFile(resolve(outDir, `icon${s}.png`), renderIcon(s));
    console.log(`Generated Postmortem icon${s}.png`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
