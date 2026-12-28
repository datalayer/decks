/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What plugins contributed to the decks' points, read for the open deck:
 * the items of its toolbar, and the components its slides may name.
 *
 * The decks view calls both. A host that draws `DeckView` or `DeckEditor`
 * itself, inside a Reactor platform, calls them too: the toolbar's items go
 * to the view's `toolbar` prop, and the components are folded into the
 * engine's registry for as long as the component that asked is mounted.
 *
 * @module plugin/contributed
 */

import { useEffect, useRef } from 'react';
import type { Contribution } from '@datalayer/reactor';
import { useContributions, useReactorPlatform } from '@datalayer/reactor/react';
import {
  registerDeckComponentDefinitions,
  type DeckComponentDefinition,
} from '../registry/components';
import type { DeckToolbarItem } from '../toolbar/types';
import { DeckComponents, DeckToolbar } from './points';

/**
 * The same array for as long as the contributions are the same ones: the
 * platform hands a new array at each of its revisions, whatever changed.
 */
const useSameWhileUnchanged = <T,>(contributions: Contribution<T>[]): Contribution<T>[] => {
  const last = useRef(contributions);
  const before = last.current;
  if (
    before !== contributions &&
    (before.length !== contributions.length ||
      contributions.some((each, at) => each.value !== before[at].value || each.plugin !== before[at].plugin))
  ) {
    last.current = contributions;
  }
  return last.current;
};

/** The items contributed to the deck's toolbar, in contribution order, live as plugins come and go. */
export const useDeckToolbarItems = (): DeckToolbarItem[] => {
  const contributed = useSameWhileUnchanged(useContributions(DeckToolbar));
  const items = useRef<{ of: Contribution<DeckToolbarItem>[]; items: DeckToolbarItem[] }>(undefined);
  if (items.current?.of !== contributed) {
    items.current = { of: contributed, items: contributed.map(entry => entry.value) };
  }
  return items.current.items;
};

/**
 * The components plugins contributed, folded into the engine's registry
 * while they are: each under the display name of the plugin that
 * contributed it, unless its definition names a `provider`.
 */
export const useContributedDeckComponents = (): void => {
  const reactor = useReactorPlatform();
  const contributed = useSameWhileUnchanged(useContributions(DeckComponents));
  useEffect(() => {
    const definitions: DeckComponentDefinition[] = contributed.map(entry => ({
      ...entry.value,
      provider: entry.value.provider ?? reactor.getManifest(entry.plugin)?.displayName ?? entry.plugin,
    }));
    return registerDeckComponentDefinitions(definitions);
  }, [contributed, reactor]);
};
