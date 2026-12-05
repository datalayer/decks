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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildReactorFromPlugins, configurePlugin } from '@datalayer/reactor';
import { registerReactor } from '@datalayer/reactor/react';
import { DecksPlugin } from '../plugin';
import { DecksView } from '../plugin/DecksView';
import { openDeck, resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks, type DeckEntry } from '../registry/catalog';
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

const deck = (title: string, access?: DeckSpec['deck']['access']): DeckSpec => ({
  deck: { title, template: 'datalayer', ...(access ? { access } : {}) },
  slides: [{ type: 'section', title }],
});
const first: DeckEntry = { collection: 'tests', slug: 'first', spec: deck('First') };
const second: DeckEntry = { collection: 'tests', slug: 'second', spec: deck('Second') };
const locked: DeckEntry = { collection: 'tests', slug: 'locked', spec: deck('Locked', { password: 'open sesame' }) };

const roots: Root[] = [];
beforeEach(async () => {
  resetDecksState();
  clearDecks();
  registerDecks([first, second, locked]);
  const reactor = buildReactorFromPlugins([configurePlugin(DecksPlugin, {})]);
  reactor.start();
  await reactor.whenReady();
  registerReactor(reactor);
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  registerReactor(null);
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
});
