/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The decks a host knows about, as a live catalog.
 *
 * The landing kept its decks in a static array beside their specs. Here the
 * array is a store: a host registers the decks it ships, a plugin registers
 * the ones it fetched from a server, a "new deck" dialog registers the one it
 * just made — and everything that lists decks re-renders. The definitions
 * themselves stay wherever they were written; this only knows they exist.
 *
 * A deck of a family is `<route>/startups/x`, one that stands alone is
 * `<route>/investors`, a slide is a trailing number. The route is `/decks`
 * unless the host says otherwise with `setDecksRoute` — the landing serves its
 * presentations under `/visitors/decks`.
 *
 * @module registry/catalog
 */

import type { DeckComponentOrder } from '../deckComponents/scope';
import type { DeckComponentSpec, DeckSpec } from '../types';

/** The engine's own route prefix, the one its app and server serve. */
export const DECKS_ROUTE = '/decks';

let route = DECKS_ROUTE;

/**
 * Where this host serves its decks: what `deckPath`, `deckPrintPath` and the
 * print command build on. Call it once, before anything builds an address.
 *
 * Throws on a prefix that is not an absolute path of plain segments —
 * `/visitors/decks`, never `decks`, `/decks/`, `//decks` or one with a query —
 * rather than build addresses that go nowhere.
 */
export const setDecksRoute = (prefix: string): void => {
  if (typeof prefix !== 'string' || !/^(\/[A-Za-z0-9._~-]+)+$/.test(prefix)) {
    throw new Error(
      `The decks route must be an absolute path such as "/visitors/decks", not ${JSON.stringify(prefix)}.`,
    );
  }
  route = prefix;
};

/** The route prefix in use: `DECKS_ROUTE` unless a host set another. */
export const decksRoute = (): string => route;

export type DeckEntry = {
  /** A family of decks, for the address and for grouping. Optional. */
  collection?: string;
  slug: string;
  spec: DeckSpec;
  /**
   * Where it came from, for a list that wants to say. `bundled` is the
   * host's own code, `server` a backend, `session` something made just now,
   * `space` an artifact of the reader's spaces, opened here (`space` says which).
   */
  source?: 'bundled' | 'server' | 'session' | 'space';
  /** The space a `space` deck came from, and whether a change is saved back to it. */
  space?: SpaceOrigin;
  /**
   * Whose component draws a name both this deck and the host have
   * (`DeckComponentOrder`). A host sets `host-first` on the decks it ships in
   * its own code, and on no other; the catalog's view honours it for those
   * only (never for a deck of a store or of a space).
   */
  componentOrder?: DeckComponentOrder;
  /**
   * The deck's components as code, when the host keeps them out of `spec`
   * until they are needed: `spec.components` is then absent. A host gives a
   * dynamic `import()` of the module that holds them, so the code is fetched
   * when the deck leaves the page or is read as a whole (an export, a copy,
   * an agent reading it), or drawn from its own code. Read the whole deck
   * with `wholeDeckSpec`, never `spec` alone, wherever the components count.
   */
  loadComponents?: () => Promise<DeckComponentSpec[]>;
};

/** One load per loader, shared by every reader; a failed one is forgotten. */
const componentLoads = new WeakMap<() => Promise<DeckComponentSpec[]>, Promise<DeckComponentSpec[]>>();

/** Whether an entry's components are still to be loaded: it has a loader, and its `spec` none. */
export const deckComponentsPending = (entry: Pick<DeckEntry, 'spec' | 'loadComponents'>): boolean =>
  Boolean(entry.loadComponents) && !entry.spec.components?.length;

/**
 * The deck of an entry with its components: `spec` as it is when the entry
 * has no loader (or `spec` has components already), else `spec` with what
 * `loadComponents` answers. The loader is called once, whoever asks and how
 * often; a load that fails rejects here with a sentence saying so, and the
 * next ask tries again. Nothing is ever answered without the components.
 */
export const wholeDeckSpec = async (entry: Pick<DeckEntry, 'spec' | 'loadComponents'>): Promise<DeckSpec> => {
  const load = entry.loadComponents;
  if (!load || !deckComponentsPending(entry)) {
    return entry.spec;
  }
  let loading = componentLoads.get(load);
  if (!loading) {
    loading = Promise.resolve()
      .then(load)
      .then(components => {
        if (!Array.isArray(components)) {
          throw new Error('its loader did not answer a list of components');
        }
        return components;
      });
    componentLoads.set(load, loading);
    loading.catch(() => {
      if (componentLoads.get(load) === loading) {
        componentLoads.delete(load);
      }
    });
  }
  let components: DeckComponentSpec[];
  try {
    components = await loading;
  } catch (error) {
    throw new Error(
      `The components of “${entry.spec.deck.title}” could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { ...entry.spec, components };
};

/** Where a deck opened from a space came from. */
export type SpaceOrigin = {
  /** The space's id. */
  id: string;
  /** The space's name, for the list. */
  name: string;
  /** The deck's id in the space. */
  artifact: string;
  /** Whether a change is written back to the space; else the deck here is a copy. */
  saves: boolean;
  /**
   * The deck is edited in its room on the space's service, with whoever else
   * has it open: it is changed in that room or not at all, and what is
   * written back to the space is the room's deck.
   */
  room?: boolean;
};

/** The stable identity of an entry: its address without the route prefix. */
export const deckId = (entry: Pick<DeckEntry, 'collection' | 'slug'>): string =>
  entry.collection ? `${entry.collection}/${entry.slug}` : entry.slug;

let entries: DeckEntry[] = [];
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((listener) => listener());

/** Every deck registered, in registration order. A fresh array per change. */
export const listDecks = (): DeckEntry[] => entries;

/**
 * Register decks. An entry whose id is already known replaces the old one, so
 * a server's copy can supersede a bundled placeholder. Returns an undo that
 * removes exactly what was added.
 */
export const registerDecks = (added: DeckEntry[]): (() => void) => {
  if (added.length === 0) {
    return () => undefined;
  }
  const ids = new Set(added.map(deckId));
  entries = [...entries.filter((entry) => !ids.has(deckId(entry))), ...added];
  emit();
  return () => {
    entries = entries.filter((entry) => !added.includes(entry));
    emit();
  };
};

export const unregisterDeck = (id: string): void => {
  const before = entries.length;
  entries = entries.filter((entry) => deckId(entry) !== id);
  if (entries.length !== before) {
    emit();
  }
};

/** Forget everything. For tests, and for a host that reloads its catalog. */
export const clearDecks = (): void => {
  entries = [];
  emit();
};

export const subscribeDecks = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const deckPath = (
  entry: Pick<DeckEntry, 'collection' | 'slug'>,
  slide?: number,
): string => {
  const base = `${route}/${deckId(entry)}`;
  return slide && slide > 1 ? `${base}/${slide}` : base;
};

/**
 * The key a deck's remembered password is kept under: `/decks/<id>`, whatever
 * the route. An identity, not an address — it was the address when the route
 * was fixed, and a host that moves its route must not forget every password
 * its readers saved.
 */
export const deckAccessKey = (entry: Pick<DeckEntry, 'collection' | 'slug'>): string =>
  `${DECKS_ROUTE}/${deckId(entry)}`;

/** A slide number from an address segment: `9`, `-1` for the last, else 1. */
export const resolveSlide = (segment: string | undefined, total: number): number => {
  if (total < 1) {
    return 1;
  }
  const n = segment && /^-?\d+$/.test(segment) ? Number(segment) : NaN;
  if (!Number.isFinite(n) || n === 0) {
    return 1;
  }
  const fromEnd = n < 0 ? total + n + 1 : n;
  return Math.min(Math.max(fromEnd, 1), total);
};

/** The address parameter a deck's password may come in; its gate reads it once and takes it off the address. */
export const DECK_PASSWORD_PARAM = 'deckPassword';

/**
 * Where a deck prints. `password` is the deck's own, for a reader its gate
 * already let through (one who may open every deck): the print tab is a new
 * page with a gate of its own, and would ask again.
 */
export const deckPrintPath = (
  entry: Pick<DeckEntry, 'collection' | 'slug'>,
  theme?: { variant?: string; colorMode?: string },
  password?: string,
): string => {
  const query = new URLSearchParams();
  if (password) {
    query.set(DECK_PASSWORD_PARAM, password);
  }
  if (theme?.variant) {
    query.set('theme', theme.variant);
  }
  if (theme?.colorMode) {
    query.set('mode', theme.colorMode);
  }
  const search = query.toString();
  return `${deckPath(entry)}/print${search ? `?${search}` : ''}`;
};

export const deckAt = (
  collection: string | undefined,
  slug: string | undefined,
): DeckEntry | undefined =>
  entries.find((entry) => entry.collection === collection && entry.slug === slug);

export const deckById = (id: string): DeckEntry | undefined =>
  entries.find((entry) => deckId(entry) === id);

/**
 * Resolve the ambiguous segments of a deck address against the catalog.
 *
 * `<route>/a/b` is either a family and a deck, or a deck and a slide; a router
 * pattern cannot tell them apart and the catalog can. The nested reading wins
 * when it exists, so a family whose name is also a standalone deck's slide
 * number is the one case this cannot serve — and nobody names a family `9`.
 */
export const resolveDeckRoute = (
  first: string | undefined,
  second: string | undefined,
  third: string | undefined,
): { entry?: DeckEntry; slideSegment?: string } => {
  const nested = deckAt(first, second);
  if (nested) {
    return { entry: nested, slideSegment: third };
  }
  const standalone = deckAt(undefined, first);
  if (standalone) {
    return { entry: standalone, slideSegment: second };
  }
  return {};
};
