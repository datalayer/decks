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
 *
 * And a deck of a space that has rooms (`spaces`): it opens in its room,
 * behind its space's door, is changed there and nowhere else, and a door
 * that refuses opens nothing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildReactorFromPlugins,
  openArtifact,
  resolveArtifactOpener,
  artifactOpeners,
  type OpenArtifactRequest,
} from '@datalayer/reactor';
import { LoroDoc } from 'loro-crdt';
import { DecksPlugin } from '../plugin';
import {
  configureDecksBackend,
  configureSpaceDeckRooms,
  deckRoomStanding,
  getDecksState,
  holdDeckRoom,
  isSpaceRoomDeck,
  openSpaceDeck,
  removeDeck,
  replaceDeck,
  resetDecksState,
  spaceDeckRoomOptions,
  spaceDeckRoomUser,
} from '../plugin/store';
import { DeckDoorRefusal, type DeckDoorAnswer } from '../collab/room';
import type { DeckRoom, DeckRoomError, DeckUser } from '../collab/presence';
import { splitViewUser } from '../collab/splitViewState';
import type { SpaceDeckRooms } from '../collab/spaceRooms';
import { deckSections } from '../plugin/sections';
import { clearDecks, deckById, listDecks } from '../registry/catalog';
import type { DeckSpec } from '../types';

// The room is joined from here in the store: the websocket is not opened in a test.
const joinDeckRoom = vi.hoisted(() => vi.fn());
vi.mock('../collab/room', async (original) => ({ ...(await original<typeof import('../collab/room')>()), joinDeckRoom }));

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
afterEach(() => {
  vi.unstubAllGlobals();
  configureSpaceDeckRooms(undefined);
  joinDeckRoom.mockReset();
});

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

type TestRoom = DeckRoom & {
  says: (event: 'synced' | 'readOnly', value: boolean) => void;
  closed: () => number;
};

/** A room as `joinDeckRoom` answers one, with nothing behind it. */
const roomOf = (synced: boolean, readOnly = false): TestRoom => {
  const told = { synced: new Set<(value: boolean) => void>(), readOnly: new Set<(value: boolean) => void>() };
  const errors = new Set<(error: DeckRoomError) => void>();
  let closed = 0;
  const room: TestRoom = {
    doc: new LoroDoc(),
    synced,
    readOnly,
    close: () => {
      closed += 1;
    },
    closed: () => closed,
    on: ((event: 'synced' | 'readOnly' | 'error', listener: never) => {
      const set = (event === 'error' ? errors : told[event]) as Set<unknown>;
      set.add(listener);
      return () => set.delete(listener);
    }) as DeckRoom['on'],
    says: (event, value) => {
      (room as { synced: boolean; readOnly: boolean })[event] = value;
      told[event].forEach((listener) => listener(value));
    },
    presence: { setLocal: () => undefined, peers: () => [], subscribe: () => () => undefined },
  };
  return room;
};

/** A room let go is left a moment later (a view mounted again keeps it): waited for, so the next test joins its own. */
const left = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

const ADA: DeckUser = { id: 'u-ada', name: 'Ada', color: '#8250df' };
const ID = 'space/01jdeck';

const answer = (access: 'view' | 'update', token = 'room-token'): DeckDoorAnswer => ({
  endpoint: 'wss://spacer.example/api/spacer/v1/sync/ws',
  kind: 'deck',
  token,
  access,
});

const roomsOf = (door: SpaceDeckRooms['door'], user: DeckUser | undefined = ADA): SpaceDeckRooms => ({
  source: 'datalayer',
  door,
  user: () => user,
});

describe('a deck of a space that has rooms', () => {
  it('opens in its room: the door asked once beside the read, the room joined as who is signed in', async () => {
    const door = vi.fn(async () => answer('update'));
    configureSpaceDeckRooms(roomsOf(door));
    const write = vi.fn(async () => undefined);
    const entry = await openSpaceDeck(request(write));
    expect(door).toHaveBeenCalledTimes(1);
    expect(door).toHaveBeenCalledWith('01JDECK');
    expect(entry.space).toMatchObject({ artifact: '01JDECK', saves: true, room: true });
    expect(isSpaceRoomDeck(entry)).toBe(true);
    expect(spaceDeckRoomUser(ID)).toEqual(ADA);
    // Opening wrote nothing to the space.
    expect(write).not.toHaveBeenCalled();

    const room = roomOf(true);
    joinDeckRoom.mockResolvedValue(room);
    const release = holdDeckRoom(ID);
    await vi.waitFor(() => expect(deckRoomStanding(ID)).toBe('joined'));
    // The first connection joins with what the door answered as the deck opened: the door is not asked again.
    expect(door).toHaveBeenCalledTimes(1);
    expect(joinDeckRoom).toHaveBeenCalledTimes(1);
    expect(joinDeckRoom.mock.calls[0][0]).toMatchObject({
      url: 'wss://spacer.example/api/spacer/v1/sync/ws',
      id: '01JDECK',
      user: ADA,
      readOnly: false,
    });
    // Its token is asked of the door: the answer it holds first, the door again at a reconnection.
    const token = joinDeckRoom.mock.calls[0][0].token as () => Promise<string>;
    expect(await token()).toBe('room-token');
    expect(door).toHaveBeenCalledTimes(1);
    expect(await token()).toBe('room-token');
    expect(door).toHaveBeenCalledTimes(2);

    // A change goes into the room, and the space's file is written from the room's deck.
    const changed = { ...SPEC, deck: { ...SPEC.deck, title: 'Q4 review' } } as DeckSpec;
    await replaceDeck(ID, { spec: changed });
    expect(write).toHaveBeenCalledTimes(1);
    expect((write.mock.calls[0] as unknown as [DeckSpec])[0].deck.title).toBe('Q4 review');
    expect(getDecksState().error).toBeUndefined();
    release();
    await left();
  });

  it('opens nothing when the door refuses, and says why', async () => {
    const refusal = new DeckDoorRefusal('This deck is not shared with you: its room is open to who may view or update it.', 403);
    configureSpaceDeckRooms(roomsOf(async () => Promise.reject(refusal)));
    const write = vi.fn(async () => undefined);
    await expect(openSpaceDeck(request(write))).rejects.toBe(refusal);
    // No copy stands in for the room.
    expect(deckById(ID)).toBeUndefined();
    expect(getDecksState().selected).not.toBe(ID);
    expect(write).not.toHaveBeenCalled();
  });

  it('asks no door when nobody is signed in', async () => {
    const door = vi.fn(async () => answer('update'));
    configureSpaceDeckRooms({ ...roomsOf(door), user: () => undefined });
    await expect(openSpaceDeck(request(async () => undefined))).rejects.toThrow(/Sign in to Datalayer/);
    expect(door).not.toHaveBeenCalled();
    expect(deckById(ID)).toBeUndefined();
  });

  it('is changed in its room or not at all: never as a copy written to the space', async () => {
    configureSpaceDeckRooms(roomsOf(async () => answer('update')));
    const write = vi.fn(async () => undefined);
    await openSpaceDeck(request(write));
    // Not in its room yet.
    await expect(replaceDeck(ID, { spec: SPEC })).rejects.toThrow(/edited in its room/);
    expect(write).not.toHaveBeenCalled();

    // A room that could not be joined: said, and still nothing written.
    joinDeckRoom.mockRejectedValue(new Error('The websocket was refused.'));
    const release = holdDeckRoom(ID);
    await vi.waitFor(() => expect(deckRoomStanding(ID)).toBe('failed'));
    await expect(replaceDeck(ID, { spec: SPEC })).rejects.toThrow(/could not be joined: The websocket was refused\./);
    expect(write).not.toHaveBeenCalled();
    release();
    await left();
  });

  it('is read only when the door answers view, and writes nothing to the space', async () => {
    configureSpaceDeckRooms(roomsOf(async () => answer('view')));
    const write = vi.fn(async () => undefined);
    await openSpaceDeck(request(write));
    const room = roomOf(true, true);
    joinDeckRoom.mockResolvedValue(room);
    const release = holdDeckRoom(ID);
    await vi.waitFor(() => expect(joinDeckRoom).toHaveBeenCalledTimes(1));
    expect(joinDeckRoom.mock.calls[0][0]).toMatchObject({ readOnly: true });
    await vi.waitFor(() => expect(deckRoomStanding(ID)).not.toBe('alone'));
    await expect(replaceDeck(ID, { spec: SPEC })).rejects.toThrow(/view only|joining its room/);
    expect(write).not.toHaveBeenCalled();
    release();
    await left();
  });

  it('writes nothing to the space while its room is away, and writes once it is back', async () => {
    configureSpaceDeckRooms(roomsOf(async () => answer('update')));
    const write = vi.fn(async () => undefined);
    await openSpaceDeck(request(write));
    const room = roomOf(true);
    joinDeckRoom.mockResolvedValue(room);
    const release = holdDeckRoom(ID);
    await vi.waitFor(() => expect(deckRoomStanding(ID)).toBe('joined'));

    room.says('synced', false);
    const changed = { ...SPEC, deck: { ...SPEC.deck, title: 'Away' } } as DeckSpec;
    await replaceDeck(ID, { spec: changed });
    // The others may be ahead: a deck that fell behind never replaces the space's file.
    expect(write).not.toHaveBeenCalled();
    expect(getDecksState().error).toMatch(/room is not reached/);

    room.says('synced', true);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect((write.mock.calls[0] as unknown as [DeckSpec])[0].deck.title).toBe('Away');
    await vi.waitFor(() => expect(getDecksState().error).toBeUndefined());
    release();
    await left();
  });

  it('gives the second side of a split view a door call and an identity of its own', async () => {
    const door = vi.fn(async () => answer('update', `token-${door.mock.calls.length}`));
    configureSpaceDeckRooms(roomsOf(door));
    await openSpaceDeck(request(async () => undefined));
    expect(door).toHaveBeenCalledTimes(1);
    const second = await spaceDeckRoomOptions(ID, splitViewUser);
    expect(door).toHaveBeenCalledTimes(2);
    expect(second).toMatchObject({
      url: 'wss://spacer.example/api/spacer/v1/sync/ws',
      id: '01JDECK',
      user: { ...ADA, id: 'u-ada#split-view' },
      readOnly: false,
    });
    expect(await (second.token as () => Promise<string>)()).toBe('token-2');
    // A refusal for the second side is said as the door said it.
    door.mockRejectedValueOnce(new DeckDoorRefusal('Your Datalayer session has ended: sign in again to open this deck.', 401));
    await expect(spaceDeckRoomOptions(ID, splitViewUser)).rejects.toThrow(/session has ended/);
  });

  it('opens a copy, as before, for a source that has no rooms', async () => {
    const door = vi.fn(async () => answer('update'));
    configureSpaceDeckRooms({ ...roomsOf(door), source: 'elsewhere' });
    const entry = await openSpaceDeck(request(async () => undefined));
    expect(door).not.toHaveBeenCalled();
    expect(isSpaceRoomDeck(entry)).toBe(false);
    expect(spaceDeckRoomUser(ID)).toBeUndefined();
  });
});
