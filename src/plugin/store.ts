/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What the decks plugin remembers: which deck is open, at which slide, and
 * whether the "new deck" dialog is up.
 *
 * A plain external store rather than React state, because commands run from
 * outside React — the palette, a keystroke — and the store is what they
 * change. Components subscribe with `useSyncExternalStore`.
 *
 * The catalog itself lives in `registry/catalog`: this store only points into
 * it. Creating a deck registers it there (source `session`) and, when the
 * plugin was given a backend, saves it through the API so it is there after a
 * refresh. A deck opened from one of the reader's spaces (`openSpaceDeck`)
 * is registered the same way (source `space`), and its changes are written
 * back to the space instead. With the rooms of the spaces
 * (`configureSpaceDeckRooms`) it is edited in its room on the space's
 * service, with whoever else has it open: the room is what the deck is, it
 * is changed there or not at all, and what is written back to the space is
 * the room's deck, never a copy apart from it.
 *
 * @module plugin/store
 */

import starterDeck from './starterDeck.json';
import { useEffect, useSyncExternalStore } from 'react';
import { deckSpecToYaml } from '../specYaml';
import {
  addDeckComponent,
  findDeckComponent,
  removeDeckComponent,
  renameDeckComponent,
  updateDeckComponent,
} from '../deckComponents/spec';
import type { OpenArtifactRequest } from '@datalayer/reactor';
import {
  deckById,
  deckId,
  deckPrintPath,
  listDecks,
  registerDecks,
  subscribeDecks,
  unregisterDeck,
  wholeDeckSpec,
  type DeckEntry,
} from '../registry/catalog';
import type { DeckSpec, SlideSpec } from '../types';
import { DECK_CONTROLS, type DeckControl } from '../deckControls';
import { stashDeckForPrint } from '../printStash';
import { validateDeck, type DeckIssue } from '../validation';
import { isExample } from './sections';
import { loadDeckCollaboration } from '../collab/react';
import { isDeckRoom, type DeckCollaborationSource, type DeckRoom, type DeckRoomOptions, type DeckUser } from '../collab/presence';
import { deckRoomOptionsOf, type DeckDoorAnswer } from '../collab/room';
import type { DeckCollaboration } from '../collab/session';
import type { SpaceDeckRooms } from '../collab/spaceRooms';

export type DecksState = {
  /** The id of the open deck, or none — the list is shown instead. */
  selected?: string;
  /** 1-based slide of the open deck. */
  slide: number;
  /** Whether the "new deck" dialog is on screen. */
  creating: boolean;
  /**
   * The example the dialog opens on, by id, when the command that opened it
   * named one (`decks.new` with `example`); the starter tour otherwise.
   */
  startFrom?: string;
  /** The deck the rename dialog is open for, by id. */
  renaming?: string;
  /** The deck the delete confirmation is open for, by id. */
  deleting?: string;
  /** Where decks are saved and loaded, when the plugin was given one. */
  backendUrl?: string;
  /** The last thing the backend said that went wrong, for the list to show. */
  error?: string;
  /**
   * Where the last write of a deck stands, for the Save button above the open
   * deck: being written, written, or refused (then Save tries again).
   */
  saving?: 'saving' | 'saved' | 'failed';
  /**
   * Whether the reader may rename and delete decks. True unless the host
   * says otherwise (`configureDecksManagement`): a host with accounts turns
   * it off for whoever is not an administrator. It gates every way in — the
   * row's menu, the palette, the keystroke, and the commands an agent calls.
   */
  canManage: boolean;
  /**
   * Bumped whenever someone asks to *see* decks — a deck opened, the list
   * shown — even when nothing else changed. A host with its own notion of
   * what is on screen (an Agent with the deck as one editor among several)
   * follows this to bring the decks into view; a "show the decks" command
   * that only cleared a selection already clear had nothing for it to follow.
   */
  revealed: number;
  /**
   * The buttons above the open deck (`DeckView`'s `controls`): every one
   * unless the host says otherwise (`configureDeckControls`).
   */
  controls: readonly DeckControl[];
  /**
   * Whether the open deck is the reader's to change: *Appearance* then saves
   * into its spec, and *Template* and *Layout* are offered, through
   * `replaceDeck` — which saves to the backend when there is one, and leaves
   * the catalog's copy changed for the host to save otherwise. False unless
   * the host says (`configureDeckControls`): a reader's *Appearance* is kept
   * in their browser and the deck is not changed.
   */
  editable: boolean;
  /**
   * Whether the open deck's texts are edited in place on a double-click
   * (`DeckView`'s `editText`), saved like any other change. Only when the
   * deck is `editable` and the host asks: a catalog of bundled decks, whose
   * copy lasts until the page reloads, leaves it off.
   */
  editText?: boolean;
  /** Whether the host's page frames the open deck (`DeckView`'s `wide`). */
  wide?: boolean;
  /** Whether the thumbnails start open (`DeckView`'s `thumbnailsOpen`); they do when unsaid. */
  thumbnailsOpen?: boolean;
  /**
   * Whether every deck opens with no password asked: the reader may open any
   * (the host says: Datalayer's platform administrators). The open deck's own
   * password is then given to its gate (`DeckAccess`'s `given`), as a reader
   * who typed it would have.
   */
  unlocked?: boolean;
};

const FIRST_FRAME: DecksState = {
  slide: 1,
  creating: false,
  revealed: 0,
  canManage: true,
  controls: DECK_CONTROLS,
  editable: false,
};

let state: DecksState = FIRST_FRAME;

/** What a reader who may not manage decks is told, wherever they tried from. */
export const DECKS_MANAGEMENT_REFUSAL = 'Only an administrator can rename or delete a deck.';
const listeners = new Set<() => void>();

const set = (patch: Partial<DecksState>): void => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

export const getDecksState = (): DecksState => state;

export const subscribeDecksState = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useDecksState = (): DecksState =>
  useSyncExternalStore(subscribeDecksState, getDecksState, getDecksState);

/** The catalog, live. */
export const useDeckEntries = (): DeckEntry[] =>
  useSyncExternalStore(subscribeDecks, listDecks, listDecks);

/** The open deck's entry, if the id still resolves. */
export const useOpenDeck = (): DeckEntry | undefined => {
  const { selected } = useDecksState();
  useDeckEntries();
  return selected ? deckById(selected) : undefined;
};

export const openDeck = (id: string, slide = 1): void =>
  // Another deck: the last write's state was the previous one's.
  set({ selected: id, slide, revealed: state.revealed + 1, ...(id === state.selected ? {} : { saving: undefined }) });
export const closeDeck = (): void =>
  set({ selected: undefined, slide: 1, revealed: state.revealed + 1 });
export const goToSlide = (slide: number): void => set({ slide: Math.max(1, slide) });
export const nextSlide = (): void => {
  const entry = state.selected ? deckById(state.selected) : undefined;
  const total = entry?.spec.slides.length ?? 0;
  set({ slide: Math.min(total || 1, state.slide + 1) });
};
export const previousSlide = (): void => set({ slide: Math.max(1, state.slide - 1) });
/**
 * Open the "new deck" dialog, on an example when one is named. Throws on an
 * id that names no example, before anything opens.
 */
export const beginNewDeck = (example?: string): void => {
  if (example !== undefined) {
    exampleById(example);
  }
  set({ creating: true, startFrom: example });
};
export const cancelNewDeck = (): void => set({ creating: false, startFrom: undefined });
/** Open the rename dialog for a deck — the open one when none is named. */
export const beginRename = (id?: string): void => {
  if (!state.canManage) {
    set({ error: DECKS_MANAGEMENT_REFUSAL });
    return;
  }
  const target = id ?? state.selected;
  if (target && deckById(target)) {
    set({ renaming: target });
  }
};
export const cancelRename = (): void => set({ renaming: undefined });
/** Open the delete confirmation for a deck — the open one when none is named. */
export const beginDelete = (id?: string): void => {
  if (!state.canManage) {
    set({ error: DECKS_MANAGEMENT_REFUSAL });
    return;
  }
  const target = id ?? state.selected;
  if (target && deckById(target)) {
    set({ deleting: target });
  }
};
export const cancelDelete = (): void => set({ deleting: undefined });
export const configureDecksBackend = (backendUrl: string | undefined): void =>
  set({ backendUrl: backendUrl?.replace(/\/+$/, '') || undefined });
/**
 * Say whether the reader may rename and delete decks. A host calls it when
 * it knows who is reading; a dialog already open for someone who may not is
 * closed.
 */
export const configureDecksManagement = (allowed: boolean): void => {
  if (state.canManage === allowed) {
    return;
  }
  set(
    allowed ? { canManage: true } : { canManage: false, renaming: undefined, deleting: undefined },
  );
};

/**
 * Say which buttons the open deck shows, and whether it is the reader's to
 * change (see `DecksState.controls` and `editable`). A host calls it when it
 * knows who is reading — Decker with every control and `editable`, a
 * visitors' page with `READER_DECK_CONTROLS`.
 */
export const configureDeckControls = (
  controls: readonly DeckControl[],
  options: Pick<DecksState, 'editable' | 'editText' | 'wide' | 'thumbnailsOpen' | 'unlocked'>,
): void => {
  if (
    state.editable === options.editable &&
    state.editText === options.editText &&
    state.wide === options.wide &&
    state.thumbnailsOpen === options.thumbnailsOpen &&
    state.unlocked === options.unlocked &&
    state.controls.length === controls.length &&
    state.controls.every((control, index) => control === controls[index])
  ) {
    return;
  }
  set({
    controls: [...controls],
    editable: options.editable,
    editText: options.editText,
    wide: options.wide,
    thumbnailsOpen: options.thumbnailsOpen,
    unlocked: options.unlocked,
  });
};

/** For tests: back to the first frame. */
export const resetDecksState = (): void => {
  state = FIRST_FRAME;
  listeners.forEach((listener) => listener());
};

/** A URL-safe slug from a title: what the address and the file are named. */
export const slugify = (title: string): string =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'deck';

export type NewDeckInput = {
  title: string;
  subtitle?: string;
  /** The starter tour's template; an example keeps its own. */
  template?: string;
  collection?: string;
  /** The id of an example to start from (`listExamples`), instead of the starter tour. */
  example?: string;
};

/** The examples a new deck may start from: the catalog's Examples section, live. */
export const listExamples = (): DeckEntry[] => listDecks().filter(isExample);

/** An example by id, or a sentence naming the ones there are. */
export const exampleById = (id: string): DeckEntry => {
  const entry = deckById(id);
  if (entry && isExample(entry)) {
    return entry;
  }
  const known = listExamples().map(deckId);
  throw new Error(
    known.length > 0
      ? `There is no example ${id}. The examples are: ${known.join(', ')}.`
      : `There is no example ${id}: this page has no examples.`,
  );
};

/**
 * A copy of an example under the author's title: on the deck and on its
 * opening title slide. The subtitle the author gave replaces the example's
 * where the example has one. The example itself is left as it is.
 */
const fromExample = async (example: DeckEntry, title: string, subtitle?: string): Promise<DeckSpec> => {
  // The whole example: a copy draws from its own code, the components the example may keep aside included.
  const copy = JSON.parse(JSON.stringify(await wholeDeckSpec(example))) as DeckSpec;
  const retitle = <T extends { title?: string; subtitle?: string }>(target: T): T => ({
    ...target,
    title,
    ...(subtitle && target.subtitle ? { subtitle } : {}),
  });
  const [first, ...rest] = copy.slides;
  return {
    ...copy,
    deck: retitle(copy.deck),
    slides:
      first?.type === 'title'
        ? [retitle(first as SlideSpec & { title?: string; subtitle?: string }) as SlideSpec, ...rest]
        : copy.slides,
  };
};

/** Every string of a value with `{title}` said as the deck's title. */
const withTitle = (value: unknown, title: string): unknown => {
  if (typeof value === 'string') {
    return value.split('{title}').join(title);
  }
  if (Array.isArray(value)) {
    return value.map(item => withTitle(item, title));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withTitle(item, title)]));
  }
  return value;
};

/**
 * The spec a new deck starts as: the author's title on a short tour of the
 * slides worth starting from — a section, bullets, metrics, a chart, a
 * diagram, a timeline, a statement and a closing — each with speaker notes,
 * so *Play* and *Video* have something to say from the first minute.
 *
 * Declared once, in `starterDeck.json` (`{title}` standing for the title):
 * `datalayer decks new` writes the same deck from its copy,
 * `datalayer_decks/starter_deck.json`, and a test keeps the two equal.
 *
 * Given an `example`, a copy of that example instead (`fromExample`), with
 * its components: an id that names no example rejects, and so does an
 * example whose components cannot be loaded.
 */
export const newDeckSpec = async ({ title, subtitle, template, example }: NewDeckInput): Promise<DeckSpec> => {
  if (example !== undefined) {
    return fromExample(exampleById(example), title, subtitle);
  }
  const spec = withTitle(starterDeck, title) as DeckSpec;
  return {
    ...spec,
    deck: {
      ...spec.deck,
      ...(subtitle ? { subtitle } : {}),
      ...(template ? { template } : {}),
    },
    slides: subtitle ? [{ ...spec.slides[0], subtitle } as SlideSpec, ...spec.slides.slice(1)] : spec.slides,
  };
};

/** What the backend stores and returns for one deck. */
export type DeckRecord = {
  id: string;
  collection?: string;
  slug: string;
  spec: DeckSpec;
};

const toEntry = (record: DeckRecord): DeckEntry => ({
  collection: record.collection || undefined,
  slug: record.slug,
  spec: record.spec,
  source: 'server',
});

/** Pull every deck the backend has into the catalog. Quiet when there is none. */
export const loadDecksFromBackend = async (): Promise<DeckEntry[]> => {
  const base = state.backendUrl;
  if (!base) {
    return [];
  }
  try {
    const response = await fetch(`${base}/decks`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const records = (await response.json()) as DeckRecord[];
    const entries = records.map(toEntry);
    registerDecks(entries);
    set({ error: undefined });
    return entries;
  } catch (error) {
    set({ error: `Could not load decks from ${base}: ${String(error)}` });
    return [];
  }
};

/**
 * Read one deck of the backend again into the catalog: the deck as its file
 * is now. What a room is seeded from, so that a list loaded a while ago
 * never puts an older deck into an empty room.
 */
const readDeckFromBackend = async (id: string): Promise<void> => {
  const base = state.backendUrl;
  if (!base) {
    return;
  }
  const response = await fetch(`${base}/decks/${id}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`The deck ${id} could not be read again (HTTP ${response.status}).`);
  }
  registerDecks([toEntry((await response.json()) as DeckRecord)]);
};

/** What a deck is made from: where it goes, and what it says. */
export type DeckInput = {
  collection?: string;
  slug: string;
  spec: DeckSpec;
};

/** What adding or replacing a deck answers with. */
export type DeckWriteResult = {
  entry: DeckEntry;
  /** What validation noticed. Advisory: the deck is registered regardless. */
  issues: DeckIssue[];
};

const assertSpec = (spec: unknown): DeckSpec => {
  const candidate = spec as DeckSpec | undefined;
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    typeof candidate.deck?.title !== 'string' ||
    !Array.isArray(candidate.slides)
  ) {
    throw new Error('A deck spec needs `deck.title` and a `slides` array.');
  }
  return candidate;
};

/** What a deck is sent to the decks server as: YAML, the way it is stored. */
export const DECK_CONTENT_TYPE = 'application/yaml';

/** A deck's address as the write routes take it: `?collection=…&slug=…`. */
const addressQuery = (collection: string | undefined, slug: string): string =>
  `?${new URLSearchParams({ collection: collection ?? '', slug })}`;

/**
 * Save through the API when the plugin was given one; report, never throw.
 *
 * A deck is sent as YAML (`Content-Type: application/yaml`), its address in
 * the query; a delete sends nothing. The catalog is already updated by the
 * time this runs, so a backend that is down costs a message in the list
 * rather than the deck on screen.
 */
const persist = async (
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  spec: DeckSpec | undefined,
  failure: string,
): Promise<void> => {
  const base = state.backendUrl;
  if (!base) {
    return;
  }
  set({ saving: 'saving' });
  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: spec === undefined ? undefined : { 'content-type': DECK_CONTENT_TYPE },
      body: spec === undefined ? undefined : deckSpecToYaml(spec),
    });
    if (!response.ok) {
      throw new Error(await refusalOf(response));
    }
    set({ error: undefined, saving: 'saved' });
  } catch (error) {
    set({ error: `${failure}: ${saveFailureOf(error)}`, saving: 'failed' });
  }
};

/** What the decks server said when it refused a write: its `detail`, else its status. */
export const refusalOf = async (response: Response): Promise<string> => {
  let detail = '';
  try {
    const body = (await response.json()) as { detail?: unknown };
    detail = typeof body?.detail === 'string' ? body.detail : '';
  } catch {
    // Not JSON: the status says it.
  }
  if (response.status === 503) {
    return detail || 'the decks server is busy with another write; try again.';
  }
  return detail ? `${detail} (HTTP ${response.status})` : `HTTP ${response.status}`;
};

/** A save's failure in words: the server's refusal, or that it could not be reached. */
export const saveFailureOf = (error: unknown): string => {
  if (error instanceof TypeError) {
    return 'the decks server cannot be reached.';
  }
  return error instanceof Error ? error.message : String(error);
};

/**
 * Add a deck from a complete spec: register it, open it, save it if there is
 * somewhere to. What an agent's "create deck" tool calls, and what the dialog
 * calls with a starter spec.
 *
 * Registered first and saved after, so the author sees their deck at once and
 * a backend that is down costs a message rather than the deck.
 */
export const addDeck = async (
  input: DeckInput,
  options: { open?: boolean } = {},
): Promise<DeckWriteResult> => {
  const spec = assertSpec(input.spec);
  const slug = slugify(input.slug || spec.deck.title);
  const entry: DeckEntry = {
    collection: input.collection || undefined,
    slug,
    spec,
    source: state.backendUrl ? 'server' : 'session',
  };
  registerDecks([entry]);
  if (options.open !== false) {
    // Opened, and an ask to see it — a deck just made and not on screen is
    // a "create" that looks like it did nothing.
    set({
      creating: false,
      startFrom: undefined,
      selected: deckId(entry),
      slide: 1,
      revealed: state.revealed + 1,
    });
  }
  await persist(
    'POST',
    `/decks${addressQuery(entry.collection, slug)}`,
    spec,
    'The deck is open but was not saved',
  );
  return { entry, issues: validateDeck(spec) };
};

/**
 * Replace a deck: the same address unless the input moves it, a new spec.
 *
 * Keeps the reader's place when the replaced deck is the open one, clamped to
 * the new length — an agent that rewrote slide three should leave them on
 * slide three.
 */
export const replaceDeck = async (
  id: string,
  input: Partial<DeckInput> & { spec: DeckSpec },
): Promise<DeckWriteResult> => {
  const current = deckById(id);
  if (!current) {
    throw new Error(`There is no deck ${id} to replace.`);
  }
  // A deck in a room goes into the room, as the change from the catalog's copy.
  const room = deckRooms.get(id);
  if (room && !room.session.state().spec) {
    // Its deck has not arrived: a change made now would be of a deck the room may not hold.
    throw new Error(`The deck ${id} is joining its room: it can be changed once it is there.`);
  }
  // A deck of a space that is its room's is changed in that room or not at all:
  // never as a copy written to the space behind the room's back.
  const spaceRoom = isSpaceRoomDeck(current);
  if (spaceRoom && !room) {
    const failure = roomFailures.get(id);
    throw new Error(
      failure
        ? `The deck ${id} is edited in its room, which could not be joined: ${failure}`
        : `The deck ${id} is edited in its room: it can be changed once it is there.`,
    );
  }
  if (spaceRoom && room?.session.state().readOnly) {
    throw new Error(`The deck ${id} is open to view only: what it is shared as does not let it be changed.`);
  }
  const spec = room ? room.session.change(assertSpec(input.spec), current.spec) : assertSpec(input.spec);
  // A deck of a space keeps its address: it is the artifact's, not the reader's to move. So does a deck in a room.
  const space = current.source === 'space';
  const fixed = space || Boolean(room);
  const entry: DeckEntry = {
    collection: fixed || input.collection === undefined ? current.collection : input.collection || undefined,
    slug: !fixed && input.slug ? slugify(input.slug) : current.slug,
    // The spec given is the deck from now on: a loader the entry had is not kept.
    spec,
    source: current.source,
    space: current.space,
    // The host's word about its own deck stays with it while it is edited in place.
    ...(current.componentOrder ? { componentOrder: current.componentOrder } : {}),
  };
  const moved = deckId(entry) !== id;
  if (moved) {
    unregisterDeck(id);
  }
  registerDecks([entry]);
  if (state.selected === id) {
    set({
      selected: deckId(entry),
      slide: Math.min(state.slide, spec.slides.length || 1),
    });
  }
  if (room && spaceRoom) {
    // The room keeps the deck as it is edited; the space's file is written from
    // the room's deck, as the Datalayer editor's Save writes it.
    await saveRoomDeckToSpace(id, room.session, spec);
  } else if (room) {
    // The room keeps the deck: nothing is written from here.
    set({ error: undefined, saving: 'saved' });
  } else if (space) {
    await saveToSpace(id, spec);
  } else {
    await persist(
      'PUT',
      `/decks/${id}${addressQuery(entry.collection, entry.slug)}`,
      spec,
      'The change is on screen but was not saved',
    );
  }
  return { entry, issues: validateDeck(spec) };
};

/** The room each deck is edited in with others, by deck id. */
const deckRooms = new Map<string, { room: DeckRoom; session: DeckCollaboration }>();

/** The room the deck `id` is edited in, if it is in one. */
export const deckRoomOf = (id: string | undefined): DeckRoom | undefined =>
  id === undefined ? undefined : deckRooms.get(id)?.room;

/** The room of the deck `id`, followed: what the open deck's view is given as `collaboration`. */
export const useDeckRoom = (id: string | undefined): DeckRoom | undefined => {
  useDecksState();
  return deckRoomOf(id);
};

/**
 * Where the deck `id` stands with its room: in none (`alone`), its deck not
 * there yet (`joining`: it is read, not changed), in it (`joined`), in it
 * to read only (`view`: the server's word), or refused (`failed`).
 */
export type DeckRoomStanding = 'alone' | 'joining' | 'joined' | 'view' | 'failed';

export const deckRoomStanding = (id: string | undefined): DeckRoomStanding => {
  if (id === undefined) {
    return 'alone';
  }
  if (roomFailures.has(id)) {
    return 'failed';
  }
  const bound = deckRooms.get(id);
  if (!bound) {
    // Held and asked: joining until the host answered; alone when it answered no room.
    const join = roomJoins.get(id);
    return join && !join.settled ? 'joining' : 'alone';
  }
  const { spec, readOnly, problem } = bound.session.state();
  return problem ? 'failed' : !spec ? 'joining' : readOnly ? 'view' : 'joined';
};

/** What the host answers for a deck to be edited with others: a room it joined, what it takes to join one, or nothing. */
export type DeckCollaborationResolver = (
  deck: DeckEntry & { id: string },
) => DeckCollaborationSource | undefined | Promise<DeckCollaborationSource | undefined>;

let resolveCollaboration: DeckCollaborationResolver | undefined;

/**
 * Say how an open deck is edited with others. The host answers, for a deck,
 * the room it joined or what it takes to join one (`{ url, id, token, user }`,
 * which `deckRoomOptionsOf` makes from a door's answer), or nothing for a
 * deck that stays the person's alone. Asked once each time a deck is opened,
 * never for an edit. The same for every host: the cloud asks its door, the
 * local decks server its own.
 */
export const configureDeckCollaboration = (resolver: DeckCollaborationResolver | undefined): void => {
  resolveCollaboration = resolver;
  set({});
};

/** The rooms being joined or joined for open decks, by deck id: one each, whoever shows the deck. */
const roomJoins = new Map<string, { holders: number; settled: boolean; leave: Promise<() => void> }>();
/** Why the room of a deck could not be joined, by deck id. */
const roomFailures = new Map<string, string>();

const joinRoomOf = async (id: string): Promise<() => void> => {
  const entry = deckById(id);
  const source =
    entry && isSpaceRoomDeck(entry)
      ? // A deck of a space: its own room, behind its space's door, with what the door answered as it opened.
        await spaceDeckRoomOptions(id, undefined, spaceDoors.get(id))
      : entry && resolveCollaboration
        ? await resolveCollaboration({ ...entry, id })
        : undefined;
  spaceDoors.delete(id);
  if (!source) {
    return () => undefined;
  }
  // A room the host joined is the host's to close; one joined here is closed here.
  const joined = isDeckRoom(source) ? undefined : await (await import('../collab/room')).joinDeckRoom(source);
  const room = joined ?? (source as DeckRoom);
  try {
    if (entry?.source === 'server') {
      // While the room connects: an empty room is seeded from the deck as it is now, not as it was listed.
      await readDeckFromBackend(id);
    }
    const unbind = await bindDeckRoom(id, room);
    return () => {
      unbind();
      joined?.close();
    };
  } catch (error) {
    joined?.close();
    throw error;
  }
};

/**
 * The deck `id` is on screen: it is in its room for as long as somebody
 * holds it (`configureDeckCollaboration` says which room). One room per
 * deck, one websocket, whoever asks and however often; the door is asked
 * once. Answers how to let go: the room is left when the last holder has.
 * A deck the host gives no room stays alone.
 */
export const holdDeckRoom = (id: string): (() => void) => {
  let join = roomJoins.get(id);
  if (!join) {
    roomFailures.delete(id);
    const made = { holders: 0, settled: false, leave: joinRoomOf(id) };
    join = made;
    roomJoins.set(id, made);
    made.leave.then(
      () => {
        made.settled = true;
        set({});
      },
      error => {
        if (roomJoins.get(id) === made) {
          roomJoins.delete(id);
          roomFailures.set(id, describeError(error));
          set({ error: `This deck could not join its room: ${describeError(error)}` });
        }
      },
    );
    set({});
  }
  const held = join;
  held.holders += 1;
  let let_go = false;
  return () => {
    if (let_go) {
      return;
    }
    let_go = true;
    held.holders -= 1;
    // Not at once: a view unmounted and mounted again keeps its room.
    setTimeout(() => {
      if (held.holders > 0 || roomJoins.get(id) !== held) {
        return;
      }
      roomJoins.delete(id);
      void held.leave.then(leave => {
        leave();
        set({});
      }, () => undefined);
    }, 0);
  };
};

/** Hold the room of the deck `id` while the component shows it; answers where the deck stands with it. */
export const useHeldDeckRoom = (id: string | undefined): DeckRoomStanding => {
  useDecksState();
  const entry = id === undefined ? undefined : deckById(id);
  // The host's rooms, or the deck's own on its space's service.
  const configured = Boolean(resolveCollaboration) || (entry !== undefined && isSpaceRoomDeck(entry));
  useEffect(() => (id !== undefined && configured ? holdDeckRoom(id) : undefined), [id, configured]);
  // The session's own word (its deck arrived, the server said `view`) is not the store's: followed here.
  const session = id === undefined ? undefined : deckRooms.get(id)?.session;
  useSyncExternalStore<DeckRoomStanding>(
    session ? session.subscribe : noRoomSubscription,
    () => deckRoomStanding(id),
    () => 'alone',
  );
  return deckRoomStanding(id);
};

const noRoomSubscription = (): (() => void) => () => undefined;

/**
 * Edit the deck `id` with others, in `room` (a room of `@datalayer/loro-sync`,
 * joined). From then on the deck is the room's: a room that is empty once it
 * is synced is seeded with the catalog's copy; every change made through this
 * store (`replaceDeck`, and with it the per-slide writes and an agent's)
 * goes into the room as the few operations that make it, and is not written
 * to the backend or the space, which the room does; what the others change
 * replaces the catalog's copy as it arrives. Answers how to leave the room
 * (which closes nothing: the room is the host's).
 */
export const bindDeckRoom = async (id: string, room: DeckRoom): Promise<() => void> => {
  const entry = deckById(id);
  if (!entry) {
    throw new Error(`There is no deck ${id}.`);
  }
  if (deckRooms.has(id)) {
    throw new Error(`The deck ${id} is already in a room.`);
  }
  const whole = await wholeDeckSpec(entry);
  const session = await loadDeckCollaboration(room);
  if (deckRooms.has(id)) {
    throw new Error(`The deck ${id} is already in a room.`);
  }
  session.retain();
  // Kept by the session until the room is synced; dropped if the room's deck arrives first.
  session.seed(whole);
  const adopt = (): void => {
    const spec = session.state().spec;
    const current = deckById(id);
    if (!spec || !current || current.spec === spec) {
      return;
    }
    // The room's deck is whole: a loader the entry had is not kept.
    const { loadComponents: _loadComponents, ...kept } = current;
    registerDecks([{ ...kept, spec }]);
    if (state.selected === id && state.slide > (spec.slides.length || 1)) {
      set({ slide: spec.slides.length || 1 });
    }
  };
  deckRooms.set(id, { room, session });
  adopt();
  const follow = (): void => {
    adopt();
    // A change of a space's deck made while the room was away is written to the space once it is back.
    if (spaceUnwritten.has(id) && inStep(session)) {
      void saveRoomDeckToSpace(id, session);
    }
  };
  const unsubscribe = session.subscribe(follow);
  set({});
  return () => {
    unsubscribe();
    if (deckRooms.get(id)?.session === session) {
      deckRooms.delete(id);
    }
    session.release();
    set({});
  };
};

/**
 * The collection a deck of a space is filed under: its address is
 * `space/<artifact id>`, one per artifact, whichever space it is in.
 */
export const SPACE_COLLECTION = 'space';

/** How each deck of a space is written back, by deck id; none for a copy. */
const spaceWriters = new Map<string, (spec: DeckSpec) => Promise<void>>();

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Write a deck of a space back to it; report, never throw, as every save here does. */
const saveToSpace = async (id: string, spec: DeckSpec): Promise<void> => {
  const write = spaceWriters.get(id);
  if (!write) {
    set({ error: 'This deck is a copy from your space: the change is on screen, not in the space.', saving: 'failed' });
    return;
  }
  set({ saving: 'saving' });
  try {
    await write(spec);
    set({ error: undefined, saving: 'saved' });
  } catch (error) {
    set({ error: `The change is on screen but was not saved to the space: ${describeError(error)}`, saving: 'failed' });
  }
};

/** Whether a session holds what its room holds, and may change it. */
const inStep = (session: DeckCollaboration): boolean => {
  const { spec, synced, readOnly, problem } = session.state();
  return Boolean(spec) && synced && !readOnly && !problem;
};

/** The decks of a space changed in their room while it was away: written to the space once it is back. */
const spaceUnwritten = new Set<string>();

/**
 * Write the deck of a space from its room: the room's deck as this page
 * holds it, in step with the room. A page that lost its connection holds a
 * deck the others may be ahead of, and writes nothing until it is in step
 * again (`bindDeckRoom` follows the session): a copy that fell behind never
 * replaces what the room holds.
 */
const saveRoomDeckToSpace = async (
  id: string,
  session: DeckCollaboration,
  spec: DeckSpec | undefined = session.state().spec,
): Promise<void> => {
  if (!spaceWriters.has(id)) {
    // The space takes no change of this deck: the room keeps it.
    set({ error: undefined, saving: 'saved' });
    return;
  }
  if (!spec || !inStep(session)) {
    spaceUnwritten.add(id);
    set({
      error: "The deck's room is not reached: the change is kept on this page, and is saved to the space once the room is back.",
      saving: 'failed',
    });
    return;
  }
  spaceUnwritten.delete(id);
  await saveToSpace(id, spec);
};

/** What makes the decks of a space rooms. */
let spaceRooms: SpaceDeckRooms | undefined;

/**
 * Make the decks of a space rooms (with `undefined`: copies, saved back when
 * they can be). A deck of `source` opened from then on is edited in its room.
 */
export const configureSpaceDeckRooms = (rooms: SpaceDeckRooms | undefined): void => {
  spaceRooms = rooms;
  set({});
};

/** Whether a deck is one of a space, edited in its room on the space's service. */
export const isSpaceRoomDeck = (entry: Pick<DeckEntry, 'source' | 'space'>): boolean =>
  entry.source === 'space' && entry.space?.room === true;

/** What the door of each room deck of a space answered when it opened, by deck id: handed once to its first connection. */
const spaceDoors = new Map<string, DeckDoorAnswer>();

/** Who is signed in, for a room of a space; said when nobody is. */
const spaceRoomUser = (): DeckUser => {
  const user = spaceRooms?.user();
  if (!user) {
    throw new Error('Sign in to Datalayer to edit this deck: it is edited in its room, with whoever else has it open.');
  }
  return user;
};

/**
 * Who the person is in the room of a deck of a space: who is signed in.
 * None for a deck that is no room of a space, and when nobody is signed in.
 */
export const spaceDeckRoomUser = (id: string): DeckUser | undefined => {
  const entry = deckById(id);
  return entry && isSpaceRoomDeck(entry) ? spaceRooms?.user() : undefined;
};

/**
 * What one connection joins the room of a deck of a space with: its door is
 * asked now (once for this connection, unless `first` is what it already
 * answered) and again by the room at each reconnection, for a token that is
 * still good. `as` says who the connection is from who is signed in: the
 * second side of a split view is the same person under an id of its own.
 * Rejects with what the door refused, and for a deck that is no room of a space.
 */
export const spaceDeckRoomOptions = async (
  id: string,
  as?: (user: DeckUser) => DeckUser,
  first?: DeckDoorAnswer,
): Promise<DeckRoomOptions> => {
  const entry = deckById(id);
  const rooms = spaceRooms;
  const artifact = entry && isSpaceRoomDeck(entry) ? entry.space?.artifact : undefined;
  if (!rooms || !artifact) {
    throw new Error(`The deck ${id} has no room on its space's service.`);
  }
  const signedIn = spaceRoomUser();
  const user = as ? as(signedIn) : signedIn;
  let held: DeckDoorAnswer | undefined = first ?? (await rooms.door(artifact));
  return deckRoomOptionsOf(held, {
    id: artifact,
    user,
    token: async () => {
      const answer = held ?? (await rooms.door(artifact));
      held = undefined;
      return answer.token;
    },
  });
};

/**
 * Write the open deck again, as it is on screen: what Save (and Ctrl/⌘+S)
 * does. Every change is already written as it is made; this is the way to
 * try again after a refused write, and to be sure.
 */
export const saveOpenDeck = async (): Promise<void> => {
  const id = state.selected;
  const entry = id ? deckById(id) : undefined;
  if (!id || !entry) {
    return;
  }
  if (isSpaceRoomDeck(entry) && deckRooms.get(id)?.session.state().readOnly) {
    // Open to view only: there is nothing of this page's to save.
    return;
  }
  await replaceDeck(id, { spec: await wholeDeckSpec(entry) });
};

/**
 * Open a deck of the reader's spaces, as the reactor's `ArtifactOpeners`
 * hands it: read its specification, register it (source `space`), open it.
 * Every later change is written back through the request's `write`; a
 * request without one opens a copy, and the list says so.
 *
 * With the rooms of its source (`configureSpaceDeckRooms`) it is edited in
 * its room: the door is asked here, once, beside the read, and a door that
 * refuses (not shared, signed out, gone) rejects with what it said: nothing
 * is opened as a copy instead. The deck read is what an empty room is seeded
 * with; a room that holds a deck replaces it. Somebody who may only view
 * joins read-only, and writes nothing back.
 *
 * Rejects with a sentence when the content is not a deck the engine draws.
 */
export const openSpaceDeck = async (request: OpenArtifactRequest): Promise<DeckEntry> => {
  const rooms = spaceRooms?.source === request.source ? spaceRooms : undefined;
  let spec: DeckSpec;
  let door: DeckDoorAnswer | undefined;
  if (rooms) {
    spaceRoomUser();
    // The door beside the read: the room is known as soon as the deck is.
    [door, spec] = await Promise.all([rooms.door(request.id), request.content.read().then(assertSpec)]);
  } else {
    spec = assertSpec(await request.content.read());
  }
  const write = request.content.write;
  const entry: DeckEntry = {
    collection: SPACE_COLLECTION,
    slug: slugify(request.id) || request.id,
    spec,
    source: 'space',
    space: {
      id: request.location?.id ?? '',
      name: request.location?.name ?? request.location?.handle ?? 'Your space',
      artifact: request.id,
      saves: Boolean(write),
      ...(door ? { room: true } : {}),
    },
  };
  const id = deckId(entry);
  if (write) {
    spaceWriters.set(id, (next) => write(next));
  } else {
    spaceWriters.delete(id);
  }
  spaceUnwritten.delete(id);
  if (door) {
    spaceDoors.set(id, door);
  } else {
    spaceDoors.delete(id);
  }
  registerDecks([entry]);
  set({ selected: id, slide: 1, revealed: state.revealed + 1, error: undefined });
  return entry;
};

/** What a rename may change: the title on the deck, and its address. */
export type RenameInput = {
  title?: string;
  slug?: string;
  collection?: string;
};

/**
 * Rename a deck: a new title, a new address, or both.
 *
 * The same record, moved: `replaceDeck` re-registers it under the new id and
 * the server moves the file. The dialog closes whatever happened to the save;
 * a backend that is down leaves a message in the list, as every write does.
 */
export const renameDeck = async (id: string, input: RenameInput): Promise<DeckWriteResult> => {
  if (!state.canManage) {
    throw new Error(DECKS_MANAGEMENT_REFUSAL);
  }
  const current = deckById(id);
  if (!current) {
    throw new Error(`There is no deck ${id} to rename.`);
  }
  const title = input.title?.trim() || current.spec.deck.title;
  const whole = await wholeDeckSpec(current);
  const result = await replaceDeck(id, {
    collection: input.collection === undefined ? undefined : input.collection.trim(),
    slug: input.slug?.trim() || undefined,
    spec: { ...whole, deck: { ...whole.deck, title } },
  });
  set({ renaming: undefined });
  return result;
};

/**
 * Remove a deck from the catalog, and from the server when there is one. A
 * deck of a space leaves this list only: the space keeps it.
 */
export const removeDeck = async (id: string): Promise<boolean> => {
  if (!state.canManage) {
    throw new Error(DECKS_MANAGEMENT_REFUSAL);
  }
  const removed = deckById(id);
  if (!removed) {
    return false;
  }
  unregisterDeck(id);
  set({
    deleting: undefined,
    renaming: state.renaming === id ? undefined : state.renaming,
  });
  if (state.selected === id) {
    closeDeck();
  }
  if (removed.source === 'space') {
    // Out of this list only: the space keeps its deck.
    spaceWriters.delete(id);
    spaceDoors.delete(id);
    spaceUnwritten.delete(id);
    return true;
  }
  await persist(
    'DELETE',
    `/decks/${id}`,
    undefined,
    'The deck was removed here but not on the server',
  );
  return true;
};

/** A 1-based slide number that exists in a deck of `total` slides. */
const assertSlideNumber = (slide: number, total: number): void => {
  if (!Number.isInteger(slide) || slide < 1 || slide > total) {
    throw new Error(`There is no slide ${slide}; the deck has ${total}.`);
  }
};

/**
 * Change a deck's slides and open it on the slide that changed.
 *
 * The three per-slide writes below are this with a different edit: copy the
 * slides, apply the edit — which says where it landed — replace the deck,
 * which saves it, then open it there. An agent's change is on screen, not
 * only on disk; a "replace slide 3" that left the deck closed would look
 * like it did nothing.
 */
const changeSlides = async (
  id: string,
  change: (slides: SlideSpec[]) => number,
): Promise<DeckWriteResult> => {
  const current = deckById(id);
  if (!current) {
    throw new Error(`There is no deck ${id}.`);
  }
  const slides = [...current.spec.slides];
  const focus = change(slides);
  const result = await replaceDeck(id, { spec: { ...(await wholeDeckSpec(current)), slides } });
  openDeck(deckId(result.entry), Math.min(Math.max(1, focus), slides.length || 1));
  return result;
};

/** Replace one slide, by its 1-based number, leaving the rest as they are. */
export const updateSlide = (
  id: string,
  slide: number,
  slideSpec: SlideSpec,
): Promise<DeckWriteResult> =>
  changeSlides(id, (slides) => {
    assertSlideNumber(slide, slides.length);
    slides[slide - 1] = slideSpec;
    return slide;
  });

/** Insert a slide before the given 1-based position; past the end appends. */
export const insertSlide = (
  id: string,
  position: number,
  slideSpec: SlideSpec,
): Promise<DeckWriteResult> =>
  changeSlides(id, (slides) => {
    const at = Math.max(1, Math.min(Math.trunc(position) || 1, slides.length + 1));
    slides.splice(at - 1, 0, slideSpec);
    return at;
  });

/** Remove one slide by its 1-based number. A deck keeps at least one. */
export const deleteSlide = (id: string, slide: number): Promise<DeckWriteResult> =>
  changeSlides(id, (slides) => {
    assertSlideNumber(slide, slides.length);
    if (slides.length === 1) {
      throw new Error('A deck needs at least one slide; delete the deck instead.');
    }
    slides.splice(slide - 1, 1);
    return Math.max(1, slide - 1);
  });

/**
 * Change the components a deck carries as code, and save the deck. The
 * change is one of `deckComponents/spec`: it throws, with a sentence, what
 * it refuses (a name taken, a component a slide still names).
 */
const changeComponents = async (id: string, change: (spec: DeckSpec) => DeckSpec): Promise<DeckWriteResult> => {
  const current = deckById(id);
  if (!current) {
    throw new Error(`There is no deck ${id}.`);
  }
  return replaceDeck(id, { spec: change(await wholeDeckSpec(current)) });
};

/** What a component is set to: all of a new one, or what changes of one the deck has. */
export type DeckComponentInput = {
  name: string;
  code?: string;
  description?: string | null;
  props?: Record<string, unknown> | null;
};

/** Add a component to a deck, or change the one of that name. */
export const setDeckComponent = (id: string, input: DeckComponentInput): Promise<DeckWriteResult> =>
  changeComponents(id, spec =>
    findDeckComponent(spec, input.name)
      ? updateDeckComponent(spec, input.name, {
          code: input.code,
          description: input.description,
          props: input.props,
        })
      : addDeckComponent(spec, {
          name: input.name,
          code: input.code as string,
          description: input.description ?? undefined,
          props: input.props ?? undefined,
        }),
  );

/** Rename a deck's component, in the slides that name it too. */
export const renameComponentOfDeck = (id: string, from: string, to: string): Promise<DeckWriteResult> =>
  changeComponents(id, spec => renameDeckComponent(spec, from, to));

/** Remove a deck's component; refused while a slide names it. */
export const removeComponentOfDeck = (id: string, name: string): Promise<DeckWriteResult> =>
  changeComponents(id, spec => removeDeckComponent(spec, name));

/** What presenting came to. Browsers grant fullscreen only from a person's click. */
export type PresentOutcome = 'entered' | 'exited' | 'blocked' | 'none';

/**
 * Present: the browser's own fullscreen, on the element Reveal measures.
 *
 * Honest about the one thing a page cannot decide: fullscreen needs a
 * person's gesture, so a call made by an agent's tool rather than a click is
 * refused by the browser. That comes back as `blocked` — for the caller to
 * say "press F" — rather than as a silent nothing.
 */
export const presentOpenDeck = async (): Promise<PresentOutcome> => {
  if (typeof document === 'undefined') {
    return 'none';
  }
  // The running deck, in its frame: the Thumbnails sidebar's vignettes carry the
  // deck's class too.
  const deck = document.querySelector('.dla-deck-frame > .dla-deck') as HTMLElement | null;
  if (!deck) {
    return 'none';
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => undefined);
    return 'exited';
  }
  if (typeof deck.requestFullscreen !== 'function') {
    return 'blocked';
  }
  try {
    await deck.requestFullscreen();
  } catch {
    return 'blocked';
  }
  // An embedded deck ignores the keyboard until it has been clicked; Reveal
  // takes focus on a `pointerdown`. Tell it what the click would.
  deck.dispatchEvent(new Event('pointerdown'));
  return 'entered';
};

/**
 * Print: the print view of the open deck in a tab of its own.
 *
 * Returns the address and whether the tab opened — a popup blocker refuses a
 * `window.open` that no click asked for, and the address is then the thing
 * to hand over.
 */
export const printOpenDeck = (): { path: string; opened: boolean } | undefined => {
  const entry = state.selected ? deckById(state.selected) : undefined;
  if (!entry || typeof window === 'undefined') {
    return undefined;
  }
  const path = deckPrintPath(entry, undefined, state.unlocked ? entry.spec.deck.access?.password : undefined);
  // The deck as it is here, for a tab that would not find it in its catalog.
  // An entry that keeps its components aside (`loadComponents`) is one a
  // host registers in its code: the print tab has it in its own catalog,
  // which wins over what is left here, and loads the components itself.
  stashDeckForPrint(path, entry.spec);
  const opened = window.open(path, '_blank', 'noopener') !== null;
  return { path, opened };
};

/**
 * Create a deck from a title: the dialog's path. A starter spec, or a copy of
 * the example the author chose, added and opened like any other.
 */
export const createDeck = async (input: NewDeckInput): Promise<DeckEntry> => {
  const { entry } = await addDeck({
    collection: input.collection,
    slug: slugify(input.title),
    spec: await newDeckSpec(input),
  });
  return entry;
};
