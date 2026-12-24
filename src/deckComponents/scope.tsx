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

export type DeckComponentsScope = {
  /** The deck's own components. */
  components: DeckComponentSpec[];
  /** The deck's theme as CSS variables (`--dla-deck-*`), for a component's frame. */
  variables: Record<string, string>;
  /** Every frame is made at once, shown or not: a deck being printed. */
  eager: boolean;
};

const NONE: DeckComponentsScope = { components: [], variables: {}, eager: false };

const DeckComponentsContext = createContext<DeckComponentsScope>(NONE);

export const DeckComponentsProvider = ({
  components,
  variables,
  eager = false,
  children,
}: {
  components: DeckComponentSpec[] | undefined;
  /** The deck's theme as CSS variables, numbers written as text. */
  variables: Record<string, string | number>;
  eager?: boolean;
  children: ReactNode;
}): JSX.Element => {
  const key = JSON.stringify(variables);
  const value = useMemo<DeckComponentsScope>(
    () => ({
      components: Array.isArray(components) ? components : [],
      variables: Object.fromEntries(Object.entries(variables).map(([name, each]) => [name, String(each)])),
      eager,
    }),
    // The variables by what they say: a theme object is rebuilt on every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [components, key, eager],
  );
  return <DeckComponentsContext.Provider value={value}>{children}</DeckComponentsContext.Provider>;
};

export const useDeckComponentsScope = (): DeckComponentsScope => useContext(DeckComponentsContext);
