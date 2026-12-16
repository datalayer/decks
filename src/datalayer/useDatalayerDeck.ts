/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * One deck of a Datalayer space, through `@datalayer/core`: read with its
 * specification, saved whole, renamed. Nothing here knows a host name: the
 * addresses are core's configuration, the token core's session.
 *
 * @module datalayer/useDatalayerDeck
 */

import { useCallback, useEffect, useState } from 'react';
import { useCache } from '@datalayer/core/lib/hooks';
import type { DeckSpec } from '../types';

/** A deck as Datalayer holds it: the artifact of a space, and its specification when it is one. */
export type DatalayerDeckArtifact = {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  public?: boolean;
  spec?: unknown;
  space?: { handle?: string };
};

export type DatalayerDeck = {
  /** The artifact, once read. */
  deck?: DatalayerDeckArtifact;
  /** Its specification, when it is something the engine can draw. */
  spec?: DeckSpec;
  /** The specification may still arrive: show a spinner, not "cannot be drawn". */
  pending: boolean;
  /** The read failed: why. */
  error?: string;
  /** The read was refused: the reader may not open this deck. */
  accessDenied: boolean;
  /** Replace the deck's specification. Rejects when Datalayer refuses it. */
  save: (spec: DeckSpec) => Promise<void>;
  saving: boolean;
  /** Change the deck's name, keeping its description. */
  rename: (name: string) => Promise<void>;
  renaming: boolean;
};

/** Whether this is something the engine can draw at all. */
export const looksLikeADeck = (spec: unknown): spec is DeckSpec =>
  Boolean(spec) &&
  typeof spec === 'object' &&
  Boolean((spec as { deck?: unknown }).deck) &&
  Array.isArray((spec as { slides?: unknown }).slides);

/**
 * The deck `deckId`, read through core's cache.
 *
 * A deck answered without its specification is one that reached the cache
 * from a listing, where artifacts carry none. It is asked for again, once per
 * deck, so a record that genuinely has none says so instead of refetching
 * for ever.
 */
export const useDatalayerDeck = (deckId: string): DatalayerDeck => {
  const { useDeck, useUpdateDeck, useUpdateDeckModel } = useCache();
  const query = useDeck(deckId);
  const updateModel = useUpdateDeckModel();
  const update = useUpdateDeck();
  const deck = query.data as DatalayerDeckArtifact | undefined;

  const specMissing = Boolean(deck) && !looksLikeADeck(deck?.spec);
  // The deck asked for again, as state: having asked is what ends the wait.
  const [askedFor, setAskedFor] = useState<string | undefined>(undefined);
  const refetch = query.refetch;
  useEffect(() => {
    if (!deckId || !specMissing || query.isFetching || askedFor === deckId) {
      return;
    }
    setAskedFor(deckId);
    void refetch();
  }, [deckId, specMissing, query.isFetching, askedFor, refetch]);
  const pending = query.isLoading || query.isFetching || (specMissing && askedFor !== deckId);

  const message = query.isError ? String((query.error as Error | undefined)?.message || 'unknown error') : undefined;
  const saveModel = updateModel.mutateAsync;
  const save = useCallback(
    async (spec: DeckSpec) => {
      const answer = (await saveModel({ deckId, spec })) as { success?: boolean; message?: string } | undefined;
      if (answer && answer.success === false) {
        throw new Error(answer.message || 'Datalayer refused the deck.');
      }
    },
    [deckId, saveModel],
  );
  const renameDeck = update.mutateAsync;
  const description = deck?.description ?? '';
  const rename = useCallback(
    async (name: string) => {
      const answer = (await renameDeck({ id: deckId, name, description })) as { success?: boolean; message?: string } | undefined;
      if (answer && answer.success === false) {
        throw new Error(answer.message || 'Datalayer refused the name.');
      }
    },
    [deckId, description, renameDeck],
  );

  return {
    deck,
    spec: looksLikeADeck(deck?.spec) ? deck.spec : undefined,
    pending,
    error: message,
    accessDenied: /forbidden|not authorized|access denied/i.test(message ?? ''),
    save,
    saving: updateModel.isPending,
    rename,
    renaming: update.isPending,
  };
};
