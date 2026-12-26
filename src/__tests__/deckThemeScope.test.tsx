/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck's appearance is the deck's alone (the user, 30 November 2026): the
 * deck is drawn in its own theme and colour mode, and the page around it —
 * the host's provider, the document's root, the page-wide override — keeps
 * the host's. Follow the host wears the host's theme.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { DatalayerThemeProvider } from '@datalayer/primer-addons/lib/theme';
import { DeckView } from '../DeckView';
import { getDeckThemeOverride } from '../deckThemeOverride';
import { DecksHostProvider } from '../host';
import type { DeckSpec } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const roots: Root[] = [];
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const deck = (meta: Partial<DeckSpec['deck']> = {}): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer', ...meta },
  slides: [{ type: 'section', title: 'S' }],
});

/** The deck in a light host page whose theme is `datalayer`. */
const page = (spec: DeckSpec, owner: boolean) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        DatalayerThemeProvider,
        { colorMode: 'light' },
        // The provider's props require their children, so they go in the props, not as an argument.
        createElement(DecksHostProvider, {
          host: { useTheme: () => ({ theme: 'datalayer' as const, colorMode: 'light' as const }) },
          children: createElement(DeckView, { spec, onSpecChange: owner ? () => undefined : undefined }),
        }),
      ),
    ),
  );
  return host;
};

const modeAround = (element: Element | null): string | null | undefined =>
  element?.parentElement?.closest('[data-color-mode]')?.getAttribute('data-color-mode');

describe('the deck’s appearance, scoped to the deck', () => {
  it('draws a deck in its own dark theme and leaves the page light', () => {
    const rootBefore = [...document.documentElement.attributes].map(a => `${a.name}=${a.value}`);
    const host = page(deck({ theme: 'matrix', colorMode: 'dark' }), true);
    const frame = host.querySelector('.dla-deck-frame');
    expect(frame).not.toBeNull();
    expect(modeAround(frame)).toBe('dark');
    // The page's own provider, the first themed element, is still light.
    expect(host.querySelector('[data-color-mode]')?.getAttribute('data-color-mode')).toBe('light');
    // Nothing page-wide is asked for, and the document's root is as it was.
    expect(getDeckThemeOverride()).toEqual({});
    expect([...document.documentElement.attributes].map(a => `${a.name}=${a.value}`)).toEqual(rootBefore);
  });

  it('keeps a reader’s deck in the deck’s own theme too, the page untouched', () => {
    const host = page(deck({ theme: 'matrix', colorMode: 'dark' }), false);
    expect(modeAround(host.querySelector('.dla-deck-frame'))).toBe('dark');
    expect(getDeckThemeOverride()).toEqual({});
  });

  it('paints nothing around the slide: the scope is wider than the 16:9 frame', () => {
    const host = page(deck({ theme: 'matrix', colorMode: 'dark' }), true);
    const scope = host.querySelector('.dla-deck-frame')?.parentElement?.closest('[data-color-mode]') as HTMLElement;
    expect(scope).not.toBeNull();
    expect(scope.style.backgroundImage).toBe('none');
    expect(scope.style.backgroundColor).toBe('transparent');
  });

  it('follows the site when the deck asks nothing', () => {
    const host = page(deck(), true);
    expect(modeAround(host.querySelector('.dla-deck-frame'))).toBe('light');
    expect(getDeckThemeOverride()).toEqual({});
  });
});
