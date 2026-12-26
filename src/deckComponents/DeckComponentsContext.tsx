/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck being drawn, for the slides that name a component: its own
 * components (`DeckSpec.components`) and its theme as CSS variables.
 *
 * Given by whatever draws slides of a deck (`DeckRenderer`, the *Slides*
 * sidebar's vignettes), read by `NamedDeckComponent`. A slide drawn with
 * none around it resolves names against the host's registry alone, as
 * before.
 *
 * @module deckComponents/DeckComponentsContext
 */

import type { ComponentType, JSX, ReactNode } from 'react';
import { useMemo, useSyncExternalStore } from 'react';
import { deckComponent, subscribeDeckComponents } from '../registry/components';
import type { DeckComponentSpec } from '../types';
import { DeckComponentFrame } from './DeckComponentFrame';
import type { FrameFit } from './protocol';
import { useDeckComponentsScope, type DeckComponentOrder } from './scope';


/** What a name resolved to: code the deck carries, or a component the host registered. */
export type ResolvedDeckComponent =
  | { kind: 'deck'; component: DeckComponentSpec }
  | { kind: 'host'; Component: ComponentType<any> }
  | undefined;

/**
 * Whose a name is: the deck's own component first, then the host's
 * registry. A deck that carries a component is drawn the same wherever it
 * is opened, whatever the host there registered under that name.
 *
 * `host-first` turns the first two around, for a deck the host wrote itself
 * (`DeckComponentOrder`): the host's registered component, else the deck's
 * copy, else nobody's.
 */
export const resolveDeckComponent = (
  name: string | undefined,
  components: DeckComponentSpec[],
  order: DeckComponentOrder = 'deck-first',
): ResolvedDeckComponent => {
  if (!name) {
    return undefined;
  }
  const own = components.find(component => component?.name === name);
  // The host's own first only when it said so, for a deck it wrote (`DeckComponentOrder`).
  if (own && order !== 'host-first') {
    return { kind: 'deck', component: own };
  }
  const Component = deckComponent(name);
  if (Component) {
    return { kind: 'host', Component };
  }
  return own ? { kind: 'deck', component: own } : undefined;
};

/** A name, resolved in the deck being drawn; again when the host's registry changes. */
export const useResolvedDeckComponent = (name: string | undefined): ResolvedDeckComponent => {
  const { components, order } = useDeckComponentsScope();
  const registered = useSyncExternalStore(
    subscribeDeckComponents,
    () => (name ? deckComponent(name) : undefined),
    () => (name ? deckComponent(name) : undefined),
  );
  return useMemo(
    () => resolveDeckComponent(name, components, order),
    // `registered` is what the registry holds for the name: a change of it is a change of the answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, components, order, registered],
  );
};

export type NamedDeckComponentProps = {
  name: string | undefined;
  props?: Record<string, unknown>;
  /** How a component of the deck is fitted in its frame: `fill` for a backdrop. */
  fit?: FrameFit;
  /** What is drawn when nobody has the name. Nothing when absent. */
  unknown?: ReactNode;
};

/**
 * A component a slide names, drawn: the host's own in the page, as it
 * always was; the deck's own in its sandboxed frame.
 */
export const NamedDeckComponent = ({ name, props, fit, unknown = null }: NamedDeckComponentProps): JSX.Element | null => {
  const resolved = useResolvedDeckComponent(name);
  if (!resolved) {
    return <>{unknown}</>;
  }
  if (resolved.kind === 'host') {
    const { Component } = resolved;
    return <Component {...(props ?? {})} />;
  }
  return (
    <DeckComponentFrame
      name={resolved.component.name}
      code={resolved.component.code}
      props={props}
      fit={fit}
    />
  );
};
