/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The theme a frame was told, for the component's hooks.
 *
 * The page's theme store is not in the frame: what the page wears is said by
 * a message (`protocol.ts`, `theme`). `runtime.tsx` keeps the last one here,
 * and the two hooks of the import surface answer from it: `useColorMode()`
 * (`@datalayer/decks`) and `useColorPalette()` (`@datalayer/primer-addons`).
 * A component that reads either is drawn again when the theme changes.
 *
 * @module deckComponents/frame/theme
 */

import { useSyncExternalStore } from 'react';

/** The palette as it crosses: colours by name, and `isLight`. */
export type FramePalette = Record<string, string | boolean>;

type Told = { colorMode: 'light' | 'dark'; palette: FramePalette };

let told: Told = { colorMode: 'light', palette: { isLight: true } };
const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Colours by name and `isLight`, and nothing else of what was sent. */
const paletteOf = (given: unknown, colorMode: 'light' | 'dark'): FramePalette => {
  const palette: FramePalette = {};
  if (given && typeof given === 'object' && !Array.isArray(given)) {
    for (const [name, value] of Object.entries(given)) {
      if (typeof value === 'string') {
        palette[name] = value;
      }
    }
  }
  palette.isLight = colorMode === 'light';
  return palette;
};

/** What the page said it wears. The same theme said again changes nothing. */
export const setFrameTheme = (colorMode: 'light' | 'dark', palette?: unknown): void => {
  const next = paletteOf(palette, colorMode);
  if (told.colorMode === colorMode && JSON.stringify(told.palette) === JSON.stringify(next)) {
    return;
  }
  told = { colorMode, palette: next };
  listeners.forEach(listener => listener());
};

/** Whether the page that shows the deck is drawn `light` or `dark`. */
export const useColorMode = (): 'light' | 'dark' =>
  useSyncExternalStore(
    subscribe,
    () => told.colorMode,
    () => told.colorMode,
  );

/**
 * The palette of the page's theme: its roles (`glow`, `accent`, `textMuted`…)
 * and hues (`blue`, `violet`…) as colours, and `isLight`.
 */
export const useColorPalette = <Palette = FramePalette>(): Palette =>
  useSyncExternalStore(
    subscribe,
    () => told.palette,
    () => told.palette,
  ) as Palette;
