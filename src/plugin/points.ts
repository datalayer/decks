/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The contribution points the decks plugin opens — the catalog, the
 * toolbar of the open deck, the components a slide may name — and the one
 * it joins.
 *
 * @module plugin/points
 */

import { defineContributionPoint } from '@datalayer/reactor';
import type { DeckEntry } from '../registry/catalog';
import type { DeckComponentDefinition } from '../registry/components';
import type { DeckToolbarItem } from '../toolbar/types';

/**
 * Where other plugins hand in decks.
 *
 * A plugin that ships a deck contributes an entry here; the view folds it into
 * the catalog while the contribution stands, so switching that plugin off
 * takes its decks off the list. A host can also call `registerDecks` directly.
 */
export const DeckCatalog = defineContributionPoint<DeckEntry>('datalayer.decks.catalog');

/**
 * The toolbar above the open deck: every button of it is a contribution.
 *
 * The decks view draws what is contributed here and nothing else, in
 * contribution order (`order`, lower first), each item where its `shown`
 * says so for the deck on screen. The toolbar plugin contributes the decks'
 * own buttons at orders 10, 20, 30… (`DECK_TOOLBAR_ORDER`), so another
 * plugin places a button of its own between two of them. Switching a plugin
 * off takes its buttons off the toolbar.
 */
export const DeckToolbar = defineContributionPoint<DeckToolbarItem>('datalayer.decks.toolbar');

/**
 * The components a slide may name, beside the ones its deck carries.
 *
 * A plugin contributes a definition — a name, the React component that draws
 * it, and what it says of itself: a description, example props, the code a
 * deck may carry. The decks view folds what is contributed into the engine's
 * registry (`registerDeckComponentDefinitions`) while the contribution
 * stands, under the contributing plugin's display name unless the
 * definition names its `provider`: the component then draws in slides, is
 * offered by the *Edit slide* panel's component dropdowns and listed on its
 * *Components* tab. Switching the plugin off takes its components away.
 */
export const DeckComponents = defineContributionPoint<DeckComponentDefinition>('datalayer.decks.components');

/**
 * The reactor shell's view point, by id.
 *
 * `@datalayer/reactor-shell` declares it as `reactor.shell.view`; points are
 * keyed by id, so this plugin can contribute a "Decks" view to whichever shell
 * is mounted without depending on the shell package. A host with no shell
 * simply has nobody reading the point.
 */
export const ShellView = defineContributionPoint<{
  id: string;
  title: string;
  order?: number;
}>('reactor.shell.view');
