/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck of the reader's spaces, opened here through the reactor's
 * `ArtifactOpeners` point: it joins the list under its space, its changes go
 * back to the space and not to the server, and removing it leaves the space
 * alone.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildReactorFromPlugins,
  openArtifact,
  resolveArtifactOpener,
  artifactOpeners,
  type OpenArtifactRequest,
} from '@datalayer/reactor';
import { DecksPlugin } from '../plugin';
import {
  configureDecksBackend,
  getDecksState,
  openSpaceDeck,
  removeDeck,
  replaceDeck,
  resetDecksState,
} from '../plugin/store';
import { deckSections } from '../plugin/sections';
import { clearDecks, deckById, listDecks } from '../registry/catalog';
import type { DeckSpec } from '../types';

const SPEC = {
  deck: { title: 'Quarterly review', template: 'datalayer' },
  slides: [{ type: 'title', title: 'Quarterly review' }],
} as unknown as DeckSpec;

const request = (write?: (content: unknown) => Promise<void>, content: unknown = SPEC): OpenArtifactRequest => ({
  id: '01JDECK',
  type: 'deck',
  name: 'Quarterly review',
  location: { id: 's1', name: 'Team space', handle: 'team' },
  source: 'datalayer',
  content: { read: async () => content, write },
});

beforeEach(() => {
  resetDecksState();
  clearDecks();
});
afterEach(() => vi.unstubAllGlobals());

describe('openSpaceDeck', () => {
  it('registers the deck under its space and opens it', async () => {
    const entry = await openSpaceDeck(request(async () => undefined));
    expect(entry).toMatchObject({
      collection: 'space',
      slug: '01jdeck',
      source: 'space',
      space: { id: 's1', name: 'Team space', artifact: '01JDECK', saves: true },
    });
    expect(getDecksState().selected).toBe('space/01jdeck');
    const sections = deckSections(listDecks());
    expect(sections.map((section) => section.key)).toEqual(['store', 'spaces']);
    expect(sections[1].families.map(([family]) => family)).toEqual(['Team space']);
  });

  it('refuses what is not a deck', async () => {
    await expect(openSpaceDeck(request(undefined, { slides: 'none' }))).rejects.toThrow(/deck spec/);
  });

  it('saves a change to the space, never to the server, and keeps the address', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    configureDecksBackend('http://localhost:8797');
    const write = vi.fn(async () => undefined);
    await openSpaceDeck(request(write));
    const changed = { ...SPEC, deck: { ...SPEC.deck, title: 'Q4 review' } } as DeckSpec;
    const { entry } = await replaceDeck('space/01jdeck', { slug: 'elsewhere', collection: 'talks', spec: changed });
    expect(entry.collection).toBe('space');
    expect(entry.slug).toBe('01jdeck');
    expect(write).toHaveBeenCalledWith(changed);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getDecksState().error).toBeUndefined();
  });

  it('says when the space refused a change, and when the deck is a copy', async () => {
    await openSpaceDeck(request(async () => Promise.reject(new Error('Forbidden'))));
    await replaceDeck('space/01jdeck', { spec: SPEC });
    expect(getDecksState().error).toBe('The change is on screen but was not saved to the space: Forbidden');

    await openSpaceDeck(request(undefined));
    expect(deckById('space/01jdeck')?.space?.saves).toBe(false);
    await replaceDeck('space/01jdeck', { spec: SPEC });
    expect(getDecksState().error).toMatch(/a copy from your space/);
  });

  it('leaves the space alone when the deck is removed from the list', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    configureDecksBackend('http://localhost:8797');
    await openSpaceDeck(request(async () => undefined));
    expect(await removeDeck('space/01jdeck')).toBe(true);
    expect(deckById('space/01jdeck')).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the decks plugin as an opener', () => {
  it('opens deck artifacts and nothing else', async () => {
    const reactor = buildReactorFromPlugins([DecksPlugin]);
    reactor.start();
    await reactor.whenReady();
    expect(resolveArtifactOpener(artifactOpeners(reactor), { type: 'notebook' }).ok).toBe(false);
    await expect(openArtifact(reactor, request(async () => undefined))).resolves.toEqual({
      plugin: '@datalayer/decks',
      opener: 'decks',
    });
    expect(getDecksState().selected).toBe('space/01jdeck');
  });
});
