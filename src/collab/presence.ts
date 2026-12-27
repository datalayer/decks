/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Who else is in a deck's room, and where: the shapes a deck exchanges with
 * the room it is given. The room itself (the websocket, the presence store)
 * is `@datalayer/loro-sync`'s: `joinRoom({ kind: 'deck', … })` answers a
 * `DeckRoom`. A deck names only what it uses of it.
 *
 * @module collab/presence
 */

import type { LoroDoc } from 'loro-crdt';
import type { JoinRoomOptions } from '@datalayer/loro-sync';

/**
 * Where a person is in a deck: the slide they are on, by its id, and the
 * text they are editing in it, as its path from the slide (`['title']`,
 * `['items', 2, 'detail']`): a slide moved by somebody else keeps its id,
 * and the path its meaning.
 */
export type DeckSelection = {
  slide: string;
  path?: (string | number)[];
};

/** What a deck publishes of the person here. */
export type DeckPresenceValue = {
  selection: DeckSelection | null;
  focused: boolean;
};

/** Somebody else in the room, as the room tells it: one entry per person, whatever their tabs. */
export type RoomCollaborator = {
  id: string;
  name: string;
  color: string;
  avatarUrl?: string;
  peerIds: readonly (string | number | bigint)[];
  /** What they published: a `DeckSelection` in a deck's room. */
  selection: unknown;
  focused: boolean;
};

/** The presence of a room: this person's, published; the others', read and followed. */
export type DeckRoomPresence = {
  /** Throttled by the room: the last value always goes out. */
  setLocal(value: { selection?: DeckSelection | null; focused?: boolean }): void;
  peers(): RoomCollaborator[];
  subscribe(listener: () => void): () => void;
};

/** What a room says went wrong; `fatal` when it stopped for good (refused, no token, another kind). */
export type DeckRoomError = { code: string; message: string; fatal: boolean };

/**
 * A room a deck is edited in with others: what a deck uses of a `Room` of
 * `@datalayer/loro-sync`. `synced` and `readOnly` are the room's word at the
 * moment they are read, and `on` tells when they change: a room is joined
 * before the server said either.
 */
export type DeckRoom = {
  readonly doc: LoroDoc;
  readonly presence: DeckRoomPresence;
  /** The room holds what the server holds, and the server what the room holds. */
  readonly synced: boolean;
  /** The person may read the deck, not change it (the server's WELCOME said `view`). */
  readonly readOnly: boolean;
  on(event: 'synced' | 'readOnly', listener: (value: boolean) => void): () => void;
  on(event: 'error', listener: (error: DeckRoomError) => void): () => void;
  close(): void;
};

/** Who the person here is, for the others: the same for every tab and device of one person. */
export type DeckUser = JoinRoomOptions<'deck'>['user'];

/**
 * What it takes to join a deck's room: `joinRoom`'s options without the
 * kind (a deck), the seed (the deck is seeded by its binding) and the
 * document (the room's own). `url` is the base: the room is at
 * `<url>/deck/<id>?token=`.
 */
export type DeckRoomOptions = Omit<JoinRoomOptions<'deck'>, 'kind' | 'seed' | 'doc'>;

/**
 * The one thing a deck is given to be edited with others: a room the host
 * joined (and closes), or what it takes to join one (joined when the deck
 * mounts, left when it goes). Absent, the deck is the person's alone.
 */
export type DeckCollaborationSource = DeckRoom | DeckRoomOptions;

/**
 * Somebody else on a deck, ready for the `Collaborators` component of
 * `@datalayer/primer-addons`: `detail` says the slide they are on.
 */
export type DeckCollaborator = {
  id: string;
  name: string;
  color: string;
  avatarUrl?: string;
  focused: boolean;
  /** `Slide 3`; empty while they are on no slide of the deck. */
  detail: string;
  /** The 0-based position of the slide they are on, or -1. */
  index: number;
  /** The text they are editing, as its path from the deck's root (`slides.2.title`), when they are. */
  editing?: string;
};

/** Whether `source` is a room already joined, rather than what it takes to join one. */
export const isDeckRoom = (source: DeckCollaborationSource): source is DeckRoom =>
  typeof (source as DeckRoom).on === 'function' && 'doc' in source;

/** Whether what a peer published is a place in a deck. */
export const isDeckSelection = (value: unknown): value is DeckSelection =>
  value !== null &&
  typeof value === 'object' &&
  typeof (value as DeckSelection).slide === 'string' &&
  ((value as DeckSelection).path === undefined || Array.isArray((value as DeckSelection).path));

/** A path, as one string: what two paths are compared by. */
export const pathKey = (path: readonly (string | number)[]): string => path.join('.');
