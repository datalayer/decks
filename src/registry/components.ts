/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The components a spec may name — as a registry the host fills.
 *
 * A slide of `type: 'component'`, a column of `type: 'component'`, a title's
 * `visual` and a slide's `backdrop` all name what they want, and this map
 * decides whether the name means anything. Naming rather than importing keeps
 * a spec *data*: a value that can be read, diffed and validated, and that
 * cannot smuggle in a component its author never sanctioned.
 *
 * The engine ships the map empty. The design-system illustrations the landing
 * decks use are registered by the landing, because they are the landing's;
 * another host registers its own. Registration is live, so a component added
 * after the first render is available to the next.
 *
 * A registration is a name and a React component at the least
 * (`registerDeckComponents`), and may say more of itself
 * (`registerDeckComponentDefinitions`): what it draws, example props, who
 * provides it, and the code a deck may carry. The editor lists what is said:
 * the dropdowns a slide's component is chosen from, and the *Components*
 * tab. In a Reactor host, a plugin registers by contributing a definition
 * to the `datalayer.decks.components` point.
 *
 * Registered components are drawn in the page, where the application runs:
 * an exported deck names them and does not carry them. One that gives
 * `code` can be made the deck's own (the *Components* tab's *Carry in the
 * deck*): from then on it is in `DeckSpec.components` and travels as every
 * component a deck carries does.
 *
 * @module registry/components
 */

import type { ComponentType } from 'react';

/** What a component may be named: a React component's name, such as `RevenueChart`. */
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9_]*$/;

/** Props a registered component is shown with, under a name. */
export type DeckComponentPropsExample = {
  /** What the example is called in the list: `Wide`, `In the accent colour`. */
  label: string;
  props: Record<string, unknown>;
};

/** A component the application offers every deck, and what it says of itself. */
export type DeckComponentDefinition = {
  /** What slides name it by: a React component's name, registered once. */
  name: string;
  /** What draws it, in the page. Given the props the slide wrote. */
  Component: ComponentType<any>;
  /** What it draws, in a sentence: the dropdown's hint, the *Components* tab's line. */
  description?: string;
  /** Example props (JSON data): what the *Components* tab previews it with, and a slide inserted for it starts from. */
  props?: Record<string, unknown>;
  /** More examples of the props it takes, each under a label. */
  examples?: DeckComponentPropsExample[];
  /** The props it takes, as a JSON Schema: read by an editor or an agent, checked by nobody here. */
  propsSchema?: Record<string, unknown>;
  /** Who provides it, as a person reads it: a plugin's name (`Datalayer Design SVG`). The application itself when absent. */
  provider?: string;
  /**
   * Its source as a deck carries one (`DeckComponentSpec.code`: TSX, one
   * default export, the imports a deck's component may make). With it, the
   * component can be made the deck's own and then travels with the deck;
   * without, a deck that names it is drawn only where it is registered.
   */
  code?: string;
};

const registry = new Map<string, DeckComponentDefinition>();
const listeners = new Set<() => void>();
// What the listings answer, rebuilt when the registry changes: a stable value between two changes.
let listed: readonly DeckComponentDefinition[] = [];

const emit = (): void => {
  listed = Array.from(registry.values()).sort((a, b) => a.name.localeCompare(b.name));
  listeners.forEach((listener) => listener());
};

/**
 * Make components available to every deck, each with what it says of
 * itself. Returns an undo, which takes away the ones still registered as
 * given here.
 */
export const registerDeckComponentDefinitions = (
  definitions: readonly DeckComponentDefinition[],
): (() => void) => {
  for (const definition of definitions) {
    if (!COMPONENT_NAME.test(definition.name ?? '')) {
      throw new Error(
        `A deck component is named like a React component (a capital letter, then letters and digits): ${JSON.stringify(definition.name)} is not.`,
      );
    }
    if (typeof definition.Component !== 'function' && typeof definition.Component !== 'object') {
      throw new Error(`The deck component ${definition.name} has no React component to draw it.`);
    }
  }
  for (const definition of definitions) {
    registry.set(definition.name, definition);
  }
  emit();
  return () => {
    for (const definition of definitions) {
      if (registry.get(definition.name) === definition) {
        registry.delete(definition.name);
      }
    }
    emit();
  };
};

/** Make components available to every deck, by name. Returns an undo. */
export const registerDeckComponents = (
  components: Record<string, ComponentType<any>>,
): (() => void) =>
  registerDeckComponentDefinitions(
    Object.keys(components).map((name) => ({ name, Component: components[name] })),
  );

/** The component behind a name, or nothing — which the slide shows as such. */
export const deckComponent = (name: string): ComponentType<any> | undefined =>
  registry.get(name)?.Component;

/** Whether a name is registered. What validation asks. */
export const hasDeckComponent = (name: string): boolean => registry.has(name);

/** Every registered name, for a picker or a diagnostic. */
export const deckComponentNames = (): string[] => listed.map((definition) => definition.name);

/** What a registered component says of itself, or nothing when the name is not registered. */
export const deckComponentDefinition = (name: string): DeckComponentDefinition | undefined =>
  registry.get(name);

/** Every registered component with what it says of itself, by name. The same array until the registry changes. */
export const deckComponentDefinitions = (): readonly DeckComponentDefinition[] => listed;

/** Re-run when the registry changes. */
export const subscribeDeckComponents = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
