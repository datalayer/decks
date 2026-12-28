/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The chat, with the deck agent in it: agent-runtimes' page agent, on this
 * plugin's own spec or on one of the catalogue. Loaded lazily by the plugin
 * entry, since the catalogue, the chat and the harness come with it.
 *
 * @module DecksAgent
 */

import type { JSX } from 'react';
import { Flash } from '@primer/react';
import { PageAgent } from '@datalayer/agent-runtimes/lib/agents/plugins/page-agent/PageAgent.js';
import { getAgentspecs } from '@datalayer/agent-runtimes/lib/specs/agents/index.js';
import type { DecksAiAgentsPluginConfig } from './index';

export type DecksAgentProps = Pick<
  DecksAiAgentsPluginConfig,
  'agent' | 'agentId' | 'visitors' | 'instructions' | 'sandbox' | 'mcpServer'
>;

export function DecksAgent({
  agent,
  agentId,
  visitors,
  instructions,
  sandbox,
  mcpServer,
}: DecksAgentProps): JSX.Element {
  const spec = agentId ? getAgentspecs(agentId) : agent;
  if (!spec) {
    return (
      <Flash variant="danger" sx={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1001 }}>
        The agentspec “{agentId}” is not in this build of agent-runtimes.
      </Flash>
    );
  }
  return (
    <PageAgent
      agent={spec}
      visitors={visitors}
      instructions={instructions}
      sandbox={sandbox}
      mcpServer={mcpServer}
    />
  );
}

export default DecksAgent;
