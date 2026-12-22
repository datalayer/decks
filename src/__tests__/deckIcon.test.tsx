/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck's emoji and icon: validated on the spec, drawn by `DeckIcon` on its
 * card and in the list of decks.
 */

import { act, createElement, type JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DECK_ICON, DeckIcon } from '../DeckIcon';
import { DeckList } from '../plugin/DeckList';
import { DecksView } from '../plugin/DecksView';
import { resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks } from '../registry/catalog';
import { STEP_ICON_NAMES } from '../slides';
import type { DeckSpec } from '../types';
import { validateDeck } from '../validation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NO_CONTRIBUTIONS: never[] = [];
vi.mock('@datalayer/reactor/react', () => ({ useContributions: () => NO_CONTRIBUTIONS }));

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

const deck = (fields: Record<string, unknown>): DeckSpec =>
  ({
    deck: { title: 'Icons', template: 'blank', ...fields },
    slides: [{ type: 'section', title: 'One' }],
  }) as DeckSpec;

describe('a deck’s emoji and icon', () => {
  it('accepts an Octicon of STEP_ICONS and one emoji', () => {
    expect(validateDeck(deck({ icon: 'rocket', emoji: '🚀' }))).toEqual([]);
    expect(validateDeck(deck({ icon: 'stack', emoji: '🧑‍⚕️' }))).toEqual([]);
    expect(validateDeck(deck({ icon: 'shield-check', emoji: '🇧🇪' }))).toEqual([]);
    expect(validateDeck(deck({}))).toEqual([]);
    expect(STEP_ICON_NAMES).toEqual(
      expect.arrayContaining(['stack', 'light-bulb', 'heart', 'telescope', DEFAULT_DECK_ICON]),
    );
  });

  it('refuses an icon that is no Octicon of the list', () => {
    const issues = validateDeck(deck({ icon: 'not-an-octicon' }));
    expect(issues).toHaveLength(1);
    expect(issues[0].where).toBe('deck');
    expect(issues[0].message).toContain('Unknown deck `icon` "not-an-octicon"');
    expect(validateDeck(deck({ icon: 3 }))).toHaveLength(1);
  });

  it('refuses an emoji that is empty, words, or more than a few', () => {
    for (const emoji of ['', 'rocket', '🚀 launch', '🚀🚀🚀🚀🚀🚀🚀🚀🚀', 42]) {
      const issues = validateDeck(deck({ emoji }));
      expect(issues, String(emoji)).toHaveLength(1);
      expect(issues[0].message).toContain('`emoji`');
    }
  });
});

describe('DeckIcon', () => {
  it('draws the Octicon, else the emoji, else the roadmap', () => {
    const octicon = renderToStaticMarkup(<DeckIcon deck={{ icon: 'rocket', emoji: '🚀' }} />);
    expect(octicon).toContain('data-deck-icon="rocket"');
    expect(octicon).toContain('<svg');
    expect(octicon).not.toContain('🚀');

    const emoji = renderToStaticMarkup(<DeckIcon deck={{ emoji: '💊' }} />);
    expect(emoji).toContain('data-deck-emoji="💊"');
    expect(emoji).not.toContain('<svg');

    const none = renderToStaticMarkup(<DeckIcon />);
    expect(none).toContain(`data-deck-icon="${DEFAULT_DECK_ICON}"`);
    expect(none).toContain('<svg');

    const unknown = renderToStaticMarkup(<DeckIcon icon="nope" />);
    expect(unknown).toContain(`data-deck-icon="${DEFAULT_DECK_ICON}"`);
    expect(renderToStaticMarkup(<DeckIcon icon="stack" size={24} />)).toContain('width="24"');
  });
});

describe('the list and the cards', () => {
  const roots: Root[] = [];
  beforeEach(() => {
    resetDecksState();
    clearDecks();
    registerDecks([
      { collection: 'funding', slug: 'pitch', spec: deck({ title: 'Pitch', icon: 'rocket', emoji: '🚀' }), source: 'bundled' },
      { collection: 'leads', slug: 'plain', spec: deck({ title: 'Plain' }), source: 'bundled' },
    ]);
  });
  afterEach(() => {
    roots.splice(0).forEach(root => act(() => root.unmount()));
    document.body.innerHTML = '';
  });
  const mount = (component: () => JSX.Element): HTMLElement => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(component)));
    return host;
  };

  it('shows each deck’s Octicon beside its name in the list', () => {
    const host = mount(DeckList);
    const icons = Array.from(host.querySelectorAll('[data-deck-icon]')).map(el => el.getAttribute('data-deck-icon'));
    expect(icons).toEqual(expect.arrayContaining(['rocket', DEFAULT_DECK_ICON]));
    expect(icons).toHaveLength(2);
  });

  it('shows each deck’s category as a label on its card, no Octicon, and its emoji before its title', () => {
    const host = mount(DecksView);
    const pitch = host.querySelector('[role="button"][aria-label="Pitch"]');
    expect(pitch?.querySelector('[data-deck-card-category]')?.textContent).toBe('funding');
    expect(pitch?.querySelector('[data-deck-icon]')).toBeNull();
    expect(pitch?.querySelector('[data-deck-card-emoji]')?.textContent).toBe('🚀');
    const plain = host.querySelector('[role="button"][aria-label="Plain"]');
    expect(plain?.querySelector('[data-deck-card-category]')?.textContent).toBe('leads');
    expect(plain?.querySelector('[data-deck-icon]')).toBeNull();
    expect(plain?.querySelector('[data-deck-card-emoji]')).toBeNull();
  });
});
