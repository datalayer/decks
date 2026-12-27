/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The list and the page show the decks in two sections: the store's (what
 * `decks ls` lists, and a deck made here and not saved yet), then the
 * examples a host ships in its code.
 */

import { act, createElement, type JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeckList } from '../plugin/DeckList';
import { DecksView } from '../plugin/DecksView';
import { deckSections, familyHeading, offersNewDeck, saysEmptyStore } from '../plugin/sections';
import { configureDeckControls, configureDecksBackend, getDecksState, resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks, type DeckEntry } from '../registry/catalog';
import type { DeckSpec } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@datalayer/reactor/react', async () => (await import('./support/reactorReact')).reactorReact);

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

const deck = (title: string): DeckSpec => ({
  deck: { title, template: 'datalayer' },
  slides: [{ type: 'section', title }],
});
const d1: DeckEntry = { slug: 'd1', spec: deck('D1'), source: 'server' };
const hello: DeckEntry = { collection: 'talks', slug: 'hello', spec: deck('Hello'), source: 'server' };
const draft: DeckEntry = { slug: 'draft', spec: deck('Draft'), source: 'session' };
const review: DeckEntry = { collection: 'examples', slug: 'q2', spec: deck('Q2 review'), source: 'bundled' };
const contributed: DeckEntry = { collection: 'agents', slug: 'pitch', spec: deck('Pitch') };

const roots: Root[] = [];
beforeEach(() => {
  resetDecksState();
  clearDecks();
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

/** Each section's heading, with the deck titles under it. */
const sectionsOf = (host: HTMLElement): Record<string, string[]> =>
  Object.fromEntries(
    Array.from(host.querySelectorAll('section')).map(section => [
      section.querySelector('h2')?.textContent ?? '',
      Array.from(section.querySelectorAll('button[aria-label], [role="button"][aria-label]'))
        .map(element => element.getAttribute('aria-label') ?? '')
        .filter(label => !label.startsWith('Actions for')),
    ]),
  );

describe('deckSections', () => {
  it('puts the store’s decks and the unsaved ones first, the rest under Examples', () => {
    const sections = deckSections([review, d1, contributed, hello, draft]);
    expect(sections.map(s => [s.key, s.count])).toEqual([
      ['store', 3],
      ['examples', 2],
    ]);
    expect(sections[0].families.map(([family]) => family)).toEqual(['', 'talks']);
    expect(sections[1].families.map(([family]) => family)).toEqual(['agents', 'examples']);
  });

  it('keeps an empty store and leaves no examples out', () => {
    expect(deckSections([d1]).map(s => s.key)).toEqual(['store']);
    expect(deckSections([review]).map(s => [s.key, s.count])).toEqual([
      ['store', 0],
      ['examples', 1],
    ]);
  });

  it('says an empty store only where there is one, to who may start a deck in it', () => {
    expect(saysEmptyStore(true, 'http://decks.test')).toBe(true);
    expect(saysEmptyStore(true, undefined)).toBe(false);
    expect(saysEmptyStore(false, 'http://decks.test')).toBe(false);
    // The same rule offers New deck and an example's Make a copy.
    expect(offersNewDeck(true, 'http://decks.test')).toBe(true);
    expect(offersNewDeck(true, undefined)).toBe(false);
    expect(offersNewDeck(false, 'http://decks.test')).toBe(false);
  });

  it('names no collection after its own section', () => {
    const [, examples] = deckSections([review, contributed]);
    expect(familyHeading(examples, 'examples')).toBeUndefined();
    expect(familyHeading(examples, 'agents')).toBe('agents');
    expect(familyHeading(examples, '')).toBeUndefined();
  });
});

describe('the sidebar list', () => {
  it('shows Store, then Examples', () => {
    registerDecks([review, d1, hello]);
    const host = mount(DeckList);
    expect(Array.from(host.querySelectorAll('h2')).map(h => h.textContent)).toEqual(['Store', 'Examples']);
    const store = host.querySelector('section[aria-labelledby="deck-list-store"]')!;
    expect(store.textContent).toContain('D1');
    expect(store.textContent).toContain('talks');
    expect(store.textContent).not.toContain('Q2 review');
    const examples = host.querySelector('section[aria-labelledby="deck-list-examples"]')!;
    expect(examples.textContent).toContain('Q2 review');
    // `examples` is the section's own name: not said again as a collection.
    expect(Array.from(examples.querySelectorAll('h3')).map(h => h.textContent)).toEqual([]);
  });

  it('says the store is empty to who may edit the decks where there is a store, and shows a reader no Store', () => {
    registerDecks([review]);
    const reader = mount(DeckList);
    expect(reader.querySelector('section[aria-labelledby="deck-list-store"]')).toBeNull();
    expect(reader.textContent).not.toContain('No deck in the store yet');
    expect(Array.from(reader.querySelectorAll('h2')).map(h => h.textContent)).toEqual(['Examples']);
    const state = getDecksState();
    act(() =>
      configureDeckControls(state.controls, { editable: true, wide: state.wide, thumbnailsOpen: state.thumbnailsOpen }),
    );
    // No backend, no store to name: the decks shipped in the host's code are all there is.
    const noStore = mount(DeckList);
    expect(noStore.querySelector('section[aria-labelledby="deck-list-store"]')).toBeNull();
    expect(noStore.textContent).not.toContain('No deck in the store yet');
    act(() => configureDecksBackend('http://decks.test'));
    const editor = mount(DeckList);
    expect(editor.querySelector('section[aria-labelledby="deck-list-store"]')!.textContent).toContain(
      'No deck in the store yet.',
    );
  });
});

describe('the page', () => {
  it('shows the cards in Store, then Examples', () => {
    registerDecks([review, d1, hello, draft]);
    const host = mount(DecksView);
    expect(sectionsOf(host)).toEqual({
      Store: ['D1', 'Draft', 'Hello'],
      Examples: ['Q2 review'],
    });
  });

  it('offers New deck only to who may edit the decks, where there is a store to keep it', () => {
    registerDecks([review]);
    const newDeck = (host: HTMLElement): boolean =>
      Array.from(host.querySelectorAll('button')).some(button => button.textContent?.trim() === 'New deck');
    const reader = mount(DecksView);
    expect(newDeck(reader)).toBe(false);
    expect(reader.textContent).toContain('Open one.');
    // The empty store is not shown to a reader, who cannot start a deck in it.
    expect(reader.textContent).not.toContain('No deck in the store yet');
    expect(Array.from(reader.querySelectorAll('h2')).map(h => h.textContent)).toEqual(['Decks', 'Examples']);
    const state = getDecksState();
    act(() =>
      configureDeckControls(state.controls, { editable: true, wide: state.wide, thumbnailsOpen: state.thumbnailsOpen }),
    );
    const noStore = mount(DecksView);
    // No backend: no deck is started here, and there is no store to name.
    expect(newDeck(noStore)).toBe(false);
    expect(noStore.textContent).toContain('Open one.');
    expect(noStore.textContent).not.toContain('start a new one');
    expect(noStore.textContent).not.toContain('No deck in the store yet');
    expect(Array.from(noStore.querySelectorAll('h2')).map(h => h.textContent)).toEqual(['Decks', 'Examples']);
    act(() => configureDecksBackend('http://decks.test'));
    const editor = mount(DecksView);
    expect(newDeck(editor)).toBe(true);
    expect(editor.textContent).toContain('Open one, or start a new one.');
    expect(editor.textContent).toContain('No deck in the store yet: start a new one.');
  });
});
