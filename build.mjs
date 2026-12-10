import { build } from 'esbuild';
import { copyFile, readFile, writeFile } from 'node:fs/promises';

await build({
  entryPoints: ['src/devin-worker.mjs'],
  outfile: 'dist/worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd', 'worker'],
  target: 'es2022',
  legalComments: 'linked',
});

const packages = ['@modelcontextprotocol/server', '@modelcontextprotocol/core', 'zod'];
const notices = await Promise.all(packages.map(async name =>
  `${name}\n${await readFile(new URL(`./node_modules/${name}/LICENSE`, import.meta.url), 'utf8')}`,
));
await writeFile(new URL('./dist/THIRD_PARTY_NOTICES.txt', import.meta.url), notices.join('\n\n'));
await copyFile(new URL('./LICENSE', import.meta.url), new URL('./dist/LICENSE', import.meta.url));
