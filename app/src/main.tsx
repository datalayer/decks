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
import { readPageAgentMcpServer, readPageAgentSandbox } from '@datalayer/decks-plugin-ai-agents';
import App, { type DecksHostConfig } from './App';
import { readDecksCollaboration } from './collaboration';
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
 * What the host was started with: where the inference service is. Asked of
 * the server before the first render, because the reactor is built once, its
 * plugins' configuration with it. A server that has no answer — an older one, or none at all in
 * a static preview — means the defaults, not a broken page.
 */
async function hostConfig(): Promise<DecksHostConfig> {
  let body: { ai_inference_url?: unknown; sandbox?: unknown; mcp_server?: unknown; collaboration?: unknown };
  try {
    const response = await fetch(`${BACKEND_URL}/config`, {
      headers: { Accept: 'application/json' },
      // The page waits for this answer: not for one that never comes.
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      return {};
    }
    body = (await response.json()) as typeof body;
  } catch {
    return {};
  }
  return {
    aiInferenceUrl: typeof body.ai_inference_url === 'string' ? body.ai_inference_url : undefined,
    // The agent's code sandbox: a host that describes one it cannot be read
    // from fails here, said, rather than leaving the agent without it.
    sandbox: readPageAgentSandbox(body.sandbox),
    // The agent's MCP server, which `decks server` serves at /mcp: the file
    // tools of its folder. A description this page cannot read fails here.
    mcpServer: readPageAgentMcpServer(body.mcp_server),
    // The rooms `decks server` keeps for its decks, and who the person is in
    // them. A description this page cannot read fails here.
    collaboration: readDecksCollaboration(body.collaboration),
  };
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
