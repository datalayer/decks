/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The theme and colour mode a deck is shown in: the *Appearance* panel.
 *
 * Three sources, in the reader's words:
 *
 * - `site` — follow the site: the theme and colour mode the host (the reader)
 *   picked, whatever the deck asks;
 * - `deck` — as the deck was made: `deck.theme` and `deck.colorMode` of its
 *   spec, when it names them (the site's otherwise). What a deck shows when
 *   nobody chose anything;
 * - `custom` — a theme and a colour mode picked here.
 *
 * Where a choice is kept depends on who chooses. The deck's owner (a host
 * that gave `DeckView` an `onSpecChange`) writes it into the spec —
 * `applyAppearance` — so `site` clears `deck.theme`/`deck.colorMode` and
 * `custom` sets them. A reader keeps it per viewer, per deck, in this
 * browser's local storage (`readViewerAppearance`, `writeViewerAppearance`),
 * and the deck is not changed.
 *
 * Whatever wins is applied to the whole page through `deckThemeOverride`.
 *
 * @module appearance
 */

import { useCallback, useState } from 'react';
import { themeConfigs, type ColorMode, type ThemeVariant } from '@datalayer/primer-addons';
import type { DeckThemeOverride } from './deckThemeOverride';
import type { DeckSpec } from './types';

/** Where a deck's theme comes from. */
export type DeckAppearanceSource = 'site' | 'deck' | 'custom';

/** A choice made in the *Appearance* panel. */
export type DeckAppearance = {
  source: DeckAppearanceSource;
  /** With `custom`: the theme; the site's when absent. */
  variant?: ThemeVariant;
  /** With `custom`: the colour mode; the site's when absent. */
  colorMode?: ColorMode;
};

/** What a deck shows when nobody chose anything: as it was made. */
export const AS_THE_DECK_ASKS: DeckAppearance = { source: 'deck' };

/** The colour modes offered, in the panel's order. */
export const DECK_COLOR_MODES: readonly ColorMode[] = ['light', 'dark', 'auto'];

/** One theme the panel offers: its variant and the name shown. */
export type DeckThemeOption = { variant: ThemeVariant; label: string; brandColor: string };

/** The themes of `@datalayer/primer-addons`, as the panel lists them. */
export const deckThemeOptions = (): DeckThemeOption[] =>
  (Object.keys(themeConfigs) as ThemeVariant[]).map(variant => ({
    variant,
    label: themeConfigs[variant].label,
    brandColor: themeConfigs[variant].brandColor,
  }));

const isVariant = (value: unknown): value is ThemeVariant =>
  typeof value === 'string' && value in themeConfigs;

const isColorMode = (value: unknown): value is ColorMode =>
  value === 'light' || value === 'dark' || value === 'auto';

/** The theme the spec asks for, checked against the registry. */
export const specAppearance = (spec: DeckSpec): DeckThemeOverride => ({
  variant: isVariant(spec.deck.theme) ? spec.deck.theme : undefined,
  colorMode: isColorMode(spec.deck.colorMode) ? spec.deck.colorMode : undefined,
});

/**
 * What to lay over the page for this deck and this choice: nothing for
 * `site`, the spec's theme for `deck`, the pick for `custom`.
 */
export const appearanceOverride = (
  spec: DeckSpec,
  choice: DeckAppearance = AS_THE_DECK_ASKS,
): DeckThemeOverride => {
  if (choice.source === 'site') {
    return {};
  }
  if (choice.source === 'custom') {
    return { variant: choice.variant, colorMode: choice.colorMode };
  }
  return specAppearance(spec);
};

/**
 * The owner's choice, written into the spec: `site` takes `deck.theme` and
 * `deck.colorMode` out, `custom` sets what was picked (and takes out what was
 * left to the site), `deck` leaves the spec as it is.
 */
export const applyAppearance = (spec: DeckSpec, choice: DeckAppearance): DeckSpec => {
  if (choice.source === 'deck') {
    return spec;
  }
  const { theme: _theme, colorMode: _colorMode, ...rest } = spec.deck;
  const deck = { ...rest } as DeckSpec['deck'];
  if (choice.source === 'custom') {
    if (choice.variant) {
      deck.theme = choice.variant;
    }
    if (choice.colorMode) {
      deck.colorMode = choice.colorMode;
    }
  }
  return { ...spec, deck };
};

/** What the owner's spec says, as a choice: `custom` when it names a theme or a mode. */
export const ownerAppearance = (spec: DeckSpec): DeckAppearance => {
  const asked = specAppearance(spec);
  return asked.variant || asked.colorMode
    ? { source: 'custom', variant: asked.variant, colorMode: asked.colorMode }
    : { source: 'site' };
};

const STORAGE_PREFIX = 'dla-deck-appearance:';

/** The local-storage key a reader's choice for this deck is kept under. */
export const viewerAppearanceKey = (deckKey: string): string => `${STORAGE_PREFIX}${deckKey}`;

const parseAppearance = (text: string | null): DeckAppearance | undefined => {
  if (!text) {
    return undefined;
  }
  try {
    const value = JSON.parse(text) as Partial<DeckAppearance>;
    if (value.source !== 'site' && value.source !== 'deck' && value.source !== 'custom') {
      return undefined;
    }
    return {
      source: value.source,
      variant: isVariant(value.variant) ? value.variant : undefined,
      colorMode: isColorMode(value.colorMode) ? value.colorMode : undefined,
    };
  } catch {
    return undefined;
  }
};

/**
 * The reader's choice for a deck, from this browser: as the deck asks when
 * nothing was kept, or when storage cannot be read (a private window).
 */
export const readViewerAppearance = (deckKey: string): DeckAppearance => {
  try {
    return parseAppearance(window.localStorage.getItem(viewerAppearanceKey(deckKey))) ?? AS_THE_DECK_ASKS;
  } catch {
    return AS_THE_DECK_ASKS;
  }
};

/** Keep the reader's choice for a deck; as the deck asks is kept as nothing. */
export const writeViewerAppearance = (deckKey: string, choice: DeckAppearance): void => {
  try {
    const key = viewerAppearanceKey(deckKey);
    if (choice.source === 'deck') {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(choice));
    }
  } catch {
    // Storage refused (a private window, blocked site data): the choice holds
    // for as long as the page is open.
  }
};

/**
 * The reader's choice for a deck and a way to change it: kept in local
 * storage under `deckKey`, or for the page's life when there is no key.
 */
export const useViewerAppearance = (
  deckKey: string | undefined,
): [DeckAppearance, (choice: DeckAppearance) => void] => {
  const [state, setState] = useState<{ key?: string; choice: DeckAppearance }>(() => ({
    key: deckKey,
    choice: deckKey ? readViewerAppearance(deckKey) : AS_THE_DECK_ASKS,
  }));
  // Another deck in the same view: its own choice.
  const current =
    state.key === deckKey
      ? state.choice
      : deckKey
        ? readViewerAppearance(deckKey)
        : AS_THE_DECK_ASKS;
  if (state.key !== deckKey) {
    setState({ key: deckKey, choice: current });
  }
  const choose = useCallback(
    (choice: DeckAppearance) => {
      if (deckKey) {
        writeViewerAppearance(deckKey, choice);
      }
      setState({ key: deckKey, choice });
    },
    [deckKey],
  );
  return [current, choose];
};
