/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The Thumbnails sidebar: open by default and remembered closed per browser, a
 * labelled navigation of numbered vignettes drawn in the deck's theme, the
 * current one selected, a click, Enter or the arrow keys moving the deck (the
 * selection follows the keyboard), and a vignette drawn only once it is near sight.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeckThumbnails, THUMBNAILS_KEY, readThumbnails, vignetteLabel } from '../DeckThumbnails';
import { DeckView } from '../DeckView';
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
    { type: 'section', title: 'Three' },
  ],
};

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};

/** Reveal is ready a little after the first render. */
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

const thumbnailsButton = (host: HTMLElement): HTMLButtonElement =>
  Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
    each => each.textContent?.trim() === 'Thumbnails',
  )!;

const options = (host: HTMLElement): HTMLElement[] =>
  Array.from(host.querySelectorAll<HTMLElement>('[role="option"]'));

const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
});

describe('the Thumbnails button', () => {
  it('comes first, open by default, controlling a labelled navigation', () => {
    const html = renderToStaticMarkup(createElement(DeckView, { spec }));
    expect(html.indexOf('>Thumbnails<')).toBeLessThan(html.indexOf('>Notes<'));
    expect(html).toMatch(/aria-expanded="true" aria-controls="[^"]+-thumbnails"/);
    expect(html).toContain('<nav');
    expect(html).toContain('role="listbox" aria-label="Thumbnails"');
    expect(html).toContain('aria-label="Slide 2: Two"');
  });

  it('is left out with the control, and offered to a reader', () => {
    expect(renderToStaticMarkup(createElement(DeckView, { spec, controls: ['notes'] }))).not.toContain('Thumbnails');
    expect(renderToStaticMarkup(createElement(DeckView, { spec }))).toContain('>Thumbnails<');
  });

  it('hides the sidebar and remembers it closed in this browser', () => {
    const host = mount(createElement(DeckView, { spec }));
    const button = thumbnailsButton(host);
    act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('nav[aria-label="Thumbnails"]')).toBeNull();
    expect(window.localStorage.getItem(THUMBNAILS_KEY)).toBe('closed');
    expect(readThumbnails()).toBe(false);

    const again = mount(createElement(DeckView, { spec }));
    expect(again.querySelector('nav[aria-label="Thumbnails"]')).toBeNull();
    act(() => thumbnailsButton(again).click());
    expect(again.querySelector('nav[aria-label="Thumbnails"]')).not.toBeNull();
    expect(window.localStorage.getItem(THUMBNAILS_KEY)).toBe('open');
  });

  it('starts closed when the host says so, until this browser opens it', () => {
    window.localStorage.removeItem(THUMBNAILS_KEY);
    const closed = createElement(DeckView, { spec, thumbnailsOpen: false });
    const host = mount(closed);
    expect(host.querySelector('nav[aria-label="Thumbnails"]')).toBeNull();
    act(() => thumbnailsButton(host).click());
    expect(mount(closed).querySelector('nav[aria-label="Thumbnails"]')).not.toBeNull();
  });
});

describe('the sidebar in a deck', () => {
  it('draws every slide numbered, in the deck’s theme, the current one selected', async () => {
    const host = mount(createElement(DeckView, { spec, slide: 2 }));
    await ready();
    const all = options(host);
    expect(all.map(each => each.getAttribute('aria-label'))).toEqual([
      'Slide 1: One',
      'Slide 2: Two',
      'Slide 3: Three',
    ]);
    expect(all.map(each => each.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(all.map(each => each.tabIndex)).toEqual([-1, 0, -1]);
    const vignette = all[1].querySelector('.dla-deck-vignette') as HTMLElement;
    expect(vignette.textContent).toContain('Fast');
    expect(vignette.getAttribute('aria-hidden')).toBe('true');
    expect(vignette.hasAttribute('inert')).toBe(true);
    expect(vignette.style.transform).toBe('scale(0.125)');
    expect(vignette.style.getPropertyValue('--dla-deck-accent')).not.toBe('');
    // The deck itself is still the frame's: one Reveal, no section of the vignettes in it.
    expect(host.querySelectorAll('.reveal')).toHaveLength(1);
  });

  it('moves the deck on a click, and follows it', async () => {
    const moved: number[] = [];
    const host = mount(createElement(DeckView, { spec, onSlideChange: (n: number) => moved.push(n) }));
    await ready();
    act(() => options(host)[2].click());
    await ready();
    expect(moved).toContain(3);
    expect(options(host).map(each => each.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
  });
});

describe('DeckThumbnails', () => {
  const theme = { theme: 'datalayer', colorMode: 'light' } as const;

  it('moves the deck with the arrows, Home and End, the selection following the keyboard; Enter and Space go', () => {
    const gone: number[] = [];
    const host = mount(
      createElement(DeckThumbnails, { id: 's', spec, theme, current: 0, onGo: (i: number) => gone.push(i) }),
    );
    const list = host.querySelector('[role="listbox"]') as HTMLElement;
    options(host)[0].focus();
    key(list, 'ArrowDown');
    expect(document.activeElement).toBe(options(host)[1]);
    expect(options(host).map(each => each.tabIndex)).toEqual([-1, 0, -1]);
    // The deck follows at once.
    expect(gone).toEqual([1]);
    key(list, 'Enter');
    expect(gone).toEqual([1, 1]);
    key(list, 'End');
    expect(document.activeElement).toBe(options(host)[2]);
    expect(gone).toEqual([1, 1, 2]);
    // Past the end, nothing moves.
    key(list, 'ArrowDown');
    expect(document.activeElement).toBe(options(host)[2]);
    expect(gone).toEqual([1, 1, 2]);
    key(list, 'Home');
    key(list, 'ArrowUp');
    expect(document.activeElement).toBe(options(host)[0]);
    expect(gone).toEqual([1, 1, 2, 0]);
    key(list, ' ');
    expect(gone).toEqual([1, 1, 2, 0, 0]);
  });

  it('draws a vignette only once it is near sight', () => {
    const watched: { element: Element; callback: IntersectionObserverCallback }[] = [];
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(element: Element) {
        watched.push({ element, callback: this.callback });
      }
      // Watched again once the sidebar's scrolling root is known.
      disconnect() {
        watched.splice(watched.findIndex(each => each.callback === this.callback), 1);
      }
    };
    const host = mount(createElement(DeckThumbnails, { id: 's', spec, theme, current: 0, onGo: () => undefined }));
    expect(host.querySelectorAll('.dla-deck-vignette')).toHaveLength(0);
    expect(watched).toHaveLength(3);
    act(() =>
      watched[1].callback(
        [{ isIntersecting: true, target: watched[1].element } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    const drawn = host.querySelectorAll('[data-slide-vignette] .dla-deck-vignette');
    expect(drawn).toHaveLength(1);
    expect(drawn[0].closest('[data-slide-vignette]')?.getAttribute('data-slide-vignette')).toBe('2');
  });

  it('labels a slide without a title by its number', () => {
    expect(vignetteLabel({ type: 'section', title: 'S' }, 4)).toBe('Slide 4: S');
    expect(vignetteLabel({ type: 'image', src: 'a.png' } as never, 5)).toBe('Slide 5');
  });
});
