import { copyFile, mkdir, cp } from 'fs/promises';
import { existsSync } from 'fs';
import { resolve } from 'path';

const root = process.cwd();
const dist = resolve(root, 'dist');

async function main() {
  await mkdir(resolve(dist, 'engine'), { recursive: true });
  await mkdir(resolve(dist, 'icons'), { recursive: true });
  await mkdir(resolve(dist, 'pieces/light'), { recursive: true });
  await mkdir(resolve(dist, 'hairline'), { recursive: true });

  await copyFile(resolve(root, 'public/manifest.json'), resolve(dist, 'manifest.json'));
  await cp(resolve(root, 'public/icons'), resolve(dist, 'icons'), { recursive: true });
  await cp(resolve(root, 'public/pieces/light'), resolve(dist, 'pieces/light'), { recursive: true });
  await cp(resolve(root, 'public/hairline'), resolve(dist, 'hairline'), { recursive: true });

  // Built-in default engine: Stockfish 19 Lite Single-Threaded (~1.8 MB WASM)
  await copyFile(
    resolve(root, 'node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    resolve(dist, 'engine/stockfish-19-lite-single.js')
  );
  await copyFile(
    resolve(root, 'node_modules/stockfish/bin/stockfish-19-lite-single.wasm'),
    resolve(dist, 'engine/stockfish-19-lite-single.wasm')
  );

  // Tiny (~21-33 KB) MV3-compliant local JS loaders for optional on-demand WASM engines
  for (const name of ['stockfish-19-lite.js', 'stockfish-19-single.js', 'stockfish-19.js']) {
    await copyFile(
      resolve(root, 'node_modules/stockfish/bin', name),
      resolve(dist, 'engine', name)
    );
  }
  for (const name of ['stockfish-18-lite-single.js', 'stockfish-18-single.js', 'stockfish-17.1-lite-single.js']) {
    const src = resolve(root, 'public/engine-loaders', name);
    if (existsSync(src)) {
      await copyFile(src, resolve(dist, 'engine', name));
    }
  }

  await copyFile(
    resolve(root, 'node_modules/stockfish/Copying.txt'),
    resolve(dist, 'engine/LICENSE-stockfish.txt')
  );

  console.log('Copied manifest, Postmortem icons, 12 Light piece PNGs, built-in Stockfish 19 Lite, and optional engine loaders into dist/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
