/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck being drawn, for whatever draws one of its components: its own
 * components (`DeckSpec.components`), its theme as CSS variables, and
 * whether every frame is made at once.
 *
 * @module deckComponents/scope
 */

import type { JSX, ReactNode } from 'react';
import { createContext, useContext, useMemo } from 'react';
import type { DeckComponentSpec } from '../types';

/**
 * Whose component draws a name a slide gives, when both the deck and the host have it.
 *
 * - `deck-first` (the default): the deck's own code, in its frame. The order
 *   for any deck the host did not write: one opened from a file, a store, a
 *   space, a link.
 * - `host-first`: the host's registered component, in the page; the deck's
 *   copy only for a name the host has not. For the decks a host ships itself,
 *   whose carried code is a copy of the host's own components: at home they
 *   are drawn as they always were, and the copy is what travels. Never for a
 *   deck the host did not author: it would let that deck choose which of the
 *   host's in-page components run, with the props it gives.
 */
export type DeckComponentOrder = 'deck-first' | 'host-first';

export type DeckComponentsScope = {
  /** The deck's own components. */
  components: DeckComponentSpec[];
  /** Whose component draws a name both have. */
  order: DeckComponentOrder;
  /** The deck's theme as CSS variables (`--dla-deck-*`), for a component's frame. */
  variables: Record<string, string>;
  /** Every frame is made at once, shown or not: a deck being printed. */
  eager: boolean;
};

const NONE: DeckComponentsScope = { components: [], order: 'deck-first', variables: {}, eager: false };

const DeckComponentsContext = createContext<DeckComponentsScope>(NONE);

export const DeckComponentsProvider = ({
  components,
  order = 'deck-first',
  variables,
  eager = false,
  children,
}: {
  components: DeckComponentSpec[] | undefined;
  /** Whose component draws a name both have: the deck's, unless the host wrote the deck and says `host-first`. */
  order?: DeckComponentOrder;
  /** The deck's theme as CSS variables, numbers written as text. */
  variables: Record<string, string | number>;
  eager?: boolean;
  children: ReactNode;
}): JSX.Element => {
  const key = JSON.stringify(variables);
  const value = useMemo<DeckComponentsScope>(
    () => ({
      components: Array.isArray(components) ? components : [],
      // Anything but the exact word is the default: the deck's code stays in its frame.
      order: order === 'host-first' ? 'host-first' : 'deck-first',
      variables: Object.fromEntries(Object.entries(variables).map(([name, each]) => [name, String(each)])),
      eager,
    }),
    // The variables by what they say: a theme object is rebuilt on every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [components, order, key, eager],
  );
  return <DeckComponentsContext.Provider value={value}>{children}</DeckComponentsContext.Provider>;
};

export const useDeckComponentsScope = (): DeckComponentsScope => useContext(DeckComponentsContext);
