/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What the editor's *Components* tab lists and does, as data: the deck's own
 * components with the slides that name each, the names slides use that
 * nobody has, and each action as the deck after it or the sentence it is
 * refused with.
 *
 * @module editor/componentList
 */

import {
  addDeckComponent,
  componentInUse,
  componentSlide,
  componentUses,
  deckComponentsOf,
  findDeckComponent,
  freeComponentName,
  newComponentCode,
  removeDeckComponent,
  renameDeckComponent,
  updateDeckComponent,
} from '../deckComponents/spec';
import { hasDeckComponent } from '../registry/components';
import { insertSlideAt } from '../slideOps';
import type { DeckSpec } from '../types';

/** One line of the list. */
export type ComponentRow = {
  name: string;
  description?: string;
  /** The slides that name it, 1-based, each once, in order. */
  slides: number[];
  /** How many lines its code has. */
  lines: number;
};

const slidesOf = (spec: DeckSpec, name: string): number[] =>
  Array.from(new Set(componentUses(spec, name).map(use => use.slide + 1)));

/** The deck's own components, in the order the deck holds them. */
export const componentRows = (spec: DeckSpec): ComponentRow[] =>
  deckComponentsOf(spec).map(component => ({
    name: component.name,
    description: component.description,
    slides: slidesOf(spec, component.name),
    lines: typeof component.code === 'string' ? component.code.replace(/\n$/, '').split('\n').length : 0,
  }));

/** A name slides use that is not the deck's own. */
export type NamedElsewhere = {
  name: string;
  slides: number[];
  /** The host registered it: drawn here, and lost where the deck is opened elsewhere. */
  registered: boolean;
};

/**
 * The names slides use that the deck does not carry: the host's own
 * (`registered`), which are drawn here and nowhere else, and the ones
 * nobody has.
 */
export const namedElsewhere = (spec: DeckSpec): NamedElsewhere[] => {
  const names = Array.from(new Set(componentUses(spec).map(use => use.name))).filter(
    name => !findDeckComponent(spec, name),
  );
  return names.map(name => ({ name, slides: slidesOf(spec, name), registered: hasDeckComponent(name) }));
};

/** What an action came to: the deck after it (and what to select or show), or why it was refused. */
export type ComponentChange =
  | { spec: DeckSpec; selected?: string; slide?: number; problem?: undefined }
  | { spec?: undefined; selected?: undefined; slide?: undefined; problem: string };

const attempt = (change: () => Omit<Extract<ComponentChange, { spec: DeckSpec }>, 'problem'>): ComponentChange => {
  try {
    return change();
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
};

/** A new component, named as nobody is, selected. `name` when a slide already names one nobody has. */
export const addComponent = (spec: DeckSpec, name?: string): ComponentChange =>
  attempt(() => {
    const free = name ?? freeComponentName(spec);
    return { spec: addDeckComponent(spec, { name: free, code: newComponentCode(free) }), selected: free };
  });

/** A component renamed, in the slides that name it too. */
export const renameComponent = (spec: DeckSpec, from: string, to: string): ComponentChange =>
  attempt(() => ({ spec: renameDeckComponent(spec, from, to.trim()), selected: to.trim() }));

/** A component's code, description or example props changed. */
export const changeComponent = (
  spec: DeckSpec,
  name: string,
  change: Parameters<typeof updateDeckComponent>[2],
): ComponentChange => attempt(() => ({ spec: updateDeckComponent(spec, name, change), selected: name }));

/**
 * A component's code as it is being typed: kept whatever it is, empty
 * included, so the field never fights the person typing. Validation refuses
 * a deck whose component has no code when it is saved.
 */
export const typeComponentCode = (spec: DeckSpec, name: string, code: string): ComponentChange =>
  attempt(() => {
    if (!findDeckComponent(spec, name)) {
      throw new Error(`The deck has no component ${name}.`);
    }
    return {
      spec: {
        ...spec,
        components: deckComponentsOf(spec).map(component => (component.name === name ? { ...component, code } : component)),
      },
      selected: name,
    };
  });

/** Why a component cannot be removed now, or nothing when it can. */
export const removalRefusal = (spec: DeckSpec, name: string): string | undefined => {
  const uses = componentUses(spec, name);
  return uses.length > 0 ? componentInUse(name, uses) : undefined;
};

/** A component removed; refused while a slide names it. The next one in the list is selected. */
export const removeComponent = (spec: DeckSpec, name: string): ComponentChange =>
  attempt(() => {
    const before = deckComponentsOf(spec).map(component => component.name);
    const next = removeDeckComponent(spec, name);
    const at = before.indexOf(name);
    const left = before.filter(each => each !== name);
    return { spec: next, selected: left[Math.min(at, left.length - 1)] };
  });

/** A slide drawing the component, right after the slide at `after` (0-based), and shown. */
export const insertComponentSlide = (spec: DeckSpec, name: string, after: number): ComponentChange =>
  attempt(() => {
    const component = findDeckComponent(spec, name);
    if (!component) {
      throw new Error(`The deck has no component ${name}.`);
    }
    const change = insertSlideAt(spec, after + 1, componentSlide(component));
    return { spec: change.spec, selected: name, slide: change.index };
  });

/** Example props, read from the text a person typed: a JSON object, or nothing when the text is empty. */
export const readPropsText = (
  text: string,
): { props: Record<string, unknown> | null; problem?: undefined } | { props?: undefined; problem: string } => {
  if (!text.trim()) {
    return { props: null };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { problem: `Not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: 'Example props are a JSON object: { "title": "…" }.' };
  }
  return { props: value as Record<string, unknown> };
};

/** Example props as the text a person edits. */
export const propsText = (props: Record<string, unknown> | undefined): string =>
  props === undefined ? '' : JSON.stringify(props, null, 2);

/** One example of the props a component is given: its own, or a slide's. */
export type PropsExample = {
  /** Where it is from: `example` for the component's own, else the slide's index. */
  slide?: number;
  /** What it is called in the list. */
  label: string;
  props: Record<string, unknown>;
  /** The lines a slide writes to draw the component with these props, as YAML. */
  written: string;
};

const propsRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Examples of the props `name` is drawn with: the component's own example
 * first, then what each slide of the deck gives it, in the deck's order
 * (a component slide's or a block's `props`, a title's `visualProps`). Each
 * comes with the lines a slide writes for it.
 */
export const propsExamples = (spec: DeckSpec, name: string, toYaml: (value: unknown) => string): PropsExample[] => {
  const examples: PropsExample[] = [];
  const own = (spec.components ?? []).find(component => component.name === name);
  const block = (props: Record<string, unknown>) =>
    toYaml({ type: 'component', component: name, ...(Object.keys(props).length > 0 ? { props } : {}) });
  if (own?.props && Object.keys(own.props).length > 0) {
    examples.push({ label: 'The component’s example', props: own.props, written: block(own.props) });
  }
  (spec.slides ?? []).forEach((slide, index) => {
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (!node || typeof node !== 'object') {
        return;
      }
      const held = node as Record<string, unknown>;
      if (held.component === name) {
        const props = propsRecord(held.props);
        examples.push({ slide: index, label: `Slide ${index + 1}`, props, written: block(props) });
      }
      if (held.visual === name) {
        const props = propsRecord(held.visualProps);
        examples.push({
          slide: index,
          label: `Slide ${index + 1}, the title’s visual`,
          props,
          written: toYaml({ visual: name, ...(Object.keys(props).length > 0 ? { visualProps: props } : {}) }),
        });
      }
      Object.values(held).forEach(visit);
    };
    visit(slide);
  });
  return examples;
};
