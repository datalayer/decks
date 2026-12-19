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

describe('a deck presenting, on the screen or filling the window', () => {
  it('is painted opaque under its theme background, so the page does not show through', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    const opaque = css.match(/\.dla-deck\.dla-deck:fullscreen,\s*\.dla-deck\.dla-deck\[data-deck-filling\]\s*\{([^}]*)\}/);
    expect(opaque?.[1]).toContain('background: var(--dla-deck-backdrop, var(--overlay-bgColor, Canvas));');
    const over = css.match(/\.dla-deck\.dla-deck:fullscreen::before,\s*\.dla-deck\.dla-deck\[data-deck-filling\]::before\s*\{([^}]*)\}/);
    expect(over?.[1]).toContain('background: var(--dla-deck-background);');
    expect(over?.[1]).toContain('z-index: -1;');
  });
});
