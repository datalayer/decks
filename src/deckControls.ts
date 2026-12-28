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
  | 'play'
  | 'video'
  | 'present'
  | 'draw'
  | 'appearance'
  | 'deck'
  | 'template'
  | 'layout'
  | 'edit'
  | 'slides'
  | 'export'
  | 'import';

/** Every control, in the toolbar's order: what a deck shows when it is not told otherwise. */
export const DECK_CONTROLS: readonly DeckControl[] = [
  'thumbnails',
  'notes',
  'export',
  'import',
  'play',
  'video',
  'present',
  'draw',
  'appearance',
  'deck',
  'template',
  'slides',
  'layout',
  'edit',
];

/**
 * The controls that change the deck: its owner's alone (`DeckView`'s
 * `onSpecChange`). `deck` edits the deck's own fields — name, subtitle,
 * description, emoji, footer — or its `deck:` YAML. `slides` is the pair that adds a slide after the current
 * one (in its layout, or one chosen) and removes the current one. `import`
 * loads a deck or slide file (or a PowerPoint) into the deck; `export` (the
 * deck or the slide as YAML, JSON, PDF, PowerPoint or PNG) is everybody's.
 */
export const OWNER_DECK_CONTROLS: readonly DeckControl[] = ['deck', 'template', 'layout', 'edit', 'slides', 'import'];

/**
 * What a reader is offered: everything but the ones that change the deck
 * (Deck, Template, Layout, Edit slide, adding or removing a slide, and Import). The visitors' pages show these — Thumbnails and Draw
 * among them: a drawing is the reader's while the deck is open, never saved.
 */
export const READER_DECK_CONTROLS: readonly DeckControl[] = DECK_CONTROLS.filter(
  control => !OWNER_DECK_CONTROLS.includes(control),
);

/**
 * The controls a comma-separated list names (`"thumbnails,notes,export,present"`), in the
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
