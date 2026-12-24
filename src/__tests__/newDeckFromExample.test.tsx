/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A new deck starts from the starter tour or from a copy of an example: the
 * dialog's *Start from*, `decks.new` with `example`, and `decks.createDeck`
 * with `example` in place of a spec.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeProvider } from '@primer/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildReactorFromPlugins, configurePlugin } from '@datalayer/reactor';
import { DECKS_COMMANDS, DECKS_DATA_COMMANDS, DecksPlugin } from '../plugin';
import { NewDeckDialog } from '../plugin/NewDeckDialog';
import {
  beginNewDeck,
  cancelNewDeck,
  createDeck,
  exampleById,
  getDecksState,
  listExamples,
  newDeckSpec,
  resetDecksState,
} from '../plugin/store';
import { clearDecks, deckById, registerDecks, type DeckEntry } from '../registry/catalog';
import type { DeckSpec } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Primer's dialog watches its body's size; jsdom has no layout to watch.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

const review: DeckEntry = {
  collection: 'examples',
  slug: 'q2',
  source: 'bundled',
  spec: {
    deck: { title: 'Q2 review', subtitle: 'Numbers first', template: 'datalayer-brand' },
    slides: [
      { type: 'title', title: 'Q2 review', subtitle: 'Revenue and pipeline' },
      { type: 'section', title: 'Numbers' },
    ],
  } as DeckSpec,
};
const plain: DeckEntry = {
  collection: 'examples',
  slug: 'plain',
  source: 'bundled',
  spec: {
    deck: { title: 'Plain', template: 'datalayer' },
    slides: [{ type: 'section', title: 'Only' }],
  } as DeckSpec,
};
const stored: DeckEntry = {
  slug: 'mine',
  source: 'server',
  spec: { deck: { title: 'Mine', template: 'datalayer' }, slides: [] } as unknown as DeckSpec,
};
const original = JSON.parse(JSON.stringify(review.spec));

beforeEach(() => {
  resetDecksState();
  clearDecks();
  registerDecks([review, plain, stored]);
});

describe('the examples a new deck may start from', () => {
  it('are the catalog’s Examples, not the store’s decks', () => {
    expect(listExamples().map((entry) => entry.slug)).toEqual(['q2', 'plain']);
    expect(exampleById('examples/q2')).toBe(review);
  });

  it('refuse an id that names no example, saying which there are', () => {
    expect(() => exampleById('nope')).toThrow(
      'There is no example nope. The examples are: examples/q2, examples/plain.',
    );
    // A deck of the store is no example.
    expect(() => exampleById('mine')).toThrow(/no example mine/);
    clearDecks();
    expect(() => exampleById('examples/q2')).toThrow(/this page has no examples/);
  });
});

describe('newDeckSpec with an example', () => {
  it('copies the example under the author’s title, and leaves the example as it is', async () => {
    const spec = await newDeckSpec({ title: 'Q3 review', subtitle: 'Our quarter', example: 'examples/q2' });
    expect(spec.deck).toEqual({ title: 'Q3 review', subtitle: 'Our quarter', template: 'datalayer-brand' });
    expect(spec.slides[0]).toEqual({ type: 'title', title: 'Q3 review', subtitle: 'Our quarter' });
    expect(spec.slides[1]).toEqual({ type: 'section', title: 'Numbers' });
    expect(review.spec).toEqual(original);
    expect(spec.slides).not.toBe(review.spec.slides);
  });

  it('keeps the example’s subtitle when none was typed, and adds none it lacks', async () => {
    expect((await newDeckSpec({ title: 'Mine', example: 'examples/q2' })).deck.subtitle).toBe('Numbers first');
    const copy = await newDeckSpec({ title: 'Mine', subtitle: 'Ignored', example: 'examples/plain' });
    expect(copy.deck).toEqual({ title: 'Mine', template: 'datalayer' });
    // No title slide to retitle: the slides are the example's.
    expect(copy.slides).toEqual(plain.spec.slides);
  });

  it('keeps the example’s template over the one asked for the starter', async () => {
    expect((await newDeckSpec({ title: 'X', template: 'blank', example: 'examples/q2' })).deck.template).toBe(
      'datalayer-brand',
    );
  });

  it('throws on an unknown example, and createDeck makes nothing', async () => {
    await expect(createDeck({ title: 'X', example: 'examples/nope' })).rejects.toThrow(/no example/);
    expect(deckById('x')).toBeUndefined();
  });

  it('createDeck registers the copy as a new deck in the family asked', async () => {
    const entry = await createDeck({ title: 'Q3 review', collection: 'talks', example: 'examples/q2' });
    expect(entry).toMatchObject({ collection: 'talks', slug: 'q3-review', source: 'session' });
    expect(getDecksState().selected).toBe('talks/q3-review');
    expect(deckById('examples/q2')).toBe(review);
  });
});

describe('the commands', () => {
  const start = async () => {
    const reactor = buildReactorFromPlugins([configurePlugin(DecksPlugin, {})]);
    reactor.start();
    await reactor.whenReady();
    return reactor;
  };

  it('decks.new opens the dialog on the example named, and refuses one that is not', async () => {
    const reactor = await start();
    await reactor.executeCommand(DECKS_COMMANDS.create, { example: 'examples/q2' });
    expect(getDecksState()).toMatchObject({ creating: true, startFrom: 'examples/q2' });
    cancelNewDeck();
    expect(getDecksState().startFrom).toBeUndefined();
    await expect(
      Promise.resolve().then(() => reactor.executeCommand(DECKS_COMMANDS.create, { example: 'nope' })),
    ).rejects.toThrow(/no example nope/);
    expect(getDecksState().creating).toBe(false);
    await reactor.executeCommand(DECKS_COMMANDS.create);
    expect(getDecksState()).toMatchObject({ creating: true, startFrom: undefined });
  });

  it('decks.createDeck copies an example in place of a spec', async () => {
    const reactor = await start();
    const made = await reactor.executeCommand<unknown, { id: string; title: string; slides: number }>(
      DECKS_DATA_COMMANDS.createDeck,
      { slug: 'q3', example: 'examples/q2', title: 'Q3 review', subtitle: 'Ours' },
    );
    expect(made).toMatchObject({ id: 'q3', title: 'Q3 review', subtitle: 'Ours', slides: 2 });
    // Without a title, the example's.
    const same = await reactor.executeCommand<unknown, { title: string }>(
      DECKS_DATA_COMMANDS.createDeck,
      { slug: 'again', example: 'examples/plain' },
    );
    expect(same.title).toBe('Plain');
    await expect(
      reactor.executeCommand(DECKS_DATA_COMMANDS.createDeck, { slug: 'x', example: 'nope' }),
    ).rejects.toThrow(/no example nope/);
    await expect(
      reactor.executeCommand(DECKS_DATA_COMMANDS.createDeck, {
        slug: 'x',
        example: 'examples/q2',
        spec: plain.spec,
      }),
    ).rejects.toThrow(/not both/);
    expect(deckById('x')).toBeUndefined();
  });
});

describe('the dialog', () => {
  let root: Root | undefined;
  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = undefined;
    }
    document.body.innerHTML = '';
  });

  const mount = (): void => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(ThemeProvider, null, createElement(NewDeckDialog))));
  };

  const fieldsByLabel = (): Record<string, HTMLElement> =>
    Object.fromEntries(
      Array.from(document.body.querySelectorAll('label')).map((label) => [
        (label.textContent ?? '').replace(/\*$/, '').trim(),
        document.getElementById(label.htmlFor) as HTMLElement,
      ]),
    );

  const change = (element: HTMLInputElement | HTMLSelectElement, value: string): void => {
    const prototype = Object.getPrototypeOf(element) as object;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    act(() => {
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
  };

  it('offers the starter first, then each example, and drops the template for an example', async () => {
    mount();
    act(() => beginNewDeck());
    const fields = fieldsByLabel();
    const startFrom = fields['Start from'] as HTMLSelectElement;
    expect(Array.from(startFrom.options).map((option) => [option.value, option.textContent])).toEqual([
      ['', 'Starter deck — a short tour of the slides'],
      ['examples/q2', 'Q2 review — Numbers first'],
      ['examples/plain', 'Plain'],
    ]);
    expect(startFrom.value).toBe('');
    expect(fields.Template).toBeTruthy();

    change(fields.Title as HTMLInputElement, 'Q3 review');
    change(startFrom, 'examples/q2');
    expect(fieldsByLabel().Template).toBeUndefined();
    expect(document.body.textContent).toContain('the example stays as it is');

    const create = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent === 'Create',
    )!;
    await act(async () => {
      create.click();
    });
    expect(getDecksState()).toMatchObject({ creating: false, selected: 'q3-review' });
    expect(deckById('q3-review')?.spec.deck).toMatchObject({
      title: 'Q3 review',
      template: 'datalayer-brand',
    });
    expect(review.spec).toEqual(original);
  });

  it('opens on the example a command named', () => {
    mount();
    act(() => beginNewDeck('examples/plain'));
    expect((fieldsByLabel()['Start from'] as HTMLSelectElement).value).toBe('examples/plain');
  });
});
