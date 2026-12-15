/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import * as Reactor from '@datalayer/reactor';
import { setReactorSharedModules } from '@datalayer/reactor';
import * as ReactorReact from '@datalayer/reactor/react';
import { Box, ThemedProvider, useThemeStore } from '@datalayer/primer-addons';
import App, { type DecksHostConfig } from './App';
import { LocalDeckEditorExample } from '../../src/examples/editor/LocalDeckEditorExample';
import { DatalayerDeckEditorExample } from '../../src/examples/editor/DatalayerDeckEditorExample';
import './styles.css';

/**
 * What an extension installed beside the server may borrow from this shell.
 *
 * A module fetched at runtime is not in this bundle; publishing our React is
 * what keeps it from bringing a second one whose hooks throw.
 */
setReactorSharedModules({
  react: React,
  '@datalayer/reactor': Reactor,
  '@datalayer/reactor/react': ReactorReact,
});

const BACKEND_URL: string = __DECKS_BACKEND_URL__ || window.location.origin;

/**
 * What the host was started with: which optional plugins to activate, and
 * where the inference service is. Asked of the server before the first
 * render, because the reactor is built once and its plugin list is part of
 * building it. A server that has no answer — an older one, or none at all in
 * a static preview — means the defaults, not a broken page.
 */
async function hostConfig(): Promise<DecksHostConfig> {
  try {
    const response = await fetch(`${BACKEND_URL}/config`, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      return {};
    }
    const body = (await response.json()) as {
      reactor_plugins?: unknown;
      ai_inference_url?: unknown;
    };
    return {
      reactorPlugins: Array.isArray(body.reactor_plugins)
        ? body.reactor_plugins.filter((name): name is string => typeof name === 'string')
        : [],
      aiInferenceUrl: typeof body.ai_inference_url === 'string' ? body.ai_inference_url : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * The Decks shell opens in the metal theme, dark, until the reader picks
 * another in it: applied once, then the stored choice is theirs (the user,
 * 5 December 2026).
 */
const DEFAULT_THEME_APPLIED = 'datalayer-decks-default-theme';

function applyDefaultTheme() {
  if (window.localStorage.getItem(DEFAULT_THEME_APPLIED) === 'metal-dark') {
    return;
  }
  const store = useThemeStore.getState();
  store.setTheme('metal', false);
  store.setColorMode('dark');
  window.localStorage.setItem(DEFAULT_THEME_APPLIED, 'metal-dark');
}

async function main() {
  applyDefaultTheme();
  // This is the standalone Decks product, whose plugins are bundled above.
  // Generic extension discovery belongs to a generic Reactor host; doing it
  // here started every unrelated extension installed in the Python environment.
  // What the server *names* among the bundled optional plugins is activated.
  // The two editor examples, each a page of its own: `?example=editor` (no
  // backend, the deck kept in this browser) and `?example=datalayer`
  // (Datalayer as the backend, through @datalayer/core).
  const example = new URLSearchParams(window.location.search).get('example');
  if (example === 'editor' || example === 'datalayer') {
    createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <ThemedProvider useStore={useThemeStore}>
          <Box p={3}>{example === 'editor' ? <LocalDeckEditorExample /> : <DatalayerDeckEditorExample />}</Box>
        </ThemedProvider>
      </React.StrictMode>,
    );
    return;
  }
  const config = await hostConfig();
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ThemedProvider useStore={useThemeStore}>
        <App config={config} />
      </ThemedProvider>
    </React.StrictMode>,
  );
}

void main();
