/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The decks plugin's open deck and its room: the host says once how a deck
 * is edited with others (`configureDeckCollaboration`), and a deck on screen
 * holds its room: one room however many hold it, joined once, left with its
 * last holder, closed only when it was joined from here.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoroDoc } from 'loro-crdt';
import type { DeckSpec } from '../../types';
import type { DeckRoom, DeckRoomError, DeckRoomOptions } from '../presence';
import { deckById, deckId, registerDecks, unregisterDeck } from '../../registry/catalog';
import {
  configureDeckCollaboration,
  deckRoomOf,
  deckRoomStanding,
  getDecksState,
  holdDeckRoom,
  replaceDeck,
} from '../../plugin/store';

const joinDeckRoom = vi.hoisted(() => vi.fn());
vi.mock('../room', () => ({ joinDeckRoom }));

const deck = (count: number): DeckSpec => ({
  deck: { title: 'A deck', template: 'datalayer' },
  slides: Array.from({ length: count }, (_, at) => ({
    id: `slide-${at + 1}`,
    type: 'bullets' as const,
    title: `Slide ${at + 1}`,
    items: ['First point'],
  })),
});

type TestRoom = DeckRoom & {
  says: (event: 'synced' | 'readOnly', value: boolean) => void;
  closed: () => number;
};

const roomOf = (synced = false): TestRoom => {
  const told = { synced: new Set<(value: boolean) => void>(), readOnly: new Set<(value: boolean) => void>() };
  const errors = new Set<(error: DeckRoomError) => void>();
  let closed = 0;
  const room: TestRoom = {
    doc: new LoroDoc(),
    synced,
    readOnly: false,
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
      told[event].forEach(listener => listener(value));
    },
    presence: { setLocal: () => undefined, peers: () => [], subscribe: () => () => undefined },
  };
  return room;
};

const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 5));

describe('the open deck of the plugin and its room', () => {
  const entry = { collection: 'rooms', slug: 'held', spec: deck(2), source: 'server' as const };
  const id = deckId(entry);

  afterEach(() => {
    configureDeckCollaboration(undefined);
    unregisterDeck(id);
    joinDeckRoom.mockReset();
  });

  it('joins the room the host answers, once, changes the deck once it is there, and leaves with its last holder', async () => {
    registerDecks([entry]);
    const room = roomOf();
    const resolver = vi.fn(async () => room);
    configureDeckCollaboration(resolver);
    expect(deckRoomStanding(id)).toBe('alone');

    const first = holdDeckRoom(id);
    const second = holdDeckRoom(id);
    expect(deckRoomStanding(id)).toBe('joining');
    await vi.waitFor(() => expect(deckRoomOf(id)).toBe(room));
    // Asked once, for this deck, however many hold it.
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver.mock.calls[0]).toMatchObject([{ id, slug: 'held', source: 'server' }]);

    // Not synced: the room may still bring its deck. Nothing is changed meanwhile.
    expect(deckRoomStanding(id)).toBe('joining');
    await expect(replaceDeck(id, { spec: deck(3) })).rejects.toThrow('joining its room');
    room.says('synced', true);
    // The room was empty: seeded with the catalog's deck, which is the room's from now on.
    expect(deckRoomStanding(id)).toBe('joined');
    await replaceDeck(id, { spec: deck(3) });
    expect(deckById(id)?.spec.slides).toHaveLength(3);
    // The server's word changes: the deck is read only here.
    room.says('readOnly', true);
    expect(deckRoomStanding(id)).toBe('view');
    room.says('readOnly', false);

    first();
    first();
    await tick();
    expect(deckRoomOf(id)).toBe(room);
    second();
    await tick();
    expect(deckRoomOf(id)).toBeUndefined();
    expect(deckRoomStanding(id)).toBe('alone');
    // A room the host joined is the host's to close.
    expect(room.closed()).toBe(0);
  });

  it('joins a room from what it takes, one websocket, and closes it when the deck goes', async () => {
    registerDecks([entry]);
    const room = roomOf(true);
    joinDeckRoom.mockResolvedValue(room);
    const options: DeckRoomOptions = {
      url: 'ws://rooms.example/api/spacer/v1/sync/ws',
      id,
      token: 'token',
      user: { id: 'u-ada', name: 'Ada', color: '#8250df' },
    };
    configureDeckCollaboration(() => options);
    const release = holdDeckRoom(id);
    const again = holdDeckRoom(id);
    await vi.waitFor(() => expect(deckRoomStanding(id)).toBe('joined'));
    expect(joinDeckRoom).toHaveBeenCalledTimes(1);
    expect(joinDeckRoom).toHaveBeenCalledWith(options);
    release();
    again();
    await tick();
    expect(deckRoomOf(id)).toBeUndefined();
    expect(room.closed()).toBe(1);
  });

  it('leaves alone a deck the host gives no room, and says a room that could not be joined', async () => {
    registerDecks([entry]);
    configureDeckCollaboration(() => undefined);
    const release = holdDeckRoom(id);
    await tick();
    expect(deckRoomOf(id)).toBeUndefined();
    release();
    await tick();
    expect(deckRoomStanding(id)).toBe('alone');

    configureDeckCollaboration(async () => {
      throw new Error('The door of the deck answered 503.');
    });
    const failed = holdDeckRoom(id);
    await vi.waitFor(() => expect(deckRoomStanding(id)).toBe('failed'));
    expect(getDecksState().error).toContain('The door of the deck answered 503.');
    failed();
    // Opened again: asked again.
    const room = roomOf(true);
    configureDeckCollaboration(() => room);
    const retried = holdDeckRoom(id);
    await vi.waitFor(() => expect(deckRoomStanding(id)).toBe('joined'));
    retried();
    await tick();
  });
});
