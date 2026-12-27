/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The catalog in sections, as the list and the page show it: the decks of
 * the store (what `decks ls` lists, plus a deck made here and not saved
 * yet), then the decks opened from the reader's spaces (by space), then the
 * examples (the decks a host or a plugin ships in its code, which no store
 * holds). A section with no deck is left out, except the store's, which says
 * it is empty where there is a store to start a deck in (`saysEmptyStore`).
 *
 * @module plugin/sections
 */

import type { DeckEntry } from '../registry/catalog';

export type DeckSectionKey = 'store' | 'spaces' | 'examples';

export type DeckSection = {
  key: DeckSectionKey;
  title: string;
  /** Its decks by collection, standalone decks first (`''`), the rest by name. */
  families: Array<[string, DeckEntry[]]>;
  count: number;
};

/** A deck of the store: listed by a backend, or made here and not saved yet. */
export const inStore = (entry: DeckEntry): boolean =>
  entry.source === 'server' || entry.source === 'session';

/** A deck opened from one of the reader's spaces. */
export const fromSpace = (entry: DeckEntry): boolean => entry.source === 'space';

/**
 * An example: a deck a host or a plugin ships in its code (`bundled`, or
 * registered without a source), which no store holds. What *New deck* offers
 * to start from.
 */
export const isExample = (entry: DeckEntry): boolean => !inStore(entry) && !fromSpace(entry);

const byFamily = (
  entries: DeckEntry[],
  family: (entry: DeckEntry) => string = (entry) => entry.collection ?? '',
): Array<[string, DeckEntry[]]> => {
  const groups = new Map<string, DeckEntry[]>();
  for (const entry of entries) {
    const key = family(entry);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
};

export const deckSections = (entries: DeckEntry[]): DeckSection[] => {
  const store = entries.filter(inStore);
  const spaces = entries.filter(fromSpace);
  const examples = entries.filter(isExample);
  const sections: DeckSection[] = [
    { key: 'store', title: 'Store', families: byFamily(store), count: store.length },
  ];
  if (spaces.length > 0) {
    sections.push({
      key: 'spaces',
      title: 'From your spaces',
      // A family per space, named as the space is.
      families: byFamily(spaces, (entry) => entry.space?.name ?? ''),
      count: spaces.length,
    });
  }
  if (examples.length > 0) {
    sections.push({
      key: 'examples',
      title: 'Examples',
      families: byFamily(examples),
      count: examples.length,
    });
  }
  return sections;
};

/**
 * Whether the list and the page offer to start a deck (*New deck*, an
 * example's *Make a copy*): only where there is a store to keep it (the
 * plugin was given a backend) and the reader may start one (the host says:
 * `editable`). A page that only shows the decks shipped in its code offers
 * neither: a deck made there would be gone at the next load. The commands
 * are not concerned: a host that keeps the decks itself makes them through
 * those.
 */
export const offersNewDeck = (editable: boolean, backendUrl: string | undefined): boolean =>
  editable && Boolean(backendUrl);

/**
 * Whether the store's section is shown with no deck in it, saying so: where a
 * deck can be started in it (`offersNewDeck`). A page with no store has none
 * to name.
 */
export const saysEmptyStore = (editable: boolean, backendUrl: string | undefined): boolean =>
  offersNewDeck(editable, backendUrl);

/**
 * The collection's name as a heading under its section, or none: a collection
 * named as its section (`examples` under Examples) would say it twice.
 */
export const familyHeading = (section: DeckSection, family: string): string | undefined =>
  family && family.toLowerCase() !== section.title.toLowerCase() ? family : undefined;
