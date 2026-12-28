/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck edited in a room: the binding of its document, its history, and
 * the presence of the people on it, as one object a view subscribes to.
 *
 * One per room, shared by whatever shows the deck (the editor, the view,
 * the plugin's store): `deckCollaborationOf(room)`.
 *
 * It follows the room: a room is joined before the server said whether it
 * may be written (`readOnly`) and before its deck arrived (`synced`), so
 * the session is told both and says them in its state.
 *
 * Two things change here and they are kept apart, so that each redraws only
 * what shows it: the deck (`state()`: the deck, its history, the room's
 * word) and the people (`collaborators()`, `onSlide()`, `editorOf()`). Each
 * answers the same object until it changes, which is what
 * `useSyncExternalStore` needs to leave alone a view that shows the other.
 *
 * @module collab/session
 */

import type { DeckSpec } from '../types';
import type { SpecPath } from '../textEdit';
import { DeckBinding } from './binding';
import {
  isDeckSelection,
  pathKey,
  type DeckCollaborator,
  type DeckRoom,
  type DeckSelection,
} from './presence';

/** The origins of the room's own commits (its `meta`): never a step of the person's undo. */
const ROOM_ORIGIN_PREFIX = 'sync-';

/** What a deck's room is at one moment. The same object until something of it changes. */
export type DeckCollaborationState = {
  /** The deck, or `undefined` while the room holds none yet. */
  spec?: DeckSpec;
  canUndo: boolean;
  canRedo: boolean;
  /** The room holds what the server holds. False while it joins, and while the connection is lost. */
  synced: boolean;
  /** The person may read the deck, not change it. */
  readOnly: boolean;
  /** Why the room stopped for good (refused, another kind), when it did. */
  problem?: string;
};

const NOBODY: readonly DeckCollaborator[] = Object.freeze([]);

export class DeckCollaboration {
  readonly room: DeckRoom;
  readonly binding: DeckBinding;
  readonly #listeners = new Set<() => void>();
  readonly #unsubscribe: (() => void)[] = [];
  #state: DeckCollaborationState;
  #people: readonly DeckCollaborator[] = NOBODY;
  #onSlide = new Map<number, readonly DeckCollaborator[]>();
  #editing = new Map<string, DeckCollaborator>();
  #problem?: string;
  /** The deck an empty room starts from, until the room has one. */
  #offered?: DeckSpec;
  #published?: string;
  #selection: DeckSelection | null = null;
  #focused = true;
  #holders = 0;
  #disposed = false;

  constructor(room: DeckRoom) {
    this.room = room;
    this.binding = new DeckBinding(room.doc, {
      readOnly: room.readOnly,
      onRemote: () => this.#changed(true),
      undoExcludeOriginPrefixes: [ROOM_ORIGIN_PREFIX],
    });
    this.#state = this.#read();
    this.#place(this.#collaborators(NOBODY));
    this.#unsubscribe.push(
      room.presence.subscribe(() => this.#changed(true)),
      // The server's answer, when it comes and when it changes.
      room.on('readOnly', () => {
        this.binding.readOnly = room.readOnly;
        this.#seedIfDue();
        this.#changed(false);
      }),
      room.on('synced', () => {
        // At once: the less time an empty room stays empty, the less often two people seed it.
        this.#seedIfDue();
        this.#changed(false);
      }),
      room.on('error', error => {
        if (error.fatal) {
          this.#problem = error.message;
          this.#changed(false);
        }
      }),
    );
  }

  get readOnly(): boolean {
    return this.binding.readOnly;
  }

  /** What the room is now: the same object until it changes. */
  state(): DeckCollaborationState {
    return this.#state;
  }

  /** Told when the deck or the people changed. An arrow: handed as it is to `useSyncExternalStore`. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** The others on the deck. The same array until one of them changes. */
  readonly collaborators = (): readonly DeckCollaborator[] => this.#people;

  /** The others on the slide at the 0-based `index`. The same array until one of them comes, goes or changes. */
  readonly onSlide = (index: number): readonly DeckCollaborator[] => this.#onSlide.get(index) ?? NOBODY;

  /** Who else is editing the text at `path` (from the deck's root, joined with dots: `slides.2.title`). */
  readonly editorOf = (path: string): DeckCollaborator | undefined => this.#editing.get(path);

  /**
   * The deck an empty room starts from. The first person in seeds the room:
   * now when the room is synced, holds no deck and may be written; else at
   * the moment it becomes so (a room is not synced yet when it is joined,
   * and its deck may still arrive). Never in a room that has a deck, nor
   * before the sync, when an empty document only means nothing arrived yet.
   * Two people who arrive in the same instant may both seed: the room then
   * keeps one deck, the same for everybody (see `binding.ts`).
   */
  seed(spec: DeckSpec): void {
    if (this.binding.seeded) {
      return;
    }
    this.#offered = spec;
    if (this.#seedIfDue()) {
      this.#changed(false);
    }
  }

  /**
   * The deck changed here: into the room. `from` is the deck `next` was made
   * from (the one a view had drawn), the room's own when absent: what the
   * room gained since is kept. Answers the deck as the room holds it.
   */
  change(next: DeckSpec, from: DeckSpec = this.binding.read()): DeckSpec {
    const bound = this.binding.apply(from, next);
    this.#changed(false);
    return bound;
  }

  undo(): void {
    if (this.binding.canUndo()) {
      this.binding.undo();
      this.#changed(false);
    }
  }

  redo(): void {
    if (this.binding.canRedo()) {
      this.binding.redo();
      this.#changed(false);
    }
  }

  /**
   * Where the person here is: the slide on screen (0-based), and the text
   * they are editing, as its path from the deck's root (`['slides', index,
   * …]`, `index` being the view's). Published only when
   * it is somewhere else than last time; the room throttles what goes out.
   */
  select(index: number, editing?: SpecPath, id?: string): void {
    // The slide's own id when the view knows it: its deck may show fewer slides than the room's.
    const slide = this.binding.seeded ? (id ?? this.binding.slideId(index)) : undefined;
    // A text's path from its slide: what `['slides', index, …]` leaves.
    const path = editing && editing[0] === 'slides' && editing[1] === index ? editing.slice(2) : undefined;
    this.#selection = slide ? (path ? { slide, path } : { slide }) : null;
    this.#publish();
  }

  /** Whether the person here is looking at the deck. */
  focus(focused: boolean): void {
    this.#focused = focused;
    this.#publish();
  }

  /** One more holder of the room's session. */
  retain(): void {
    this.#holders += 1;
  }

  /** A holder left: the session ends with its last one, unless it is taken again at once. */
  release(): void {
    this.#holders -= 1;
    if (this.#holders <= 0) {
      setTimeout(() => {
        if (this.#holders <= 0) {
          this.dispose();
        }
      }, 0);
    }
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.binding.dispose();
    this.#unsubscribe.forEach(unsubscribe => unsubscribe());
    this.#listeners.clear();
    if (sessions.get(this.room) === this) {
      sessions.delete(this.room);
    }
  }

  /** Seed the room with the deck it was offered, when it is the moment to. Answers whether it did. */
  #seedIfDue(): boolean {
    if (this.#disposed || !this.#offered) {
      return false;
    }
    if (this.binding.seeded) {
      this.#offered = undefined;
      return false;
    }
    if (!this.room.synced || this.readOnly) {
      return false;
    }
    this.binding.seed(this.#offered);
    this.#offered = undefined;
    return true;
  }

  #publish(): void {
    const selection = this.#selection;
    const key = `${this.#focused ? 1 : 0}|${selection ? `${selection.slide}|${selection.path ? pathKey(selection.path) : ''}` : ''}`;
    if (key === this.#published) {
      return;
    }
    this.#published = key;
    this.room.presence.setLocal({ selection, focused: this.#focused });
  }

  #collaborators(previous: readonly DeckCollaborator[]): readonly DeckCollaborator[] {
    const peers = this.room.presence.peers();
    if (peers.length === 0) {
      return NOBODY;
    }
    let same = peers.length === previous.length;
    const rows = peers.map((peer, at) => {
      const selection = isDeckSelection(peer.selection) ? peer.selection : undefined;
      const index = selection && this.binding.seeded ? this.binding.slideIndex(selection.slide) : -1;
      const editing =
        selection?.path && index >= 0 ? pathKey(['slides', index, ...selection.path]) : undefined;
      const was = previous[at];
      if (
        was &&
        was.id === peer.id &&
        was.name === peer.name &&
        was.color === peer.color &&
        was.avatarUrl === peer.avatarUrl &&
        was.focused === peer.focused &&
        was.index === index &&
        was.editing === editing
      ) {
        return was;
      }
      same = false;
      const row: DeckCollaborator = {
        id: peer.id,
        name: peer.name,
        color: peer.color,
        focused: peer.focused,
        detail: index >= 0 ? `Slide ${index + 1}` : '',
        index,
      };
      if (peer.avatarUrl) {
        row.avatarUrl = peer.avatarUrl;
      }
      if (editing) {
        row.editing = editing;
      }
      return row;
    });
    return same ? previous : rows;
  }

  /** The people, and where each is: by slide and by text. A slide whose people did not change keeps its array. */
  #place(people: readonly DeckCollaborator[]): void {
    const onSlide = new Map<number, readonly DeckCollaborator[]>();
    const editing = new Map<string, DeckCollaborator>();
    for (const each of people) {
      if (each.index >= 0) {
        onSlide.set(each.index, [...(onSlide.get(each.index) ?? []), each]);
      }
      if (each.editing) {
        editing.set(each.editing, each);
      }
    }
    for (const [index, there] of onSlide) {
      const was = this.#onSlide.get(index);
      if (was && was.length === there.length && was.every((each, at) => each === there[at])) {
        onSlide.set(index, was);
      }
    }
    this.#people = people;
    this.#onSlide = onSlide;
    this.#editing = editing;
  }

  #read(): DeckCollaborationState {
    const state: DeckCollaborationState = {
      spec: this.binding.seeded ? this.binding.read() : undefined,
      canUndo: this.binding.canUndo(),
      canRedo: this.binding.canRedo(),
      synced: this.room.synced,
      readOnly: this.binding.readOnly,
    };
    if (this.#problem) {
      state.problem = this.#problem;
    }
    return state;
  }

  /** Something may have changed: a new state when the deck has, the people placed again when they have, and the listeners told. */
  #changed(people: boolean): void {
    if (this.#disposed) {
      return;
    }
    const was = this.#state;
    const next = this.#read();
    const deck =
      next.spec !== was.spec ||
      next.canUndo !== was.canUndo ||
      next.canRedo !== was.canRedo ||
      next.synced !== was.synced ||
      next.readOnly !== was.readOnly ||
      next.problem !== was.problem;
    if (deck) {
      this.#state = next;
    }
    // The others are placed by slide ids: a deck whose slides moved places them again.
    let moved = false;
    if (people || next.spec?.slides !== was.spec?.slides) {
      const rows = this.#collaborators(this.#people);
      if (rows !== this.#people) {
        this.#place(rows);
        moved = true;
      }
    }
    if (!deck && !moved) {
      return;
    }
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }
}

const sessions = new WeakMap<DeckRoom, DeckCollaboration>();

/** The session of a room: the one every view of the deck shares, made on first ask. */
export const deckCollaborationOf = (room: DeckRoom): DeckCollaboration => {
  let session = sessions.get(room);
  if (!session) {
    session = new DeckCollaboration(room);
    sessions.set(room, session);
  }
  return session;
};
