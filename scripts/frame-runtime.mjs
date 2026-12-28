/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `src/deckComponents/frame/entry.ts` → `src/deckComponents/frameRuntime.ts`.
 *
 * A deck's component is drawn in a sandboxed frame with no network
 * (`frameDocument.ts`), so everything the frame runs is written into its
 * document: React, the modules a component may import (`frame/modules.ts`)
 * and the few lines that listen to the page (`frame/runtime.tsx`). This
 * bundles them into one script and one stylesheet, and writes both as
 * strings in a module, which is a string module in every bundler (as
 * `decksCss.ts` is). The page imports that module only when a deck carries a
 * component (`import()`), so a host whose decks carry none never loads it.
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({
  entryPoints: [join(root, 'src', 'deckComponents', 'frame', 'entry.ts')],
  bundle: true,
  write: false,
  outdir: join(root, 'frame-runtime-out'),
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff': 'empty', '.woff2': 'empty', '.png': 'dataurl', '.svg': 'dataurl' },
  logLevel: 'warning',
});

const text = suffix => result.outputFiles.filter(file => file.path.endsWith(suffix)).map(file => file.text).join('\n');
const js = text('.js');
const css = text('.css');
if (!js) {
  throw new Error('The frame runtime bundled to nothing.');
}
const banner =
  '/* Generated from src/deckComponents/frame/ by scripts/frame-runtime.mjs — edit the sources, not this file. */\n';
writeFileSync(
  join(root, 'src', 'deckComponents', 'frameRuntime.ts'),
  `${banner}export const frameRuntimeJs: string = ${JSON.stringify(js)};\n` +
    `export const frameRuntimeCss: string = ${JSON.stringify(css)};\n`,
);
console.log(`frame runtime: ${(js.length / 1024).toFixed(0)} KB of script, ${(css.length / 1024).toFixed(0)} KB of styles`);
