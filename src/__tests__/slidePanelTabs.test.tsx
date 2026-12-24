/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

// @vitest-environment jsdom

/**
 * *Edit slide* on three tabs: the slide's fields, the deck's components
 * (code and preview), and the specification of the slide or of the whole
 * deck. What each tab holds, how a change leaves the panel, a deck shown and
 * not changed, components loaded when their tab is opened, and the tab kept
 * from slide to slide. Then the example deck that carries components, and a
 * copy of it opened in the view.
 */

import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeProvider } from '@primer/react';
import { parse } from 'yaml';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DECK_CONTROLS } from '../deckControls';
import { compileDeckComponent, COMPONENT_CODE_LIMIT } from '../deckComponents/compile';
import { componentUses } from '../deckComponents/spec';
import { SlidePanel, deckSpecText, slideSpecText } from '../DeckPanels';
import { DeckView } from '../DeckView';
import { carriedComponents } from '../examples/carriedComponents';
import { exampleDecks } from '../examples';
import { DecksView } from '../plugin/DecksView';
import { configureDeckControls, createDeck, newDeckSpec, openDeck, resetDecksState } from '../plugin/store';
import { clearDecks, deckById, deckId, registerDecks } from '../registry/catalog';
import type { DeckComponentSpec, DeckSpec, SlideSpec } from '../types';
import { validateDeck } from '../validation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NO_CONTRIBUTIONS: never[] = [];
vi.mock('@datalayer/reactor/react', () => ({ useContributions: () => NO_CONTRIBUTIONS }));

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

const CODE = 'export default function Launch({ label }) {\n  return <b>{label}</b>;\n}\n';
const launch: DeckComponentSpec = { name: 'Launch', description: 'A word, bold.', props: { label: 'Go' }, code: CODE };

const deck = (): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One' },
    { type: 'component', title: 'Two', component: 'Launch' },
    { type: 'bullets', title: 'Three', items: ['a', 'b'] },
  ],
  components: [launch],
});

const roots: Root[] = [];
const mount = (element: ReactElement): { host: HTMLElement; root: Root } => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return { host, root };
};
const ready = async (ms = 50) => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
};
const type = (field: HTMLTextAreaElement | HTMLInputElement, value: string) =>
  act(() => {
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const buttonNamed = (within: ParentNode, name: string): HTMLButtonElement =>
  Array.from(within.querySelectorAll<HTMLButtonElement>('button')).find(each => each.textContent?.trim() === name) as HTMLButtonElement;
const openTab = (host: HTMLElement, tab: 'slide' | 'components' | 'spec') =>
  act(() => (host.querySelector(`[role="tab"][data-tab="${tab}"]`) as HTMLButtonElement).click());
const openTabOf = (host: HTMLElement) => host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab');
const rows = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('[data-deck-component-row]')).map(row => row.getAttribute('data-deck-component-row'));
const slideField = (host: HTMLElement) => host.querySelector('textarea[data-slide-field="spec"]') as HTMLTextAreaElement;
const deckField = (host: HTMLElement) => host.querySelector('textarea[data-deck-field="spec"]') as HTMLTextAreaElement;

type PanelProps = Parameters<typeof SlidePanel>[0];
const panel = (props: Partial<PanelProps> & { at?: number; spec?: DeckSpec }): ReactElement => {
  const spec = props.spec ?? deck();
  const at = props.at ?? 0;
  return createElement(SlidePanel, {
    id: 'p',
    spec,
    slide: spec.slides[at],
    number: at + 1,
    onClose: () => undefined,
    ...props,
  });
};

beforeEach(() => {
  resetDecksState();
  clearDecks();
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
  clearDecks();
  vi.restoreAllMocks();
});
// Reveal fits its text on a timer of its own: the file waits it out.
afterAll(async () => {
  await new Promise(resolve => setTimeout(resolve, 500));
});

describe('the tabs of Edit slide', () => {
  it('has three tabs, each with an icon, and opens on the slide’s fields alone', () => {
    const { host } = mount(panel({ at: 2, onChange: () => undefined, onSpecChange: () => undefined }));
    const tabs = Array.from(host.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'));
    expect(tabs.map(tab => tab.textContent)).toEqual(['Slide', 'Components', 'Specification']);
    tabs.forEach(tab => expect(tab.querySelector('svg')).not.toBeNull());
    expect(openTabOf(host)).toBe('slide');
    // The title and the close button, as they were.
    expect(host.querySelector('h3')?.textContent).toBe('Edit slide');
    // Primer's IconButton is named by its tooltip.
    const named = Array.from(host.querySelectorAll('button')).map(
      each => document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent,
    );
    expect(named).toContain('Close Edit slide');
    expect(host.textContent).toContain('Slide 3, ');
    expect(host.textContent).toContain('live editing');
    // The fields and the lists, and nothing of the two other tabs.
    const fields = Array.from(host.querySelectorAll('[data-slide-field]')).map(each => each.getAttribute('data-slide-field'));
    expect(fields).toEqual(['type', 'title', 'subtitle', 'items', 'notes']);
    expect(host.querySelector('[data-deck-components]')).toBeNull();
    expect(deckField(host)).toBeNull();
  });

  it('edits a field of the slide from the first tab', () => {
    const changes: SlideSpec[] = [];
    const { host } = mount(panel({ at: 2, onChange: slide => changes.push(slide), onSpecChange: () => undefined }));
    type(host.querySelector('[data-slide-field="title"]') as HTMLInputElement, 'Third');
    expect(changes[0]).toMatchObject({ type: 'bullets', title: 'Third', items: ['a', 'b'] });
  });

  it('shows what a column holds on the first tab: its points, and its component with the props the slide gives it', () => {
    const columns: DeckSpec = {
      ...deck(),
      slides: [
        {
          type: 'two-columns',
          title: 'Sides',
          left: { type: 'bullets', items: ['one', 'two'] },
          right: { type: 'component', component: 'Launch', props: { label: 'Go' } },
        } as SlideSpec,
      ],
    };
    const changes: SlideSpec[] = [];
    const { host } = mount(panel({ spec: columns, onChange: slide => changes.push(slide), onSpecChange: () => undefined }));
    const left = host.querySelector('[data-slide-block="Left"]') as HTMLElement;
    const right = host.querySelector('[data-slide-block="Right"]') as HTMLElement;
    expect((left.querySelector('[data-block-field="type"]') as HTMLSelectElement).value).toBe('bullets');
    expect((left.querySelector('textarea[data-slide-field="items"]') as HTMLTextAreaElement).value).toBe('one\ntwo');
    // The component is chosen among the deck's own, and its props are written as YAML.
    const chosen = right.querySelector('select[data-block-field="component"]') as HTMLSelectElement;
    expect(chosen.value).toBe('Launch');
    expect([...chosen.options].map(option => option.value)).toEqual(['Launch']);
    const props = right.querySelector('textarea[data-block-field="props"]') as HTMLTextAreaElement;
    expect(props.value).toBe('label: Go\n');
    type(props, 'label: Start\ncount: 2\n');
    expect(changes.at(-1)).toMatchObject({ right: { type: 'component', component: 'Launch', props: { label: 'Start', count: 2 } } });
    // Props that are not a map change nothing, and say so.
    const before = changes.length;
    type(right.querySelector('textarea[data-block-field="props"]') as HTMLTextAreaElement, '- a list');
    expect(changes.length).toBe(before);
    expect(right.textContent).toContain('Props are names and their values');
    type(left.querySelector('textarea[data-slide-field="items"]') as HTMLTextAreaElement, 'one\ntwo\nthree');
    expect(changes.at(-1)).toMatchObject({ left: { type: 'bullets', items: ['one', 'two', 'three'] } });
  });

  it('shows each block of a stack, and the props of a component slide', () => {
    const stacked: DeckSpec = {
      ...deck(),
      slides: [
        {
          type: 'two-columns',
          title: 'Stacks',
          left: { type: 'stack', blocks: [{ type: 'component', component: 'Launch' }, { type: 'text', content: 'Under it.' }] },
          right: { type: 'text', content: 'Beside.' },
        } as SlideSpec,
        { type: 'component', title: 'Two', component: 'Launch', props: { label: 'Go' } },
      ],
    };
    const changes: SlideSpec[] = [];
    const first = mount(panel({ spec: stacked, onChange: slide => changes.push(slide), onSpecChange: () => undefined }));
    const left = first.host.querySelector('[data-slide-block="Left"]') as HTMLElement;
    expect([...left.querySelectorAll('[data-slide-block]')].map(each => each.getAttribute('data-slide-block'))).toEqual(['Block 1', 'Block 2']);
    type(left.querySelector('[data-slide-block="Block 2"] textarea[data-block-field="content"]') as HTMLTextAreaElement, 'Below it.');
    expect(changes.at(-1)).toMatchObject({ left: { type: 'stack', blocks: [{ type: 'component', component: 'Launch' }, { type: 'text', content: 'Below it.' }] } });
    const second = mount(panel({ spec: stacked, at: 1, onChange: slide => changes.push(slide), onSpecChange: () => undefined }));
    // The component a slide names is chosen among the deck's own, not typed.
    const named = second.host.querySelector('select[data-slide-field="component"]') as HTMLSelectElement;
    expect(named.value).toBe('Launch');
    expect([...named.options].map(option => option.value)).toEqual(['Launch']);
    const props = second.host.querySelector('textarea[data-block-field="props"]') as HTMLTextAreaElement;
    expect(props.value).toBe('label: Go\n');
    type(props, 'label: Now\n');
    expect(changes.at(-1)).toMatchObject({ type: 'component', component: 'Launch', props: { label: 'Now' } });
  });

  it('shows the deck’s components on the second tab, in one column: code, preview, and a change of the deck', async () => {
    const changes: DeckSpec[] = [];
    const shown: number[] = [];
    const spec = deck();
    const { host } = mount(
      panel({ spec, onChange: () => undefined, onSpecChange: next => changes.push(next), onShowSlide: at => shown.push(at) }),
    );
    openTab(host, 'components');
    expect(openTabOf(host)).toBe('components');
    expect(host.querySelector('[data-slide-field]')).toBeNull();
    // The editor's Components piece, told it is in a side panel.
    expect(host.querySelector('[data-deck-components]')?.getAttribute('data-deck-components')).toBe('narrow');
    expect(rows(host)).toEqual(['Launch']);
    expect(host.querySelector('[data-deck-component-row="Launch"]')?.textContent).toContain('Slide 2');

    const code = host.querySelector('textarea[aria-label="Code of Launch (TSX)"]') as HTMLTextAreaElement;
    expect(code.value).toBe(CODE);
    expect(code.readOnly).toBe(false);
    type(code, 'export default () => <i>new</i>;');
    expect(changes[0].components?.[0].code).toBe('export default () => <i>new</i>;');
    expect(changes[0].slides).toEqual(spec.slides);

    act(() => buttonNamed(host, 'Preview').click());
    for (let waited = 0; waited < 80 && !host.querySelector('[data-deck-component-preview] iframe'); waited++) {
      await ready();
    }
    expect(host.querySelector('[data-deck-component-preview="Launch"] iframe')?.getAttribute('sandbox')).toBe('allow-scripts');
    expect((host.querySelector('[data-deck-component-props]') as HTMLTextAreaElement).value).toBe('{\n  "label": "Go"\n}');

    // A slide that draws it, after the slide on screen: the deck, then the slide to show.
    act(() => (host.querySelector('[data-deck-component-insert]') as HTMLButtonElement).click());
    const last = changes[changes.length - 1];
    expect(last.slides).toHaveLength(4);
    expect(last.slides[1]).toMatchObject({ type: 'component', component: 'Launch' });
    expect(shown).toEqual([1]);
  });

  it('shows the slide’s YAML, then the deck’s, behind a switch on the third tab', () => {
    const slides: SlideSpec[] = [];
    const decks: DeckSpec[] = [];
    const spec = deck();
    const { host } = mount(panel({ spec, at: 2, onChange: slide => slides.push(slide), onSpecChange: next => decks.push(next) }));
    openTab(host, 'spec');
    const control = host.querySelector('[aria-label="Specification of"]') as HTMLElement;
    expect(Array.from(control.querySelectorAll('button')).map(each => each.textContent)).toEqual(['Slide', 'Deck']);
    // The switch is above the text.
    expect(control.compareDocumentPosition(slideField(host)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Slide: the slide's YAML, applied as it reads.
    expect(slideField(host).value).toBe(slideSpecText(spec.slides[2]));
    expect(deckField(host)).toBeNull();
    type(slideField(host), 'type: bullets\ntitle: Third\nitems:\n  - a\n');
    expect(slides).toEqual([{ type: 'bullets', title: 'Third', items: ['a'] }]);
    expect(decks).toEqual([]);

    // Deck: the whole deck, as Export writes it.
    act(() => buttonNamed(control, 'Deck').click());
    expect(slideField(host)).toBeNull();
    expect(deckField(host).value).toBe(deckSpecText(spec));
    expect(parse(deckField(host).value)).toEqual(spec);
    expect(deckField(host).value).toContain('    code: |\n      export default function Launch');
    const renamed = { ...spec, deck: { ...spec.deck, title: 'Renamed' } };
    type(deckField(host), deckSpecText(renamed));
    expect(decks).toEqual([renamed]);
  });

  it('changes nothing for a deck’s YAML that is not a valid deck, and says why', () => {
    const decks: DeckSpec[] = [];
    const spec = deck();
    const { host } = mount(panel({ spec, onChange: () => undefined, onSpecChange: next => decks.push(next) }));
    openTab(host, 'spec');
    act(() => buttonNamed(host, 'Deck').click());

    // Not YAML.
    type(deckField(host), 'deck:\n  title: [Deck\n');
    expect(host.textContent).toContain('text: Not valid YAML');
    // YAML, and no deck.
    type(deckField(host), 'title: Deck\n');
    expect(host.textContent).toContain('deck: ');
    // A deck with an error: a slide of no known layout.
    type(deckField(host), 'deck:\n  title: Deck\nslides:\n  - type: nothing-of-the-kind\n    title: One\n');
    expect(host.textContent).toContain('slides[0]');
    // Empty.
    type(deckField(host), '   ');
    expect(host.textContent).toContain('The specification is empty.');
    expect(decks).toEqual([]);
    // The text typed stays, to be put right.
    expect(deckField(host).value).toBe('   ');

    type(deckField(host), deckSpecText(spec));
    expect(decks).toEqual([spec]);
    expect(host.textContent).not.toContain('The specification is empty.');
  });

  it('shows the three tabs of a deck that is not changed here, and changes nothing', () => {
    const { host } = mount(panel({ at: 2 }));
    expect(host.querySelector('h3')?.textContent).toBe('Inspect slide');
    expect(host.textContent).toContain('read only');
    // The fields, none of them to type in.
    const fields = Array.from(host.querySelectorAll<HTMLInputElement>('[data-slide-field]'));
    expect(fields.map(each => each.getAttribute('data-slide-field'))).toEqual(['type', 'title', 'subtitle', 'items', 'notes']);
    expect((host.querySelector('fieldset[data-slide-read-only]') as HTMLFieldSetElement).disabled).toBe(true);
    fields.forEach(field => expect(field.matches(':disabled')).toBe(true));
    host.querySelectorAll<HTMLButtonElement>('[data-slide-add], [data-slide-remove]').forEach(each =>
      expect(each.matches(':disabled')).toBe(true),
    );

    openTab(host, 'components');
    expect(rows(host)).toEqual(['Launch']);
    expect(host.querySelector('[data-deck-component-add]')).toBeNull();
    expect(host.querySelector('[data-deck-component-insert]')).toBeNull();
    expect(host.querySelector('[data-deck-component-remove]')).toBeNull();
    expect((host.querySelector('textarea[aria-label="Code of Launch (TSX)"]') as HTMLTextAreaElement).readOnly).toBe(true);
    expect((host.querySelector('[data-deck-component-name]') as HTMLInputElement).readOnly).toBe(true);

    openTab(host, 'spec');
    expect(slideField(host).readOnly).toBe(true);
    act(() => buttonNamed(host, 'Deck').click());
    expect(deckField(host).readOnly).toBe(true);
    expect(parse(deckField(host).value)).toEqual(deck());
  });

  it('loads the components of a deck drawn without them when their tab is opened, and not before', async () => {
    const { components, ...bare } = deck();
    const whole: DeckSpec = { ...bare, components };
    let give: (spec: DeckSpec) => void = () => undefined;
    const wholeSpec = vi.fn(() => new Promise<DeckSpec>(resolve => (give = resolve)));
    const { host } = mount(panel({ spec: bare, wholeSpec }));
    await ready();
    expect(wholeSpec).not.toHaveBeenCalled();
    openTab(host, 'spec');
    await ready();
    // The slide's YAML needs no component.
    expect(wholeSpec).not.toHaveBeenCalled();

    openTab(host, 'components');
    expect(wholeSpec).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-deck-components-loading]')).not.toBeNull();
    expect(host.querySelector('[data-deck-components]')).toBeNull();
    await act(async () => give(whole));
    expect(host.querySelector('[data-deck-components-loading]')).toBeNull();
    expect(rows(host)).toEqual(['Launch']);

    // The deck's YAML is the whole deck too.
    openTab(host, 'spec');
    act(() => buttonNamed(host, 'Deck').click());
    await ready();
    expect(parse(deckField(host).value)).toEqual(whole);
  });

  it('loads them for the deck’s YAML, says why when they cannot be, and loads at Try again', async () => {
    const { components, ...bare } = deck();
    const wholeSpec = vi
      .fn<() => Promise<DeckSpec>>()
      .mockRejectedValueOnce(new Error('The components of this deck could not be loaded.'))
      .mockResolvedValue({ ...bare, components });
    const { host } = mount(panel({ spec: bare, wholeSpec }));
    openTab(host, 'spec');
    act(() => buttonNamed(host, 'Deck').click());
    await ready();
    expect(host.querySelector('[data-deck-components-problem]')?.textContent).toContain('could not be loaded');
    expect(deckField(host)).toBeNull();
    act(() => buttonNamed(host, 'Try again').click());
    await ready();
    expect(wholeSpec).toHaveBeenCalledTimes(2);
    expect(parse(deckField(host).value).components).toEqual(components);
  });

  it('never asks for the whole deck of a deck that is changed here: it is given whole', async () => {
    const wholeSpec = vi.fn(async () => deck());
    const { host } = mount(panel({ onChange: () => undefined, onSpecChange: () => undefined, wholeSpec }));
    openTab(host, 'components');
    await ready();
    expect(rows(host)).toEqual(['Launch']);
    expect(wholeSpec).not.toHaveBeenCalled();
  });

  it('keeps the open tab, and the Slide or Deck choice, from slide to slide', () => {
    const spec = deck();
    const props = { spec, onChange: () => undefined, onSpecChange: () => undefined };
    const { host, root } = mount(panel({ ...props, at: 0 }));
    openTab(host, 'components');
    act(() => root.render(panel({ ...props, at: 2 })));
    expect(openTabOf(host)).toBe('components');
    expect(host.textContent).toContain('Slide 3, ');
    expect(rows(host)).toEqual(['Launch']);

    openTab(host, 'spec');
    act(() => root.render(panel({ ...props, at: 1 })));
    expect(openTabOf(host)).toBe('spec');
    // The slide's YAML follows the slide on screen.
    expect(slideField(host).value).toBe(slideSpecText(spec.slides[1]));
    act(() => buttonNamed(host, 'Deck').click());
    act(() => root.render(panel({ ...props, at: 0 })));
    expect(deckField(host)).not.toBeNull();
    expect(slideField(host)).toBeNull();
  });

  it('keeps Components and the deck’s YAML where the deck has no slide', () => {
    const empty = { ...deck(), slides: [] } as unknown as DeckSpec;
    const { host } = mount(panel({ spec: empty, onChange: () => undefined, onSpecChange: () => undefined }));
    expect(host.textContent).toContain('There is no slide to edit.');
    openTab(host, 'components');
    expect(rows(host)).toEqual(['Launch']);
  });
});

describe('the panel in the deck view', () => {
  it('opens for the owner, and hands a change of a component to onSpecChange', async () => {
    const changes: DeckSpec[] = [];
    const spec = deck();
    const { host } = mount(createElement(DeckView, { spec, onSpecChange: next => changes.push(next) }));
    await ready();
    act(() => buttonNamed(host, 'Edit slide').click());
    expect(host.querySelector('[data-deck-panel] h3')?.textContent).toBe('Edit slide');
    openTab(host, 'components');
    type(host.querySelector('textarea[aria-label="Code of Launch (TSX)"]') as HTMLTextAreaElement, 'export default () => null;');
    expect(changes).toHaveLength(1);
    expect(changes[0].components).toEqual([{ ...launch, code: 'export default () => null;' }]);
    expect(changes[0].slides).toEqual(spec.slides);
  });

  it('is kept from a reader, unless the host lets them inspect: then it changes nothing', async () => {
    const reader = mount(createElement(DeckView, { spec: deck() })).host;
    await ready();
    expect(buttonNamed(reader, 'Edit slide')).toBeUndefined();
    expect(buttonNamed(reader, 'Inspect slide')).toBeUndefined();

    const { components, ...bare } = deck();
    const wholeSpec = vi.fn(async () => ({ ...bare, components }));
    const { host } = mount(createElement(DeckView, { spec: bare, inspect: true, wholeSpec }));
    await ready();
    expect(buttonNamed(host, 'Edit slide')).toBeUndefined();
    act(() => buttonNamed(host, 'Inspect slide').click());
    expect(host.querySelector('[data-deck-panel] h3')?.textContent).toBe('Inspect slide');
    expect(host.querySelector('fieldset[data-slide-read-only]')).not.toBeNull();
    expect(wholeSpec).not.toHaveBeenCalled();
    openTab(host, 'components');
    await ready();
    expect(wholeSpec).toHaveBeenCalledTimes(1);
    expect(rows(host)).toEqual(['Launch']);
    expect(host.querySelector('[data-deck-component-add]')).toBeNull();

    // A host that leaves `edit` out of its controls shows no such button, `inspect` or not.
    const without = mount(
      createElement(DeckView, { spec: deck(), inspect: true, controls: DECK_CONTROLS.filter(control => control !== 'edit') }),
    ).host;
    await ready();
    expect(buttonNamed(without, 'Inspect slide')).toBeUndefined();
  });
});

describe('the example that carries components', () => {
  const names = (carriedComponents.components ?? []).map(component => component.name);

  it('validates, with nothing registered by a host', () => {
    expect(validateDeck(carriedComponents)).toEqual([]);
    expect(exampleDecks.find(entry => entry.slug === 'components-in-a-deck')?.spec).toBe(carriedComponents);
  });

  it('carries five components, each compiling with the engine’s own step, within the size a component may have', async () => {
    expect(names).toEqual(['LayersMark', 'QuarterBars', 'TrendLine', 'ClickCounter', 'PlanSwitch']);
    for (const component of carriedComponents.components ?? []) {
      expect(component.code.length).toBeLessThan(COMPONENT_CODE_LIMIT);
      const compiled = await compileDeckComponent(component.code);
      expect({ [component.name]: compiled.error }).toEqual({ [component.name]: undefined });
      expect(component.description).toBeTruthy();
      expect(component.props).toBeTruthy();
    }
  });

  it('carries every component its slides name, and names every one it carries', () => {
    const used = componentUses(carriedComponents);
    expect(used.filter(use => !names.includes(use.name))).toEqual([]);
    expect(names.filter(name => !used.some(use => use.name === name))).toEqual([]);
  });

  it('names them from a title’s visual, a component slide, a column and a block of a stack', () => {
    const where = componentUses(carriedComponents).map(use => `${use.name} ${use.where.replace(/^slides\[\d+\]/, '')}`.trim());
    expect(where).toEqual([
      'LayersMark .visual',
      'QuarterBars',
      'TrendLine .right',
      'ClickCounter .right',
      'PlanSwitch .left.blocks[0]',
      'TrendLine .right.blocks[0]',
    ]);
  });

  it('has a component that holds state, one drawn from a slide’s props and one drawing in SVG', () => {
    const code = (name: string) => carriedComponents.components?.find(component => component.name === name)?.code ?? '';
    expect(code('ClickCounter')).toContain('useState(0)');
    expect(code('PlanSwitch')).toContain('useState(false)');
    expect(code('TrendLine')).toContain('<svg');
    expect(code('TrendLine')).toContain('<polyline');
    const bars = carriedComponents.slides.find(slide => slide.id === 'bars') as { props?: { bars?: unknown[] } };
    expect(bars.props?.bars).toHaveLength(4);
    // No network: nothing fetched, no address of another site.
    for (const component of carriedComponents.components ?? []) {
      expect(component.code).not.toMatch(/fetch\(|https?:\/\/|<img|url\(/);
    }
  });
});

describe('a new deck from the example', () => {
  beforeEach(() => {
    registerDecks(exampleDecks);
    configureDeckControls(DECK_CONTROLS, { editable: true, editText: false, wide: false, thumbnailsOpen: false });
  });

  it('is a copy with the example’s components, under the title given', async () => {
    const copy = await newDeckSpec({ title: 'Mine', example: 'examples/components-in-a-deck' });
    expect(copy.deck.title).toBe('Mine');
    expect(copy.components).toEqual(carriedComponents.components);
    expect(copy.components).not.toBe(carriedComponents.components);
    expect(copy.slides).toHaveLength(carriedComponents.slides.length);
    expect(validateDeck(copy)).toEqual([]);
    expect(carriedComponents.deck.title).toBe('Components in a deck');
  });

  it('shows its components in the Components tab of the view, to change', async () => {
    const entry = await createDeck({ title: 'Mine', example: 'examples/components-in-a-deck' });
    act(() => openDeck(deckId(entry)));
    const { host } = mount(createElement(ThemeProvider, null, createElement(DecksView)));
    await ready();
    act(() => buttonNamed(host, 'Edit slide').click());
    openTab(host, 'components');
    expect(rows(host)).toEqual(['LayersMark', 'QuarterBars', 'TrendLine', 'ClickCounter', 'PlanSwitch']);
    expect(host.querySelector('[data-deck-component-add]')).not.toBeNull();
    type(host.querySelector('textarea[aria-label="Code of LayersMark (TSX)"]') as HTMLTextAreaElement, 'export default () => null;');
    await ready();
    expect(deckById(deckId(entry))?.spec.components?.[0].code).toBe('export default () => null;');
    // The example itself is as it was.
    expect(carriedComponents.components?.[0].code).toContain('LayersMark');
  });

  it('shows the example itself read only: Inspect slide, its components and its YAML, nothing to change', async () => {
    act(() => openDeck('examples/components-in-a-deck'));
    const { host } = mount(createElement(ThemeProvider, null, createElement(DecksView)));
    await ready();
    expect(buttonNamed(host, 'Edit slide')).toBeUndefined();
    act(() => buttonNamed(host, 'Inspect slide').click());
    openTab(host, 'components');
    expect(rows(host)).toHaveLength(5);
    expect(host.querySelector('[data-deck-component-add]')).toBeNull();
    openTab(host, 'spec');
    act(() => buttonNamed(host, 'Deck').click());
    expect(deckField(host).readOnly).toBe(true);
    expect(parse(deckField(host).value)).toEqual(carriedComponents);
  });
});
