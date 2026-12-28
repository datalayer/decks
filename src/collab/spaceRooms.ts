/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The rooms of the decks of a space: what a host gives the decks plugin
 * (`spaces`) for a deck opened from the reader's spaces to be edited in its
 * room, with whoever else has it open, and the Datalayer one.
 *
 * A deck of a Datalayer space has a `deck` room on Spacer, behind the door
 * the Datalayer editor asks: `GET <spacer>/api/spacer/v1/sync/deck/<deck uid>`
 * as the person signed in, answered as every door answers
 * (`deckRoomOptionsOf` reads it). Somebody the deck is shared with to view
 * joins read-only; somebody who may update it joins as an editor; anybody
 * else is refused, said.
 *
 * What it costs: nothing until a deck of a space is opened; then one call
 * per connection (and one more by the room at each reconnection).
 *
 * Nothing of a room is loaded here.
 *
 * @module collab/spaceRooms
 */

import type { DeckUser } from './presence';
import { DeckDoorRefusal, deckRoomOptionsOf, type DeckDoorAnswer } from './room';

/** What a host gives the decks plugin for the decks of a space to be rooms. */
export type SpaceDeckRooms = {
  /** Whose artifacts these rooms are: the `source` of an artifact handed to the opener. */
  source: string;
  /** The door of a deck's room, by the deck's id in its space: its answer, the endpoint an address. */
  door: (artifact: string) => Promise<DeckDoorAnswer>;
  /** Who the person signed in is in a room, read when a deck opens; none: nobody is. */
  user: () => DeckUser | undefined;
};

/** The source of the Datalayer spaces, as the spaces plugin names it. */
export const DATALAYER_SOURCE = 'datalayer';

/** The Datalayer session a host reads its rooms with, each read when a door is asked. */
export type DatalayerRoomsSession = {
  /** Spacer's origin. */
  spacerUrl: () => string | undefined;
  /** The token of the person signed in. */
  token: () => string | undefined;
  /** Who they are in a room. */
  user: () => DeckUser | undefined;
  /** Told when Spacer says the session has ended (401). */
  signedOut?: () => void;
};

/** The door of a deck's room on Spacer. */
export const datalayerDeckRoomDoorUrl = (spacerUrl: string, artifact: string): string =>
  `${spacerUrl.replace(/\/+$/, '')}/api/spacer/v1/sync/deck/${encodeURIComponent(artifact)}`;

/** What a refusal of Spacer's door means, in a sentence. */
const refusalOf = (status: number, said: string): DeckDoorRefusal => {
  switch (status) {
    case 401:
      return new DeckDoorRefusal('Your Datalayer session has ended: sign in again to open this deck.', 401);
    case 403:
      return new DeckDoorRefusal('This deck is not shared with you: its room is open to who may view or update it.', 403);
    case 404:
      return new DeckDoorRefusal('This deck is no longer in its space, or has no room to be edited in.', 404);
    default:
      return new DeckDoorRefusal(`The room of this deck was refused (${status})${said ? `: ${said}` : '.'}`, status);
  }
};

/**
 * The rooms of the decks of the Datalayer spaces, for the person the session
 * says is signed in. A door that refuses rejects with a `DeckDoorRefusal`
 * saying why; one that cannot be reached, or that answers no deck room,
 * says so.
 */
export const datalayerDeckRooms = (session: DatalayerRoomsSession): SpaceDeckRooms => ({
  source: DATALAYER_SOURCE,
  user: session.user,
  door: async artifact => {
    const token = session.token()?.trim();
    if (!token) {
      throw new DeckDoorRefusal('Sign in to Datalayer to open this deck in its room.', 401);
    }
    const spacerUrl = session.spacerUrl()?.trim();
    if (!spacerUrl) {
      throw new Error('This page was given no address for the Datalayer spaces: the room of this deck cannot be found.');
    }
    const address = datalayerDeckRoomDoorUrl(spacerUrl, artifact);
    let response: Response;
    try {
      response = await fetch(address, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    } catch (error) {
      throw new Error(`The room of this deck cannot be reached: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      const said = (await response.json().catch(() => ({}))) as { detail?: unknown; message?: unknown };
      if (response.status === 401) {
        session.signedOut?.();
      }
      throw refusalOf(response.status, String(said.detail ?? said.message ?? ''));
    }
    const answer = (await response.json().catch(() => null)) as Partial<DeckDoorAnswer> | null;
    // Checked as every door's answer is: a deck's, with an access and a token, its endpoint an address.
    const { url, token: roomToken, readOnly } = deckRoomOptionsOf(answer, {
      id: artifact,
      user: { id: '', name: '', color: '' },
      door: address,
    });
    return { endpoint: url, kind: 'deck', token: roomToken as string, access: readOnly ? 'view' : 'update' };
  },
});
