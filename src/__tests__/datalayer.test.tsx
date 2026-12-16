/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks/datalayer`: the editor on `@datalayer/core`. Core is
 * stood in for here (its hooks and its stores), so what is checked is what
 * this package asks of it: which hooks, with what, and what it does with the
 * answers. No service is called.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One' },
    { type: 'bullets', title: 'Two', items: ['Fast', 'Cheap'] },
  ],
};

/** What core answers, set by each test. */
const core = vi.hoisted(() => ({
  deck: undefined as unknown,
  deckQuery: {} as Record<string, unknown>,
  refetch: vi.fn(),
  saveModel: vi.fn(),
  rename: vi.fn(),
  create: vi.fn(),
  spaces: [] as unknown[],
  decks: [] as unknown[],
  asked: [] as string[],
  handed: undefined as unknown,
}));

vi.mock('@datalayer/core/lib/hooks', () => ({
  useCache: () => ({
    useDeck: (id: string) => {
      core.asked.push(`deck ${id}`);
      return { data: core.deck, isLoading: false, isFetching: false, isError: false, refetch: core.refetch, ...core.deckQuery };
    },
    useUpdateDeckModel: () => ({ mutateAsync: core.saveModel, isPending: false }),
    useUpdateDeck: () => ({ mutateAsync: core.rename, isPending: false }),
    useUserSpaces: () => ({ data: core.spaces, isLoading: false, isError: false }),
    useDecksBySpace: (id: string) => {
      core.asked.push(`decks of ${id}`);
      return { data: core.decks, isLoading: false, isError: false };
    },
    useCreateDeck: () => ({ mutateAsync: core.create, isPending: false }),
  }),
}));

/**
 * Core's list of a space's artifacts, stood in for by the least that shows
 * what this package hands it (the component itself is tested in core).
 */
vi.mock('@datalayer/core/lib/components/session', async () => {
  const { createElement: h, useState: state } = await import('react');
  return {
    SpaceArtifacts: (props: {
      kind: { plural: string };
      useArtifacts: (spaceId: string) => { data?: unknown };
      onCreate: (spaceId: string, name: string) => Promise<string>;
      spaceId?: string;
      artifactId?: string;
      children: (id: string) => unknown;
    }) => {
      const [open, setOpen] = state(props.artifactId);
      core.handed = props;
      const rows = (props.useArtifacts(props.spaceId ?? 's1').data ?? []) as { id: string }[];
      return open
        ? props.children(open)
        : h(
            'ul',
            { 'data-kind': props.kind.plural },
            rows.map(row => h('li', { key: row.id }, h('button', { 'data-open': row.id, onClick: () => setOpen(row.id) }, row.id))),
          );
    },
  };
});

import { DatalayerDeckEditor, DatalayerDecks, looksLikeADeck } from '../datalayer';

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

beforeEach(() => {
  window.localStorage.clear();
  core.deck = { id: 'd1', name: 'Mine', description: 'About', spec };
  core.deckQuery = {};
  core.spaces = [{ id: 's1', name: 'Library' }, { id: 's2', handle: 'team' }];
  core.decks = [{ id: 'd1', name: 'Mine', description: 'About' }];
  core.asked = [];
  for (const mock of [core.refetch, core.saveModel, core.rename, core.create]) {
    mock.mockReset();
  }
  core.saveModel.mockResolvedValue({ success: true });
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('a Datalayer deck in the editor', () => {
  it('reads the deck through core and draws it as its owner’s', async () => {
    const host = mount(createElement(DatalayerDeckEditor, { deckId: 'd1' }));
    await settle();
    expect(core.asked).toContain('deck d1');
    expect(host.querySelector('[data-deck-count]')?.textContent).toBe('2 slides');
    expect(host.querySelector('[data-deck-save]')?.textContent).toBe('Saved');
  });

  it('saves the whole specification through core, and says so', async () => {
    const host = mount(createElement(DatalayerDeckEditor, { deckId: 'd1' }));
    await settle();
    act(() => (host.querySelector('[data-slides-duplicate]') as HTMLButtonElement).click());
    await settle();
    act(() => (host.querySelector('[data-deck-save]') as HTMLButtonElement).click());
    await settle();
    expect(core.saveModel).toHaveBeenCalledTimes(1);
    const sent = core.saveModel.mock.calls[0][0] as { deckId: string; spec: DeckSpec };
    expect(sent.deckId).toBe('d1');
    expect(sent.spec.slides.map(slide => slide.title)).toEqual(['One', 'One', 'Two']);
    expect(host.querySelector('[data-deck-notice="success"]')?.textContent).toBe('Deck saved.');
  });

  it('says what Datalayer refused, and keeps the deck unsaved', async () => {
    core.saveModel.mockResolvedValue({ success: false, message: 'Read only.' });
    const host = mount(createElement(DatalayerDeckEditor, { deckId: 'd1' }));
    await settle();
    act(() => (host.querySelector('[data-slides-duplicate]') as HTMLButtonElement).click());
    await settle();
    act(() => (host.querySelector('[data-deck-save]') as HTMLButtonElement).click());
    await settle();
    expect(host.querySelector('[data-deck-notice="error"]')?.textContent).toBe('Unable to save the deck: Read only.');
    expect(host.querySelector('[data-deck-save]')?.textContent).toBe('Save');
  });

  it('asks once for a specification the cached deck does not carry', async () => {
    core.deck = { id: 'd1', name: 'Mine' };
    const host = mount(createElement(DatalayerDeckEditor, { deckId: 'd1' }));
    await settle();
    expect(core.refetch).toHaveBeenCalledTimes(1);
    // Asked, and still none: it says so instead of asking for ever.
    expect(host.textContent).toBe('The specification of this deck cannot be drawn.');
  });

  it('waits while the deck is being read, and says when it is refused or fails', async () => {
    core.deck = undefined;
    core.deckQuery = { isLoading: true };
    const loading = mount(createElement(DatalayerDeckEditor, { deckId: 'd1' }));
    expect(loading.querySelector('[aria-busy="true"]')).not.toBeNull();
    core.deckQuery = { isError: true, error: new Error('Not authorized to access this deck') };
    expect(mount(createElement(DatalayerDeckEditor, { deckId: 'd1' })).textContent).toBe(
      'You are not allowed to edit this deck.',
    );
    core.deckQuery = { isError: true, error: new Error('Boom') };
    expect(mount(createElement(DatalayerDeckEditor, { deckId: 'd1' })).textContent).toBe(
      'Unable to load the deck: Boom',
    );
  });

  it('knows a deck from what is not one', () => {
    expect(looksLikeADeck(spec)).toBe(true);
    expect(looksLikeADeck({ deck: {} })).toBe(false);
    expect(looksLikeADeck(undefined)).toBe(false);
  });
});

describe('the decks of an account', () => {
  it('lists the decks of a space through core, and opens one in the editor', async () => {
    const host = mount(createElement(DatalayerDecks, { spaceId: 's2' }));
    expect(host.querySelector('[data-kind="decks"]')).not.toBeNull();
    expect(core.asked).toContain('decks of s2');
    act(() => (host.querySelector('[data-open="d1"]') as HTMLButtonElement).click());
    await settle();
    expect(core.asked).toContain('deck d1');
    expect(host.querySelector('[data-deck-editor]')).not.toBeNull();
  });

  it('creates a deck in the space through core, answering its id', async () => {
    core.create.mockResolvedValue({ success: true, deck: { uid: 'd2' } });
    mount(createElement(DatalayerDecks, {}));
    const handed = core.handed as { onCreate: (spaceId: string, name: string) => Promise<string> };
    await expect(handed.onCreate('s2', 'Pitch')).resolves.toBe('d2');
    expect(core.create).toHaveBeenCalledWith({ spaceId: 's2', name: 'Pitch' });
    core.create.mockResolvedValue({ success: false, message: 'Quota reached.' });
    await expect(handed.onCreate('s2', 'Pitch')).rejects.toThrow('Quota reached.');
  });

  it('names no Datalayer host of its own', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const folder of ['datalayer', 'editor']) {
      const dir = join(__dirname, '..', folder);
      for (const file of readdirSync(dir)) {
        expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/https?:\/\//);
      }
    }
  });
});
