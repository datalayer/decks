/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The chrome drawn over a presented deck — the presenting overlay, a side
 * panel, Primer's overlays opened while presenting — is marked, so the deck
 * leaves it alone: Reveal its keys (`DeckRenderer`'s `keyboardCondition`),
 * playing its space and Escape, the right-click its own menu.
 *
 * @module deckChrome
 */

/** What marks that chrome. */
export const DECK_CHROME_ATTRIBUTE = 'data-deck-chrome';

/** Whether an event's target sits in that chrome. */
export const inDeckChrome = (target: EventTarget | null): boolean =>
  typeof Element !== 'undefined' &&
  target instanceof Element &&
  Boolean(target.closest(`[${DECK_CHROME_ATTRIBUTE}]`));
