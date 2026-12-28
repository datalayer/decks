/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck's room, in React: the seam between the views of a deck and what
 * they are given to be edited with others (`collaboration`: a room the host
 * joined, or what it takes to join one).
 *
 * Nothing here needs Loro until a room is given: the session (and with it
 * the binding and `loro-crdt`) is loaded when the first room is, and
 * `@datalayer/loro-sync` when the first room is joined from here.
 *
 * What redraws: a hook that reads the deck (`useDeckSessionState`) is not
 * redrawn when somebody moves, and one that reads people (`useDeckCollaborators`,
 * `useSlideCollaborators`, `useTextEditor`) is not redrawn when the deck
 * changes, nor when somebody moves elsewhere than where it looks.
 *
 * @module collab/react
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { SpecPath } from '../textEdit';
import type { DeckSpec } from '../types';
import {
  isDeckRoom,
  type DeckCollaborationSource,
  type DeckCollaborator,
  type DeckRoom,
  type DeckRoomOptions,
} from './presence';
import type { DeckCollaboration, DeckCollaborationState } from './session';

const NOTHING: DeckCollaborationState = Object.freeze({
  spec: undefined,
  canUndo: false,
  canRedo: false,
  synced: false,
  readOnly: true,
});
const NOBODY: readonly DeckCollaborator[] = Object.freeze([]);
const noSubscription = (): (() => void) => () => undefined;
const nothing = (): DeckCollaborationState => NOTHING;
const nobody = (): readonly DeckCollaborator[] => NOBODY;
const noOne = (): DeckCollaborator | undefined => undefined;

/**
 * THE SEAM WITH THE TRANSPORT. A room of `@datalayer/loro-sync` becomes a
 * deck's session here, and nowhere else: `DeckEditor`, `DeckView` and the
 * plugin's store are all given the room and come through
 * `deckCollaborationOf`.
 */
export const loadDeckCollaboration = (room: DeckRoom): Promise<DeckCollaboration> =>
  import('./session').then(({ deckCollaborationOf }) => deckCollaborationOf(room));

/**
 * The room of `source`: the room itself when the host joined it; else the
 * room joined from here for as long as the component is mounted and the
 * address (`url`, `id`) stays the same, and closed after. One websocket per
 * address. `undefined` with no source, and until the room is joined.
 */
export const useJoinedDeckRoom = (source: DeckCollaborationSource | undefined): DeckRoom | undefined => {
  const given: DeckRoom | undefined = source && isDeckRoom(source) ? source : undefined;
  const options: DeckRoomOptions | undefined = source && !isDeckRoom(source) ? source : undefined;
  const latest = useRef(options);
  latest.current = options;
  const address = options ? `${options.url}\n${options.id}` : undefined;
  const [joined, setJoined] = useState<{ address: string; room: DeckRoom } | undefined>();
  const [failure, setFailure] = useState<unknown>();
  useEffect(() => {
    const wanted = latest.current;
    if (!address || !wanted) {
      return undefined;
    }
    let left = false;
    let room: DeckRoom | undefined;
    void import('./room')
      // Not connected until it is known the component stayed: a mount undone at once opens no socket.
      .then(({ joinDeckRoom }) => joinDeckRoom({ ...wanted, connect: false }))
      .then(
        made => {
          if (left) {
            made.close();
            return;
          }
          room = made;
          if (wanted.connect !== false) {
            made.connect();
          }
          setJoined({ address, room: made });
        },
        error => {
          if (!left) {
            setFailure(error);
          }
        },
      );
    return () => {
      left = true;
      room?.close();
    };
  }, [address]);
  if (failure) {
    throw failure;
  }
  return given ?? (joined && joined.address === address ? joined.room : undefined);
};

/** The session of `room`, held while the component is mounted; `undefined` with no room, and until it is loaded. */
export const useDeckSession = (room: DeckRoom | undefined): DeckCollaboration | undefined => {
  const [session, setSession] = useState<DeckCollaboration | undefined>();
  const [failure, setFailure] = useState<unknown>();
  useEffect(() => {
    if (!room) {
      return undefined;
    }
    let mounted = true;
    let held: DeckCollaboration | undefined;
    loadDeckCollaboration(room).then(
      loaded => {
        if (mounted) {
          held = loaded;
          loaded.retain();
          setSession(loaded);
        }
      },
      error => {
        if (mounted) {
          setFailure(error);
        }
      },
    );
    return () => {
      mounted = false;
      held?.release();
    };
  }, [room]);
  if (failure) {
    throw failure;
  }
  return session && session.room === room ? session : undefined;
};

/** What a session's deck is now, followed: the same object until it changes. Not redrawn when somebody moves. */
export const useDeckSessionState = (session: DeckCollaboration | undefined): DeckCollaborationState =>
  useSyncExternalStore<DeckCollaborationState>(
    session ? session.subscribe : noSubscription,
    session ? () => session.state() : nothing,
    nothing,
  );

/** A deck held by a room: what `DeckView` is given as `spec` and `onSpecChange`, and an editor as its history. */
export type DeckCollaborationHandle = {
  /** The room: what `DeckView` is given as `collaboration`. `undefined` until it is joined. */
  room?: DeckRoom;
  /** The deck, or `undefined` while the room is joined, or holds no deck yet. */
  spec?: DeckSpec;
  /** The deck changed here: into the room, as the few operations that make the change. */
  change: (next: DeckSpec) => DeckSpec;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** The person may read the deck, not change it: the room said `view`, or is not joined yet. */
  readOnly: boolean;
  /** The room holds what the server holds: false while it joins and while the connection is lost. */
  synced: boolean;
  /** Why the room stopped for good, when it did. */
  problem?: string;
};

/**
 * The deck of a room, live: `source` is a room the host joined, or what it
 * takes to join one (joined here, for as long as the component is mounted).
 * `seed` is the deck an empty room starts from (the one the host loaded):
 * written once the room is synced and still holds none, by whoever may
 * write.
 */
export const useDeckCollaboration = (
  source: DeckCollaborationSource | undefined,
  options: { seed?: DeckSpec } = {},
): DeckCollaborationHandle => {
  const room = useJoinedDeckRoom(source);
  const session = useDeckSession(room);
  const state = useDeckSessionState(session);
  const { seed } = options;
  useEffect(() => {
    if (session && seed) {
      // Kept by the session until the room is synced, and dropped if a deck arrives first.
      session.seed(seed);
    }
  }, [session, seed]);
  return useMemo(() => {
    const handle: DeckCollaborationHandle = {
      room: session ? room : undefined,
      spec: state.spec,
      change: (next: DeckSpec) => {
        if (!session) {
          throw new Error('The deck is not in its room yet.');
        }
        // Made from the deck this render drew: what arrived since is kept.
        return session.change(next, state.spec);
      },
      undo: () => session?.undo(),
      redo: () => session?.redo(),
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      readOnly: state.readOnly,
      synced: state.synced,
    };
    if (state.problem) {
      handle.problem = state.problem;
    }
    return handle;
  }, [room, session, state]);
};

/** The session of the deck drawn around a component: `DeckView` provides it when it is given a room. */
export const DeckCollaborationContext = createContext<DeckCollaboration | undefined>(undefined);

/** The session of `room` when one is given, else the one of the deck drawn around the component. */
export const useDeckSessionAround = (room?: DeckRoom): DeckCollaboration | undefined => {
  const around = useContext(DeckCollaborationContext);
  const own = useDeckSession(room);
  return room ? own : around;
};

/** The others of a session: the same array until one of them changes. */
export const useSessionCollaborators = (session: DeckCollaboration | undefined): readonly DeckCollaborator[] =>
  useSyncExternalStore<readonly DeckCollaborator[]>(
    session ? session.subscribe : noSubscription,
    session ? session.collaborators : nobody,
    nobody,
  );

/**
 * The others on a deck, each with the slide they are on (`detail`: `Slide
 * 3`), ready for `Collaborators` of `@datalayer/primer-addons`. Inside a
 * `DeckView` given a room it needs no argument; a host's header gives it the
 * room. Nobody, with no room.
 */
export const useDeckCollaborators = (room?: DeckRoom): readonly DeckCollaborator[] =>
  useSessionCollaborators(useDeckSessionAround(room));

/** What says where the others are: a session, or anything that answers as one. */
export type DeckPeople = Pick<DeckCollaboration, 'subscribe' | 'onSlide' | 'editorOf'>;

/** The others on the slide at the 0-based `index`: redrawn only when one of them comes, goes or changes. */
export const useSlideCollaborators = (people: DeckPeople | undefined, index: number): readonly DeckCollaborator[] =>
  useSyncExternalStore<readonly DeckCollaborator[]>(
    people ? people.subscribe : noSubscription,
    people ? () => people.onSlide(index) : nobody,
    nobody,
  );

/** Who else is editing the text at `path` (`slides.2.title`): redrawn only when that changes. */
export const useTextEditor = (
  people: Pick<DeckPeople, 'subscribe' | 'editorOf'> | undefined | null,
  path: string | undefined,
): DeckCollaborator | undefined =>
  useSyncExternalStore<DeckCollaborator | undefined>(
    people ? people.subscribe : noSubscription,
    people && path !== undefined ? () => people.editorOf(path) : noOne,
    noOne,
  );

/**
 * Publish where the person here is (the slide on screen, by its 0-based
 * `index` and its `slide` id, so that a slide moved under the reader is
 * published again; the text being edited; whether the window has the
 * focus), only when it changes. Answers how a text says it is being
 * edited: a path from the deck's root, or `undefined` when it stops.
 * It reads nobody: the view that calls it is not redrawn when somebody moves.
 */
export const useDeckPresence = (
  session: DeckCollaboration | undefined,
  index: number,
  slide: string | undefined,
): ((path: SpecPath | undefined) => void) => {
  const [editing, setEditing] = useState<SpecPath | undefined>();
  useEffect(() => {
    session?.select(index, editing, slide);
  }, [session, index, slide, editing]);
  useEffect(() => {
    if (!session || typeof window === 'undefined') {
      return undefined;
    }
    const look = () => session.focus(document.visibilityState !== 'hidden' && document.hasFocus());
    look();
    window.addEventListener('focus', look);
    window.addEventListener('blur', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      window.removeEventListener('blur', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [session]);
  const last = useRef<string | undefined>(undefined);
  return useCallback((path: SpecPath | undefined) => {
    const key = path?.join('.');
    if (key !== last.current) {
      last.current = key;
      setEditing(path);
    }
  }, []);
};
