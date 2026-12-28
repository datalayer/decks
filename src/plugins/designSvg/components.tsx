/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The SVGs of `@datalayer/design`, each as a component a slide may name.
 *
 * One component per SVG, under the SVG's own name: a slide writes
 * `component: SvgDeckArtifact`, a title `visual: SvgAgentsHero`, as the
 * design system's own pages import them. Every drawing the package exports
 * as a React component and that draws with no props is offered; the list is
 * read from the package, so an SVG added there is offered here.
 *
 * Each is drawn in a box of its own, which is what makes one definition
 * serve the three places a slide names a component: the drawings that fill
 * their parent (`position: absolute`) get a positioned parent with a size,
 * and the ones as tall as their width are kept inside the box they are
 * given. The props size that box and recolour the drawing; anything else a
 * slide gives is handed to the SVG as it is (`labels`, `size`…).
 *
 * @module components
 */

import type { ComponentType, CSSProperties, JSX } from 'react';
import * as design from '@datalayer/design';
import { useColorPalette, type ColorPalette } from '@datalayer/primer-addons';
import type { DeckComponentDefinition } from '../../registry/components';
import { DECKS_DESIGN_SVG_PROVIDER } from './names';

/** What a slide may give a design SVG, beside the SVG's own props. */
export type DesignSvgProps = {
  /** The box's width: pixels of the slide (1280 wide), or any CSS width. The whole place it is given when absent. */
  width?: number | string;
  /** The box's height: pixels of the slide (720 high), or any CSS height. The whole place it is given when absent. */
  height?: number | string;
  /** The most the box is wide, the drawing centred in its place: `480`, `"60%"`. */
  maxWidth?: number | string;
  /**
   * Colours of the palette to draw with in place of the theme's, by role or
   * hue (`primary`, `accent`, `pop`, `glow`, `surge`, `flame`, `gold`,
   * `bgPanel`…): `{ "primary": "#8250df" }`. The rest stay the theme's.
   */
  colors?: Partial<Record<keyof ColorPalette, string>>;
  /** The SVG's own props, handed on as they are. */
  [prop: string]: unknown;
};

/**
 * The exports of the design package that are drawings and are not offered:
 * each needs props a slide cannot be left without.
 */
export const DESIGN_SVG_LEFT_OUT: Readonly<Record<string, string>> = {
  SvgNotebookMock: 'draws the notebook it is given: it has none of its own',
};

/** The drawing fills the box it is in, whole and centred, whichever way it sizes itself. */
const FIT = '.dla-deck-design-svg > svg, .dla-deck-design-svg > img { max-width: 100%; max-height: 100%; }';

const BOX: CSSProperties = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  // Both: a grid cell, a column flex item and the backdrop layer each need one of the two.
  flex: '1 1 auto',
  minHeight: 0,
  minWidth: 0,
  margin: '0 auto',
  overflow: 'hidden',
};

/** The words of a component's name: `SvgDeckArtifact` is "Deck Artifact". */
export const designSvgTitle = (name: string): string =>
  name
    .replace(/^Svg/, '')
    .replace(/_/g, '.')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

/** One SVG of the design package, as the component slides name. */
const designSvg = (name: string, Svg: ComponentType<any>): ComponentType<DesignSvgProps> => {
  const DesignSvg = ({ width, height, maxWidth, colors, ...own }: DesignSvgProps): JSX.Element => {
    const theme = useColorPalette();
    // The theme's palette as it is, unless the slide names colours of its own.
    const palette = colors && Object.keys(colors).length > 0 ? ({ ...theme, ...colors } as ColorPalette) : undefined;
    return (
      <div
        className="dla-deck-design-svg"
        data-design-svg={name}
        style={{ ...BOX, width: width ?? '100%', height: height ?? '100%', maxWidth }}
      >
        <style>{FIT}</style>
        <Svg {...own} {...(palette ? { palette } : {})} />
      </div>
    );
  };
  DesignSvg.displayName = name;
  return DesignSvg;
};

const PROPS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    width: { type: ['number', 'string'], description: 'The box width: slide pixels (of 1280), or a CSS width.' },
    height: { type: ['number', 'string'], description: 'The box height: slide pixels (of 720), or a CSS height.' },
    maxWidth: { type: ['number', 'string'], description: 'The most the box is wide; the drawing is centred.' },
    colors: {
      type: 'object',
      description: 'Palette colours to draw with in place of the theme’s, by role or hue.',
      additionalProperties: { type: 'string' },
    },
  },
  additionalProperties: true,
};

const EXAMPLES: DeckComponentDefinition['examples'] = [
  { label: 'Narrower, centred', props: { maxWidth: 480 } },
  { label: 'A box of its own', props: { width: 640, height: 360 } },
  { label: 'Recoloured', props: { colors: { primary: '#8250df', pop: '#bf3989' } } },
];

/** Whether an export of the design package is a React component: a function, or what `forwardRef` and `memo` make. */
const isComponent = (value: unknown): value is ComponentType<any> =>
  typeof value === 'function' || (typeof value === 'object' && value !== null && '$$typeof' in value);

/** The names of the design package's SVGs offered to slides, by name. */
export const designSvgNames = (): string[] =>
  Object.keys(design)
    .filter(name => /^Svg[A-Z0-9]/.test(name) && isComponent((design as Record<string, unknown>)[name]))
    .filter(name => !(name in DESIGN_SVG_LEFT_OUT))
    .sort((a, b) => a.localeCompare(b));

/** Every SVG of the design package as a component definition for the decks' registry. */
export const designSvgComponents = (): DeckComponentDefinition[] =>
  designSvgNames().map(name => ({
    name,
    Component: designSvg(name, (design as unknown as Record<string, ComponentType<any>>)[name]),
    description: `The “${designSvgTitle(name)}” illustration of the Datalayer design system.`,
    provider: DECKS_DESIGN_SVG_PROVIDER,
    examples: EXAMPLES,
    propsSchema: PROPS_SCHEMA,
  }));
