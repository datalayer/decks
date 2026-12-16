/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `DeckEditor` with Datalayer as the backend: the deck of a space, read and
 * saved through `@datalayer/core`. Mount it under core's session (its
 * `DatalayerSession`, or the application's own query client and sign-in).
 *
 * @module datalayer/DatalayerDeckEditor
 */

import type { JSX } from 'react';
import { forwardRef } from 'react';
import { Flash, Spinner, Text } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import { DeckEditor, type DeckEditorHandle, type DeckEditorProps } from '../editor/DeckEditor';
import { useDatalayerDeck } from './useDatalayerDeck';

export type DatalayerDeckEditorProps = Omit<DeckEditorProps, 'value' | 'defaultValue' | 'store' | 'onSave' | 'savedValue'> & {
  /** The deck's id in Datalayer. */
  deckId: string;
};

/**
 * What stands in for the deck while it cannot be drawn: loading, refused,
 * failed, or a record with no specification. Nothing once there is a deck.
 */
export const DatalayerDeckStatus = ({
  deck,
}: {
  deck: Pick<ReturnType<typeof useDatalayerDeck>, 'spec' | 'pending' | 'error' | 'accessDenied'>;
}): JSX.Element | null => {
  if (deck.accessDenied) {
    return <Flash variant="danger">You are not allowed to edit this deck.</Flash>;
  }
  if (deck.error) {
    return <Flash variant="danger">Unable to load the deck: {deck.error}</Flash>;
  }
  if (deck.spec) {
    return null;
  }
  if (deck.pending) {
    return (
      <Box display="flex" justifyContent="center" py={6} aria-busy="true">
        <Spinner srText="Loading the deck" />
      </Box>
    );
  }
  return <Text sx={{ color: 'fg.muted' }}>The specification of this deck cannot be drawn.</Text>;
};

/** The editor of the deck `deckId`, saved to Datalayer by Save and Ctrl+S. */
export const DatalayerDeckEditor = forwardRef<DeckEditorHandle, DatalayerDeckEditorProps>(
  ({ deckId, ...props }, handle): JSX.Element => {
    const deck = useDatalayerDeck(deckId);
    if (!deck.spec) {
      return <DatalayerDeckStatus deck={deck} />;
    }
    return (
      // One editor per deck: its undo, its text and its tab are that deck's.
      <DeckEditor key={deckId} ref={handle} deckKey={deckId} {...props} defaultValue={deck.spec} onSave={deck.save} />
    );
  },
);
DatalayerDeckEditor.displayName = 'DatalayerDeckEditor';

export default DatalayerDeckEditor;
