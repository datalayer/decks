/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The Decks interface, built into the wheel.
 *
 * `distPath` is the whole reason this config exists apart from the defaults:
 * the output lands under `share/datalayer/reactor/apps/decks`, which is what
 * `decks server` serves and what `hatch` packages. One `npm run build` and
 * one `pip install .` later, the command serves both halves from one origin.
 *
 * `__DECKS_BACKEND_URL__` is empty in a production build — the Python host
 * serves this bundle from the same origin as the API — and in development
 * too, where Rsbuild forwards the host's routes to uvicorn (`server.proxy`).
 */

import { defineConfig, rspack } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginStyledComponents } from '@rsbuild/plugin-styled-components';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * A file of an installed package: from this app's own `node_modules` (a plain
 * checkout installs one), else from the nearest one above it (a workspace
 * hoists everything). Found nowhere, the build stops on the name.
 */
const installed = (file: string, from = import.meta.dirname): string => {
  for (let directory = from; ; directory = path.dirname(directory)) {
    const candidate = path.join(directory, 'node_modules', file);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (directory === path.dirname(directory)) {
      throw new Error(`${file} is not installed: run npm install in ${from}`);
    }
  }
};

/**
 * Prettier 3's `plugins/estree`. The app declares a prettier 3, and
 * @datalayer/docs, which the AI agents plugin brings, depends on one: where
 * each lands is the install's choice, and a workspace hoists a prettier 2,
 * which has no such file. The first of them that has it.
 */
const prettierEstree = (): string => {
  const plugin = path.resolve(import.meta.dirname, '../plugins/ai-agents');
  const places = [
    () => path.join(import.meta.dirname, 'package.json'),
    () => fs.realpathSync(installed('@datalayer/docs/package.json')),
    () => fs.realpathSync(installed('@datalayer/docs/package.json', plugin)),
  ];
  for (const place of places) {
    try {
      return createRequire(place()).resolve('prettier/plugins/estree');
    } catch {
      // Not there: the next one.
    }
  }
  throw new Error(`prettier 3 is not installed: run npm install in ${import.meta.dirname}`);
};

/** Where `decks server` listens while this app is served in development. */
const DEV_SERVER = process.env.DECKS_DEV_SERVER ?? 'http://127.0.0.1:8797';

export default defineConfig({
  plugins: [pluginReact(), pluginStyledComponents({ displayName: true, fileName: false })],
  source: {
    entry: { index: './src/main.tsx' },
    define: {
      __DECKS_BACKEND_URL__: JSON.stringify(
        // Same origin in development too: the dev server forwards the host's
        // routes (`server.proxy` below), so `/config` and the sandbox's
        // relative `/sandbox` reach `decks server` without CORS.
        process.env.DECKS_BACKEND_URL ?? '',
      ),
      // The inference service the AI plugin reaches when the server names
      // none: fixed at build time, as Vite's `VITE_DATALAYER_AI_INFERENCE_URL`
      // is for the reactor's cms-astro example. Empty means the plugin's own
      // default.
      __DECKS_AI_INFERENCE_URL__: JSON.stringify(process.env.DATALAYER_AI_INFERENCE_URL ?? ''),
    },
  },
  html: { title: 'Datalayer Decks' },
  tools: {
    /*
     * JupyterLab's dependency tree reads `process.env` in the browser —
     * Lezer's parser does `typeof process < 'u' && process.env.LOG`, and the
     * mocked `process` rspack supplies has no `env`, so the whole bundle died
     * on "Cannot read properties of undefined (reading 'LOG')" before the
     * first slide rendered. The landing application, which carries the same
     * jupyter-react stack, shims it the same way (`webpack.config.js`:
     * `ProvidePlugin({ process: 'process/browser' })`), so this is that
     * configuration rather than a new guess.
     */
    rspack: {
      // Named by absolute path: the plugin's own node_modules (a plain
      // checkout installs one; the workspace hoists everything) carry
      // modules that read `process` too, and a bare 'process/browser'
      // resolves from where each module lives, not from here.
      plugins: [
        new rspack.ProvidePlugin({
          process: installed('process/browser.js'),
        }),
      ],
    },
    /*
     * What JupyterLab needs from a bundler, for the one slide that runs a
     * Jupyter cell (`src/JupyterCellSlide.tsx`).
     *
     * `@jupyterlab/apputils-extension` imports `scrollbar.raw.css` for its
     * *text*, to inject as a stylesheet at runtime — so that one file has to
     * arrive as a string rather than be swallowed by the CSS pipeline, which
     * would leave the import with no default export (the error is
     * `'default' ... was not found in '../style/scrollbar.raw.css'`). The
     * Vite examples in jupyter-react solve the same problem with a plugin
     * that rewrites the specifier to `?raw`; the equivalent here is excluding
     * the extension from the CSS rule and giving it `asset/source`.
     *
     * `.whl` is the other Jupyter-shaped file: piplite ships Python wheels the
     * Pyodide kernel fetches, and they are assets, not modules.
     */
    bundlerChain(chain, { CHAIN_ID }) {
      chain.module.rule(CHAIN_ID.RULE.CSS).exclude.add(/\.raw\.css$/);
      chain.module
        .rule('raw-css')
        .test(/\.raw\.css$/)
        .type('asset/source');
      chain.module
        .rule('wheel')
        .test(/\.whl$/)
        .type('asset/resource');
    },
  },
  resolve: {
    dedupe: ['styled-components'],
    // The app declares Reactor as a sibling `file:` dependency. Bundle its
    // TypeScript entry points directly so a monorepo link and a plain checkout
    // behave identically, without depending on a previously generated lib/.
    alias: {
      // Reactor's sibling source otherwise resolves React from the monorepo
      // root while this app resolves its local dependency. Two dispatchers in
      // one page produce React's `useMemo`-of-null invalid-hook failure.
      react$: installed('react/index.js'),
      'react/jsx-runtime$': installed('react/jsx-runtime.js'),
      'react/jsx-dev-runtime$': installed('react/jsx-dev-runtime.js'),
      'react-dom$': installed('react-dom/index.js'),
      'react-dom/client$': installed('react-dom/client.js'),
      // Decks is a sibling `file:` package and therefore resolves its own
      // dependency tree when Rsbuild compiles its source. Primer's providers
      // and consumers must come from the same module instance: otherwise
      // portal-based components such as ActionMenu render correctly until
      // their overlay opens, then `useTheme()` reads an empty context. Keep
      // styled-components single as well because Primer's legacy theme
      // context is carried through it.
      '@primer/react$': installed('@primer/react/lib/index.js'),
      // The one Primer subpath the bundle uses. Named exactly, because a
      // prefix alias (or `dedupe`, which is one underneath) bypasses Primer's
      // `exports` map and cannot find `experimental` as a path.
      '@primer/react/experimental$': installed('@primer/react/lib/experimental/index.js'),
      // One primer-addons for everything in the bundle — and the workspace's
      // checkout rather than the copy installed here: agent-runtimes and
      // @datalayer/docs are built against the checkout, which is ahead of the
      // published package under the same version. Two copies would be two
      // theme stores; the older copy would be missing exports. A prefix, so
      // `@datalayer/primer-addons/lib/reactor` maps too (no `exports` map).
      // ... when that checkout is there; a plain checkout (CI, a release
      // build) has only the published package, which is then the one copy.
      ...(fs.existsSync(path.resolve(import.meta.dirname, '../../../primer/addons'))
        ? {
            '@datalayer/primer-addons': path.resolve(import.meta.dirname, '../../../primer/addons'),
          }
        : {}),
      // `@datalayer/core`'s navigation adapter does `require('next/navigation')`
      // inside a try/catch, for hosts that are Next.js applications. This one
      // is not, but rspack resolves the require all the same and drags Next
      // — and its Node-only dependencies — into a browser bundle. An empty
      // module is what the adapter expects to find when Next is absent.
      // Node-shaped requests from the Jupyter stack (plotly's probe-image-size
      // wants `stream` and `assert`): named by absolute path, because a plain
      // checkout resolves each from the plugin's own node_modules, where
      // neither is, while the workspace hoists them all to one place.
      stream$: installed('stream-browserify/index.js'),
      assert$: installed('assert/build/assert.js'),
      // @datalayer/docs's formatter imports prettier 3's `plugins/estree`.
      'prettier/plugins/estree$': prettierEstree(),
      // The same adapter imports `react-router-dom`, an optional peer of
      // `@datalayer/core`: beside the library's own copy of core none is
      // installed, so it is this app's, one for the whole bundle.
      'react-router-dom$': installed('react-router-dom/dist/index.js'),
      'next/navigation': false,
      'next/router': false,
      'styled-components$': installed('styled-components/dist/styled-components.browser.esm.js'),
      '@datalayer/reactor/react$': path.resolve(
        import.meta.dirname,
        '../../reactor/src/react/index.ts',
      ),
      '@datalayer/reactor$': path.resolve(import.meta.dirname, '../../reactor/src/index.ts'),
      // The optional plugins live beside the app, as source; bundled here,
      // activated only when the server names them (`App.tsx`).
      '@datalayer/decks-plugin-ai-agents$': path.resolve(
        import.meta.dirname,
        '../plugins/ai-agents/src/index.tsx',
      ),
    },
  },
  server: {
    port: 5190,
    /*
     * The host's routes, forwarded to `decks server` on :8797 (or
     * $DECKS_DEV_SERVER): the configuration, the agent's code sandbox and the
     * decks API. A browser opening a deck's address gets this dev server's
     * page, not the host's built one.
     */
    proxy: {
      '/config': DEV_SERVER,
      '/sandbox': DEV_SERVER,
      '/decks': {
        target: DEV_SERVER,
        bypass: req => (req.headers.accept?.includes('text/html') ? '/index.html' : undefined),
      },
    },
  },
  output: {
    distPath: { root: '../share/datalayer/reactor/apps/decks' },
    cleanDistPath: true,
    // Absolute, so a route like /decks/talks/hello still finds the bundle.
    assetPrefix: '/',
  },
});
