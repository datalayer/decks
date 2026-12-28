/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Inline editing of a deck's texts: the one pure change (`setTextAt`), the
 * texts the slide layouts make editable and their paths, editing in place
 * (double-click, Enter, Escape, an emptied text), and the owner's deck with
 * `editText`, which hands the changed deck to `onSpecChange`.
 */

import { act, createElement, useState, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { inDeckChrome } from '../deckChrome';
import { DeckView } from '../DeckView';
import { DeckEditor } from '../editor/DeckEditor';
import { TextEditScope, editedText } from '../EditableText';
import { SlideContent } from '../runtime/SlideRenderer';
import { resolveTemplate } from '../templates';
import { setTextAt, textAt, type SpecPath } from '../textEdit';
import type { DeckSpec, SlideSpec } from '../types';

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

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'title', title: 'Hello', subtitle: 'A **deck**', meta: 'Today' },
    { type: 'bullets', title: 'Points', items: ['Fast', 'Cheap'] },
    {
      type: 'two-columns',
      title: 'Sides',
      left: { type: 'text', content: 'Left words', heading: 'Left' },
      right: { type: 'stack', heading: 'Right', blocks: [{ type: 'bullets', items: ['Inner'] }] },
    },
    { type: 'component', title: 'Drawn', component: 'Nothing', props: { label: 'Opaque' } },
  ],
};

describe('setTextAt', () => {
  it('replaces the text at a path and leaves the rest of the deck shared', () => {
    const next = setTextAt(spec, ['slides', 1, 'items', 1], 'Free');
    expect(textAt(next, ['slides', 1, 'items', 1])).toBe('Free');
    expect((next.slides[1] as { items: string[] }).items).toEqual(['Fast', 'Free']);
    expect(next.slides[0]).toBe(spec.slides[0]);
    expect(next.deck).toBe(spec.deck);
    // The deck given is left as it was.
    expect((spec.slides[1] as { items: string[] }).items).toEqual(['Fast', 'Cheap']);
  });

  it('reaches into columns and the blocks of a stack', () => {
    const next = setTextAt(spec, ['slides', 2, 'right', 'blocks', 0, 'items', 0], 'Deep');
    expect(textAt(next, ['slides', 2, 'right', 'blocks', 0, 'items', 0])).toBe('Deep');
    expect(textAt(setTextAt(spec, ['slides', 2, 'left', 'heading'], 'West'), ['slides', 2, 'left', 'heading'])).toBe('West');
  });

  it('answers the same deck for the same text', () => {
    expect(setTextAt(spec, ['slides', 0, 'title'], 'Hello')).toBe(spec);
  });

  it('refuses a path that ends on no text, and what a component is given', () => {
    expect(() => setTextAt(spec, ['slides', 0, 'cta'], 'x')).toThrow('There is no text at slides.0.cta.');
    expect(() => setTextAt(spec, ['slides', 9, 'title'], 'x')).toThrow('There is no text');
    expect(() => setTextAt(spec, ['slides', 1, 'items'], 'x')).toThrow('There is no text');
    expect(() => setTextAt(spec, ['slides', 3, 'props', 'label'], 'x')).toThrow("is a component's");
    expect(() => setTextAt(spec, [], 'x')).toThrow('A text has a path');
  });
});

describe('an edited text', () => {
  it('is trimmed, and a one-line text has its line breaks made spaces', () => {
    expect(editedText('  One\ntwo\n', false)).toBe('One two');
    expect(editedText('One\r\ntwo', true)).toBe('One\ntwo');
    expect(editedText('a\u00a0b', false)).toBe('a b');
  });
});

const roots: Root[] = [];
const mount = (element: ReactElement): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const template = resolveTemplate('datalayer');
const slideElement = (slide: SlideSpec, position = 0) =>
  createElement(SlideContent, {
    slide,
    template,
    theme: {} as never,
    footer: { enabled: false } as never,
    index: position + 1,
    total: spec.slides.length,
  });
const scoped = (slide: SlideSpec, position: number, commit: (path: SpecPath, text: string) => void) =>
  createElement(TextEditScope, { at: ['slides', position], commit }, slideElement(slide, position));

const paths = (host: Element) =>
  Array.from(host.querySelectorAll('[data-deck-editable]')).map(each => each.getAttribute('data-deck-path'));
const doubleClick = (target: Element) =>
  act(() => {
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
const editing = (host: Element) => host.querySelector('[contenteditable]') as HTMLElement;
const press = (target: Element, key: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
const leave = (target: HTMLElement) =>
  act(() => {
    target.blur();
  });

describe('the texts of a slide', () => {
  it('are drawn as they read, with no mark of their own, outside an edit scope', () => {
    const html = renderToStaticMarkup(slideElement(spec.slides[1], 1));
    expect(html).not.toContain('dla-editable');
    expect(html).toContain('<h2 class="dla-slide-title">Points</h2>');
  });

  it('are marked for editing, each with its path in the spec', () => {
    const host = mount(scoped(spec.slides[1], 1, () => undefined));
    expect(paths(host)).toEqual(['slides.1.title', 'slides.1.items.0', 'slides.1.items.1']);
    expect(host.querySelector('[data-deck-editable]')?.getAttribute('title')).toBe('Double-click to edit');
  });

  it('reach the columns as the spec spells them, the blocks of a stack too', () => {
    const host = mount(scoped(spec.slides[2], 2, () => undefined));
    expect(paths(host)).toEqual([
      'slides.2.title',
      'slides.2.left.heading',
      'slides.2.left.content',
      'slides.2.right.heading',
      'slides.2.right.blocks.0.items.0',
    ]);
  });

  it('leave what a registered component draws alone', () => {
    const host = mount(scoped(spec.slides[3], 3, () => undefined));
    expect(paths(host)).toEqual(['slides.3.title']);
  });

  it('edit in place on a double-click: the marks written out, Enter keeps the edit', () => {
    const edits: [SpecPath, string][] = [];
    const host = mount(scoped(spec.slides[0], 0, (path, text) => edits.push([path, text])));
    const subtitle = host.querySelector('[data-deck-path="slides.0.subtitle"]') as HTMLElement;
    doubleClick(subtitle);
    const field = editing(host);
    expect(field.getAttribute('contenteditable')).toBe('plaintext-only');
    expect(field.hasAttribute('data-deck-chrome')).toBe(true);
    expect(field.textContent).toBe('A **deck**');
    expect(document.activeElement).toBe(field);
    field.textContent = 'A **new** deck';
    press(field, 'Enter');
    expect(edits).toEqual([[['slides', 0, 'subtitle'], 'A **new** deck']]);
    expect(editing(host)).toBeNull();
  });

  it('drops the edit on Escape, and keeps a text emptied as it was', () => {
    const edits: string[] = [];
    const host = mount(scoped(spec.slides[0], 0, (_, text) => edits.push(text)));
    doubleClick(host.querySelector('[data-deck-path="slides.0.title"]') as HTMLElement);
    editing(host).textContent = 'Changed';
    press(editing(host), 'Escape');
    expect(editing(host)).toBeNull();
    doubleClick(host.querySelector('[data-deck-path="slides.0.meta"]') as HTMLElement);
    editing(host).textContent = '   ';
    leave(editing(host));
    expect(edits).toEqual([]);
  });

  it('keeps the edit when the text is left, and keeps the deck’s keys from it', () => {
    const edits: string[] = [];
    const host = mount(scoped(spec.slides[1], 1, (_, text) => edits.push(text)));
    // Reveal listens on the document, and leaves the deck's chrome alone.
    const seen: string[] = [];
    const listen = (event: KeyboardEvent) => seen.push(event.key);
    document.addEventListener('keydown', listen);
    doubleClick(host.querySelector('[data-deck-path="slides.1.items.0"]') as HTMLElement);
    expect(inDeckChrome(editing(host))).toBe(true);
    press(editing(host), 'ArrowRight');
    document.removeEventListener('keydown', listen);
    expect(seen).toEqual([]);
    editing(host).textContent = 'Faster';
    leave(editing(host));
    expect(edits).toEqual(['Faster']);
  });
});

describe('the owner’s deck with editText', () => {
  const Owner = ({ onSpec, editText }: { onSpec: (next: DeckSpec) => void; editText: boolean }) => {
    const [held, setHeld] = useState(spec);
    return createElement(DeckView, {
      spec: held,
      editText,
      onSpecChange: (next: DeckSpec) => {
        setHeld(next);
        onSpec(next);
      },
    });
  };
  const ready = async () => {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
  };

  it('hands the deck with the edited text to onSpecChange', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { onSpec: next => seen.push(next), editText: true }));
    await ready();
    const title = host.querySelector('.dla-deck [data-deck-path="slides.1.title"]') as HTMLElement;
    expect(title).not.toBeNull();
    doubleClick(title);
    editing(host).textContent = 'Reasons';
    press(editing(host), 'Enter');
    await ready();
    expect(seen).toHaveLength(1);
    expect(seen[0].slides[1].title).toBe('Reasons');
    expect(seen[0].slides[0]).toBe(spec.slides[0]);
    // The slide on screen says it, and its vignette, never editable, too.
    expect(host.querySelector('.dla-deck [data-deck-path="slides.1.title"]')?.textContent).toBe('Reasons');
  });

  it('is read only without editText, and for a reader', async () => {
    const host = mount(createElement(Owner, { onSpec: () => undefined, editText: false }));
    await ready();
    expect(host.querySelector('[data-deck-editable]')).toBeNull();
    const reader = mount(createElement(DeckView, { spec, editText: true }));
    await ready();
    expect(reader.querySelector('[data-deck-editable]')).toBeNull();
  });
});

describe('the editor with editText', () => {
  it('marks the deck unsaved after an edit in place, and saves the edited deck', async () => {
    const saved: DeckSpec[] = [];
    const host = mount(
      createElement(DeckEditor, {
        defaultValue: spec,
        editText: true,
        onSave: (next: DeckSpec) => {
          saved.push(next);
        },
      }),
    );
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    const save = () => host.querySelector('[data-deck-save]') as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    doubleClick(host.querySelector('.dla-deck [data-deck-path="slides.1.items.1"]') as HTMLElement);
    editing(host).textContent = 'Affordable';
    press(editing(host), 'Enter');
    expect(save().disabled).toBe(false);
    await act(async () => {
      save().click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect((saved[0].slides[1] as { items: string[] }).items).toEqual(['Fast', 'Affordable']);
    expect(save().textContent).toBe('Saved');
  });

  it('edits nothing when read only', async () => {
    const host = mount(createElement(DeckEditor, { defaultValue: spec, editText: true, readOnly: true }));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    expect(host.querySelector('[data-deck-editable]')).toBeNull();
  });
});

describe('the Decks view (decks server)', () => {
  it('edits texts in place only when the host asks, on a deck the reader may change', async () => {
    const { readFileSync } = await import('fs');
    const { join } = await import('path');
    const view = readFileSync(join(__dirname, '..', 'plugin', 'DecksView.tsx'), 'utf8');
    // An example is never the reader's to change: read only, whoever reads it.
    // Nor is a deck whose room is still joining, was refused, or is read only.
    expect(view).toMatch(/const changes = editable && !example && \(standing === 'alone' \|\| standing === 'joined'\);/);
    expect(view).toMatch(/editText=\{changes && editText === true\}/);
    const app = readFileSync(join(__dirname, '..', '..', 'app', 'src', 'App.tsx'), 'utf8');
    expect(app).toMatch(/configureDeckControls\(DECK_CONTROLS, \{ editable: true, editText: true/);
  });

  it('keeps the host\'s choice in the state', async () => {
    const { configureDeckControls, resetDecksState, getDecksState } = await import('../plugin/store');
    resetDecksState();
    configureDeckControls(['notes'], { editable: true });
    expect(getDecksState().editText).toBeUndefined();
    configureDeckControls(['notes'], { editable: true, editText: true });
    expect(getDecksState().editText).toBe(true);
    resetDecksState();
  });
});
