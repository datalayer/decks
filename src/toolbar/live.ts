/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The toolbar of the deck on screen, for what drives it without a click: a
 * command of the palette, a keystroke, an agent.
 *
 * A `DeckView` says it is on screen while it is mounted, and hands the way
 * to read its toolbar as it is now. The last deck mounted is the one
 * answered: a page shows one deck at a time, and where it shows two (a slide
 * picked over an editor) the one opened last is the one being worked on.
 *
 * @module toolbar/live
 */

import type { DeckToolbarContext } from './types';

const onScreen: Array<() => DeckToolbarContext> = [];

/** A deck is on screen: `read` answers its toolbar as it is now. Returns what takes it off. */
export const publishDeckToolbar = (read: () => DeckToolbarContext): (() => void) => {
  onScreen.push(read);
  return () => {
    const at = onScreen.indexOf(read);
    if (at >= 0) {
      onScreen.splice(at, 1);
    }
  };
};

/** The toolbar of the deck on screen, as it is now; nothing when no deck is. */
export const deckToolbarOnScreen = (): DeckToolbarContext | undefined => onScreen.at(-1)?.();
