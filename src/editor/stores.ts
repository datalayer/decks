/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Where a deck is kept, as `DeckEditor` sees it: something that loads the
 * deck and saves it. Two that need nothing but the page are here; a host
 * writes its own over whatever it stores decks in (a file, an API).
 *
 * @module editor/stores
 */

import { validateDeckSpec } from '../validation';
import type { DeckSpec } from '../types';

/** Where one deck is loaded from and saved to. */
export type DeckStore = {
  /** The deck. Rejects with an `Error` whose message is shown as it is. */
  load: () => Promise<DeckSpec> | DeckSpec;
  /** Keep the deck. Rejects with an `Error` whose message is shown as it is. */
  save: (spec: DeckSpec) => Promise<void> | void;
};

/** A deck kept for the page's life: what a demo or a test edits. */
export const memoryDeckStore = (initial: DeckSpec): DeckStore & { current: () => DeckSpec } => {
  let held = initial;
  return {
    load: () => held,
    save: spec => {
      held = spec;
    },
    current: () => held,
  };
};

/**
 * A deck kept in this browser, under `key`: `initial` until one was saved.
 * What was stored is checked on the way out: text that is no longer a deck
 * is refused by name instead of being drawn.
 */
export const localStorageDeckStore = (key: string, initial: DeckSpec): DeckStore => ({
  load: () => {
    const text = window.localStorage.getItem(key);
    if (text === null) {
      return initial;
    }
    const read = validateDeckSpec(text);
    if (!read.spec) {
      throw new Error(`What this browser holds under ${key} is not a deck: ${read.issues[0]?.message ?? 'unreadable'}`);
    }
    return read.spec;
  },
  save: spec => {
    window.localStorage.setItem(key, JSON.stringify(spec));
  },
});
