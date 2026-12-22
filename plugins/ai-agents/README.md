An AI agent beside the decks: a frontend plugin for a Reactor host that
already mounts `@datalayer/decks/plugin`. It puts a floating chat in the
host's root slot with the **Decks agent** in it, once you sign in to
Datalayer. `datalayer decks server` has it.

- **Agent**: `DECKS_AGENT` (`src/agent.ts`), an agentspec this package holds in
  memory. Put yours in its place with `agent`, or one of the
  [agentspecs](https://github.com/datalayer/agentspecs) by id with `agentId`.
- **Tools**: none declared here. The decks plugin contributes its commands to
  the reactor's `AgentTools` point, and the agent gets every one of them, run
  on the page. Switch the decks plugin off and the agent has no tools.
- **Harness**: agent-runtimes' page agent: the loop runs in the page, no
  runtime is started.
- **Model**: Datalayer AI inference, as the person signed in, on their
  account's credits. Signed out, the chat holds the sign-in form
  (`visitors: 'sign-in'`); `visitors: 'trial'` gives a visitor the temporary
  key the service grants instead. `DATALAYER_AI_INFERENCE_URL` on the server
  names another service.

```ts
import { configurePlugin } from '@datalayer/reactor';
import { DecksAiAgentsPlugin } from '@datalayer/decks-plugin-ai-agents';

configurePlugin(DecksAiAgentsPlugin, { visitors: 'sign-in' });
```
