/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import { useState } from 'react';
import { Button, Text } from '@primer/react';
import { Box, SlidingPanel } from '@datalayer/primer-addons';

export type DeckSaveFailureProps = {
  /** What went wrong, in words; nothing when the last save did not fail. */
  error?: string;
  /** Save again. */
  onRetry: () => void;
};

/**
 * A failed save, said where it cannot be missed: a panel slides in with what
 * went wrong and a way to try again, and stays until it is dismissed. A new
 * failure (another message) brings it back. Every place a deck is saved
 * uses it: the decks app, the deck editor, a host's page.
 */
export const DeckSaveFailure = ({ error, onRetry }: DeckSaveFailureProps): JSX.Element => {
  const [dismissed, setDismissed] = useState<string | undefined>();
  const open = Boolean(error) && dismissed !== error;
  return (
    <SlidingPanel
      isOpen={open}
      position="south"
      variant="danger"
      ariaLabel="The deck was not saved"
      live
      onDismiss={() => setDismissed(error)}
      message={<Text sx={{ fontWeight: 'bold' }}>The deck was not saved</Text>}
      details={
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-deck-save-failure="">
          <Text sx={{ fontSize: 1 }}>{error}</Text>
          <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
            Your change is still on screen. Try again, or keep editing and save once more.
          </Text>
          <Box>
            <Button size="small" variant="primary" onClick={onRetry}>
              Try again
            </Button>
          </Box>
        </Box>
      }
    />
  );
};
