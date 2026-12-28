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
import {
  deckComponentDefinition,
  deckComponentDefinitions,
  type DeckComponentDefinition,
} from '../registry/components';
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
  /** The application registered it: drawn here, and lost where the deck is opened elsewhere. */
  registered: boolean;
  /** Who provides it, when it is registered and says so: a plugin's name. */
  provider?: string;
  /** It is registered with code a deck may carry: *Carry in the deck* makes it the deck's own. */
  carriable: boolean;
};

/**
 * The names slides use that the deck does not carry: the application's own
 * (`registered`), which are drawn here and nowhere else, and the ones
 * nobody has.
 */
export const namedElsewhere = (spec: DeckSpec): NamedElsewhere[] => {
  const names = Array.from(new Set(componentUses(spec).map(use => use.name))).filter(
    name => !findDeckComponent(spec, name),
  );
  return names.map(name => {
    const definition = deckComponentDefinition(name);
    return {
      name,
      slides: slidesOf(spec, name),
      registered: Boolean(definition),
      provider: definition?.provider,
      carriable: Boolean(definition?.code),
    };
  });
};

/** A component the application registered, as the editor offers it. */
export type RegisteredComponentRow = {
  name: string;
  description?: string;
  /** Who provides it: a plugin's name, or nothing for the application itself. */
  provider?: string;
  /** The slides that name it, 1-based, each once, in order. */
  slides: number[];
  /** It gives code a deck may carry. */
  carriable: boolean;
};

/**
 * The registered components a slide of this deck may name, by name: every
 * one but those the deck carries a component of the same name of, which is
 * the one its slides draw.
 */
export const registeredComponentRows = (
  spec: DeckSpec,
  definitions: readonly DeckComponentDefinition[] = deckComponentDefinitions(),
): RegisteredComponentRow[] =>
  definitions
    .filter(definition => !findDeckComponent(spec, definition.name))
    .map(definition => ({
      name: definition.name,
      description: definition.description,
      provider: definition.provider,
      slides: slidesOf(spec, definition.name),
      carriable: Boolean(definition.code),
    }));

/** The label registered components without a provider are listed under. */
export const APPLICATION_PROVIDER = 'This application';
/** The label the deck's own components are listed under. */
export const DECK_CHOICES = 'This deck';
/** The label of a name the slide gives and nobody has. */
export const NAMED_CHOICE = 'Named by the slide';

/** One group of a component dropdown: its label, and the names under it. */
export type ComponentChoiceGroup = { label: string; names: string[] };

/**
 * What a slide's component is chosen from: the deck's own components first
 * (*This deck*), then the registered ones by who provides them, the
 * application's own before its plugins'. A name the slide already gives
 * and nobody has (`named`) stays offered, first, on its own.
 */
export const componentChoices = (
  own: readonly string[],
  definitions: readonly DeckComponentDefinition[] = deckComponentDefinitions(),
  named?: string,
): ComponentChoiceGroup[] => {
  const groups: ComponentChoiceGroup[] = [];
  const registered = definitions.filter(definition => !own.includes(definition.name));
  if (named && !own.includes(named) && !registered.some(definition => definition.name === named)) {
    groups.push({ label: NAMED_CHOICE, names: [named] });
  }
  if (own.length > 0) {
    groups.push({ label: DECK_CHOICES, names: [...own] });
  }
  const byProvider = new Map<string, string[]>();
  for (const definition of registered) {
    const provider = definition.provider ?? APPLICATION_PROVIDER;
    byProvider.set(provider, [...(byProvider.get(provider) ?? []), definition.name]);
  }
  const providers = Array.from(byProvider.keys()).sort((a, b) =>
    a === APPLICATION_PROVIDER ? -1 : b === APPLICATION_PROVIDER ? 1 : a.localeCompare(b),
  );
  for (const provider of providers) {
    groups.push({ label: provider, names: byProvider.get(provider) as string[] });
  }
  return groups;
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

/**
 * A slide drawing the component, right after the slide at `after` (0-based),
 * and shown: a component of the deck, else one the application registered,
 * with its example props.
 */
export const insertComponentSlide = (spec: DeckSpec, name: string, after: number): ComponentChange =>
  attempt(() => {
    const component = findDeckComponent(spec, name) ?? deckComponentDefinition(name);
    if (!component) {
      throw new Error(`The deck has no component ${name}, and none is registered under that name.`);
    }
    const change = insertSlideAt(spec, after + 1, componentSlide(component));
    return { spec: change.spec, selected: name, slide: change.index };
  });

/**
 * A registered component made the deck's own: its code, description and
 * example props copied into the deck, which carries it from then on. Refused
 * for one that gives no code, by the name of who provides it.
 */
export const carryComponent = (spec: DeckSpec, name: string): ComponentChange =>
  attempt(() => {
    const definition = deckComponentDefinition(name);
    if (!definition) {
      throw new Error(`No component is registered under the name ${name}.`);
    }
    if (!definition.code) {
      throw new Error(
        `${name} is drawn by ${definition.provider ?? 'this application'} and gives no code a deck can carry: a deck that names it is drawn where ${definition.provider ?? 'this application'} is.`,
      );
    }
    return {
      spec: addDeckComponent(spec, {
        name,
        code: definition.code,
        ...(definition.description ? { description: definition.description } : {}),
        ...(definition.props ? { props: definition.props } : {}),
      }),
      selected: name,
    };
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
 * first (a registered component's, and the examples it gives, when the deck
 * does not carry the name), then what each slide of the deck gives it, in the deck's order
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
  // A registered component the deck does not carry says its own examples.
  const registered = own ? undefined : deckComponentDefinition(name);
  if (registered?.props && Object.keys(registered.props).length > 0) {
    examples.push({ label: 'The component’s example', props: registered.props, written: block(registered.props) });
  }
  for (const example of registered?.examples ?? []) {
    examples.push({ label: example.label, props: example.props, written: block(example.props) });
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
