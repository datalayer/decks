/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * An example deck opens read only, with Make a copy as its way to edit; and
 * every deck has Export (the deck, or the slide on screen, as YAML) and
 * Import (replace the deck, add its slides, add a slide), Import disabled on
 * a read-only deck and refusing a file that does not fit the way chosen.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { parse } from 'yaml';
import { ThemeProvider } from '@primer/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deckFileName,
  deckSpecText,
  importDeckFile,
  readDeckFile,
  slideFileName,
  slideSpecText,
} from '../DeckPanels';
import { DeckView } from '../DeckView';
import { exportOptions, IMPORT_OPTIONS } from '../DeckTransfer';
import { DecksView } from '../plugin/DecksView';
import { configureDeckControls, configureDecksBackend, getDecksState, openDeck, resetDecksState } from '../plugin/store';
import { DECK_CONTROLS } from '../deckControls';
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

const deck = (title: string, slides: DeckSpec['slides'] = [{ type: 'section', title }]): DeckSpec => ({
  deck: { title, template: 'datalayer' },
  slides,
});
const two = deck('Two', [
  { type: 'title', title: 'Two' },
  { type: 'section', title: 'Second' },
]);

const roots: Root[] = [];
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

beforeEach(() => {
  resetDecksState();
  clearDecks();
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});
// Reveal fits its text on a timer of its own (100 ms after a resize), which
// calls the window's animation frame: left pending, it fires once the test
// window is gone and the whole run fails on it. The file waits it out.
afterAll(async () => {
  await new Promise(resolve => setTimeout(resolve, 500));
});

describe('an example opens read only', () => {
  const example: DeckEntry = { collection: 'examples', slug: 'tour', spec: deck('Tour'), source: 'bundled' };
  const mine: DeckEntry = { collection: 'talks', slug: 'mine', spec: deck('Mine'), source: 'server' };

  beforeEach(() => {
    registerDecks([example, mine]);
    configureDeckControls(DECK_CONTROLS, { editable: true, editText: true });
    // A store to keep a copy in: without one no deck is started here.
    configureDecksBackend('http://decks.test');
  });

  it('offers no editing, no drawing and no import on an example; Make a copy and Export instead', async () => {
    act(() => openDeck('examples/tour'));
    const host = mount(createElement(DecksView));
    await ready();
    for (const name of ['Template', 'Layout', 'Edit slide']) {
      expect(buttonNamed(host, name)).toBeUndefined();
    }
    expect(host.querySelector('[data-deck-add-slide]')).toBeNull();
    expect(host.querySelector('[data-deck-remove-slide]')).toBeNull();
    expect(host.querySelector('[role="group"][aria-label="Draw"]')).toBeNull();
    expect(buttonNamed(host, 'Import')!.disabled).toBe(true);
    expect(buttonNamed(host, 'Export')!.disabled).toBe(false);
    const copy = host.querySelector<HTMLButtonElement>('[data-deck-make-copy]')!;
    expect(copy.textContent).toContain('Make a copy');
    act(() => copy.click());
    expect(getDecksState().creating).toBe(true);
    expect(getDecksState().startFrom).toBe('examples/tour');
  });

  it('leaves a deck of the store editable, with no Make a copy', async () => {
    act(() => openDeck('talks/mine'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(buttonNamed(host, 'Template')).toBeDefined();
    expect(host.querySelector('[data-deck-add-slide]')).not.toBeNull();
    expect(host.querySelector('[role="group"][aria-label="Draw"]')).not.toBeNull();
    expect(host.querySelector('[data-deck-make-copy]')).toBeNull();
    expect(buttonNamed(host, 'Import')!.disabled).toBe(false);
  });

  it('offers no Make a copy to a reader who may not start decks', async () => {
    configureDeckControls(DECK_CONTROLS, { editable: false });
    act(() => openDeck('examples/tour'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(host.querySelector('[data-deck-make-copy]')).toBeNull();
    expect(buttonNamed(host, 'Export')).toBeDefined();
  });

  it('offers no Make a copy where there is no store to keep it, the example still read with its slide panel', async () => {
    configureDecksBackend(undefined);
    act(() => openDeck('examples/tour'));
    const host = mount(createElement(DecksView));
    await ready();
    expect(host.querySelector('[data-deck-make-copy]')).toBeNull();
    expect(buttonNamed(host, 'Export')!.disabled).toBe(false);
    // The slide panel, changing nothing, is still the editable reader's.
    expect(buttonNamed(host, 'Inspect slide')).toBeDefined();
  });
});

/** A blob's text, as jsdom reads it. */
const blobText = (blob: Blob): Promise<string> =>
  new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

describe('export', () => {
  it('writes the deck and a slide as YAML, under the deck id', () => {
    expect(parse(deckSpecText(two))).toEqual(two);
    expect(parse(slideSpecText(two.slides[1]))).toEqual(two.slides[1]);
    expect(deckFileName('talks/two', two)).toBe('talks-two.deck');
    expect(slideFileName('talks/two', two, 2)).toBe('talks-two-slide-2.slide.yaml');
    expect(deckFileName(undefined, two)).toBe('two.deck');
  });

  it('downloads the deck from the main part, the slide on screen from the menu', async () => {
    const saved: Array<{ name: string; text: string }> = [];
    let lastBlob: Blob | undefined;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      lastBlob = blob;
      return 'blob:deck';
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, text: '' });
    });
    // The menu's overlay needs Primer's theme.
    const host = mount(createElement(ThemeProvider, null, createElement(DeckView, { spec: two, deckKey: 'talks/two', slide: 2 })));
    await ready();
    act(() => buttonNamed(host, 'Export')!.click());
    expect(saved.map(each => each.name)).toEqual(['talks-two.deck']);
    expect(parse(await blobText(lastBlob!))).toEqual(two);
    // Primer's IconButton is named by its tooltip.
    const caret = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
      each => document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent === 'Export options',
    )!;
    act(() => caret.click());
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]')).find(
      each => each.textContent?.includes('Current slide'),
    )!;
    act(() => item.click());
    expect(saved.map(each => each.name)).toEqual(['talks-two.deck', 'talks-two-slide-2.slide.yaml']);
    expect(parse(await blobText(lastBlob!))).toEqual(two.slides[1]);
  });

  it('offers every way out: JSON, PDF and PowerPoint for the deck, PowerPoint and PNG for the slide', () => {
    const names = (pdf: boolean, pictures: boolean) => exportOptions(pdf, pictures).map(option => option.value);
    expect(names(true, true)).toEqual(['deck', 'json', 'pdf', 'pptx', 'slide', 'slide-pptx', 'slide-png']);
    // No print view, no PDF; no deck on screen to draw, no PowerPoint and no PNG.
    expect(names(false, false)).toEqual(['deck', 'json', 'slide']);
    expect(IMPORT_OPTIONS.map(option => option.value)).toEqual(['replace', 'append', 'slide', 'pptx-replace', 'pptx-append']);
  });

  it('prints the PDF from the Export menu, and has no Download PDF button of its own', async () => {
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null);
    const host = mount(createElement(ThemeProvider, null, createElement(DeckView, { spec: two, deckKey: 'talks/two', printPath: '/talks/two/print' })));
    await ready();
    expect(buttonNamed(host, 'Download PDF')).toBeUndefined();
    const caret = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
      each => document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent === 'Export options',
    )!;
    act(() => caret.click());
    const labels = Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]')).map(each => each.textContent ?? '');
    expect(labels.some(label => label.startsWith('PowerPoint'))).toBe(true);
    expect(labels.some(label => label.startsWith('Current slide, PNG'))).toBe(true);
    const pdf = Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]')).find(each => each.textContent?.startsWith('PDF'))!;
    act(() => pdf.click());
    expect(opened).toHaveBeenCalledTimes(1);
    expect(String(opened.mock.calls[0][0])).toContain('/talks/two/print');
    opened.mockRestore();
  });
});

describe('import', () => {
  const base = deck('Base');
  const deckFile = deckSpecText(two);
  const slideFile = slideSpecText({ type: 'section', title: 'Added' });

  it('reads a deck, a slide, JSON as well as YAML, and refuses what is neither', () => {
    expect(readDeckFile(deckFile)).toEqual({ deck: two });
    expect(readDeckFile(JSON.stringify(two))).toEqual({ deck: two });
    expect(readDeckFile(slideFile)).toEqual({ slide: { type: 'section', title: 'Added' } });
    expect(readDeckFile('- a\n- b\n')).toHaveProperty('problem');
    expect(readDeckFile('deck: {title: x}\n')).toHaveProperty('problem');
    expect(readDeckFile('type: nope\n')).toHaveProperty('problem');
  });

  it('replaces the deck with a deck file', () => {
    expect(importDeckFile(base, deckFile, 'replace')).toEqual({ spec: two, index: 0 });
  });

  it("adds a deck file's slides after the last slide", () => {
    const result = importDeckFile(base, deckFile, 'append');
    expect(result).toEqual({ spec: { ...base, slides: [...base.slides, ...two.slides] }, index: 1 });
  });

  it('adds the one slide of a slide file', () => {
    const result = importDeckFile(base, slideFile, 'slide');
    expect(result).toEqual({ spec: { ...base, slides: [...base.slides, { type: 'section', title: 'Added' }] }, index: 1 });
  });

  it('refuses a file that does not fit the way chosen, saying why', () => {
    expect(importDeckFile(base, slideFile, 'replace')).toEqual({
      problem: 'This file holds one slide, not a deck: import it with Add a slide.',
    });
    expect(importDeckFile(base, slideFile, 'append')).toHaveProperty('problem');
    expect((importDeckFile(base, deckFile, 'slide') as { problem: string }).problem).toMatch(/whole deck \(2 slides\)/);
    // A slide the deck cannot draw: its required field missing.
    expect((importDeckFile(base, 'type: section\n', 'slide') as { problem: string }).problem).toMatch(/not valid/);
  });

  const pickFile = async (host: HTMLElement, text: string, name: string) => {
    const input = host.querySelector<HTMLInputElement>('[data-deck-import-file]')!;
    const file = new File([text], name);
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
  };

  it('loads the file picked into the deck, and says why a file was refused', async () => {
    const changed = vi.fn();
    const picked = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const host = mount(createElement(DeckView, { spec: base, deckKey: 'base', onSpecChange: changed }));
    await ready();
    act(() => buttonNamed(host, 'Import')!.click());
    expect(picked).toHaveBeenCalled();
    await pickFile(host, deckFile, 'two.deck');
    expect(changed).toHaveBeenLastCalledWith(two);
    // A file is read by what it holds, whatever its name.
    await pickFile(host, deckFile, 'two.yaml');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(host.querySelector<HTMLInputElement>('[data-deck-import-file]')!.accept.split(',')).toContain('.deck');
    await pickFile(host, slideFile, 'one.slide.yaml');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-deck-import-problem]')!.textContent).toContain(
      'one.slide.yaml was not imported. This file holds one slide, not a deck',
    );
  });

  it('is disabled on a read-only deck', async () => {
    const host = mount(createElement(DeckView, { spec: base }));
    await ready();
    expect(buttonNamed(host, 'Import')!.disabled).toBe(true);
  });
});
