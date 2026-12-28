/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks-plugin-ai-agents` — an AI agent beside the decks.
 *
 * A frontend plugin for a Reactor host that already mounts
 * `@datalayer/decks/plugin`: agent-runtimes' page agent (`PageAgentPlugin`)
 * with the **Decks agent** in it ({@link DECKS_AGENT}), a spec this package
 * holds in memory. A host may put another in its place: its own spec
 * (`agent`), or one of the catalogue by id (`agentId`), as the landing's deck
 * editor does with `pitcher`.
 *
 * It declares no tools. The decks plugin contributes its commands to the
 * reactor's `AgentTools` point — list, read, create, replace, edit a slide,
 * open, move through, present, print — and the page agent hands the model
 * every one of them, run on this page through the reactor's command registry.
 * Switch the decks plugin off and the agent has no tools.
 *
 * The agent's loop runs in the page: no runtime is started. It reaches the
 * model at the Datalayer inference service as the person signed in, and its
 * window holds the sign-in form until somebody is (`visitors: 'sign-in'`).
 *
 * @module
 */

import type { JSX } from 'react';
import { lazy, Suspense } from 'react';
import { definePlugin } from '@datalayer/reactor';
import type { ReactorReactOutput } from '@datalayer/reactor/react';
import { coreStore } from '@datalayer/agent-runtimes/lib/state/index.js';
import type {
  PageAgentMcpServer,
  PageAgentSandbox,
  PageAgentSpec,
  PageAgentVisitors,
} from '@datalayer/agent-runtimes/lib/agents/plugins/page-agent/index.js';
import { DECKS_AGENT } from './agent';

// The chat and the harness are the heavy half of the page; they arrive when
// the plugin is on, not with the host's first bytes.
const DecksAgent = lazy(() => import('./DecksAgent'));

export const DECKS_AI_AGENTS_PLUGIN_NAME = '@datalayer/decks-plugin-ai-agents';

export type DecksAiAgentsPluginConfig = {
  /** Where the chat renders; a slot the host renders once, at the root. */
  slot: string;
  /** The agent: the Decks agent unless the host brings its own. */
  agent: PageAgentSpec;
  /** An agent of the catalogue, by id, in place of `agent`. */
  agentId?: string;
  /** What somebody who is not signed in gets; the sign-in form by default. */
  visitors: PageAgentVisitors;
  /** The inference service; core's own address for it when unsaid. */
  inferenceUrl?: string;
  /**
   * What the host adds to the agent's prompt: the page it is on, and what is
   * different there — one deck already open, a save that is explicit. The
   * spec says what the agent is; this says where it is.
   */
  instructions?: string;
  /**
   * The code sandbox the host serves, for an agent whose spec computes in one
   * (`sandboxVariant`): `decks server` runs a Jupyter kernel in the folder it
   * was started in, and the agent's `execute_code` runs there.
   */
  sandbox?: PageAgentSandbox;
  /**
   * The MCP server the host serves (its `/config`): `decks server` serves one
   * at `/mcp` with the file tools of its folder. The agent calls its tools.
   */
  mcpServer?: PageAgentMcpServer;
};

export const DecksAiAgentsPlugin = definePlugin<
  DecksAiAgentsPluginConfig,
  unknown,
  ReactorReactOutput
>({
  name: DECKS_AI_AGENTS_PLUGIN_NAME,
  version: '1.0.0',
  displayName: 'AI Agent',
  description:
    'An agent beside the decks: it writes, changes and presents them, once you sign in to Datalayer.',
  octicon: 'agent',
  emoji: '\u{1F916}',
  config: {
    slot: 'root',
    agent: DECKS_AGENT,
    agentId: undefined,
    visitors: 'sign-in',
    inferenceUrl: undefined,
    instructions: undefined,
    sandbox: undefined,
    mcpServer: undefined,
  },
  build: ({ config }) => {
    const { agent, agentId, visitors, instructions, inferenceUrl, sandbox, mcpServer } = config;
    if (inferenceUrl) {
      // Before the first render: the harness reads the store as the chat mounts.
      coreStore.getState().setConfiguration({ aiInferenceUrl: inferenceUrl });
    }
    const Agent = (): JSX.Element => (
      <Suspense fallback={null}>
        <DecksAgent
          agent={agent}
          agentId={agentId}
          visitors={visitors}
          instructions={instructions}
          sandbox={sandbox}
          mcpServer={mcpServer}
        />
      </Suspense>
    );
    return {
      components: [{ slot: config.slot, id: 'decks-ai-agent', Component: Agent }],
    };
  },
});

export { DECKS_AGENT, LOCAL_DECKS_AGENT } from './agent';
// How a host reads the sandbox its server describes in `/config`.
export {
  readPageAgentMcpServer,
  readPageAgentSandbox,
} from '@datalayer/agent-runtimes/lib/agents/plugins/page-agent/index.js';
export type {
  PageAgentMcpServer,
  PageAgentSandbox,
} from '@datalayer/agent-runtimes/lib/agents/plugins/page-agent/index.js';

export default DecksAiAgentsPlugin;
