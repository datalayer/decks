/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The components a deck carries as code (`DeckSpec.components`): the deck
 * with one added, changed, renamed or removed; what a component may import;
 * the compile step; the sandboxed frame it is drawn in and what the page
 * and the frame say to each other.
 *
 * @module deckComponents
 */

export * from './spec';
export * from './surface';
export * from './compile';
export * from './protocol';
export * from './frameDocument';
export * from './frameTheme';
export * from './scope';
export * from './DeckComponentsContext';
export * from './DeckComponentFrame';
