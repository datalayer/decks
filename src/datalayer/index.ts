/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks/datalayer`: the deck editor with Datalayer as its backend,
 * on `@datalayer/core` (an optional peer: the engine and `DeckEditor` do not
 * need it). The session (`DatalayerSession`) and the list of a space's
 * artifacts (`SpaceArtifacts`) are core's own, under
 * `@datalayer/core/lib/components/session`.
 *
 * @module datalayer
 */

export * from './useDatalayerDeck';
export * from './DatalayerDeckEditor';
export * from './DatalayerDecks';
