/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What a deck's component may import: the whole of it.
 *
 * A component of a deck (`DeckSpec.components`) is drawn in a sandboxed
 * frame whose runtime holds these modules and no other (`frame/modules.ts`
 * is the same list, as imports; a test keeps the two equal). An import of
 * anything else is refused when the code is compiled, with the name of the
 * module, and shown in the slide's place.
 *
 * `'*'` is every export of the module; a list is those names alone. What is
 * not here is inlined in the component's own code: a drawing of a design
 * library, an icon of another set, a table of figures.
 *
 * @module deckComponents/surface
 */

export const COMPONENT_IMPORT_SURFACE: Record<string, '*' | readonly string[]> = {
  /** React itself: hooks, `Fragment`, `createElement`, and the JSX the code is written in. */
  react: '*',
  /** Every Octicon (`RocketIcon`, `CheckIcon`…). */
  '@primer/octicons-react': '*',
  /**
   * The design system's layout pieces, and the palette of the theme in force
   * (`useColorPalette()`: its roles and hues as colours, and `isLight`), for
   * a drawing that colours itself.
   */
  '@datalayer/primer-addons': ['Box', 'Card', 'Notice', 'useColorPalette'],
  /** Primer's text and controls. */
  '@primer/react': [
    'Text',
    'Heading',
    'Label',
    'Button',
    'IconButton',
    'CounterLabel',
    'StateLabel',
    'ProgressBar',
    'Spinner',
    'Truncate',
    /** A link as it looks. In a frame it opens nothing: a component's frame goes nowhere. */
    'Link',
  ],
  /** The deck's own: `useColorMode()`, whether the page is drawn `light` or `dark`. */
  '@datalayer/decks': ['useColorMode'],
};

/** The modules of the surface, for a message that lists them. */
export const COMPONENT_IMPORT_MODULES: string[] = Object.keys(COMPONENT_IMPORT_SURFACE);

/** The name the frame gives React under, for the JSX of code that imports no React. */
export const FRAME_REACT = '__deckReact';
