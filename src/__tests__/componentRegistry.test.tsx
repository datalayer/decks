/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The component registry: what a registration says of itself, the dropdowns
 * and the Components tab that list it, how one is carried by a deck, and a
 * plugin registering through the `DeckComponents` contribution point.
 */

import { act, createElement, type JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@primer/react';
import { contribution, definePlugin } from '@datalayer/reactor';
import { SlidePanel } from '../DeckPanels';
import { DeckComponentsPanel } from '../editor/DeckComponentsPanel';
import {
  APPLICATION_PROVIDER,
  carryComponent,
  componentChoices,
  insertComponentSlide,
  namedElsewhere,
  propsExamples,
  registeredComponentRows,
} from '../editor/componentList';
import {
  deckComponent,
  deckComponentDefinition,
  deckComponentDefinitions,
  deckComponentNames,
  hasDeckComponent,
  registerDeckComponentDefinitions,
  registerDeckComponents,
  subscribeDeckComponents,
  type DeckComponentDefinition,
} from '../registry/components';
import { DeckComponents, DecksToolbarPlugin } from '../plugin';
import { DecksView } from '../plugin/DecksView';
import { openDeck, resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks, type DeckEntry } from '../registry/catalog';
import { validateDeck } from '../validation';
import type { DeckSpec } from '../types';
import { resetTestPlugins, useTestPlugins } from './support/reactorReact';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@datalayer/reactor/react', async () => (await import('./support/reactorReact')).reactorReact);

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const Badge = ({ label = 'badge' }: { label?: string }): JSX.Element => createElement('b', { 'data-badge': '' }, label);
const Ring = (): JSX.Element => createElement('i', { 'data-ring': '' }, 'ring');

const BADGE_CODE = 'export default function Badge({ label = "badge" }) {\n  return <b>{label}</b>;\n}\n';

const badge: DeckComponentDefinition = {
  name: 'Badge',
  Component: Badge,
  description: 'A word, bold.',
  props: { label: 'New' },
  examples: [{ label: 'Loud', props: { label: 'NEW!' } }],
  propsSchema: { type: 'object', properties: { label: { type: 'string' } } },
  provider: 'Badges',
  code: BADGE_CODE,
};
const ring: DeckComponentDefinition = { name: 'Ring', Component: Ring, provider: 'Badges' };

const deck = (): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One' },
    { type: 'component', title: 'Two', component: 'Badge', props: { label: 'Two' } },
    { type: 'component', title: 'Three', component: 'Own' },
  ],
  components: [{ name: 'Own', code: 'export default () => null;' }],
});

const undo: Array<() => void> = [];
const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ThemeProvider, null, element)));
  return host;
};
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};
const choose = (select: HTMLSelectElement, value: string) =>
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

beforeEach(() => {
  window.localStorage.clear();
  resetDecksState();
  clearDecks();
  resetTestPlugins();
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  undo.splice(0).forEach(each => each());
  document.body.innerHTML = '';
});

describe('the registry', () => {
  it('holds what a component says of itself, by name', () => {
    undo.push(registerDeckComponentDefinitions([badge, ring]));
    expect(deckComponent('Badge')).toBe(Badge);
    expect(hasDeckComponent('Ring')).toBe(true);
    expect(deckComponentNames()).toEqual(['Badge', 'Ring']);
    expect(deckComponentDefinition('Badge')).toBe(badge);
    expect(deckComponentDefinitions()).toEqual([badge, ring]);
    // The same array until the registry changes: what a component subscribed to it reads.
    expect(deckComponentDefinitions()).toBe(deckComponentDefinitions());
  });

  it('takes a bare component as a definition with nothing said', () => {
    undo.push(registerDeckComponents({ Plain: Ring }));
    expect(deckComponentDefinition('Plain')).toEqual({ name: 'Plain', Component: Ring });
  });

  it('tells its listeners, and takes back what an undo registered', () => {
    const heard = vi.fn();
    const stop = subscribeDeckComponents(heard);
    const take = registerDeckComponentDefinitions([badge]);
    expect(heard).toHaveBeenCalledTimes(1);
    // Registered again by somebody else: the first undo leaves the second's.
    const other = { ...badge, provider: 'Others' };
    const takeOther = registerDeckComponentDefinitions([other]);
    take();
    expect(deckComponentDefinition('Badge')).toBe(other);
    takeOther();
    expect(hasDeckComponent('Badge')).toBe(false);
    expect(deckComponentDefinitions()).toEqual([]);
    stop();
  });

  it('refuses a name that is no component name, and a definition with nothing to draw', () => {
    expect(() => registerDeckComponentDefinitions([{ ...badge, name: 'badge' }])).toThrow(/named like a React component/);
    expect(() => registerDeckComponentDefinitions([{ name: 'Empty' } as DeckComponentDefinition])).toThrow(/no React component/);
    expect(deckComponentDefinitions()).toEqual([]);
  });

  it('makes a registered name one a slide may give', () => {
    expect(validateDeck(deck()).some(problem => problem.message.includes('Badge'))).toBe(true);
    undo.push(registerDeckComponentDefinitions([badge]));
    expect(validateDeck(deck())).toEqual([]);
  });
});

describe('what the editor offers of the registry', () => {
  beforeEach(() => {
    undo.push(registerDeckComponentDefinitions([badge, ring]), registerDeckComponents({ Plain: Ring }));
  });

  it('groups a component dropdown: the deck’s own, the application’s, then each provider’s', () => {
    expect(componentChoices(['Own'])).toEqual([
      { label: 'This deck', names: ['Own'] },
      { label: APPLICATION_PROVIDER, names: ['Plain'] },
      { label: 'Badges', names: ['Badge', 'Ring'] },
    ]);
    // A name both have is the deck's; a name nobody has stays offered.
    expect(componentChoices(['Badge'], undefined, 'Gone').map(group => [group.label, group.names])).toEqual([
      ['Named by the slide', ['Gone']],
      ['This deck', ['Badge']],
      [APPLICATION_PROVIDER, ['Plain']],
      ['Badges', ['Ring']],
    ]);
    expect(componentChoices(['Own'], [])).toEqual([{ label: 'This deck', names: ['Own'] }]);
    expect(componentChoices([], [])).toEqual([]);
  });

  it('lists the registered components a deck does not carry, with the slides that name each', () => {
    expect(registeredComponentRows(deck())).toEqual([
      { name: 'Badge', description: 'A word, bold.', provider: 'Badges', slides: [2], carriable: true },
      { name: 'Plain', description: undefined, provider: undefined, slides: [], carriable: false },
      { name: 'Ring', description: undefined, provider: 'Badges', slides: [], carriable: false },
    ]);
    expect(namedElsewhere(deck())).toEqual([
      { name: 'Badge', slides: [2], registered: true, provider: 'Badges', carriable: true },
    ]);
  });

  it('gives a registered component’s examples of props, then the slides’', () => {
    const examples = propsExamples(deck(), 'Badge', value => JSON.stringify(value));
    expect(examples.map(example => [example.label, example.props])).toEqual([
      ['The component’s example', { label: 'New' }],
      ['Loud', { label: 'NEW!' }],
      ['Slide 2', { label: 'Two' }],
    ]);
    expect(examples[1].written).toBe(JSON.stringify({ type: 'component', component: 'Badge', props: { label: 'NEW!' } }));
  });

  it('inserts a slide that names a registered component, with its example props', () => {
    const change = insertComponentSlide(deck(), 'Badge', 0);
    expect(change.slide).toBe(1);
    expect(change.spec?.slides[1]).toEqual({ type: 'component', title: 'Badge', component: 'Badge', props: { label: 'New' } });
    // The deck names it and does not carry it.
    expect(change.spec?.components?.map(component => component.name)).toEqual(['Own']);
    expect(insertComponentSlide(deck(), 'Nobodys', 0).problem).toMatch(/none is registered/);
  });

  it('carries in the deck a component that gives code, and says who draws one that gives none', () => {
    const carried = carryComponent(deck(), 'Badge');
    expect(carried.spec?.components?.at(-1)).toEqual({
      name: 'Badge',
      description: 'A word, bold.',
      props: { label: 'New' },
      code: BADGE_CODE,
    });
    // The deck's own from then on: no longer listed among the registered ones.
    expect(registeredComponentRows(carried.spec as DeckSpec).map(row => row.name)).toEqual(['Plain', 'Ring']);
    expect(namedElsewhere(carried.spec as DeckSpec)).toEqual([]);
    expect(carryComponent(deck(), 'Ring').problem).toBe(
      'Ring is drawn by Badges and gives no code a deck can carry: a deck that names it is drawn where Badges is.',
    );
    expect(carryComponent(deck(), 'Nobodys').problem).toBe('No component is registered under the name Nobodys.');
  });

  it('offers them in the slide panel’s component dropdown, under who provides each', () => {
    const spec = deck();
    const changes: unknown[] = [];
    const host = mount(
      createElement(SlidePanel, {
        id: 'panel',
        spec,
        slide: spec.slides[1],
        number: 2,
        onChange: slide => changes.push(slide),
        onSpecChange: () => undefined,
        onClose: () => undefined,
      }),
    );
    const select = host.querySelector<HTMLSelectElement>('select[data-slide-field="component"]') as HTMLSelectElement;
    expect(Array.from(select.querySelectorAll('optgroup')).map(group => [group.label, Array.from(group.querySelectorAll('option')).map(option => option.value)])).toEqual([
      ['This deck', ['Own']],
      [APPLICATION_PROVIDER, ['Plain']],
      ['Badges', ['Badge', 'Ring']],
    ]);
    expect(select.value).toBe('Badge');
    choose(select, 'Ring');
    expect(changes.at(-1)).toMatchObject({ type: 'component', component: 'Ring' });
  });

  it('keeps a deck’s own components a plain list where nothing is registered', () => {
    undo.splice(0).forEach(each => each());
    const spec = deck();
    const host = mount(
      createElement(SlidePanel, { id: 'panel', spec, slide: spec.slides[2], number: 3, onChange: () => undefined, onSpecChange: () => undefined, onClose: () => undefined }),
    );
    const select = host.querySelector<HTMLSelectElement>('select[data-slide-field="component"]') as HTMLSelectElement;
    expect(select.querySelectorAll('optgroup')).toHaveLength(0);
    expect(Array.from(select.options).map(option => option.value)).toEqual(['Own']);
  });

  it('shows one on the Components tab: who provides it, its preview, its props, and its way into the deck', () => {
    const changes: DeckSpec[] = [];
    const shown: number[] = [];
    const host = mount(
      createElement(DeckComponentsPanel, { spec: deck(), onChange: next => changes.push(next), slide: 0, onInserted: at => shown.push(at), narrow: true }),
    );
    const select = host.querySelector<HTMLSelectElement>('select[data-deck-components-registered]') as HTMLSelectElement;
    expect(Array.from(select.querySelectorAll('optgroup')).map(group => group.label)).toEqual([APPLICATION_PROVIDER, 'Badges']);
    // The deck's own first component is the one selected until a registered one is chosen.
    expect(host.querySelector('[data-deck-component-selected]')?.getAttribute('data-deck-component-selected')).toBe('Own');
    choose(select, 'Badge');
    const pane = host.querySelector('[data-deck-component-registered="Badge"]') as HTMLElement;
    expect(pane.querySelector('[data-deck-component-provider]')?.textContent).toBe('provided by Badges');
    expect(pane.textContent).toContain('A word, bold.');
    expect(pane.querySelector('[data-deck-component-travels]')?.textContent).toMatch(/names it and does not carry it, until it is carried/);
    // Drawn in the page, with its example props.
    expect(pane.querySelector('[data-deck-component-preview="Badge"] [data-badge]')?.textContent).toBe('New');
    act(() => Array.from(pane.querySelectorAll('button')).find(button => button.textContent === 'Props')!.click());
    expect(Array.from(pane.querySelectorAll('[data-deck-component-props-example]')).map(card => card.getAttribute('data-deck-component-props-example'))).toEqual(['example', 'example', '1']);
    act(() => pane.querySelector<HTMLElement>('[data-deck-component-insert]')!.click());
    expect(changes.at(-1)?.slides[1]).toMatchObject({ type: 'component', component: 'Badge', props: { label: 'New' } });
    expect(shown).toEqual([1]);
    act(() => pane.querySelector<HTMLElement>('[data-deck-component-carry="Badge"]')!.click());
    expect(changes.at(-1)?.components?.map(component => component.name)).toEqual(['Own', 'Badge']);

    choose(select, 'Ring');
    const ringPane = host.querySelector('[data-deck-component-registered="Ring"]') as HTMLElement;
    expect(ringPane.querySelector('[data-deck-component-carry]')).toBeNull();
    expect(ringPane.querySelector('[data-deck-component-travels]')?.textContent).toMatch(/it is drawn where Badges is/);
    choose(select, 'Plain');
    expect(host.querySelector('[data-deck-component-registered="Plain"] [data-deck-component-provider]')?.textContent).toBe(APPLICATION_PROVIDER);
  });

  it('says so when a registered component throws while drawing, and keeps the panel', () => {
    const Broken = (): JSX.Element => {
      throw new Error('no data to draw');
    };
    undo.push(registerDeckComponentDefinitions([{ name: 'Broken', Component: Broken, provider: 'Badges' }]));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = mount(createElement(DeckComponentsPanel, { spec: deck(), onChange: () => undefined, slide: 0, narrow: true }));
    const select = host.querySelector<HTMLSelectElement>('select[data-deck-components-registered]') as HTMLSelectElement;
    choose(select, 'Broken');
    const pane = host.querySelector('[data-deck-component-registered="Broken"]') as HTMLElement;
    const failed = pane.querySelector('[data-deck-component-preview-failed="Broken"]') as HTMLElement;
    expect(failed.textContent).toContain('Broken could not be drawn: Badges is who provides it.');
    expect(failed.textContent).toContain('no data to draw');
    expect(pane.querySelector('[data-deck-component-preview]')).toBeNull();
    // The panel is still there, and another component draws.
    expect(pane.querySelector('[data-deck-component-insert]')).not.toBeNull();
    choose(select, 'Badge');
    expect(host.querySelector('[data-deck-component-preview="Badge"] [data-badge]')?.textContent).toBe('New');
    expect(host.querySelector('[data-deck-component-preview-failed]')).toBeNull();
    logged.mockRestore();
  });

  it('shows a reader the registered components, and no way to change the deck with them', () => {
    const host = mount(createElement(DeckComponentsPanel, { spec: deck(), slide: 0 }));
    choose(host.querySelector<HTMLSelectElement>('select[data-deck-components-registered]') as HTMLSelectElement, 'Badge');
    const pane = host.querySelector('[data-deck-component-registered="Badge"]') as HTMLElement;
    expect(pane.querySelector('[data-deck-component-insert]')).toBeNull();
    expect(pane.querySelector('[data-deck-component-carry]')).toBeNull();
    expect(host.querySelector('[data-deck-components-elsewhere] [data-deck-component-carry]')).toBeNull();
  });
});

describe('a plugin registering components', () => {
  const BadgesPlugin = definePlugin({
    name: '@tests/badges',
    displayName: 'Test badges',
    contributes: [
      // One says who provides it; the other is listed under the plugin's display name.
      contribution(DeckComponents, badge, { id: 'Badge' }),
      contribution(DeckComponents, { name: 'Ring', Component: Ring }, { id: 'Ring' }),
    ],
  });
  const entry: DeckEntry = { collection: 'tests', slug: 'deck', spec: deck(), source: 'server' };

  it('has them in the registry while the decks view is mounted and the plugin is on', async () => {
    const reactor = useTestPlugins([DecksToolbarPlugin, BadgesPlugin]);
    await reactor.whenReady();
    expect(reactor.getContributions(DeckComponents).map(each => [each.id, each.plugin])).toEqual([
      ['Badge', '@tests/badges'],
      ['Ring', '@tests/badges'],
    ]);
    registerDecks([entry]);
    act(() => openDeck('tests/deck', 2));
    const host = mount(createElement(DecksView));
    await ready();
    expect(deckComponentDefinitions().map(each => [each.name, each.provider])).toEqual([
      ['Badge', 'Badges'],
      ['Ring', 'Test badges'],
    ]);
    // The slide that names it draws it, in the page, with the slide's props.
    expect(host.querySelector('.dla-deck-frame [data-badge]')?.textContent).toBe('Two');

    // Switched off, the plugin takes its components with it.
    await act(async () => {
      await reactor.disable('@tests/badges');
    });
    expect(deckComponentDefinitions()).toEqual([]);
    expect(host.querySelector('.dla-deck-frame [data-badge]')).toBeNull();
    await act(async () => {
      await reactor.enable('@tests/badges');
    });
    expect(deckComponentNames()).toEqual(['Badge', 'Ring']);

    // And the view going away leaves nothing registered.
    roots.splice(0).forEach(root => act(() => root.unmount()));
    expect(deckComponentDefinitions()).toEqual([]);
  });
});
