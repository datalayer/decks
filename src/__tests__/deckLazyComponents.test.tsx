/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

// @vitest-environment jsdom

/**
 * A catalog entry that keeps its components out of `spec` until they are
 * needed (`loadComponents`).
 *
 * The whole deck is read through `wholeDeckSpec`: one load per loader, a
 * failed one said and tried again. A deck drawn host first loads nothing to
 * be drawn; drawn from its own code, its components are loaded first. What
 * writes the specification (an export, a copy, an agent's read) is whole, or
 * fails saying why.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { parse } from 'yaml';
import { ThemeProvider } from '@primer/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeckPrintView } from '../DeckPrintView';
import { deckNeedsComponentsToDraw } from '../DeckSpecToDraw';
import { DeckView } from '../DeckView';
import { deckDetails, listedComponents, readComponent } from '../plugin/answers';
import { DecksView } from '../plugin/DecksView';
import { createDeck, insertSlide, openDeck, renameDeck, resetDecksState } from '../plugin/store';
import {
  clearDecks,
  deckById,
  deckComponentsPending,
  registerDecks,
  wholeDeckSpec,
  type DeckEntry,
} from '../registry/catalog';
import { registerDeckComponents } from '../registry/components';
import type { DeckComponentSpec, DeckSpec } from '../types';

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

// The print view prints once its frames have settled, whenever that is: jsdom has no printer.
window.print = () => undefined;

/** The host's component of the name. */
const HostMark = () => createElement('span', { 'data-host-mark': '' }, 'drawn by the host');

const carried: DeckComponentSpec = {
  name: 'Mark',
  code: 'export default function Mark() { return <b>carried</b>; }',
};
const alone: DeckComponentSpec = {
  name: 'OnlyTheDecks',
  code: 'export default function OnlyTheDecks() { return <b>carried</b>; }',
};

/** A deck whose one component the host has too, its code kept aside. */
const bare: DeckSpec = {
  deck: { title: 'Shipped', template: 'datalayer' },
  slides: [
    { type: 'component', title: 'Both have it', component: 'Mark' },
    { type: 'section', title: 'Second' },
  ],
};
/** One that also names a component the host has not. */
const bareWithOwn: DeckSpec = {
  ...bare,
  slides: [...bare.slides, { type: 'component', title: 'The deck alone has it', component: 'OnlyTheDecks' }],
};

const loaderOf = (components: DeckComponentSpec[]) => vi.fn(async () => components);

const roots: Root[] = [];
let unregister: (() => void) | undefined;
const mount = (element: Parameters<Root['render']>[0]): HTMLElement => {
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
const buttonNamed = (host: HTMLElement, name: string): HTMLButtonElement | undefined =>
  Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === name);
const blobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
/** What drew a name inside `within`: frames of the deck's code, and the host's component. */
const drawn = (within: ParentNode) => ({
  frames: Array.from(within.querySelectorAll('[data-deck-component]')).map(each => each.getAttribute('data-deck-component')),
  hosts: within.querySelectorAll('[data-host-mark]').length,
});
const theDeck = (host: HTMLElement) => host.querySelector('.dla-deck:not(.dla-deck-vignette)');
/** The files handed to the browser, by name, and the last one's content. */
const downloads = () => {
  const saved: string[] = [];
  const last: { blob?: Blob } = {};
  URL.createObjectURL = vi.fn((blob: Blob) => {
    last.blob = blob;
    return 'blob:deck';
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  return { saved, last };
};
const exportMenuItem = (host: HTMLElement, label: string): HTMLElement => {
  // Primer's IconButton is named by its tooltip.
  const caret = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
    each => document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent === 'Export options',
  )!;
  act(() => caret.click());
  return Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]')).find(each =>
    each.textContent?.startsWith(label),
  )!;
};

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
  vi.restoreAllMocks();
});
// Reveal fits its text on a timer of its own: the file waits it out.
afterAll(async () => {
  await new Promise(resolve => setTimeout(resolve, 500));
});

describe('wholeDeckSpec', () => {
  it('answers the spec as it is without a loader, and when the spec has its components', async () => {
    const whole: DeckSpec = { ...bare, components: [carried] };
    expect(await wholeDeckSpec({ spec: whole })).toBe(whole);
    const loadComponents = loaderOf([alone]);
    expect(await wholeDeckSpec({ spec: whole, loadComponents })).toBe(whole);
    expect(loadComponents).not.toHaveBeenCalled();
    expect(deckComponentsPending({ spec: whole, loadComponents })).toBe(false);
    expect(deckComponentsPending({ spec: bare })).toBe(false);
  });

  it('answers the spec with what the loader gives, and leaves the entry’s spec as it was', async () => {
    const loadComponents = loaderOf([carried]);
    expect(deckComponentsPending({ spec: bare, loadComponents })).toBe(true);
    expect(await wholeDeckSpec({ spec: bare, loadComponents })).toEqual({ ...bare, components: [carried] });
    expect(bare.components).toBeUndefined();
  });

  it('calls the loader once, for readers at once and for later ones', async () => {
    const loadComponents = loaderOf([carried]);
    const entry = { spec: bare, loadComponents };
    const [first, second] = await Promise.all([wholeDeckSpec(entry), wholeDeckSpec(entry)]);
    const third = await wholeDeckSpec({ spec: bareWithOwn, loadComponents });
    expect(loadComponents).toHaveBeenCalledTimes(1);
    expect(first.components).toBe(second.components);
    expect(third.components).toBe(first.components);
    expect(third.slides).toBe(bareWithOwn.slides);
  });

  it('rejects saying why when the load fails, and tries again at the next ask', async () => {
    const loadComponents = vi
      .fn<() => Promise<DeckComponentSpec[]>>()
      .mockRejectedValueOnce(new Error('the chunk was not served'))
      .mockResolvedValueOnce([carried]);
    const entry = { spec: bare, loadComponents };
    await expect(wholeDeckSpec(entry)).rejects.toThrow(
      'The components of “Shipped” could not be loaded: the chunk was not served',
    );
    expect((await wholeDeckSpec(entry)).components).toEqual([carried]);
    expect(loadComponents).toHaveBeenCalledTimes(2);
  });

  it('refuses a loader that answers anything but a list', async () => {
    const loadComponents = vi.fn(async () => undefined as unknown as DeckComponentSpec[]);
    await expect(wholeDeckSpec({ spec: bare, loadComponents })).rejects.toThrow(/could not be loaded/);
  });
});

describe('what a deck needs to be drawn', () => {
  it('is its components from its own code, and host first only for a name the host has not', () => {
    const loadComponents = loaderOf([carried, alone]);
    expect(deckNeedsComponentsToDraw({ spec: bare, loadComponents })).toBe(true);
    expect(deckNeedsComponentsToDraw({ spec: bare, loadComponents }, 'deck-first')).toBe(true);
    expect(deckNeedsComponentsToDraw({ spec: bare, loadComponents }, 'host-first')).toBe(false);
    expect(deckNeedsComponentsToDraw({ spec: bareWithOwn, loadComponents }, 'host-first')).toBe(true);
    expect(deckNeedsComponentsToDraw({ spec: bare })).toBe(false);
    expect(loadComponents).not.toHaveBeenCalled();
  });
});

describe('export of a deck drawn without its components', () => {
  it('writes the deck as YAML and as JSON, and a slide, with the loaded components', async () => {
    const { saved, last } = downloads();
    const loadComponents = loaderOf([carried, alone]);
    const wholeSpec = () => wholeDeckSpec({ spec: bare, loadComponents });
    const host = mount(
      createElement(
        ThemeProvider,
        null,
        createElement(DeckView, { spec: bare, componentOrder: 'host-first', deckKey: 'tests/shipped', wholeSpec }),
      ),
    );
    await ready();
    expect(loadComponents).not.toHaveBeenCalled();

    act(() => buttonNamed(host, 'Export')!.click());
    await ready();
    expect(saved).toEqual(['tests-shipped.deck.yaml']);
    expect(parse(await blobText(last.blob!))).toEqual({ ...bare, components: [carried, alone] });

    const json = exportMenuItem(host, 'JSON');
    act(() => json.click());
    await ready();
    expect(saved[1]).toBe('tests-shipped.deck.json');
    expect(JSON.parse(await blobText(last.blob!))).toEqual({ ...bare, components: [carried, alone] });

    // The slide on screen, with the one component it names.
    const current = exportMenuItem(host, 'Current slide');
    act(() => current.click());
    await ready();
    expect(saved[2]).toBe('tests-shipped-slide-1.slide.yaml');
    const slide = parse(await blobText(last.blob!));
    expect(JSON.stringify(slide)).toContain(carried.code);
    expect(JSON.stringify(slide)).not.toContain('OnlyTheDecks');
    expect(loadComponents).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the components cannot be loaded, says why, and exports at the next try', async () => {
    const { saved, last } = downloads();
    const loadComponents = vi
      .fn<() => Promise<DeckComponentSpec[]>>()
      .mockRejectedValueOnce(new Error('the chunk was not served'))
      .mockResolvedValueOnce([carried]);
    const wholeSpec = () => wholeDeckSpec({ spec: bare, loadComponents });
    const host = mount(
      createElement(
        ThemeProvider,
        null,
        createElement(DeckView, { spec: bare, componentOrder: 'host-first', deckKey: 'tests/shipped', wholeSpec }),
      ),
    );
    await ready();
    act(() => buttonNamed(host, 'Export')!.click());
    await ready();
    expect(saved).toEqual([]);
    expect(host.querySelector('[data-deck-import-problem]')?.textContent).toContain(
      'The export failed: The components of “Shipped” could not be loaded: the chunk was not served',
    );
    act(() => buttonNamed(host, 'Export')!.click());
    await ready();
    expect(saved).toEqual(['tests-shipped.deck.yaml']);
    expect(parse(await blobText(last.blob!)).components).toEqual([carried]);
    expect(host.querySelector('[data-deck-import-problem]')).toBeNull();
  });
});

describe('the plugin’s view of an entry with a loader', () => {
  it('draws a host-first deck the host ships without calling the loader, and exports it whole', async () => {
    const { saved, last } = downloads();
    const loadComponents = loaderOf([carried]);
    registerDecks([
      { collection: 'tests', slug: 'shipped', spec: bare, source: 'bundled', componentOrder: 'host-first', loadComponents },
    ]);
    act(() => openDeck('tests/shipped'));
    const host = mount(createElement(ThemeProvider, null, createElement(DecksView)));
    await ready();
    expect(drawn(theDeck(host)!)).toEqual({ frames: [], hosts: 1 });
    expect(host.querySelector('[data-deck-components-loading]')).toBeNull();
    expect(loadComponents).not.toHaveBeenCalled();

    act(() => buttonNamed(host, 'Export')!.click());
    await ready();
    expect(saved).toEqual(['tests-shipped.deck.yaml']);
    expect(parse(await blobText(last.blob!)).components).toEqual([carried]);
    expect(loadComponents).toHaveBeenCalledTimes(1);
  });

  it('loads the components before it draws a deck from its own code', async () => {
    let give: (components: DeckComponentSpec[]) => void = () => undefined;
    const loadComponents = vi.fn(() => new Promise<DeckComponentSpec[]>(resolve => (give = resolve)));
    registerDecks([{ collection: 'tests', slug: 'plain', spec: bare, source: 'bundled', loadComponents }]);
    act(() => openDeck('tests/plain'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(loadComponents).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-deck-components-loading]')).not.toBeNull();
    expect(theDeck(host)).toBeNull();

    await act(async () => give([carried]));
    await ready();
    expect(host.querySelector('[data-deck-components-loading]')).toBeNull();
    expect(drawn(theDeck(host)!)).toEqual({ frames: ['Mark'], hosts: 0 });
  });

  it('loads them for a host-first deck that names a component the host has not', async () => {
    const loadComponents = loaderOf([carried, alone]);
    registerDecks([
      { collection: 'tests', slug: 'own', spec: bareWithOwn, source: 'bundled', componentOrder: 'host-first', loadComponents },
    ]);
    act(() => openDeck('tests/own'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(loadComponents).toHaveBeenCalledTimes(1);
    expect(drawn(theDeck(host)!)).toEqual({ frames: ['OnlyTheDecks'], hosts: 1 });
  });

  it('says why a deck cannot be drawn when its components do not load, and draws it at Try again', async () => {
    const loadComponents = vi
      .fn<() => Promise<DeckComponentSpec[]>>()
      .mockRejectedValueOnce(new Error('the chunk was not served'))
      .mockResolvedValueOnce([carried]);
    registerDecks([{ collection: 'tests', slug: 'plain', spec: bare, source: 'bundled', loadComponents }]);
    act(() => openDeck('tests/plain'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(theDeck(host)).toBeNull();
    expect(host.querySelector('[data-deck-components-problem]')?.textContent).toContain('the chunk was not served');
    act(() => buttonNamed(host, 'Try again')!.click());
    await ready();
    expect(drawn(theDeck(host)!)).toEqual({ frames: ['Mark'], hosts: 0 });
  });
});

describe('the print view of an entry with a loader', () => {
  it('prints host first without the loader, and loads before it draws the deck’s own code', async () => {
    const loadComponents = loaderOf([carried]);
    const entry: DeckEntry = { collection: 'tests', slug: 'printed', spec: bare, source: 'bundled', loadComponents };
    const hostFirst = mount(createElement(DeckPrintView, { entry, componentOrder: 'host-first' }));
    await ready();
    expect(drawn(hostFirst)).toEqual({ frames: [], hosts: 1 });
    expect(loadComponents).not.toHaveBeenCalled();
    const byDefault = mount(createElement(DeckPrintView, { entry }));
    await ready();
    expect(loadComponents).toHaveBeenCalledTimes(1);
    expect(drawn(byDefault)).toEqual({ frames: ['Mark'], hosts: 0 });
  });
});

describe('the other readers of the whole deck', () => {
  const shipped = (loadComponents: () => Promise<DeckComponentSpec[]>): DeckEntry => ({
    collection: 'tests',
    slug: 'shipped',
    spec: bareWithOwn,
    source: 'bundled',
    componentOrder: 'host-first',
    loadComponents,
  });

  it('gives an agent the deck, its components and one component’s code', async () => {
    const loadComponents = loaderOf([carried, alone]);
    const entry = shipped(loadComponents);
    expect((await deckDetails(entry)).spec.components).toEqual([carried, alone]);
    expect((await listedComponents(entry)).components.map(row => row.name)).toEqual(['Mark', 'OnlyTheDecks']);
    expect(await readComponent(entry, 'OnlyTheDecks')).toEqual({ id: 'tests/shipped', component: alone, slides: [3] });
    await expect(readComponent(entry, 'Nobody')).rejects.toThrow('has no component Nobody');
    expect(loadComponents).toHaveBeenCalledTimes(1);
  });

  it('fails an agent’s read, saying why, when the components do not load', async () => {
    const loadComponents = vi.fn<() => Promise<DeckComponentSpec[]>>().mockRejectedValue(new Error('offline'));
    await expect(deckDetails(shipped(loadComponents))).rejects.toThrow(/could not be loaded: offline/);
    await expect(listedComponents(shipped(loadComponents))).rejects.toThrow(/could not be loaded: offline/);
  });

  it('copies an example with its components, and makes nothing when they do not load', async () => {
    const loadComponents = loaderOf([carried, alone]);
    registerDecks([shipped(loadComponents)]);
    const copy = await createDeck({ title: 'Mine', example: 'tests/shipped' });
    expect(copy.spec.components).toEqual([carried, alone]);
    expect(copy.loadComponents).toBeUndefined();
    expect(deckById('tests/shipped')!.spec.components).toBeUndefined();

    clearDecks();
    registerDecks([shipped(vi.fn<() => Promise<DeckComponentSpec[]>>().mockRejectedValue(new Error('offline')))]);
    await expect(createDeck({ title: 'Other', example: 'tests/shipped' })).rejects.toThrow(/could not be loaded: offline/);
    expect(deckById('other')).toBeUndefined();
  });

  it('keeps the components of a deck changed in place: a slide added, a rename', async () => {
    const loadComponents = loaderOf([carried, alone]);
    registerDecks([shipped(loadComponents)]);
    const added = await insertSlide('tests/shipped', 1, { type: 'section', title: 'First' });
    expect(added.entry.spec.components).toEqual([carried, alone]);
    expect(added.entry.loadComponents).toBeUndefined();

    clearDecks();
    resetDecksState();
    registerDecks([shipped(loadComponents)]);
    const renamed = await renameDeck('tests/shipped', { title: 'Renamed' });
    expect(renamed.entry.spec.deck.title).toBe('Renamed');
    expect(renamed.entry.spec.components).toEqual([carried, alone]);
  });
});
