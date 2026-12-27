/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Joining a deck's room: the one place `@datalayer/loro-sync` is called.
 *
 * The room is at `<url>/deck/<id>?token=`: one websocket for as long as the
 * deck is open, whatever is edited in it. Where the base and the token come
 * from is the host's: a door (`GET …/sync/deck/{id}`) answers them, in the
 * cloud and in the local decks server alike, and `deckRoomOptionsOf` turns
 * that answer into what `joinDeckRoom` takes.
 *
 * `@datalayer/loro-sync` is imported when the first room is joined, not
 * before: a deck read alone loads none of it.
 *
 * @module collab/room
 */

import type { Room } from '@datalayer/loro-sync';
import type { DeckRoom, DeckRoomOptions, DeckUser } from './presence';

/** The kind of room a deck is edited in. */
const KIND = 'deck';

/** A room joined from here: a `DeckRoom`, and how to connect one joined with `connect: false`. */
export type JoinedDeckRoom = DeckRoom & { connect(): void };

/**
 * Join the room of a deck. It connects at once and reconnects by itself;
 * whoever joined it closes it (`room.close()`).
 */
export const joinDeckRoom = async (options: DeckRoomOptions): Promise<JoinedDeckRoom> => {
  if (!options.url || !options.id) {
    throw new Error("A deck's room needs its address: `url` and `id`.");
  }
  const { joinRoom } = await import('@datalayer/loro-sync');
  const room: Room<'deck'> = joinRoom({ ...options, kind: KIND });
  return room;
};

/** What a door answers for a deck: where its room is, and what the person may do in it. */
export type DeckDoorAnswer = {
  /**
   * The base of the room's address, up to and excluding `/deck/<id>`: an
   * absolute `ws(s)://` address, or a path on the door's own host
   * (`/api/spacer/v1/sync/ws`).
   */
  endpoint: string;
  kind: string;
  token: string;
  access: 'update' | 'view';
};

/**
 * A door that answered an error: what it said, and its HTTP status, for a
 * host that words each refusal itself (not shared, signed out, gone).
 */
export class DeckDoorRefusal extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DeckDoorRefusal';
    this.status = status;
  }
}

/**
 * What it takes to join the room a door answered for the deck `id`. Refuses
 * an answer that is not a deck's. `door` is the address the door was asked
 * at: an endpoint that is a path is on the door's host (http gives ws, https
 * wss), and is refused when no `door` says which host that is. `token`, when the host gives one, is used
 * in place of the answer's: a function that asks the door again, so a token
 * that expired is renewed when the room reconnects (and at no other time).
 */
export const deckRoomOptionsOf = (
  answer: unknown,
  room: { id: string; user: DeckUser; door?: string; token?: DeckRoomOptions['token'] },
): DeckRoomOptions => {
  const door = answer as Partial<DeckDoorAnswer> | null;
  if (!door || typeof door !== 'object' || typeof door.endpoint !== 'string' || !door.endpoint) {
    throw new Error('The door did not answer where the room is.');
  }
  if (door.kind !== KIND) {
    throw new Error(`The door answered a ${String(door.kind)}, not a deck.`);
  }
  if (door.access !== 'update' && door.access !== 'view') {
    throw new Error(`The door answered an access this deck does not know: ${String(door.access)}.`);
  }
  if (room.token === undefined && typeof door.token !== 'string') {
    throw new Error('The door answered no token.');
  }
  return {
    url: roomBaseOf(door.endpoint, room.door),
    id: room.id,
    token: room.token ?? door.token,
    user: room.user,
    readOnly: door.access === 'view',
  };
};

/** The websocket base a door's endpoint names: itself when absolute, on the door's host when a path. */
const roomBaseOf = (endpoint: string, door: string | undefined): string => {
  if (/^wss?:\/\//.test(endpoint)) {
    return endpoint;
  }
  if (!endpoint.startsWith('/') || endpoint.startsWith('//')) {
    throw new Error(`The door answered an endpoint that is neither a ws(s) address nor a path: ${endpoint}.`);
  }
  if (!door) {
    throw new Error('The door answered a path: say which address the door was asked at (`door`).');
  }
  const asked = new URL(door);
  if (asked.protocol !== 'http:' && asked.protocol !== 'https:') {
    throw new Error(`A door is asked over http(s), not ${asked.protocol}`);
  }
  return `${asked.protocol === 'https:' ? 'wss' : 'ws'}://${asked.host}${endpoint}`;
};
