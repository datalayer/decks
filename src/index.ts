/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks` — presentations described as data.
 *
 * The engine: types, validation, the slide library, the templates, the
 * renderer, the reading and print views, and the catalog and component
 * registries a host fills. The Reactor plugin that puts all of it in a shell
 * is `@datalayer/decks/plugin`.
 *
 * @module index
 */

export * from './types';
export * from './validation';
export * from './slides';
export * from './templates';
export * from './runtime/DeckRenderer';
export * from './runtime/SlideRenderer';
export * from './deckControls';
export * from './DeckView';
export * from './toolbar';
export * from './showOn';
export * from './DeckPanels';
export * from './DeckDrawing';
export * from './drawing';
export * from './appearance';
export * from './slideLayouts';
export * from './slideOps';
export * from './textEdit';
export * from './EditableText';
export * from './editor';
export * from './DeckSaveFailure';
export * from './printStash';
export * from './DeckPlayback';
export * from './narration';
export * from './video';
export * from './DeckPrintView';
export * from './DeckSpecToDraw';
export * from './DeckAccess';
export * from './DeckIcon';
export * from './deckThemeOverride';
export * from './host';
export * from './registry/catalog';
export * from './registry/components';
export * from './deckComponents';
export * from './specYaml';
export { decksCss } from './decksCss';
