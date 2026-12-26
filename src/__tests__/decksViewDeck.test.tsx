/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The plugin's main area, one deck after another: what the view kept for
 * the deck on screen — its drawings, its unlocking — stays with that deck.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { DecksView } from '../plugin/DecksView';
import { configureDeckControls, configureDecksBackend, openDeck, replaceDeck, resetDecksState } from '../plugin/store';
import { DECK_CONTROLS } from '../deckControls';
import { clearDecks, registerDecks, type DeckEntry } from '../registry/catalog';
import type { DeckSpec } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The reactor's React hooks, answered from a platform with the toolbar plugin
// alone: no other plugin contributes decks here.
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

const deck = (title: string, access?: DeckSpec['deck']['access']): DeckSpec => ({
  deck: { title, template: 'datalayer', ...(access ? { access } : {}) },
  slides: [{ type: 'section', title }],
});
// Decks of the store: an example is read only, and offers no drawing.
const first: DeckEntry = { collection: 'tests', slug: 'first', spec: deck('First'), source: 'server' };
const second: DeckEntry = { collection: 'tests', slug: 'second', spec: deck('Second'), source: 'server' };
const locked: DeckEntry = { collection: 'tests', slug: 'locked', spec: deck('Locked', { password: 'open sesame' }), source: 'server' };

const roots: Root[] = [];
beforeEach(() => {
  resetDecksState();
  clearDecks();
  registerDecks([first, second, locked]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const mount = (): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(DecksView)));
  return host;
};

/** Reveal is ready a little after the first render. */
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

/** A pointer event jsdom can dispatch: it lacks PointerEvent. */
const pointer = (type: string, x: number, y: number): Event => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
};

const paths = (host: HTMLElement): number => host.querySelectorAll('svg.dla-deck-drawing path').length;

describe('the decks view, one deck after another', () => {
  it('shows a deck’s drawings on that deck only', async () => {
    act(() => openDeck('tests/first'));
    const host = mount();
    await ready();
    act(() => host.querySelector<HTMLElement>('[role="group"][aria-label="Draw"] button')!.click());
    const svg = host.querySelector<SVGSVGElement>('svg.dla-deck-drawing')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) });
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10));
      svg.dispatchEvent(pointer('pointerup', 10, 10));
    });
    expect(paths(host)).toBe(1);
    act(() => openDeck('tests/second'));
    await ready();
    expect(host.textContent).toContain('Second');
    expect(paths(host)).toBe(0);
  });

  it('asks the password of the next deck, whatever the last one let through', async () => {
    act(() => openDeck('tests/first'));
    const host = mount();
    await ready();
    expect(host.querySelector('[aria-label="Deck password"]')).toBeNull();
    act(() => openDeck('tests/locked'));
    expect(host.querySelector('[aria-label="Deck password"]')).not.toBeNull();
  });

  it('asks no password of a reader the host says may open every deck, and remembers nothing for them', async () => {
    configureDeckControls(DECK_CONTROLS, { editable: true, unlocked: true });
    act(() => openDeck('tests/locked'));
    const host = mount();
    await ready();
    expect(host.querySelector('[aria-label="Deck password"]')).toBeNull();
    expect(document.cookie).not.toContain('open sesame');
    // Told otherwise, the same deck asks it again.
    act(() => configureDeckControls(DECK_CONTROLS, { editable: true, unlocked: false }));
    expect(host.querySelector('[aria-label="Deck password"]')).not.toBeNull();
  });
});

describe('Save, beside the open deck’s title', () => {
  const save = (host: HTMLElement) => host.querySelector('[data-deck-save] button') as HTMLButtonElement | null;

  it('says Saved once a change is written to the decks server, and Save tries again after a refusal', async () => {
    const answers = [200, 500, 200];
    const fetch = vi.fn(async () => new Response('{}', { status: answers.shift() ?? 200 }));
    vi.stubGlobal('fetch', fetch);
    configureDecksBackend('http://backend');
    configureDeckControls(DECK_CONTROLS, { editable: true, editText: true });
    act(() => openDeck('tests/first'));
    const host = mount();
    await ready();
    expect(save(host)?.textContent).toBe('Saved');
    expect(save(host)?.disabled).toBe(true);

    await act(async () => {
      await replaceDeck('tests/first', { spec: deck('First, changed') });
    });
    expect(host.querySelector('[data-deck-save]')?.getAttribute('data-deck-save')).toBe('saved');

    await act(async () => {
      await replaceDeck('tests/first', { spec: deck('First, again') });
    });
    expect(save(host)?.textContent).toBe('Save');
    expect(save(host)?.disabled).toBe(false);
    expect(host.textContent).toContain('was not saved');

    await act(async () => {
      save(host)!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(save(host)?.textContent).toBe('Saved');
    const [url, init] = fetch.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(url).toBe('http://backend/decks/tests/first?collection=tests&slug=first');
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('content-type')).toBe('application/yaml');
    expect(parseYaml(init.body as string).deck.title).toBe('First, again');
  });

  it('is not shown with no server to save to, nor to a reader', async () => {
    configureDeckControls(DECK_CONTROLS, { editable: true, editText: true });
    act(() => openDeck('tests/first'));
    const host = mount();
    await ready();
    expect(save(host)).toBeNull();
    configureDecksBackend('http://backend');
    configureDeckControls(DECK_CONTROLS, { editable: false });
    await ready();
    expect(save(host)).toBeNull();
  });
});
