/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The components a deck carries as code (`DeckSpec.components`), as data:
 * which slides name which component, and the deck after one is added,
 * changed, renamed or removed.
 *
 * Pure: no React, no DOM. The Python half does the same on the stored deck
 * (`datalayer_decks/components.py`).
 *
 * @module deckComponents/spec
 */

import type { BlockSpec, DeckComponentSpec, DeckSpec, SlideSpec } from '../types';

/** What a component may be named: a React component's name, such as `RevenueChart`. */
export const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/;

/** The sentence a name that is no component name is refused with. */
export const COMPONENT_NAME_RULE =
  'A component is named like a React component: a capital letter, then letters and digits (`RevenueChart`).';

/** The keys of a component, in the order they are written. */
export const COMPONENT_KEYS = ['name', 'description', 'props', 'code'] as const;

/** The deck's own components; none when the deck carries none. */
export const deckComponentsOf = (spec: Pick<DeckSpec, 'components'> | undefined): DeckComponentSpec[] =>
  Array.isArray(spec?.components) ? spec.components : [];

/** The deck's component of that name. */
export const findDeckComponent = (
  spec: Pick<DeckSpec, 'components'> | undefined,
  name: string,
): DeckComponentSpec | undefined => deckComponentsOf(spec).find(component => component?.name === name);

/** How a slide names a component: where in the slide, and by which key. */
export type ComponentUse = {
  /** The component named. */
  name: string;
  /** The slide, 0-based. */
  slide: number;
  /** Where in the deck, as validation says it: `slides[3]`, `slides[3].columns[1]`, `slides[3].backdrop`. */
  where: string;
};

type Visit = (name: string, where: string, rename: (to: string) => void) => void;

const visitBlock = (block: unknown, where: string, visit: Visit): void => {
  if (!block || typeof block !== 'object') {
    return;
  }
  const record = block as { type?: unknown; component?: unknown; blocks?: unknown };
  if (record.type === 'component' && typeof record.component === 'string') {
    visit(record.component, where, to => {
      record.component = to;
    });
  }
  if (record.type === 'stack' && Array.isArray(record.blocks)) {
    record.blocks.forEach((inner, position) => visitBlock(inner, `${where}.blocks[${position}]`, visit));
  }
};

/** Every place a slide names a component, with the way to change the name there. */
const visitSlide = (slide: SlideSpec, where: string, visit: Visit): void => {
  const record = slide as unknown as Record<string, unknown>;
  if (typeof record.backdrop === 'string' && record.backdrop) {
    visit(record.backdrop, `${where}.backdrop`, to => {
      record.backdrop = to;
    });
  }
  if (record.type === 'component' && typeof record.component === 'string') {
    visit(record.component, where, to => {
      record.component = to;
    });
  }
  if (record.type === 'title' && typeof record.visual === 'string' && record.visual) {
    visit(record.visual, `${where}.visual`, to => {
      record.visual = to;
    });
  }
  if (record.type === 'artifact' && record.visual && typeof record.visual === 'object') {
    const visual = record.visual as { component?: unknown };
    if (typeof visual.component === 'string' && visual.component) {
      visit(visual.component, `${where}.visual`, to => {
        visual.component = to;
      });
    }
  }
  if (record.type === 'columns' || record.type === 'two-columns' || record.type === 'three-columns') {
    if (Array.isArray(record.columns)) {
      record.columns.forEach((column, position) => visitBlock(column, `${where}.columns[${position}]`, visit));
    }
    visitBlock(record.left, `${where}.left`, visit);
    visitBlock(record.right, `${where}.right`, visit);
  }
};

/** Every component a slide names, wherever in the slide. */
export const componentNamesOfSlide = (slide: SlideSpec): string[] => {
  const names: string[] = [];
  visitSlide(slide, 'slide', name => names.push(name));
  return names;
};

/** Every place the deck's slides name a component: all of them, or the ones naming `name`. */
export const componentUses = (spec: Pick<DeckSpec, 'slides'>, name?: string): ComponentUse[] => {
  const uses: ComponentUse[] = [];
  (spec.slides ?? []).forEach((slide, index) => {
    if (!slide || typeof slide !== 'object') {
      return;
    }
    visitSlide(slide, `slides[${index}]`, (named, where) => {
      if (name === undefined || named === name) {
        uses.push({ name: named, slide: index, where });
      }
    });
  });
  return uses;
};

/** A block of a slide, for a caller that walks blocks itself. */
export const componentNamesOfBlock = (block: BlockSpec): string[] => {
  const names: string[] = [];
  visitBlock(block, 'block', name => names.push(name));
  return names;
};

/** A component with its keys in the order they are written, and nothing undefined. */
export const tidyComponent = (component: DeckComponentSpec): DeckComponentSpec => {
  const tidy: Record<string, unknown> = {};
  for (const key of COMPONENT_KEYS) {
    if (component[key] !== undefined) {
      tidy[key] = component[key];
    }
  }
  return tidy as DeckComponentSpec;
};

/** The deck with these components: the key dropped when there are none, kept after `slides`. */
const withComponents = (spec: DeckSpec, components: DeckComponentSpec[]): DeckSpec => {
  const { components: _before, ...rest } = spec;
  return components.length > 0 ? { ...rest, components } : rest;
};

const assertName = (name: unknown): string => {
  if (typeof name !== 'string' || !COMPONENT_NAME.test(name)) {
    throw new Error(COMPONENT_NAME_RULE);
  }
  return name;
};

const assertCode = (code: unknown): string => {
  if (typeof code !== 'string' || !code.trim()) {
    throw new Error('A component needs `code`: a TSX module whose default export is the component.');
  }
  return code;
};

/** What a new component is until its author writes over it. */
export const newComponentCode = (name: string): string =>
  [
    "import { Box, Card } from '@datalayer/primer-addons';",
    "import { Text } from '@primer/react';",
    '',
    `export default function ${name}({ title = '${name}' }: { title?: string }) {`,
    '  return (',
    '    <Card border p={4}>',
    '      <Box display="grid" gap={2}>',
    '        <Text sx={{ fontSize: 4, fontWeight: 600 }}>{title}</Text>',
    "        <Text sx={{ color: 'var(--dla-deck-muted)' }}>Write the component here.</Text>",
    '      </Box>',
    '    </Card>',
    '  );',
    '}',
    '',
  ].join('\n');

/** A name no component of the deck has: `base`, or `base2`, `base3`… */
export const freeComponentName = (spec: Pick<DeckSpec, 'components'>, base = 'NewComponent'): string => {
  const taken = new Set(deckComponentsOf(spec).map(component => component.name));
  if (!taken.has(base)) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}${suffix}`)) {
    suffix += 1;
  }
  return `${base}${suffix}`;
};

/**
 * The deck with a component added. Refuses a name that is no component name,
 * a name the deck already has, and a component with no code.
 */
export const addDeckComponent = (spec: DeckSpec, component: DeckComponentSpec): DeckSpec => {
  const name = assertName(component?.name);
  assertCode(component.code);
  if (findDeckComponent(spec, name)) {
    throw new Error(`The deck already has a component ${name}.`);
  }
  return withComponents(spec, [...deckComponentsOf(spec), tidyComponent(component)]);
};

/**
 * The deck with a component's `code`, `description` or `props` changed.
 * `null` takes a description or the props away. Refuses a component the deck
 * does not have, and empty code. The name is changed by `renameDeckComponent`.
 */
export const updateDeckComponent = (
  spec: DeckSpec,
  name: string,
  change: { code?: string; description?: string | null; props?: Record<string, unknown> | null },
): DeckSpec => {
  const current = findDeckComponent(spec, name);
  if (!current) {
    throw new Error(`The deck has no component ${name}.`);
  }
  const next: DeckComponentSpec = { ...current };
  if (change.code !== undefined) {
    next.code = assertCode(change.code);
  }
  if (change.description !== undefined) {
    next.description = change.description === null || change.description === '' ? undefined : change.description;
  }
  if (change.props !== undefined) {
    next.props = change.props === null ? undefined : change.props;
  }
  return withComponents(
    spec,
    deckComponentsOf(spec).map(component => (component.name === name ? tidyComponent(next) : component)),
  );
};

/**
 * The deck with a component renamed, and every slide that named it naming
 * the new name. Refuses a component the deck does not have, a name that is
 * no component name, and a name another component of the deck has.
 */
export const renameDeckComponent = (spec: DeckSpec, from: string, to: string): DeckSpec => {
  if (!findDeckComponent(spec, from)) {
    throw new Error(`The deck has no component ${from}.`);
  }
  assertName(to);
  if (from === to) {
    return spec;
  }
  if (findDeckComponent(spec, to)) {
    throw new Error(`The deck already has a component ${to}.`);
  }
  // A copy of the slides that name it, changed in place; the others as they are.
  const slides = spec.slides.map(slide => {
    if (!componentNamesOfSlide(slide).includes(from)) {
      return slide;
    }
    const copy = JSON.parse(JSON.stringify(slide)) as SlideSpec;
    visitSlide(copy, 'slide', (name, _where, rename) => {
      if (name === from) {
        rename(to);
      }
    });
    return copy;
  });
  return withComponents(
    { ...spec, slides },
    deckComponentsOf(spec).map(component => (component.name === from ? { ...component, name: to } : component)),
  );
};

/** The sentence a removal is refused with while slides name the component. */
export const componentInUse = (name: string, uses: ComponentUse[]): string => {
  const slides = Array.from(new Set(uses.map(use => use.slide + 1)));
  return `${name} is named by slide${slides.length === 1 ? '' : 's'} ${slides.join(', ')}: change ${
    slides.length === 1 ? 'that slide' : 'those slides'
  } first.`;
};

/**
 * The deck without a component. Refused while a slide names it: a slide
 * naming a component nobody has draws a complaint in its place.
 */
export const removeDeckComponent = (spec: DeckSpec, name: string): DeckSpec => {
  if (!findDeckComponent(spec, name)) {
    throw new Error(`The deck has no component ${name}.`);
  }
  const uses = componentUses(spec, name);
  if (uses.length > 0) {
    throw new Error(componentInUse(name, uses));
  }
  return withComponents(
    spec,
    deckComponentsOf(spec).filter(component => component.name !== name),
  );
};

/**
 * A slide that draws a component: a `component` slide, with the component's
 * example props when it has some.
 */
export const componentSlide = (component: Pick<DeckComponentSpec, 'name'> & Partial<DeckComponentSpec>): SlideSpec => ({
  type: 'component',
  title: component.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2'),
  component: component.name,
  ...(component.props ? { props: component.props } : {}),
});

/**
 * The components of `incoming` a deck takes in with slides that name them
 * (an import that adds slides). A name both have with the same code is one
 * component; with different code it is refused, by name.
 */
export const mergeDeckComponents = (spec: DeckSpec, incoming: DeckComponentSpec[]): DeckSpec => {
  const merged = [...deckComponentsOf(spec)];
  for (const component of incoming) {
    const mine = merged.find(each => each.name === component.name);
    if (!mine) {
      merged.push(component);
    } else if (mine.code !== component.code) {
      throw new Error(
        `Both decks carry a component ${component.name}, with different code: rename one of the two, then import again.`,
      );
    }
  }
  return withComponents(spec, merged);
};

/** The deck's components that these slides name: what travels with them. */
export const componentsNamedBy = (spec: Pick<DeckSpec, 'components'>, slides: SlideSpec[]): DeckComponentSpec[] => {
  const named = new Set(slides.flatMap(componentNamesOfSlide));
  return deckComponentsOf(spec).filter(component => named.has(component.name));
};
