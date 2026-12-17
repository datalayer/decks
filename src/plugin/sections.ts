/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The catalog in two sections, as the list and the page show it: the decks
 * of the store (what `decks ls` lists, plus a deck made here and not saved
 * yet), then the examples (the decks a host or a plugin ships in its code,
 * which no store holds). A section with no deck is left out, except the
 * store's, which says it is empty.
 *
 * @module plugin/sections
 */

import type { DeckEntry } from '../registry/catalog';

export type DeckSectionKey = 'store' | 'examples';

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

const byFamily = (entries: DeckEntry[]): Array<[string, DeckEntry[]]> => {
  const groups = new Map<string, DeckEntry[]>();
  for (const entry of entries) {
    const key = entry.collection ?? '';
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
};

export const deckSections = (entries: DeckEntry[]): DeckSection[] => {
  const store = entries.filter(inStore);
  const examples = entries.filter((entry) => !inStore(entry));
  const sections: DeckSection[] = [
    { key: 'store', title: 'Store', families: byFamily(store), count: store.length },
  ];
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
 * The collection's name as a heading under its section, or none: a collection
 * named as its section (`examples` under Examples) would say it twice.
 */
export const familyHeading = (section: DeckSection, family: string): string | undefined =>
  family && family.toLowerCase() !== section.title.toLowerCase() ? family : undefined;
