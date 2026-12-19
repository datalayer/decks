/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { describe, expect, it } from 'vitest';
import { DECK_PRESENT_PARAM, presentAskedOnAddress } from '../DeckView';

describe('a link that asks a deck to open presenting', () => {
  it('is deckPresent=true on the address', () => {
    expect(DECK_PRESENT_PARAM).toBe('deckPresent');
    expect(presentAskedOnAddress('?deckPresent=true')).toBe(true);
    expect(presentAskedOnAddress('?deckPassword=x&deckPresent=true')).toBe(true);
  });

  it('is nothing else', () => {
    for (const search of ['', '?deckPresent=false', '?deckPresent=1', '?deckPresent', '?present=true']) {
      expect(presentAskedOnAddress(search)).toBe(false);
    }
  });
});
