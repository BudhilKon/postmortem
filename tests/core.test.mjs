import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';

const root = process.cwd();
const dist = resolve(root, 'dist');

test('Manifest V3 is valid and every referenced file exists in dist/', async () => {
  const manifestPath = resolve(dist, 'manifest.json');
  assert.ok(existsSync(manifestPath), 'dist/manifest.json missing');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.content_security_policy?.extension_pages?.includes('wasm-unsafe-eval'));
  assert.ok(existsSync(resolve(dist, manifest.background.service_worker)), 'background.js missing');
  assert.ok(existsSync(resolve(dist, 'review.html')), 'review.html missing');

  for (const cs of manifest.content_scripts || []) {
    for (const js of cs.js || []) {
      assert.ok(existsSync(resolve(dist, js)), `content script ${js} missing`);
    }
  }
  for (const iconPath of Object.values(manifest.icons || {})) {
    assert.ok(existsSync(resolve(dist, iconPath)), `icon ${iconPath} missing`);
  }
});

test('Stockfish 19 Lite WASM is pre-bundled and optional engine loaders exist without bundling 100MB WASMs', async () => {
  const jsPath = resolve(dist, 'engine/stockfish-19-lite-single.js');
  const wasmPath = resolve(dist, 'engine/stockfish-19-lite-single.wasm');
  assert.ok(existsSync(jsPath), 'stockfish JS loader missing');
  assert.ok(existsSync(wasmPath), 'stockfish WASM binary missing');

  const wasmBuf = await readFile(wasmPath);
  assert.ok(wasmBuf.length > 500_000, 'WASM file unexpectedly small');
  assert.ok(wasmBuf.length < 5_000_000, 'Built-in WASM should stay lightweight (<5MB)');
  // WebAssembly magic bytes: \0asm
  assert.deepEqual([...wasmBuf.subarray(0, 4)], [0x00, 0x61, 0x73, 0x6d]);

  // All optional on-demand engine JS loaders exist (~21-33KB each)
  const expectedLoaders = [
    'stockfish-19-lite.js',
    'stockfish-19-single.js',
    'stockfish-19.js',
    'stockfish-18-lite-single.js',
    'stockfish-18-single.js',
    'stockfish-17.1-lite-single.js',
  ];
  for (const loader of expectedLoaders) {
    assert.ok(existsSync(resolve(dist, 'engine', loader)), `Optional loader missing: ${loader}`);
    const correspondingWasm = loader.replace(/\.js$/, '.wasm');
    assert.ok(!existsSync(resolve(dist, 'engine', correspondingWasm)), `Optional WASM should NOT be pre-bundled: ${correspondingWasm}`);
  }
});

test('Manifest V3 configures unpkg permission and COOP/COEP credentialless for multi-threaded engines', async () => {
  const manifest = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'));
  assert.ok(manifest.host_permissions?.includes('https://unpkg.com/*'), 'Missing unpkg host permission');
  assert.equal(manifest.cross_origin_embedder_policy?.value, 'credentialless');
  assert.equal(manifest.cross_origin_opener_policy?.value, 'same-origin');
});

test('ECO opening book contains >3500 unique positions and recognizes classic openings', async () => {
  const openings = JSON.parse(await readFile(resolve(root, 'src/data/openings.json'), 'utf8'));
  const keys = Object.keys(openings);
  assert.ok(keys.length > 3500, `Expected >3500 openings, got ${keys.length}`);

  const play = (moves) => {
    const c = new Chess();
    for (const m of moves) c.move(m);
    return c.fen().split(' ').slice(0, 4).join(' ');
  };

  const sicilian = openings[play(['e4', 'c5'])];
  assert.ok(sicilian && sicilian[0].startsWith('B'), `Expected Sicilian Bxx, got ${JSON.stringify(sicilian)}`);

  const ruyLopez = openings[play(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])];
  assert.ok(ruyLopez && ruyLopez[0].startsWith('C6'), `Expected Ruy Lopez C6x, got ${JSON.stringify(ruyLopez)}`);

  const qgd = openings[play(['d4', 'd5', 'c4', 'e6'])];
  assert.ok(qgd && qgd[0].startsWith('D'), `Expected QGD Dxx, got ${JSON.stringify(qgd)}`);
});

test('review.html references built JS/CSS assets that exist inside dist/', async () => {
  const html = await readFile(resolve(dist, 'review.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="\.?\/?([^"#?]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 2, 'Expected built script and stylesheet tags in review.html');
  for (const ref of refs) {
    if (ref.startsWith('http')) continue;
    assert.ok(existsSync(resolve(dist, ref)), `Referenced asset missing in dist/: ${ref}`);
  }
});

test('Opera Game and Kasparov Immortal PGNs replay legally with chess.js', async () => {
  const src = await readFile(resolve(root, 'src/lib/demoGame.ts'), 'utf8');
  const operaMatch = src.match(/OPERA_GAME_PGN = `([\s\S]*?)`;/);
  const immortalMatch = src.match(/IMMORTAL_GAME_PGN = `([\s\S]*?)`;/);
  assert.ok(operaMatch && immortalMatch);

  const opera = new Chess();
  opera.loadPgn(operaMatch[1]);
  assert.equal(opera.isCheckmate(), true, 'Opera game should end in checkmate');
  assert.equal(opera.history().length, 33, 'Opera game should have 33 plies');

  const imm = new Chess();
  imm.loadPgn(immortalMatch[1]);
  assert.equal(imm.history().length, 87, 'Kasparov vs Topalov 1999 should have 87 plies');
});

test('content.js and background.js bundles contain zero unresolved imports and Postmortem Report replacement', async () => {
  const bg = await readFile(resolve(dist, 'background.js'), 'utf8');
  const cs = await readFile(resolve(dist, 'content.js'), 'utf8');
  assert.ok(bg.includes('ARGUS_EXTRACT_GAME'), 'background.js missing message handler');
  assert.ok(bg.includes('ARGUS_OPEN_REVIEW'), 'background.js missing Postmortem Report handler');
  assert.ok(cs.includes('ARGUS_EXTRACT_GAME'), 'content.js missing message handler');
  assert.ok(cs.includes('Postmortem Report'), 'content.js missing Postmortem Report button replacement');
  assert.ok(cs.includes('ARGUS_OPEN_REVIEW'), 'content.js missing click bridge');
  assert.ok(!/\bimport\s+[\w{*]/.test(cs), 'content.js should be self-contained IIFE with no ES imports');
});

test('All 12 Light piece PNGs are copied into dist/pieces/light/', async () => {
  const expected = ['wK','wQ','wR','wB','wN','wP','bK','bQ','bR','bB','bN','bP'];
  for (const p of expected) {
    assert.ok(existsSync(resolve(dist, `pieces/light/${p}.png`)), `Missing dist/pieces/light/${p}.png`);
  }
});

test('Manifest is renamed to Postmortem', async () => {
  const manifest = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'));
  assert.equal(manifest.name, 'Postmortem');
});

test('History/Library view removes Sample Games section', async () => {
  const src = await readFile(resolve(root, 'src/components/HistoryImportView.tsx'), 'utf8');
  assert.ok(!src.includes('Sample Games'), 'Sample Games should be removed from HistoryImportView');
  assert.ok(src.includes('Reviewed History'), 'Reviewed History should still be present');
  assert.ok(src.includes('fetchRecentChessComGames(profile.username, 10)'), 'Should fetch last 10 games');
});

test('Hairline figure assets and Liquid Glass components are bundled', async () => {
  for (const rel of [
    'hairline/embed.html',
    'hairline/embed.js',
    'hairline/register.js',
    'hairline/kernel.js',
    'hairline/center.js',
    'hairline/hairline-center.html',
  ]) {
    assert.ok(existsSync(resolve(dist, rel)), `Missing dist/${rel}`);
  }
  const embedHtml = await readFile(resolve(dist, 'hairline/embed.html'), 'utf8');
  assert.ok(!/<script(?![^>]*src=)/i.test(embedHtml), 'embed.html must not contain inline scripts for MV3 CSP');
  assert.ok(existsSync(resolve(root, 'src/components/liquid-glass/glass-button.tsx')), 'Liquid Glass glass-button missing');
  assert.ok(existsSync(resolve(root, 'src/components/liquid-glass/glass-tabs.tsx')), 'Liquid Glass glass-tabs missing');
  assert.ok(existsSync(resolve(root, 'src/components/liquid-glass/glass-select.tsx')), 'Liquid Glass glass-select missing');
  assert.ok(existsSync(resolve(root, 'src/components/liquid-glass/controls/RangeSlider.tsx')), 'Liquid Glass RangeSlider missing');
  assert.ok(existsSync(resolve(root, 'src/components/liquid-glass/controls/Switch.tsx')), 'Liquid Glass Switch missing');
});

test('Daily GitHub update checker and release workflow are configured properly', async () => {
  const manifest = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'));
  assert.ok(manifest.permissions?.includes('alarms'), 'Missing alarms permission');
  assert.ok(manifest.host_permissions?.includes('https://api.github.com/*'), 'Missing api.github.com host permission');

  const bg = await readFile(resolve(dist, 'background.js'), 'utf8');
  assert.ok(bg.includes('postmortem_daily_update_check'), 'background.js missing daily alarm name');
  assert.ok(bg.includes('1440'), 'background.js missing 24-hour (1440 min) alarm period');
  assert.ok(bg.includes('POSTMORTEM_CHECK_UPDATE'), 'background.js missing manual check message handler');
  assert.ok(bg.includes('api.github.com/repos/'), 'background.js missing GitHub Releases check');

  assert.ok(existsSync(resolve(root, '.gitignore')), '.gitignore missing');
  assert.ok(existsSync(resolve(root, '.github/workflows/ci.yml')), 'ci.yml missing');
  const releaseYml = await readFile(resolve(root, '.github/workflows/release.yml'), 'utf8');
  assert.ok(releaseYml.includes('postmortem-'), 'release.yml missing zip artifact naming');
  assert.ok(releaseYml.includes('gh release create'), 'release.yml missing GitHub release publish step');

  const updaterSrc = await readFile(resolve(root, 'src/lib/updater.ts'), 'utf8');
  assert.ok(updaterSrc.includes('compareSemver'), 'updater.ts missing compareSemver');
  assert.ok(updaterSrc.includes('normalizeRepoSlug'), 'updater.ts missing normalizeRepoSlug');
});

test('App.tsx declares no React hooks after the booting early return', async () => {
  const appSrc = await readFile(resolve(root, 'src/App.tsx'), 'utf8');
  const idx = appSrc.indexOf('if (booting)');
  assert.ok(idx > 0, 'Expected booting guard in App.tsx');
  const afterBoot = appSrc.slice(idx);
  assert.ok(
    !/\b(?:React\.)?use(?:State|Effect|Memo|Callback|Ref)\s*\(/.test(afterBoot),
    'Found React hook call after `if (booting)` in App.tsx (causes React Error #310 blank screen!)'
  );
});
