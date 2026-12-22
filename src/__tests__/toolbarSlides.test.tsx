/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The toolbar's Add slide (a split button: the plus adds a slide after the
 * current one in its layout, the menu offers every layout) and Remove slide,
 * the deck's owner's alone.
 */

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '@primer/react';
import { DeckView } from '../DeckView';
import { READER_DECK_CONTROLS } from '../deckControls';
import { NEW_SLIDE_LAYOUTS, addSlideAfter, layoutAfter } from '../slideOps';
import { validateDeck } from '../validation';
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
    { type: 'section', title: 'One', id: 'one' },
    { type: 'bullets', title: 'Two', items: ['Fast', 'Cheap'] },
    { type: 'section', title: 'Three' },
  ],
};
const titles = (deck: DeckSpec) => deck.slides.map(slide => slide.title);
const types = (deck: DeckSpec) => deck.slides.map(slide => slide.type);

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  // The layouts' menu is a Primer overlay, drawn with the host's theme.
  act(() => root.render(createElement(ThemeProvider, null, element)));
  return host;
};
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

/** The deck as its owner has it, opened at `slide` (1-based). */
const Owner = ({ deck, slide, onSpec }: { deck: DeckSpec; slide?: number; onSpec: (next: DeckSpec) => void }) => {
  const [held, setHeld] = useState(deck);
  return createElement(DeckView, {
    spec: held,
    slide,
    onSpecChange: (next: DeckSpec) => {
      setHeld(next);
      onSpec(next);
    },
  });
};
const selected = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('[role="option"]')).findIndex(each => each.getAttribute('aria-selected') === 'true');

describe('adding a slide after the current one', () => {
  it('takes the current slide’s layout, or bullets after a component slide', () => {
    const added = addSlideAfter(spec, 1);
    expect(types(added.spec)).toEqual(['section', 'bullets', 'bullets', 'section']);
    expect(added.index).toBe(2);
    expect(titles(added.spec)[2]).toBe('New slide');
    expect(spec.slides).toHaveLength(3);
    const withComponent: DeckSpec = { ...spec, slides: [{ type: 'component', title: 'Live', component: 'x' } as never] };
    expect(layoutAfter(withComponent, 0)).toBe('bullets');
    expect(() => layoutAfter(spec, 5)).toThrow('There is no slide 6; the deck has 3.');
  });

  it('takes a layout chosen, and the deck still validates', () => {
    for (const { type } of NEW_SLIDE_LAYOUTS) {
      const added = addSlideAfter(spec, 2, type);
      expect(added.index).toBe(3);
      expect(added.spec.slides[3].type).toBe(type);
      const errors = validateDeck(added.spec).filter(issue => issue.severity !== 'warning');
      expect(errors, type).toEqual([]);
    }
  });
});

describe('the toolbar’s Add slide and Remove slide', () => {
  it('are the owner’s alone', () => {
    const reader = renderToStaticMarkup(createElement(DeckView, { spec }));
    expect(reader).not.toContain('data-deck-add-slide');
    expect(reader).not.toContain('data-deck-remove-slide');
    const owner = renderToStaticMarkup(createElement(DeckView, { spec, onSpecChange: () => undefined }));
    expect(owner).toContain('data-deck-add-slide-same');
    expect(owner).toContain('data-deck-remove-slide');
    // A host that offers a reader's controls hides them from the owner too.
    const narrowed = renderToStaticMarkup(
      createElement(DeckView, { spec, controls: READER_DECK_CONTROLS, onSpecChange: () => undefined }),
    );
    expect(narrowed).not.toContain('data-deck-add-slide');
    expect(READER_DECK_CONTROLS).not.toContain('slides');
  });

  it('adds a slide in the current layout from the plus, and goes to it', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { deck: spec, onSpec: next => seen.push(next) }));
    await ready();
    const plus = host.querySelector('[data-deck-add-slide-same]') as HTMLButtonElement;
    expect(plus.getAttribute('aria-label') ?? document.getElementById(plus.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Add slide');
    act(() => plus.click());
    await ready();
    expect(types(seen[0])).toEqual(['section', 'section', 'bullets', 'section']);
    expect(selected(host)).toBe(1);
  });

  it('adds a slide in a layout chosen from the menu', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { deck: spec, slide: 2, onSpec: next => seen.push(next) }));
    await ready();
    act(() => (host.querySelector('[data-deck-add-slide-layouts]') as HTMLButtonElement).click());
    await ready();
    const items = Array.from(document.querySelectorAll('[data-deck-add-slide-layout]')).map(each =>
      each.getAttribute('data-deck-add-slide-layout'),
    );
    expect(items).toEqual(NEW_SLIDE_LAYOUTS.map(each => each.type));
    act(() => (document.querySelector('[data-deck-add-slide-layout="quote"]') as HTMLElement).click());
    await ready();
    expect(types(seen[0])).toEqual(['section', 'bullets', 'quote', 'section']);
    expect(selected(host)).toBe(2);
  });

  it('removes the current slide and shows the next, or the previous after the last', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { deck: spec, slide: 2, onSpec: next => seen.push(next) }));
    await ready();
    const minus = () => host.querySelector('[data-deck-remove-slide]') as HTMLButtonElement;
    act(() => minus().click());
    await ready();
    expect(titles(seen[0])).toEqual(['One', 'Three']);
    expect(selected(host)).toBe(1);
    // Three, the last, removed: One is shown.
    act(() => minus().click());
    await ready();
    expect(titles(seen[1])).toEqual(['One']);
    expect(selected(host)).toBe(0);
    // The last slide left is refused, and the button says why.
    expect(minus().getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).toContain('A deck keeps at least one slide');
    act(() => minus().click());
    await ready();
    expect(seen).toHaveLength(2);
  });

  it('orders the toolbar: no Download PDF of its own (a way of Export), Export and Import, then the slides, Layout and Edit slide last', () => {
    const html = renderToStaticMarkup(
      createElement(DeckView, { spec, printPath: '/print', onSpecChange: () => undefined }),
    );
    const at = (text: string) => {
      const found = html.indexOf(text);
      expect(found, text).toBeGreaterThan(-1);
      return found;
    };
    expect(html).not.toContain('Download PDF');
    const exporting = at('>Export<');
    const importing = at('>Import<');
    const addSlide = at('data-deck-add-slide=');
    const layout = at('>Layout<');
    const edit = at('>Edit slide<');
    expect(exporting).toBeLessThan(importing);
    expect(importing).toBeLessThan(at('>Present<'));
    expect(addSlide).toBeLessThan(layout);
    expect(layout).toBeLessThan(edit);
  });
});
