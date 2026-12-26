/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `DeckEditor`: the deck and its specification on two tabs, with no backend.
 * The deck held by the editor, by the host or by a store; undo and redo;
 * validation before a save; the text kept across tabs and never typed over.
 */

import { act, createElement, createRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DeckEditor,
  JSON_SPEC_TEXT,
  localStorageDeckStore,
  memoryDeckStore,
  validateDeckText,
  type DeckEditorHandle,
  type DeckEditorState,
  type DeckSpecText,
} from '../editor';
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

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One' },
    { type: 'bullets', title: 'Two', items: ['Fast', 'Cheap'] },
  ],
};
const titles = (deck: DeckSpec) => deck.slides.map(slide => slide.title);

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};
const press = (host: HTMLElement, selector: string) =>
  act(() => (host.querySelector(selector) as HTMLButtonElement).click());
const tab = (host: HTMLElement, name: string) =>
  act(() =>
    Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.trim() === name)!
      .click(),
  );
const text = (host: HTMLElement) => host.querySelector('textarea[aria-label^="Deck specification"]') as HTMLTextAreaElement;
const type = (field: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const count = (host: HTMLElement) => host.querySelector('[data-deck-count]')?.textContent;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('the editor with no backend', () => {
  it('draws the deck as its owner’s, with both tabs and no Save when nothing saves', () => {
    const html = renderToStaticMarkup(createElement(DeckEditor, { defaultValue: spec }));
    expect(html).toContain('role="toolbar" aria-label="Deck editor"');
    expect(html).toContain('>Slides<');
    expect(html).toContain('>Specification<');
    expect(html).toContain('2 slides');
    // The owner's tools: the slide sorter and Edit slide.
    expect(html).toContain('aria-label="Slides"');
    expect(html).toContain('>Edit slide<');
    expect(html).not.toContain('data-deck-save');
  });

  it('fits the width it is given: one column that does not grow, a toolbar that wraps', async () => {
    const host = mount(createElement(DeckEditor, { defaultValue: spec }));
    await settle();
    const editor = host.querySelector('[data-deck-editor]') as HTMLElement;
    expect(getComputedStyle(editor).gridTemplateColumns).toBe('minmax(0, 1fr)');
    const controls = host.querySelector('[data-deck-controls]') as HTMLElement;
    expect(controls.getAttribute('data-deck-controls')).toBe('wrap');
    expect(getComputedStyle(controls).flexWrap).toBe('wrap');
    expect(getComputedStyle(controls.closest('[data-deck-editor] > *') as HTMLElement).gridTemplateColumns).toBe('minmax(0, 1fr)');
  });

  it('starts with the thumbnails closed and marks alone on its buttons for a host that asks', async () => {
    const plain = mount(createElement(DeckEditor, { defaultValue: spec }));
    await settle();
    expect(plain.querySelector('nav[aria-label="Thumbnails"]')).not.toBeNull();
    expect(plain.querySelector('[data-deck-controls]')?.hasAttribute('data-deck-controls-marks')).toBe(false);
    const asked = mount(createElement(DeckEditor, { defaultValue: spec, thumbnailsOpen: false, markControls: true }));
    await settle();
    expect(asked.querySelector('nav[aria-label="Thumbnails"]')).toBeNull();
    const controls = asked.querySelector('[data-deck-controls]') as HTMLElement;
    expect(controls.hasAttribute('data-deck-controls-marks')).toBe(true);
    // The marks still wrap, and every button keeps its word as its name.
    expect(controls.getAttribute('data-deck-controls')).toBe('wrap');
    const word = controls.querySelector('[data-component="text"]') as HTMLElement;
    expect(word.textContent).not.toBe('');
    expect(getComputedStyle(word).position).toBe('absolute');
    expect(getComputedStyle(word).width).toBe('1px');
  });

  it('refuses to draw without a deck', () => {
    expect(() => renderToStaticMarkup(createElement(DeckEditor, {}))).toThrow(
      'DeckEditor needs a deck: `value`, `defaultValue` or `store`.',
    );
  });

  it('holds the deck itself, tells every change, and undoes and redoes it', async () => {
    const changes: DeckSpec[] = [];
    const states: DeckEditorState[] = [];
    const host = mount(
      createElement(DeckEditor, {
        defaultValue: spec,
        onChange: (next: DeckSpec) => changes.push(next),
        onStateChange: (state: DeckEditorState) => states.push(state),
      }),
    );
    await settle();
    expect((host.querySelector('[data-deck-undo]') as HTMLButtonElement).disabled).toBe(true);
    press(host, '[data-slides-duplicate]');
    await settle();
    expect(titles(changes[0])).toEqual(['One', 'One', 'Two']);
    expect(count(host)).toBe('3 slides · unsaved changes');
    expect(states[states.length - 1]).toMatchObject({ dirty: true, slides: 3, canUndo: true, canRedo: false });
    press(host, '[data-deck-undo]');
    await settle();
    // Back to the deck it started from: nothing to save.
    expect(changes[1]).toBe(spec);
    expect(count(host)).toBe('2 slides');
    expect(states[states.length - 1]).toMatchObject({ dirty: false, canUndo: false, canRedo: true });
    press(host, '[data-deck-redo]');
    await settle();
    expect(titles(changes[2])).toEqual(['One', 'One', 'Two']);
  });

  it('undoes from the keyboard, outside a text field', async () => {
    const changes: DeckSpec[] = [];
    const host = mount(createElement(DeckEditor, { defaultValue: spec, onChange: (next: DeckSpec) => changes.push(next) }));
    await settle();
    press(host, '[data-slides-duplicate]');
    await settle();
    act(() => {
      host
        .querySelector('[role="listbox"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(changes[changes.length - 1]).toBe(spec);
  });

  it('saves a valid deck through onSave, and says so', async () => {
    const saved: DeckSpec[] = [];
    const host = mount(createElement(DeckEditor, { defaultValue: spec, onSave: (next: DeckSpec) => void saved.push(next) }));
    await settle();
    const save = () => host.querySelector('[data-deck-save]') as HTMLButtonElement;
    expect(save().textContent).toBe('Saved');
    expect(save().disabled).toBe(true);
    press(host, '[data-slides-duplicate]');
    await settle();
    expect(save().textContent).toBe('Save');
    press(host, '[data-deck-save]');
    await settle();
    expect(saved.map(titles)).toEqual([['One', 'One', 'Two']]);
    expect(save().textContent).toBe('Saved');
    expect(host.querySelector('[data-deck-notice="success"]')?.textContent).toBe('Deck saved.');
    expect(host.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('saves on Ctrl+S, and tells the host instead of its bar when asked to', async () => {
    const saved: DeckSpec[] = [];
    const notices: string[] = [];
    const host = mount(
      createElement(DeckEditor, {
        defaultValue: spec,
        onSave: (next: DeckSpec) => void saved.push(next),
        onNotice: (notice: { message: string }) => notices.push(notice.message),
      }),
    );
    await settle();
    press(host, '[data-slides-duplicate]');
    await settle();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));
    });
    await settle();
    expect(saved).toHaveLength(1);
    expect(notices).toEqual(['Deck saved.']);
    expect(host.querySelector('[data-deck-notice]')).toBeNull();
  });
});

describe('the Specification tab', () => {
  it('shows the deck as JSON, and applies the text on the way back to the slides', async () => {
    const changes: DeckSpec[] = [];
    const host = mount(createElement(DeckEditor, { defaultValue: spec, onChange: (next: DeckSpec) => changes.push(next) }));
    await settle();
    tab(host, 'Specification');
    expect(text(host).value).toBe(JSON.stringify(spec, null, 2));
    expect(text(host).getAttribute('aria-label')).toBe('Deck specification (JSON)');
    // The deck is not behind the text.
    expect(host.querySelector('.reveal')).toBeNull();
    const edited = { ...spec, slides: [{ type: 'section', title: 'Only' }] };
    type(text(host), JSON.stringify(edited));
    expect(host.textContent).toContain('Edited: the Slides tab shows it.');
    tab(host, 'Slides');
    await settle();
    expect(titles(changes[0])).toEqual(['Only']);
    expect(count(host)).toBe('1 slide · unsaved changes');
    // And the text is what was typed, on the way back.
    tab(host, 'Specification');
    expect(text(host).value).toBe(JSON.stringify(edited));
  });

  it('does not save a text that is not a deck, and lists what is wrong', async () => {
    const saved: DeckSpec[] = [];
    const host = mount(createElement(DeckEditor, { defaultValue: spec, onSave: (next: DeckSpec) => void saved.push(next) }));
    await settle();
    tab(host, 'Specification');
    type(text(host), '{ not json');
    press(host, '[data-deck-save]');
    await settle();
    expect(saved).toEqual([]);
    expect(host.querySelector('[data-deck-notice="error"]')?.textContent).toBe(
      'The deck was not saved: its specification is not a deck yet.',
    );
    expect(host.querySelector('[data-deck-issues]')?.textContent).toContain('Not valid JSON');
    // Revert puts the deck's text back.
    press(host, '[data-deck-revert]');
    expect(text(host).value).toBe(JSON.stringify(spec, null, 2));
    expect(host.querySelector('[data-deck-issues]')).toBeNull();
  });

  it('stops a save on errors and lists them', async () => {
    const saved: DeckSpec[] = [];
    const host = mount(createElement(DeckEditor, { defaultValue: spec, onSave: (next: DeckSpec) => void saved.push(next) }));
    await settle();
    tab(host, 'Specification');
    type(text(host), JSON.stringify({ deck: { title: 'Deck' }, slides: [{ type: 'nope' }] }));
    press(host, '[data-deck-save]');
    await settle();
    expect(saved).toEqual([]);
    expect(host.querySelector('[data-deck-notice="error"]')?.textContent).toMatch(/^The deck was not saved: \d+ issues? to fix first\.$/);
    expect(host.querySelector('[data-deck-issues]')?.textContent).toContain('fix the errors to save');
  });

  it('takes the host’s format', () => {
    const lines: DeckSpecText = {
      language: 'yaml',
      stringify: deck => `title: ${deck.deck.title}`,
      parse: () => ({ issue: { where: 'line 1, column 1', message: 'No.', severity: 'error' } }),
    };
    expect(validateDeckText('x', lines)).toEqual({ issues: [{ where: 'line 1, column 1', message: 'No.', severity: 'error' }], valid: false });
    expect(validateDeckText('', JSON_SPEC_TEXT).issues[0].message).toBe('The specification is empty.');
    expect(validateDeckText(JSON.stringify(spec)).valid).toBe(true);
    const host = mount(createElement(DeckEditor, { defaultValue: spec, specText: lines }));
    tab(host, 'Specification');
    expect(text(host).value).toBe('title: Deck');
    expect(text(host).getAttribute('aria-label')).toBe('Deck specification (YAML)');
  });
});

describe('the deck held by the host', () => {
  it('follows the value, and notes a deck that changed under an edited text', async () => {
    let replace: (next: DeckSpec) => void = () => undefined;
    const Host = () => {
      const [held, setHeld] = useState(spec);
      replace = setHeld;
      return createElement(DeckEditor, { value: held, onChange: setHeld, savedValue: spec });
    };
    const host = mount(createElement(Host));
    await settle();
    tab(host, 'Specification');
    type(text(host), '{}');
    // Somebody else (an agent) changes the deck meanwhile.
    act(() => replace({ ...spec, slides: [spec.slides[0]] }));
    expect(host.querySelector('[data-deck-stale]')).not.toBeNull();
    expect(text(host).value).toBe('{}');
    press(host, '[data-deck-revert]');
    expect(host.querySelector('[data-deck-stale]')).toBeNull();
    expect(JSON.parse(text(host).value).slides).toHaveLength(1);
    // The agent's change is a step of undo like any other.
    press(host, '[data-deck-undo]');
    expect(count(host)).toBe('2 slides');
  });

  it('saves the deck, not the text, when asked to through its handle', async () => {
    const saved: DeckSpec[] = [];
    const handle = createRef<DeckEditorHandle>();
    const host = mount(
      createElement(DeckEditor, { ref: handle, defaultValue: spec, onSave: (next: DeckSpec) => void saved.push(next) }),
    );
    await settle();
    tab(host, 'Specification');
    type(text(host), '{ not json');
    let done = false;
    await act(async () => {
      done = await handle.current!.save({ fromText: false });
    });
    expect(done).toBe(true);
    expect(saved).toEqual([spec]);
    expect(handle.current!.spec()).toBe(spec);
  });
});

describe('the deck in a store', () => {
  it('loads it, and saves it back', async () => {
    const store = memoryDeckStore(spec);
    const host = mount(createElement(DeckEditor, { store }));
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    await settle();
    expect(count(host)).toBe('2 slides');
    press(host, '[data-slides-duplicate]');
    await settle();
    press(host, '[data-deck-save]');
    await settle();
    expect(titles(store.current())).toEqual(['One', 'One', 'Two']);
  });

  it('says why a deck could not be loaded', async () => {
    const host = mount(
      createElement(DeckEditor, {
        store: { load: () => Promise.reject(new Error('The file is gone.')), save: () => undefined },
      }),
    );
    await settle();
    expect(host.textContent).toBe('Unable to load the deck: The file is gone.');
  });

  it('keeps a deck in the browser, and refuses what is no longer one', () => {
    const store = localStorageDeckStore('deck', spec);
    expect(store.load()).toBe(spec);
    void store.save({ ...spec, slides: [spec.slides[0]] });
    expect((store.load() as DeckSpec).slides).toHaveLength(1);
    window.localStorage.setItem('deck', '[]');
    expect(() => store.load()).toThrow('What this browser holds under deck is not a deck');
  });
});

describe('a deck that is only read', () => {
  it('offers neither Save, nor undo, nor the tools that change it', () => {
    const html = renderToStaticMarkup(createElement(DeckEditor, { defaultValue: spec, readOnly: true, onSave: () => undefined }));
    expect(html).not.toContain('data-deck-save');
    expect(html).not.toContain('data-deck-undo');
    expect(html).not.toContain('aria-label="Slides"');
    expect(html).not.toContain('>Edit slide<');
    expect(html).toContain('>Specification<');
  });
});
