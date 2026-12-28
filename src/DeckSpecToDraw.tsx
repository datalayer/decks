/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck of a catalog entry, as it has to be to draw it.
 *
 * An entry may keep its components out of `spec` until they are needed
 * (`DeckEntry.loadComponents`). Drawn from the deck's own code, every frame
 * needs that code: the components are loaded first, and the deck is drawn
 * whole. Drawn host first, the host's registered components draw and nothing
 * is loaded, unless a slide names a component the host has not registered:
 * the deck's copy is then the only one, and it is loaded too.
 *
 * @module DeckSpecToDraw
 */

import type { JSX } from 'react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Button, Spinner, Text } from '@primer/react';
import { Box, Notice } from '@datalayer/primer-addons';
import type { DeckComponentOrder } from './deckComponents/scope';
import { componentUses } from './deckComponents/spec';
import { deckComponentsPending, wholeDeckSpec, type DeckEntry } from './registry/catalog';
import { hasDeckComponent, subscribeDeckComponents } from './registry/components';
import type { DeckSpec } from './types';

/**
 * Whether an entry's components must be loaded before it is drawn in this
 * order: always from the deck's own code, and host first only for a name of
 * its slides the host has not registered.
 */
export const deckNeedsComponentsToDraw = (
  entry: Pick<DeckEntry, 'spec' | 'loadComponents'>,
  componentOrder?: DeckComponentOrder,
): boolean => {
  if (!deckComponentsPending(entry)) {
    return false;
  }
  if (componentOrder !== 'host-first') {
    return true;
  }
  return componentUses(entry.spec).some(use => !hasDeckComponent(use.name));
};

export type DeckSpecToDraw = {
  /** The deck to draw; absent while its components load, and when they could not be. */
  spec?: DeckSpec;
  /** Why the components could not be loaded. */
  problem?: string;
  /** Load them again, after a problem. */
  retry: () => void;
};

type Loaded = { entry: DeckEntry; spec?: DeckSpec; problem?: string };

/** The deck of `entry` to draw in `componentOrder`: `spec` as it is, or whole once its components are loaded. */
export const useDeckSpecToDraw = (
  entry: DeckEntry | undefined,
  componentOrder?: DeckComponentOrder,
): DeckSpecToDraw => {
  const needed = useSyncExternalStore(
    subscribeDeckComponents,
    () => Boolean(entry) && deckNeedsComponentsToDraw(entry!, componentOrder),
    () => Boolean(entry) && deckNeedsComponentsToDraw(entry!, componentOrder),
  );
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setLoaded(undefined);
    setAttempt(count => count + 1);
  }, []);
  useEffect(() => {
    if (!entry || !needed) {
      return undefined;
    }
    let current = true;
    wholeDeckSpec(entry).then(
      spec => current && setLoaded({ entry, spec }),
      (error: Error) => current && setLoaded({ entry, problem: error.message }),
    );
    return () => {
      current = false;
    };
  }, [entry, needed, attempt]);
  if (!entry) {
    return { retry };
  }
  if (!needed) {
    return { spec: entry.spec, retry };
  }
  return loaded?.entry === entry ? { spec: loaded.spec, problem: loaded.problem, retry } : { retry };
};

/** In the deck's place while its components load, or saying why they could not be, with a way to try again. */
export const DeckComponentsLoading = ({ problem, retry }: Pick<DeckSpecToDraw, 'problem' | 'retry'>): JSX.Element =>
  problem ? (
    <Notice tone="danger" role="alert" data-deck-components-problem="">
      <Box display="flex" alignItems="center" sx={{ gap: 3 }}>
        <Text sx={{ flex: 1 }}>{problem}</Text>
        <Button size="small" onClick={retry}>
          Try again
        </Button>
      </Box>
    </Notice>
  ) : (
    <Box display="flex" justifyContent="center" py={6} aria-busy="true" data-deck-components-loading="">
      <Spinner srText="Loading the deck’s components" />
    </Box>
  );
