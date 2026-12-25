/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The editor's *Components* tab: what it lists, each action as the deck
 * after it or the sentence it is refused with, and the tab itself in
 * `DeckEditor` (a component's code and its preview on two tabs).
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DeckEditor,
  addComponent,
  changeComponent,
  componentRows,
  insertComponentSlide,
  namedElsewhere,
  propsExamples,
  propsText,
  readPropsText,
  removalRefusal,
  removeComponent,
  renameComponent,
  typeComponentCode,
} from '../editor';
import { registerDeckComponents } from '../registry/components';
import type { DeckSpec } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const deck = (): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One' },
    { type: 'component', title: 'Two', component: 'Launch' },
    { type: 'title', title: 'Three', visual: 'Launch', backdrop: 'HostsOwn' },
    { type: 'two-columns', title: 'Four', left: { type: 'component', component: 'Nobodys' }, right: { type: 'text', content: 'x' } },
  ],
  components: [
    { name: 'Launch', description: 'A word, bold.', props: { label: 'Go' }, code: CODE },
    { name: 'Spare', code: 'export default () => null;' },
  ],
});

describe('what the Components tab lists', () => {
  it('lists the deck’s components with the slides that name each', () => {
    expect(componentRows(deck())).toEqual([
      { name: 'Launch', description: 'A word, bold.', slides: [2, 3], lines: 3 },
      { name: 'Spare', description: undefined, slides: [], lines: 1 },
    ]);
    expect(componentRows({ deck: deck().deck, slides: deck().slides })).toEqual([]);
  });

  it('tells apart the names the host has from the ones nobody has', () => {
    const undo = registerDeckComponents({ HostsOwn: () => null });
    expect(namedElsewhere(deck())).toEqual([
      { name: 'HostsOwn', slides: [3], registered: true, provider: undefined, carriable: false },
      { name: 'Nobodys', slides: [4], registered: false, provider: undefined, carriable: false },
    ]);
    undo();
    expect(namedElsewhere(deck()).map(each => each.registered)).toEqual([false, false]);
  });
});

describe('what the Components tab does', () => {
  it('adds a component named as nobody is, or by the name a slide already uses', () => {
    const added = addComponent(deck());
    expect(added.selected).toBe('NewComponent');
    expect(added.spec?.components?.[2].code).toContain('export default function NewComponent');
    expect(addComponent(added.spec as DeckSpec).selected).toBe('NewComponent2');
    const adopted = addComponent(deck(), 'Nobodys');
    expect(adopted.spec?.components?.map(component => component.name)).toEqual(['Launch', 'Spare', 'Nobodys']);
    expect(namedElsewhere(adopted.spec as DeckSpec).map(each => each.name)).toEqual(['HostsOwn']);
    expect(addComponent(deck(), 'Launch').problem).toBe('The deck already has a component Launch.');
  });

  it('renames a component in the slides that name it, and says why it cannot', () => {
    const renamed = renameComponent(deck(), 'Launch', ' LiftOff ');
    expect(renamed.selected).toBe('LiftOff');
    const slides = (renamed.spec as DeckSpec).slides as unknown as { component?: string; visual?: string }[];
    expect(slides[1].component).toBe('LiftOff');
    expect(slides[2].visual).toBe('LiftOff');
    expect(componentRows(renamed.spec as DeckSpec)[0]).toMatchObject({ name: 'LiftOff', slides: [2, 3] });
    expect(renameComponent(deck(), 'Launch', 'Spare').problem).toBe('The deck already has a component Spare.');
    expect(renameComponent(deck(), 'Launch', 'lift off').problem).toMatch(/named like a React component/);
  });

  it('refuses to remove a component a slide names, and removes one no slide names', () => {
    expect(removalRefusal(deck(), 'Launch')).toBe('Launch is named by slides 2, 3: change those slides first.');
    expect(removeComponent(deck(), 'Launch').problem).toBe('Launch is named by slides 2, 3: change those slides first.');
    expect(removalRefusal(deck(), 'Spare')).toBeUndefined();
    const removed = removeComponent(deck(), 'Spare');
    expect(removed.spec?.components?.map(component => component.name)).toEqual(['Launch']);
    // The one left in its place is selected.
    expect(removed.selected).toBe('Launch');
  });

  it('inserts a slide drawing the component after the slide on screen, with its example props', () => {
    const inserted = insertComponentSlide(deck(), 'Launch', 0);
    expect(inserted.slide).toBe(1);
    expect((inserted.spec as DeckSpec).slides[1]).toEqual({ type: 'component', title: 'Launch', component: 'Launch', props: { label: 'Go' } });
    expect((inserted.spec as DeckSpec).slides).toHaveLength(5);
    expect(insertComponentSlide(deck(), 'Nope', 0).problem).toBe(
      'The deck has no component Nope, and none is registered under that name.',
    );
  });

  it('changes a description and example props, and keeps code as typed, empty included', () => {
    const changed = changeComponent(deck(), 'Launch', { description: null, props: { label: 'Now' } });
    expect(changed.spec?.components?.[0]).toEqual({ name: 'Launch', props: { label: 'Now' }, code: CODE });
    expect(typeComponentCode(deck(), 'Launch', '').spec?.components?.[0].code).toBe('');
    expect(changeComponent(deck(), 'Launch', { code: '' }).problem).toMatch(/needs `code`/);
  });

  it('gives examples of a component’s props: its own, then what each slide gives it, as a slide writes them', () => {
    const spec = deck();
    spec.slides[1] = { type: 'component', title: 'Two', component: 'Launch', props: { label: 'On the slide' } };
    (spec.slides[2] as unknown as Record<string, unknown>).visualProps = { label: 'On the title' };
    const examples = propsExamples(spec, 'Launch', value => JSON.stringify(value));
    expect(examples.map(example => [example.slide, example.label, example.props])).toEqual([
      [undefined, 'The component’s example', { label: 'Go' }],
      [1, 'Slide 2', { label: 'On the slide' }],
      [2, 'Slide 3, the title’s visual', { label: 'On the title' }],
    ]);
    expect(JSON.parse(examples[0].written)).toEqual({ type: 'component', component: 'Launch', props: { label: 'Go' } });
    expect(JSON.parse(examples[2].written)).toEqual({ visual: 'Launch', visualProps: { label: 'On the title' } });
    // A component nobody gives props to, and with no example of its own, has none.
    expect(propsExamples(spec, 'Spare', value => JSON.stringify(value))).toEqual([]);
    // A slide that names it without props is an example too: the component drawn with none.
    expect(propsExamples(deck(), 'Launch', value => JSON.stringify(value))[1]).toMatchObject({ slide: 1, props: {} });
  });

  it('reads example props as a JSON object, or says why not', () => {
    expect(readPropsText('')).toEqual({ props: null });
    expect(readPropsText('{"a": 1}')).toEqual({ props: { a: 1 } });
    expect(readPropsText('[1]').problem).toMatch(/JSON object/);
    expect(readPropsText('{a').problem).toMatch(/^Not valid JSON/);
    expect(propsText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(propsText(undefined)).toBe('');
  });
});

describe('the Components tab of the editor', () => {
  const roots: Root[] = [];
  afterEach(() => {
    roots.splice(0).forEach(root => act(() => root.unmount()));
    document.body.innerHTML = '';
  });
  const mount = (props: Record<string, unknown>): HTMLElement => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(DeckEditor, props)));
    return host;
  };
  const settle = async (ms = 50) => {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, ms));
    });
  };
  const button = (host: HTMLElement, name: string) =>
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(each => each.textContent?.trim() === name) as HTMLButtonElement;
  const type = (field: HTMLTextAreaElement | HTMLInputElement, value: string) =>
    act(() => {
      const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('lists the components, and shows the selected one as code and as a preview', async () => {
    const changes: DeckSpec[] = [];
    const host = mount({ defaultValue: deck(), onChange: (spec: DeckSpec) => changes.push(spec) });
    act(() => button(host, 'Components').click());
    expect(Array.from(host.querySelectorAll('[data-deck-component-row]')).map(row => row.getAttribute('data-deck-component-row'))).toEqual([
      'Launch',
      'Spare',
    ]);
    expect(host.querySelector('[data-deck-component-row="Launch"]')?.textContent).toContain('Slides 2, 3');
    expect(host.querySelector('[data-deck-components-elsewhere]')?.textContent).toContain('Nobodys');

    // Code: the component's source, in the editor the Specification tab uses.
    const code = host.querySelector('textarea[aria-label="Code of Launch (TSX)"]') as HTMLTextAreaElement;
    expect(code.value).toBe(CODE);
    type(code, 'export default () => <i>new</i>;');
    expect(changes[changes.length - 1].components?.[0].code).toBe('export default () => <i>new</i>;');

    // Props: examples of what it is given, written as a slide writes them.
    act(() => button(host, 'Props').click());
    const shown = [...host.querySelectorAll('[data-deck-component-props-example]')];
    expect(shown.map(each => each.getAttribute('data-deck-component-props-example'))).toEqual(['example', '1', '2']);
    expect(shown[0].textContent).toContain('component: Launch');
    expect(shown[0].textContent).toContain('label: Go');

    // Preview: the same sandboxed frame a slide draws it in, and its example props.
    act(() => button(host, 'Preview').click());
    for (let waited = 0; waited < 80 && !host.querySelector('[data-deck-component-preview] iframe'); waited++) {
      await settle();
    }
    const frame = host.querySelector('[data-deck-component-preview="Launch"] iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    const example = host.querySelector('[data-deck-component-props]') as HTMLTextAreaElement;
    expect(example.value).toBe('{\n  "label": "Go"\n}');
    type(example, '{"label": "Now"}');
    expect(changes[changes.length - 1].components?.[0].props).toEqual({ label: 'Now' });
    type(example, '{"label": ');
    expect(host.textContent).toContain('Not valid JSON');
    expect(changes[changes.length - 1].components?.[0].props).toEqual({ label: 'Now' });
  });

  it('adds, renames, refuses to remove, and puts a component on a slide', async () => {
    const changes: DeckSpec[] = [];
    const host = mount({ defaultValue: deck(), onChange: (spec: DeckSpec) => changes.push(spec) });
    act(() => button(host, 'Components').click());
    const last = () => changes[changes.length - 1];

    act(() => (host.querySelector('[data-deck-component-add]') as HTMLButtonElement).click());
    expect(last().components?.map(component => component.name)).toEqual(['Launch', 'Spare', 'NewComponent']);
    expect(host.querySelector('[data-deck-component-selected]')?.getAttribute('data-deck-component-selected')).toBe('NewComponent');

    act(() => (host.querySelector('[data-deck-component-row="Launch"]') as HTMLButtonElement).click());
    const name = host.querySelector('[data-deck-component-name]') as HTMLInputElement;
    type(name, 'LiftOff');
    act(() => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(last().components?.[0].name).toBe('LiftOff');
    expect((last().slides[1] as { component?: string }).component).toBe('LiftOff');

    act(() => (host.querySelector('[data-deck-component-remove]') as HTMLButtonElement).click());
    expect(host.querySelector('[data-deck-component-problem]')?.textContent).toBe(
      'LiftOff is named by slides 2, 3: change those slides first.',
    );
    expect(last().components?.[0].name).toBe('LiftOff');

    const before = last().slides.length;
    act(() => (host.querySelector('[data-deck-component-insert]') as HTMLButtonElement).click());
    await settle();
    expect(last().slides).toHaveLength(before + 1);
    expect(last().slides[1]).toMatchObject({ type: 'component', component: 'LiftOff' });
    // The slide that draws it, on the Slides tab.
    expect(host.querySelector('[data-deck-components]')).toBeNull();
    expect(host.querySelector('[data-deck-count]')?.textContent).toContain(`${before + 1} slides`);
  });

  it('shows the components of a read-only deck and changes none', () => {
    const host = mount({ defaultValue: deck(), readOnly: true });
    act(() => button(host, 'Components').click());
    expect(host.querySelector('[data-deck-component-row="Launch"]')).not.toBeNull();
    expect(host.querySelector('[data-deck-component-add]')).toBeNull();
    expect(host.querySelector('[data-deck-component-remove]')).toBeNull();
    expect((host.querySelector('textarea[aria-label="Code of Launch (TSX)"]') as HTMLTextAreaElement).readOnly).toBe(true);
  });
});
