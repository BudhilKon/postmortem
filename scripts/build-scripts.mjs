import { build } from 'esbuild';
import { resolve } from 'path';

const root = process.cwd();

async function run() {
  await Promise.all([
    build({
      entryPoints: [resolve(root, 'src/extension/background.ts')],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: ['chrome114'],
      outfile: resolve(root, 'dist/background.js'),
      minify: true,
    }),
    build({
      entryPoints: [resolve(root, 'src/extension/content.ts')],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: ['chrome114'],
      outfile: resolve(root, 'dist/content.js'),
      minify: true,
    }),
  ]);
  console.log('Built background.js and content.js');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
