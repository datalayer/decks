/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The buttons above a deck, and which of them a host shows.
 *
 * One list, `controls`, says it for every surface: `DeckView`'s prop, the
 * plugin's `configureDeckControls`, a docs page's `controls="…"` attribute
 * (through `parseDeckControls`). A control named still needs what it works
 * with — see `DeckView`.
 *
 * @module deckControls
 */

/** A button of the deck's toolbar. */
export type DeckControl =
  | 'thumbnails'
  | 'notes'
  | 'pdf'
  | 'play'
  | 'video'
  | 'present'
  | 'draw'
  | 'appearance'
  | 'template'
  | 'layout';

/** Every control, in the toolbar's order: what a deck shows when it is not told otherwise. */
export const DECK_CONTROLS: readonly DeckControl[] = [
  'thumbnails',
  'notes',
  'pdf',
  'play',
  'video',
  'present',
  'draw',
  'appearance',
  'template',
  'layout',
];

/**
 * What a reader is offered: everything but the two that change the deck
 * (Template and Layout). The visitors' pages show these — Thumbnails and Draw
 * among them: a drawing is the reader's while the deck is open, never saved.
 */
export const READER_DECK_CONTROLS: readonly DeckControl[] = DECK_CONTROLS.filter(
  control => control !== 'template' && control !== 'layout',
);

/**
 * The controls a comma-separated list names (`"thumbnails,notes,pdf,present"`), in the
 * toolbar's order; every one when the list is absent. An unknown name is
 * refused, so a typo cannot hide a control silently.
 */
export const parseDeckControls = (list?: string | readonly string[]): DeckControl[] => {
  if (list === undefined) {
    return [...DECK_CONTROLS];
  }
  const named = (typeof list === 'string' ? list.split(',') : [...list])
    .map(name => name.trim())
    .filter(Boolean);
  for (const name of named) {
    if (!(DECK_CONTROLS as readonly string[]).includes(name)) {
      throw new Error(`Unknown deck control: ${name} (one of ${DECK_CONTROLS.join(', ')}).`);
    }
  }
  return DECK_CONTROLS.filter(control => named.includes(control));
};
