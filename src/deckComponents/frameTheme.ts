/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The theme a component's frame is sent: what the page is wearing, as data.
 *
 * A frame is another document, so nothing of the page's styles reaches it.
 * What it needs is said: the colour mode, the design system's CSS variables
 * for the theme in force (`exportPortableTheme` of primer-addons, over
 * Primer's own base values), the deck's own (`--dla-deck-*`, the template's
 * theme) and, where the component sits on a slide, what that place resolved
 * them to (a slide in a tone of its own changes the accent), the palette of
 * the theme in force (what `useColorPalette()` answers) and the text it
 * inherits there.
 *
 * @module deckComponents/frameTheme
 */

import { exportPortableTheme, getColorPalette, primerBaseVars } from '@datalayer/primer-addons';
import { useDecksTheme, type DecksTheme } from '../host';
import type { FrameTheme } from './protocol';

/** The mode showing, for a preference that may be `auto`. */
export const effectiveColorMode = ({ theme, colorMode }: DecksTheme): 'light' | 'dark' =>
  colorMode === 'auto' ? (getColorPalette(theme, colorMode).isLight ? 'light' : 'dark') : colorMode;

/**
 * The line height a component inherits on the slide, said so that the frame's
 * text inherits it the same way: as a number, a share of each text's own size.
 *
 * A computed style answers a line height in pixels, worked out for the size of
 * the text it was asked on (a slide's 28px text at 1.3 is `36.4px`). Given to
 * the frame's body as it is, every smaller text of the component would keep
 * those 36.4px a line, and the frame would end taller than the same component
 * drawn in the page, over what stands under it on the slide. `normal` and
 * what is no length stay as they are.
 */
export const inheritedLineHeight = (lineHeight: string | undefined, fontSize: string | undefined): string | undefined => {
  if (!lineHeight) {
    return undefined;
  }
  const line = /^(-?\d*\.?\d+)px$/.exec(lineHeight.trim());
  const size = /^(-?\d*\.?\d+)px$/.exec((fontSize ?? '').trim());
  if (!line || !size || Number(size[1]) <= 0) {
    return lineHeight;
  }
  return String(Math.round((Number(line[1]) / Number(size[1])) * 1000) / 1000);
};

/**
 * The theme for a frame: the host's theme in force, the deck's variables,
 * and what `element` (the place the frame sits in) resolved them to.
 */
export const frameThemeOf = (
  theme: DecksTheme,
  deckVariables: Record<string, string>,
  element?: Element | null,
): FrameTheme => {
  const colorMode = effectiveColorMode(theme);
  const variables: Record<string, string> = {
    ...primerBaseVars[colorMode],
    ...exportPortableTheme(theme.theme).modes[colorMode],
    ...deckVariables,
  };
  let text: FrameTheme['text'];
  if (element && typeof window !== 'undefined') {
    const computed = window.getComputedStyle(element);
    for (const name of Object.keys(deckVariables)) {
      const resolved = computed.getPropertyValue(name).trim();
      if (resolved) {
        variables[name] = resolved;
      }
    }
    text = {
      color: computed.color || undefined,
      fontFamily: computed.fontFamily || undefined,
      fontSize: computed.fontSize || undefined,
      lineHeight: inheritedLineHeight(computed.lineHeight, computed.fontSize),
    };
  }
  return { colorMode, variables, palette: { ...getColorPalette(theme.theme, colorMode) }, text };
};

/**
 * Whether the deck is drawn `light` or `dark`: the theme in force where the
 * caller is drawn. A component of a deck imports it from `@datalayer/decks`
 * and gets, in its frame, the mode of the page that shows the deck.
 */
export const useColorMode = (): 'light' | 'dark' => effectiveColorMode(useDecksTheme());
