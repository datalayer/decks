/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `src/view/index.tsx` → `datalayer_decks/view/view.js` and `view.css`: what
 * draws a deck in a conversation (`deck_show`, on a host of MCP Apps).
 *
 * The page is one document that fetches nothing and runs no script but its
 * own (`loro_sync.mcp.pages`), so everything it draws with is in this one
 * script: React, the slide layouts and the templates. What the page has no
 * use for is left out, each module replaced by a stand-in (`STAND_INS`):
 * Reveal and its highlighter, Mermaid, the frame of a deck's own components
 * and their compiler, the host's theme provider.
 *
 * Prints the sizes; `--analyze` says what the script is made of. `--check`
 * builds nothing and fails when the built files are missing.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'datalayer_decks', 'view');

if (process.argv.includes('--check')) {
  if (!existsSync(join(out, 'view.js')) || !existsSync(join(out, 'view.css'))) {
    throw new Error('datalayer_decks/view/ is not built: npm run build:view');
  }
  process.exit(0);
}

/**
 * Modules the page has no use for, each replaced by what says so. A stand-in
 * that lacks a name the sources import fails the build: nothing is left out
 * by accident.
 */
const STAND_INS = {
  // A diagram slide says why it shows no diagram.
  mermaid:
    'export default { initialize() {}, render() { return Promise.reject(new Error("a diagram is drawn in the deck\'s own page, not here.")); } };',
  // The frame of a deck's own component, and what compiles its code: the code is never sent to the page.
  frameRuntime: 'export const frameRuntimeJs = ""; export const frameRuntimeCss = "";',
  DeckComponentFrame:
    'export const DeckComponentFrame = () => null; export const deckFramesSettled = () => Promise.resolve();',
  // Reveal runs a deck; the page draws slides one by one, as the vignettes of
  // the Slides sidebar are drawn. Every step of a slide is shown, and code is
  // written plain (the highlighter is Reveal's plugin).
  '@revealjs/react': `
    import { createElement } from 'react';
    export const Fragment = ({ children }) => children;
    export const Code = ({ language, trim, children, code }) => {
      const text = String(code ?? children ?? '');
      return createElement('pre', null, createElement('code', { className: language ? 'language-' + language : undefined }, trim ? text.trim() : text));
    };
    export const Slide = ({ children }) => createElement('section', null, children);
    export const Deck = ({ children }) => createElement('div', null, children);
  `,
  'reveal.js': 'export default {};',
  // The host's theme provider and the label of somebody typing: the page has
  // one colour scheme, the conversation's, and nobody else in it.
  '@datalayer/primer-addons': `
    export * from '@datalayer/primer-addons';
    export const CollaboratorCursorLabel = () => null;
  `,
  '@datalayer/primer-addons/lib/theme': `
    export * from '@datalayer/primer-addons/lib/theme';
    export const DatalayerThemeProvider = ({ children }) => children;
  `,
  // Primer's components and its theme object (270 kB of colour schemes, which
  // the themes of primer-addons extend for Primer's own provider): a slide
  // draws none of them, its colours are the deck's variables.
  '@primer/react': 'module.exports = { theme: {} };',
};

const leftOut = {
  name: 'left-out',
  setup(builder) {
    const standIn = name => ({ path: name, namespace: 'left-out' });
    builder.onResolve({ filter: /^mermaid$/ }, () => standIn('mermaid'));
    builder.onResolve({ filter: /\/frameRuntime$/ }, () => standIn('frameRuntime'));
    builder.onResolve({ filter: /\/DeckComponentFrame$/ }, () => standIn('DeckComponentFrame'));
    builder.onResolve({ filter: /^@revealjs\/react$/ }, () => standIn('@revealjs/react'));
    builder.onResolve({ filter: /^reveal\.js(\/.*)?$/ }, () => standIn('reveal.js'));
    builder.onResolve({ filter: /^@primer\/react(\/.*)?$/ }, () => standIn('@primer/react'));
    builder.onResolve({ filter: /^@datalayer\/primer-addons(\/lib\/theme)?$/ }, args =>
      // The stand-in itself asks for the real one.
      args.namespace === 'left-out' ? undefined : standIn(args.path),
    );
    builder.onLoad({ filter: /.*/, namespace: 'left-out' }, args => ({
      contents: STAND_INS[args.path],
      resolveDir: root,
      loader: 'js',
    }));
  },
};

const result = await build({
  entryPoints: [join(root, 'src', 'view', 'index.tsx')],
  bundle: true,
  write: false,
  outdir: out,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  // Nothing is fetched by the page: a font or a picture a dependency names is not carried.
  loader: { '.woff': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.eot': 'empty', '.png': 'empty', '.svg': 'empty' },
  plugins: [leftOut],
  metafile: true,
  logLevel: 'warning',
});

if (process.argv.includes('--analyze')) {
  // What the script is made of, by package: the twenty largest.
  const sizes = new Map();
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
      const name = input.replace(/^.*node_modules\//, '').split('/').slice(0, input.includes('node_modules/@') ? 2 : 1).join('/');
      sizes.set(name, (sizes.get(name) ?? 0) + bytesInOutput);
    }
  }
  for (const [name, bytes] of [...sizes].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
    console.log(`${(bytes / 1024).toFixed(0).padStart(6)} kB  ${name}`);
  }
}

const text = suffix => result.outputFiles.filter(file => file.path.endsWith(suffix)).map(file => file.text).join('\n');
const js = text('.js');
// The deck's own stylesheet (what `decksCss` mounts in the editor's page), then the page's.
const css = [text('.css'), readFileSync(join(root, 'src', 'decks.css'), 'utf8'), readFileSync(join(root, 'src', 'view', 'view.css'), 'utf8')].join('\n');
if (!js) {
  throw new Error('The view bundled to nothing.');
}
for (const [name, content] of [['view.js', js], ['view.css', css]]) {
  // The page writes both in its document: neither may close its own element, fetch, or evaluate text.
  if (/<\/(script|style)/i.test(content)) {
    throw new Error(`${name} holds a closing tag: it cannot be written in the page.`);
  }
}
if (/\beval\(|new Function\(/.test(js)) {
  throw new Error('view.js evaluates text as code, which the page forbids.');
}
if (/@import|url\(\s*["']?(https?:)?\/\//i.test(css)) {
  throw new Error('view.css names something to fetch, which the page forbids.');
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'view.js'), js);
writeFileSync(join(out, 'view.css'), css);
const kb = content => `${(Buffer.byteLength(content) / 1024).toFixed(0)} kB (${(gzipSync(content).length / 1024).toFixed(0)} kB gzip)`;
console.log(`deck view: script ${kb(js)}, styles ${kb(css)}`);
