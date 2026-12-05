/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck handed to the print tab.
 *
 * *Download PDF* opens the print view in a tab of its own, which starts the
 * application afresh: a deck that exists only in the page that opened it — a
 * deck from a space, registered for the editor, or one with unsaved edits —
 * is not in the new tab's catalog, and its print address answered "There is
 * no deck at this address". So the deck as it is on screen is left in this
 * browser's local storage under its print address just before the tab
 * opens, and the print page takes it from there when the catalog has no deck
 * at that address. The catalog's own deck wins when there is one.
 *
 * @module printStash
 */

import { deckAt, type DeckEntry } from './registry/catalog';
import type { DeckSpec } from './types';

const PREFIX = 'dla-deck-print:';

/** The address without its query: the theme on it does not change which deck. */
const keyOf = (printPath: string): string => `${PREFIX}${printPath.split('?')[0]}`;

/** Leave the deck on screen for the print tab about to open at `printPath`. */
export const stashDeckForPrint = (printPath: string, spec: DeckSpec): void => {
  try {
    window.localStorage.setItem(keyOf(printPath), JSON.stringify(spec));
  } catch {
    // Storage refused: the print tab finds the catalog's deck, or says there is none.
  }
};

/** The deck left for the print view at this address (with or without its query), if one was. */
export const stashedDeckForPrint = (printPath: string): DeckSpec | undefined => {
  try {
    const text = window.localStorage.getItem(keyOf(printPath));
    if (!text) {
      return undefined;
    }
    const spec = JSON.parse(text) as DeckSpec;
    return spec?.deck && Array.isArray(spec.slides) ? spec : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The deck a print address asks for: the catalog's deck at exactly
 * `first[/second]` (a print address names a whole deck, never a slide, so
 * `spacer/x` is not the standalone deck `spacer` at slide `x`),
 * or else the one left for this print address (`stashDeckForPrint`), as a
 * session deck at the same address. The print view gates either with the
 * deck's own access (`DeckPrintView`): a stashed deck keeps its password.
 */
export const resolvePrintEntry = (
  first: string | undefined,
  second: string | undefined,
  printPath: string,
): DeckEntry | undefined => {
  if (!first) {
    return undefined;
  }
  const entry = second ? deckAt(first, second) : deckAt(undefined, first);
  if (entry) {
    return entry;
  }
  const stashed = stashedDeckForPrint(printPath);
  return stashed
    ? { collection: second ? first : undefined, slug: second ?? first, spec: stashed, source: 'session' }
    : undefined;
};
