/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

// @vitest-environment jsdom

/**
 * Whose component draws a name both a deck and the host have.
 *
 * The deck's own code, in its frame, unless the host that renders the deck
 * says `host-first`, for a deck it ships itself. Both orders, at every place
 * a deck is drawn: the deck, its thumbnails, its printed pages, the editor's
 * slides and the plugin's view; and the editor's *Components* preview, which
 * shows the deck's code whatever the order.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeckPrintView } from '../DeckPrintView';
import { DeckThumbnails } from '../DeckThumbnails';
import { DeckView } from '../DeckView';
import { NamedDeckComponent, resolveDeckComponent } from '../deckComponents/DeckComponentsContext';
import { inheritedLineHeight, frameThemeOf } from '../deckComponents/frameTheme';
import { DeckComponentsProvider, type DeckComponentOrder } from '../deckComponents/scope';
import { DeckEditor } from '../editor';
import { DecksView } from '../plugin/DecksView';
import { openDeck, replaceDeck, resetDecksState } from '../plugin/store';
import { clearDecks, deckById, registerDecks, type DeckEntry } from '../registry/catalog';
import { registerDeckComponents } from '../registry/components';
import type { DeckComponentSpec, DeckSpec } from '../types';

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

const HOSTS_WORDS = 'drawn by the host, in the page';

/** The host's component of the name: it says so, and what it was given. */
const HostMark = ({ label }: { label?: string }) =>
  createElement('span', { 'data-host-mark': '' }, `${HOSTS_WORDS}${label ? `: ${label}` : ''}`);

const carried: DeckComponentSpec = {
  name: 'Mark',
  code: 'export default function Mark() { return <b>carried</b>; }',
};
const alone: DeckComponentSpec = {
  name: 'OnlyTheDecks',
  code: 'export default function OnlyTheDecks() { return <b>carried</b>; }',
};

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  components: [carried, alone],
  slides: [
    { type: 'component', title: 'Both have it', component: 'Mark', props: { label: 'given' } },
    { type: 'component', title: 'The deck alone has it', component: 'OnlyTheDecks' },
  ],
};

const roots: Root[] = [];
let unregister: (() => void) | undefined;

beforeEach(() => {
  unregister = registerDeckComponents({ Mark: HostMark });
  resetDecksState();
  clearDecks();
});

afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
  unregister?.();
  clearDecks();
});

const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};

const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

/** What drew a name inside `within`: frames of the deck's code, and the host's component. */
const drawn = (within: ParentNode) => ({
  frames: Array.from(within.querySelectorAll('[data-deck-component]')).map(each => each.getAttribute('data-deck-component')),
  hosts: within.querySelectorAll('[data-host-mark]').length,
});

describe('whose a name is, in each order', () => {
  it('is the deck’s first by default, and the host’s first when the host says so', () => {
    expect(resolveDeckComponent('Mark', [carried])).toEqual({ kind: 'deck', component: carried });
    expect(resolveDeckComponent('Mark', [carried], 'deck-first')).toEqual({ kind: 'deck', component: carried });
    expect(resolveDeckComponent('Mark', [carried], 'host-first')).toEqual({ kind: 'host', Component: HostMark });
  });

  it('falls back, host first, to the deck’s copy for a name the host has not, then to nobody', () => {
    expect(resolveDeckComponent('OnlyTheDecks', [alone], 'host-first')).toEqual({ kind: 'deck', component: alone });
    expect(resolveDeckComponent('Nobody', [alone], 'host-first')).toBeUndefined();
    expect(resolveDeckComponent(undefined, [alone], 'host-first')).toBeUndefined();
    // The host's alone, in either order.
    expect(resolveDeckComponent('Mark', [], 'deck-first')).toEqual({ kind: 'host', Component: HostMark });
    expect(resolveDeckComponent('Mark', [], 'host-first')).toEqual({ kind: 'host', Component: HostMark });
  });

  it('takes anything but the exact word as the default: the deck’s code stays in its frame', () => {
    const named = (order: unknown) =>
      mount(
        createElement(DeckComponentsProvider, {
          components: [carried],
          variables: {},
          order: order as DeckComponentOrder,
          children: createElement(NamedDeckComponent, { name: 'Mark' }),
        }),
      );
    expect(drawn(named(undefined))).toEqual({ frames: ['Mark'], hosts: 0 });
    expect(drawn(named('host'))).toEqual({ frames: ['Mark'], hosts: 0 });
    expect(drawn(named(true))).toEqual({ frames: ['Mark'], hosts: 0 });
    expect(drawn(named('host-first'))).toEqual({ frames: [], hosts: 1 });
  });
});

describe('a deck drawn in each order', () => {
  it('draws the deck and its thumbnails from the deck’s code by default', async () => {
    const host = mount(createElement(DeckView, { spec }));
    await ready();
    const deck = host.querySelector('.dla-deck:not(.dla-deck-vignette)')!;
    expect(drawn(deck)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
    const vignettes = host.querySelectorAll('.dla-deck-vignette');
    expect(vignettes.length).toBe(2);
    expect(drawn(vignettes[0])).toEqual({ frames: ['Mark'], hosts: 0 });
  });

  it('draws the deck and its thumbnails with the host’s components when the host says host-first', async () => {
    const host = mount(createElement(DeckView, { spec, componentOrder: 'host-first' }));
    await ready();
    const deck = host.querySelector('.dla-deck:not(.dla-deck-vignette)')!;
    // The host's component, with the slide's props; the deck's copy only for the name the host has not.
    expect(drawn(deck)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });
    expect(deck.textContent).toContain(`${HOSTS_WORDS}: given`);
    const vignettes = host.querySelectorAll('.dla-deck-vignette');
    expect(drawn(vignettes[0])).toEqual({ frames: [], hosts: 1 });
    expect(drawn(vignettes[1])).toEqual({ frames: ['OnlyTheDecks'], hosts: 0 });
  });

  it('draws thumbnails on their own in the order they are given', async () => {
    const thumbnails = (componentOrder?: DeckComponentOrder) =>
      mount(
        createElement(DeckThumbnails, {
          id: 'thumbnails',
          spec,
          theme: { theme: 'datalayer', colorMode: 'light' },
          current: 0,
          onGo: () => undefined,
          componentOrder,
        }),
      );
    const byDefault = thumbnails();
    const hostFirst = thumbnails('host-first');
    await ready();
    expect(drawn(byDefault)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
    expect(drawn(hostFirst)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });
  });

  it('prints the deck in the order it is given', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const entry: DeckEntry = { collection: 'tests', slug: 'printed', spec };
    const byDefault = mount(createElement(DeckPrintView, { entry }));
    await ready();
    expect(drawn(byDefault)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
    const hostFirst = mount(createElement(DeckPrintView, { entry, componentOrder: 'host-first' }));
    await ready();
    expect(drawn(hostFirst)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });
    print.mockRestore();
  });
});

describe('the editor, in each order', () => {
  const tab = (host: HTMLElement, name: string) =>
    act(() =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find(button => button.textContent?.trim() === name)!
        .click(),
    );

  it('draws its slides from the deck’s code by default', async () => {
    const host = mount(createElement(DeckEditor, { defaultValue: spec }));
    await ready();
    expect(drawn(host.querySelector('.dla-deck:not(.dla-deck-vignette)')!)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
  });

  it('draws its slides host first when told, and still previews the deck’s own code on the Components tab', async () => {
    const host = mount(createElement(DeckEditor, { defaultValue: spec, componentOrder: 'host-first' }));
    await ready();
    expect(drawn(host.querySelector('.dla-deck:not(.dla-deck-vignette)')!)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });

    tab(host, 'Components');
    await ready();
    act(() => host.querySelector<HTMLElement>('[data-deck-component-row="Mark"]')!.click());
    tab(host, 'Preview');
    await ready();
    // The carried code, in its frame: never the host's namesake.
    expect(drawn(host)).toEqual({ frames: ['Mark'], hosts: 0 });
  });
});

describe('the plugin’s view, in each order', () => {
  const shipped: DeckEntry = { collection: 'tests', slug: 'shipped', spec, source: 'bundled', componentOrder: 'host-first' };

  it('draws a deck the host ships and marked host-first with the host’s components', async () => {
    registerDecks([shipped]);
    act(() => openDeck('tests/shipped'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(drawn(host.querySelector('.dla-deck:not(.dla-deck-vignette)')!)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });
  });

  it('draws a shipped deck that says nothing from its own code', async () => {
    registerDecks([{ collection: 'tests', slug: 'plain', spec, source: 'bundled' }]);
    act(() => openDeck('tests/plain'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(drawn(host.querySelector('.dla-deck:not(.dla-deck-vignette)')!)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
  });

  it('never draws a deck of a store, of the session or of a space host first, whatever its entry says', async () => {
    for (const source of ['server', 'session', 'space'] as const) {
      clearDecks();
      resetDecksState();
      registerDecks([{ collection: 'tests', slug: source, spec, source, componentOrder: 'host-first' }]);
      act(() => openDeck(`tests/${source}`));
      const host = mount(createElement(DecksView));
      await ready();
      expect(drawn(host.querySelector('.dla-deck:not(.dla-deck-vignette)')!)).toEqual({ frames: ['Mark', 'OnlyTheDecks'], hosts: 0 });
    }
  });

  it('keeps the host’s word on its deck while the deck is changed in place', async () => {
    registerDecks([shipped]);
    await replaceDeck('tests/shipped', { spec: { ...spec, deck: { ...spec.deck, title: 'Changed' } } });
    expect(deckById('tests/shipped')?.spec.deck.title).toBe('Changed');
    expect(deckById('tests/shipped')?.componentOrder).toBe('host-first');
  });
});

describe('the text a frame inherits', () => {
  it('says a line height as a share of the text’s size, as the slide’s text inherits it', () => {
    // A computed style answers pixels, for the size it was asked on.
    expect(inheritedLineHeight('36.4px', '28px')).toBe('1.3');
    expect(inheritedLineHeight('24px', '16px')).toBe('1.5');
    expect(inheritedLineHeight('normal', '28px')).toBe('normal');
    expect(inheritedLineHeight('1.4', '28px')).toBe('1.4');
    expect(inheritedLineHeight('36px', '')).toBe('36px');
    expect(inheritedLineHeight('36px', '0px')).toBe('36px');
    expect(inheritedLineHeight('', '28px')).toBeUndefined();
    expect(inheritedLineHeight(undefined, '28px')).toBeUndefined();
  });

  it('sends the frame that share, not the pixels of the slide’s own text', () => {
    const element = document.createElement('div');
    element.style.fontSize = '28px';
    element.style.lineHeight = '36.4px';
    document.body.appendChild(element);
    const { text } = frameThemeOf({ theme: 'datalayer', colorMode: 'light' }, {}, element);
    expect(text?.fontSize).toBe('28px');
    expect(text?.lineHeight).toBe('1.3');
  });
});
