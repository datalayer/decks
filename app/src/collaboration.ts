/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Decks edited with others, in this application: the open deck joins the
 * room the server keeps for it.
 *
 * The path is the cloud's: a door (`GET <door>/deck/<id>`) answers where the
 * room is and with which token (`{ endpoint, kind, token, access }`), and
 * the decks plugin joins it (`configurePlugin(DecksPlugin, { collaboration })`).
 * Only the door differs: here it is this server's, which asks nobody who
 * the person is.
 *
 * Who the person is, locally: the name the server was started with (the
 * operating system's user, or `decks server --name`), which `?as=<name>` in
 * the address replaces for this browser from then on; and this browser, so
 * that two browsers on one server are two people, and two tabs of one
 * browser one person. Their colour is made from both, so it stays the same.
 */

import { collaboratorColor } from '@datalayer/primer-addons';
import { deckRoomOptionsOf, type DeckUser } from '@datalayer/decks/collab';
import type { DeckCollaborationResolver } from '@datalayer/decks/plugin';

/** What the server says of collaboration at `/config`. */
export type DecksCollaborationConfig = {
  /** The door's path on this server: a deck's is at `<door>/deck/<id>`. */
  door: string;
  /** Who the server takes the person for: the operating system's user, or the name it was started with. */
  identity: { id: string; name: string };
};

/** Read what `/config` says of collaboration: nothing when the server serves none, and a failure when it cannot be read. */
export const readDecksCollaboration = (value: unknown): DecksCollaborationConfig | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }
  const { door, identity } = value as Partial<DecksCollaborationConfig>;
  if (typeof door !== 'string' || !door.startsWith('/') || typeof identity?.id !== 'string' || typeof identity.name !== 'string') {
    throw new Error('The server describes a collaboration this page cannot read.');
  }
  return { door, identity: { id: identity.id, name: identity.name } };
};

const DEVICE_KEY = 'datalayer-decks-device';
const NAME_KEY = 'datalayer-decks-name';

/** The person here: the server's identity, this browser's, and the name they chose (`?as=`). */
export const localDeckUser = (identity: DecksCollaborationConfig['identity']): DeckUser => {
  const storage = window.localStorage;
  let device = storage.getItem(DEVICE_KEY);
  if (!device) {
    device = Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => byte.toString(16).padStart(2, '0')).join('');
    storage.setItem(DEVICE_KEY, device);
  }
  const asked = new URLSearchParams(window.location.search).get('as')?.trim();
  if (asked) {
    storage.setItem(NAME_KEY, asked.slice(0, 64));
  }
  const id = `${identity.id}/${device}`;
  return { id, name: storage.getItem(NAME_KEY) || identity.name, color: collaboratorColor(id) };
};

/**
 * How a deck of this server is edited with others: its door is asked when
 * the deck opens, and again each time the room reconnects (a server started
 * again gives another token, and a token may have expired), never for an edit. The bundled examples and
 * the decks of a space have no room here. `user` is who joins: the person
 * here, or their second connection in a split view (`splitViewUser`).
 */
export const localDeckCollaboration = (
  backendUrl: string,
  config: DecksCollaborationConfig,
  user: DeckUser = localDeckUser(config.identity),
): DeckCollaborationResolver => {
  return async deck => {
    if (deck.source !== 'server') {
      return undefined;
    }
    // The backend may be this page's own host (an empty base): the door's address is then the page's.
    const address = `${new URL(backendUrl || '/', window.location.href).origin}${config.door}/deck/${deck.id.split('/').map(encodeURIComponent).join('/')}`;
    const ask = async (): Promise<unknown> => {
      const response = await fetch(address, { headers: { Accept: 'application/json' } });
      if (!response.ok) {
        throw new Error(`The door of the deck ${deck.id} answered ${response.status}.`);
      }
      return response.json();
    };
    // The answer that said where the room is also carries the first connection's token.
    let first: unknown | undefined = await ask();
    return deckRoomOptionsOf(first, {
      id: deck.id,
      user,
      door: address,
      token: async () => {
        const answer = first ?? (await ask());
        first = undefined;
        return deckRoomOptionsOf(answer, { id: deck.id, user, door: address }).token as string;
      },
    });
  };
};
