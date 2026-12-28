/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The reactor's React hooks, for a test that mounts the decks view.
 *
 * Run from its source, `@datalayer/reactor/react` would bring a React of its
 * own; a test puts these in its place (`vi.mock`). They answer from a real
 * platform: the toolbar plugin alone unless the test builds another
 * (`useTestPlugins`), so the view draws the toolbar a host's plugins
 * contribute, as it does in a shell.
 *
 * ```ts
 * vi.mock('@datalayer/reactor/react', async () => (await import('./support/reactorReact')).reactorReact);
 * ```
 */

import { useMemo, useSyncExternalStore } from 'react';
import {
  buildReactorFromPlugins,
  type Contribution,
  type ContributionPoint,
  type ReactorPlatform,
} from '@datalayer/reactor';
import { DecksToolbarPlugin } from '../../plugin/toolbar';

type Plugins = Parameters<typeof buildReactorFromPlugins>[0];

const started = (plugins: Plugins): ReactorPlatform => {
  const built = buildReactorFromPlugins(plugins);
  built.start();
  return built;
};

let platform: ReactorPlatform = started([DecksToolbarPlugin]);

/** The platform the hooks answer from. */
export const testPlatform = (): ReactorPlatform => platform;

/** Build and start the platform the hooks answer from; before the view is mounted. */
export const useTestPlugins = (plugins: Plugins): ReactorPlatform => {
  platform = started(plugins);
  return platform;
};

/** Back to the toolbar plugin alone. */
export const resetTestPlugins = (): ReactorPlatform => useTestPlugins([DecksToolbarPlugin]);

export const reactorReact = {
  useReactorPlatform: (): ReactorPlatform => platform,
  useContributions: <T,>(point: ContributionPoint<T>): Contribution<T>[] => {
    const held = platform;
    const revision = useSyncExternalStore(held.subscribe, held.getRevision, held.getRevision);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => held.getContributions(point), [held, point, revision]);
  },
};
