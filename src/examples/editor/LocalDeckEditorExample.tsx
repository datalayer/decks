/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `DeckEditor` with no backend: a deck kept in this browser.
 *
 * The store loads the deck from local storage (the bundled quarterly review
 * until one was saved) and Save writes it back; reload the page and the deck
 * is as it was saved. Replace the store by `value` and `onChange` to hold the
 * deck yourself, or by `defaultValue` to let the editor hold it and listen
 * with `onChange`.
 *
 * In the example app: `?example=editor`.
 *
 * @module examples/editor/LocalDeckEditorExample
 */

import type { JSX } from 'react';
import { useMemo } from 'react';
import { DeckEditor } from '../../editor/DeckEditor';
import { localStorageDeckStore } from '../../editor/stores';
import { quarterlyReview } from '../quarterlyReview';

/** Under which key this example keeps its deck. */
export const LOCAL_EXAMPLE_KEY = 'datalayer-decks-editor-example';

export const LocalDeckEditorExample = (): JSX.Element => {
  // One store for the page's life: a new one would load the deck again.
  const store = useMemo(() => localStorageDeckStore(LOCAL_EXAMPLE_KEY, quarterlyReview), []);
  return <DeckEditor store={store} deckKey={LOCAL_EXAMPLE_KEY} />;
};

export default LocalDeckEditorExample;
