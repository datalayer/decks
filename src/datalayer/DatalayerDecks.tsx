/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The decks of a Datalayer account, in any page: sign in with a token, pick
 * a space, open one of its decks in the editor or start a new one. The
 * sign-in, the spaces and the list are core's (`SpaceArtifacts`); what is
 * said here is what a deck is: how the decks of a space are listed, how one
 * is created, and the editor that opens one.
 *
 * @module datalayer/DatalayerDecks
 */

import type { JSX } from 'react';
import { useCallback } from 'react';
import { useCache } from '@datalayer/core/lib/hooks';
import { SpaceArtifacts } from '@datalayer/core/lib/components/session';
import type { DeckEditorProps } from '../editor/DeckEditor';
import { DatalayerDeckEditor } from './DatalayerDeckEditor';

const DECKS = { singular: 'deck', plural: 'decks' };

export type DatalayerDecksProps = {
  /** The space to show first, by id; the reader's first space when absent. */
  spaceId?: string;
  /** The deck to open at once, by id. */
  deckId?: string;
  /** A deck was opened or closed: for a host that keeps it in its address. */
  onOpen?: (deckId: string | undefined) => void;
  /** Passed to the editor of the open deck: its format, its code editor, its controls. */
  editor?: Omit<DeckEditorProps, 'value' | 'defaultValue' | 'store' | 'onSave' | 'savedValue'>;
};

/**
 * The reader's decks in Datalayer: the sign-in when nobody is signed in, the
 * spaces and their decks, and the editor of the one opened. Mount it under a
 * `DatalayerSession` (core's), or the application's own session.
 */
export const DatalayerDecks = ({ spaceId, deckId, onOpen, editor }: DatalayerDecksProps): JSX.Element => {
  const { useDecksBySpace, useCreateDeck } = useCache();
  const create = useCreateDeck().mutateAsync;
  // A deck created from the starter specification, named as asked.
  const onCreate = useCallback(
    async (space: string, name: string) => {
      const answer = (await create({ spaceId: space, name })) as {
        success?: boolean;
        message?: string;
        deck?: { uid?: string };
      };
      if (!answer?.success || !answer.deck?.uid) {
        throw new Error(answer?.message || 'Datalayer did not create the deck.');
      }
      return answer.deck.uid;
    },
    [create],
  );
  return (
    <SpaceArtifacts
      kind={DECKS}
      useArtifacts={useDecksBySpace}
      onCreate={onCreate}
      spaceId={spaceId}
      artifactId={deckId}
      onOpen={onOpen}
    >
      {open => <DatalayerDeckEditor deckId={open} {...editor} />}
    </SpaceArtifacts>
  );
};

export default DatalayerDecks;
