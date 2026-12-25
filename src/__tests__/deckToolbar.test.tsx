/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck's toolbar as contributions: the items the engine draws, the
 * toolbar plugin that contributes them to the `DeckToolbar` point, another
 * plugin's button among them, and the toolbar's commands.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@primer/react';
import { buildReactorFromPlugins, contribution, definePlugin } from '@datalayer/reactor';
import { DeckView } from '../DeckView';
import { DECK_CONTROLS, READER_DECK_CONTROLS } from '../deckControls';
import {
  DECK_TOOLBAR_ITEMS,
  deckToolbarOnScreen,
  type DeckToolbarContext,
  type DeckToolbarItem,
  type DeckToolbarItemProps,
} from '../toolbar';
import {
  DECKS_EXTENSION_NAME,
  DECKS_PLUGIN_NAME,
  DECKS_TOOLBAR_COMMANDS,
  DECKS_TOOLBAR_PLUGIN_NAME,
  DECK_TOOLBAR_ORDER,
  DeckToolbar,
  DecksExtension,
  DecksToolbarPlugin,
} from '../plugin';
import { DecksView } from '../plugin/DecksView';
import { configureDeckControls, openDeck, resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks, type DeckEntry } from '../registry/catalog';
import type { DeckSpec } from '../types';
import { resetTestPlugins, useTestPlugins } from './support/reactorReact';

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

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One', notes: 'Said on one.' },
    { type: 'section', title: 'Two' },
  ],
};
const entry: DeckEntry = { collection: 'tests', slug: 'deck', spec, source: 'server' };

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ThemeProvider, null, element)));
  return host;
};
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};
/** The words of the toolbar's buttons, in the order they are drawn. */
const words = (host: HTMLElement): string[] =>
  Array.from(host.querySelectorAll('[data-deck-controls] button'))
    .map(button => button.textContent?.trim() ?? '')
    .filter(Boolean);

/** A plugin's own button: says which slide the deck is on. */
const seen: DeckToolbarContext[] = [];
const Where = ({ toolbar }: DeckToolbarItemProps) => {
  seen.push(toolbar);
  return createElement('button', { type: 'button', 'data-where': '' }, `Slide ${toolbar.index + 1} of ${toolbar.spec.slides.length}`);
};
const where: DeckToolbarItem = { id: 'tests.where', Component: Where };

beforeEach(() => {
  window.localStorage.clear();
  seen.length = 0;
  resetDecksState();
  clearDecks();
  registerDecks([entry]);
  resetTestPlugins();
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('the toolbar’s items', () => {
  it('are the deck’s buttons, in the toolbar’s order', () => {
    expect(DECK_TOOLBAR_ITEMS.map(item => item.id)).toEqual([
      'thumbnails', 'notes', 'transfer', 'play', 'video', 'present', 'draw',
      'appearance', 'deck', 'template', 'slides', 'copy', 'layout', 'edit',
    ]);
    expect(new Set(DECK_TOOLBAR_ITEMS.map(item => item.id)).size).toBe(DECK_TOOLBAR_ITEMS.length);
  });

  it('are what a deck draws when it is given no toolbar: an owner’s, and a reader’s', async () => {
    const owner = mount(createElement(DeckView, { spec, onSpecChange: () => undefined }));
    await ready();
    expect(words(owner)).toEqual([
      'Thumbnails', 'Notes', 'Export', 'Import', 'Present', 'Pencil', 'Appearance', 'Deck', 'Template', 'Layout', 'Edit slide',
    ]);
    expect(owner.querySelector('[data-deck-add-slide]')).not.toBeNull();
    const reader = mount(createElement(DeckView, { spec, controls: READER_DECK_CONTROLS }));
    await ready();
    expect(words(reader)).toEqual(['Thumbnails', 'Notes', 'Export', 'Present', 'Pencil', 'Appearance']);
  });

  it('are replaced by the toolbar a deck is given, each handed the deck on screen', async () => {
    const notes = DECK_TOOLBAR_ITEMS.find(item => item.id === 'notes') as DeckToolbarItem;
    const hidden: DeckToolbarItem = { id: 'tests.hidden', shown: () => false, Component: () => createElement('button', null, 'Hidden') };
    const host = mount(createElement(DeckView, { spec, slide: 2, deckKey: 'tests/deck', toolbar: [where, notes, hidden] }));
    await ready();
    expect(words(host)).toEqual(['Slide 2 of 2', 'Notes']);
    const toolbar = seen.at(-1) as DeckToolbarContext;
    expect(toolbar.deckKey).toBe('tests/deck');
    expect(toolbar.owner).toBe(false);
    expect(toolbar.shows('notes')).toBe(true);
    expect(toolbar.offers('edit')).toBe(false);
  });

  it('keep to one line, and go on to further lines for a host that asks', async () => {
    const row = (host: HTMLElement) => host.querySelector('[data-deck-controls]') as HTMLElement;
    const oneLine = mount(createElement(DeckView, { spec, onSpecChange: () => undefined }));
    await ready();
    expect(row(oneLine).getAttribute('data-deck-controls')).toBe('full');
    expect(getComputedStyle(row(oneLine)).flexWrap).toBe('nowrap');
    const wrapped = mount(createElement(DeckView, { spec, onSpecChange: () => undefined, wrapControls: true }));
    await ready();
    expect(row(wrapped).getAttribute('data-deck-controls')).toBe('wrap');
    expect(getComputedStyle(row(wrapped)).flexWrap).toBe('wrap');
    // Every button keeps its word.
    expect(words(wrapped)).toEqual(words(oneLine));
  });

  it('draws no button for an empty toolbar', async () => {
    const host = mount(createElement(DeckView, { spec, toolbar: [] }));
    await ready();
    expect(host.querySelectorAll('[data-deck-controls] button')).toHaveLength(0);
    expect(host.textContent).toContain('Deck');
  });
});

describe('the toolbar plugin', () => {
  it('contributes every item to the point, in the toolbar’s order, ten apart', async () => {
    const reactor = buildReactorFromPlugins([DecksToolbarPlugin]);
    reactor.start();
    await reactor.whenReady();
    const contributed = reactor.getContributions(DeckToolbar);
    expect(contributed.map(each => each.value)).toEqual([...DECK_TOOLBAR_ITEMS]);
    expect(contributed.map(each => [each.id, each.order, each.plugin])).toEqual(
      DECK_TOOLBAR_ITEMS.map((item, at) => [item.id, (at + 1) * 10, DECKS_TOOLBAR_PLUGIN_NAME]),
    );
    expect(DECK_TOOLBAR_ORDER.present).toBe(60);
    expect(reactor.getManifest(DECKS_TOOLBAR_PLUGIN_NAME)?.contributesTo).toEqual([DeckToolbar.id]);
  });

  it('is delivered with the decks plugin by the extension, which declares the point', async () => {
    const reactor = buildReactorFromPlugins([DecksExtension]);
    reactor.start();
    await reactor.whenReady();
    expect(reactor.listExtensions()).toEqual([DECKS_EXTENSION_NAME]);
    expect(reactor.getExtensionManifest(DECKS_EXTENSION_NAME)?.plugins).toEqual([DECKS_PLUGIN_NAME, DECKS_TOOLBAR_PLUGIN_NAME]);
    expect(reactor.getManifest(DECKS_PLUGIN_NAME)?.contributionPoints).toEqual([
      'datalayer.decks.catalog',
      'datalayer.decks.toolbar',
      'datalayer.decks.components',
    ]);
    expect(reactor.getContributions(DeckToolbar)).toHaveLength(DECK_TOOLBAR_ITEMS.length);
  });

  it('gives the decks view its toolbar, with another plugin’s button where its order puts it', async () => {
    const WherePlugin = definePlugin({
      name: '@tests/where',
      contributes: [contribution(DeckToolbar, where, { id: where.id, order: DECK_TOOLBAR_ORDER.present + 5 })],
    });
    const reactor = useTestPlugins([DecksToolbarPlugin, WherePlugin]);
    await reactor.whenReady();
    configureDeckControls(DECK_CONTROLS, { editable: true });
    act(() => openDeck('tests/deck'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(words(host)).toEqual([
      'Thumbnails', 'Notes', 'Export', 'Import', 'Present', 'Slide 1 of 2', 'Pencil', 'Appearance', 'Deck', 'Template', 'Layout', 'Edit slide',
    ]);
    // Switched off, the toolbar plugin takes its buttons with it; the other plugin's stays.
    await act(async () => {
      await reactor.disable(DECKS_TOOLBAR_PLUGIN_NAME);
    });
    expect(words(host)).toEqual(['Slide 1 of 2']);
    await act(async () => {
      await reactor.enable(DECKS_TOOLBAR_PLUGIN_NAME);
    });
    expect(words(host)).toContain('Present');
    expect(words(host)).toContain('Slide 1 of 2');
  });
});

describe('the toolbar’s commands', () => {
  const started = async () => {
    const reactor = buildReactorFromPlugins([DecksToolbarPlugin]);
    reactor.start();
    await reactor.whenReady();
    return reactor;
  };

  it('are registered by the toolbar plugin', async () => {
    const reactor = await started();
    const ids = reactor.listCommands().map(command => command.id);
    expect(ids).toEqual(Object.values(DECKS_TOOLBAR_COMMANDS));
    expect(reactor.listCommands().every(command => command.plugin === DECKS_TOOLBAR_PLUGIN_NAME)).toBe(true);
  });

  it('say so when no deck is on screen', async () => {
    const reactor = await started();
    expect(deckToolbarOnScreen()).toBeUndefined();
    expect(await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.notes)).toEqual({
      ok: false,
      error: 'No deck is on screen. Open one first.',
    });
  });

  it('act on the deck on screen, as its buttons do', async () => {
    const reactor = await started();
    const changed: DeckSpec[] = [];
    const host = mount(createElement(DeckView, { spec, onSpecChange: (next: DeckSpec) => changed.push(next) }));
    await ready();
    expect(deckToolbarOnScreen()?.spec).toBe(spec);

    let answer: unknown;
    await act(async () => {
      answer = await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.notes);
    });
    expect(answer).toEqual({ ok: true, shown: true });
    expect(words(host)).toContain('Hide notes');

    await act(async () => {
      answer = await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.panel, { panel: 'edit' });
    });
    expect(answer).toEqual({ ok: true, panel: 'edit', open: true });
    expect(host.querySelector('[data-slide-panel-tab="slide"]')).not.toBeNull();

    await act(async () => {
      answer = await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.addSlide);
    });
    expect(answer).toEqual({ ok: true, slide: 2 });
    expect(changed.at(-1)?.slides).toHaveLength(3);

    expect(await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.panel, { panel: 'nowhere' })).toMatchObject({ ok: false });
    // No narrator in this host: there is nothing to play with.
    expect(await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.play)).toMatchObject({ ok: false });
  });

  it('refuse what the deck on screen does not offer', async () => {
    const reactor = await started();
    mount(createElement(DeckView, { spec, controls: READER_DECK_CONTROLS }));
    await ready();
    expect(await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.removeSlide)).toMatchObject({
      ok: false,
      error: expect.stringContaining('does not offer slides'),
    });
    expect(await reactor.executeCommand(DECKS_TOOLBAR_COMMANDS.panel, { panel: 'template' })).toMatchObject({ ok: false });
  });
});
