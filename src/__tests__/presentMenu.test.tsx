/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Presenting, a right-click on the deck opens its actions at the pointer
 * (the user, 30 November 2026): the toolbar's, as the host allows them, and
 * Exit fullscreen, inside the fullscreen element, by the keyboard too. In the
 * page, the browser keeps its menu; a right-click never leaves a stroke.
 */

import { act, createElement, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Overlay, ThemeProvider } from '@primer/react';
import { NoteIcon, ScreenNormalIcon, PaintbrushIcon } from '@primer/octicons-react';
import { DeckView } from '../DeckView';
import { DrawingOverlay } from '../DeckDrawing';
import { inDeckChrome } from '../deckChrome';
import { PresentMenu, usePresentingPortalRoot, type PresentMenuItem } from '../PresentMenu';
import type { DrawingStroke } from '../drawing';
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

const roots: Root[] = [];
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
});

const mount = (element: ReturnType<typeof createElement>, into?: HTMLElement): HTMLElement => {
  const host = into ?? document.createElement('div');
  if (!into) {
    document.body.appendChild(host);
  }
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ThemeProvider, null, element)));
  return host;
};

const key = (target: Element, name: string, shiftKey = false) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }),
    );
  });

/** The deck element, presented: Primer's portal root moved into it, and the menu open. */
const presented = (
  items: PresentMenuItem[],
  onClose = vi.fn(),
  draw?: ReturnType<typeof createElement>,
) => {
  const deck = document.createElement('div');
  deck.className = 'dla-deck';
  document.body.appendChild(deck);
  // The root moves in when presenting starts; the menu opens later, on a right-click.
  const Harness = () => {
    usePresentingPortalRoot(deck, true);
    const [open, setOpen] = useState(false);
    useEffect(() => setOpen(true), []);
    return open
      ? createElement(PresentMenu, {
          at: { x: 40, y: 30 },
          container: deck,
          items,
          draw,
          drawAfter: 'deck',
          onClose,
        })
      : null;
  };
  mount(createElement(Harness));
  return { deck, onClose };
};

const items = (selected: string[]): PresentMenuItem[] => [
  {
    id: 'notes',
    group: 'deck',
    label: 'Notes',
    icon: NoteIcon,
    onSelect: () => selected.push('notes'),
  },
  {
    id: 'appearance',
    group: 'panels',
    label: 'Appearance',
    icon: PaintbrushIcon,
    onSelect: () => selected.push('appearance'),
  },
  {
    id: 'exit',
    group: 'exit',
    label: 'Exit fullscreen',
    icon: ScreenNormalIcon,
    onSelect: () => selected.push('exit'),
  },
];

describe('the presenting overlay', () => {
  it('opens inside the presented deck, at the pointer, its sections divided', () => {
    const { deck } = presented(items([]));
    const menu = deck.querySelector('[role="dialog"][aria-label="Deck actions"]') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(inDeckChrome(menu)).toBe(true);
    expect(menu.textContent).toContain('Notes');
    expect(menu.textContent).toContain('Exit fullscreen');
    expect(menu.querySelectorAll('[data-present-action]')).toHaveLength(3);
    expect(
      menu.querySelectorAll(
        '[role="separator"], .ActionListDivider, [data-component="ActionList.Divider"]',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('takes the focus, moves with the arrows, Home, End and Tab (wrapping), and runs on Enter', () => {
    const selected: string[] = [];
    const { deck, onClose } = presented(items(selected));
    const menu = deck.querySelector('[aria-label="Deck actions"]') as HTMLElement;
    const actions = Array.from(menu.querySelectorAll<HTMLElement>('[data-present-action]'));
    const focusable = (element: HTMLElement) =>
      element.matches('button, [tabindex]')
        ? element
        : (element.querySelector('button, [tabindex]') as HTMLElement);
    const at = (id: string) =>
      focusable(menu.querySelector(`[data-present-action="${id}"]`) as HTMLElement);
    expect(menu.contains(document.activeElement)).toBe(true);
    act(() => at('notes').focus());
    key(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(at('appearance'));
    key(document.activeElement as Element, 'End');
    expect(document.activeElement).toBe(at('exit'));
    key(document.activeElement as Element, 'Tab');
    expect(document.activeElement).toBe(at('notes'));
    key(document.activeElement as Element, 'Tab', true);
    expect(document.activeElement).toBe(at('exit'));
    key(document.activeElement as Element, 'Home');
    expect(document.activeElement).toBe(at('notes'));
    // Enter on the item: a key press for Primer's list item; jsdom does not
    // turn Enter on a button into its click, as a browser does.
    const focused = document.activeElement as HTMLElement;
    act(() => {
      if (focused.tagName === 'BUTTON') {
        focused.click();
      } else {
        focused.dispatchEvent(
          new KeyboardEvent('keypress', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      }
    });
    expect(selected).toEqual(['notes']);
    expect(onClose).toHaveBeenCalled();
    expect(actions).toHaveLength(3);
  });

  it('closes on Escape and on a click outside', () => {
    const { deck, onClose } = presented(items([]));
    key(deck.querySelector('[aria-label="Deck actions"]') as Element, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('draws the drawing tools in a row of their own, reached by the keyboard', () => {
    const { deck } = presented(
      items([]),
      vi.fn(),
      createElement('button', { type: 'button', 'data-tool': '' }, 'Pencil'),
    );
    const row = deck.querySelector('[data-present-draw]') as HTMLElement;
    expect(row).not.toBeNull();
    // After the deck's own actions, before the panels.
    const order = Array.from(
      deck.querySelectorAll('[data-present-action], [data-present-draw]'),
    ).map((each) => each.getAttribute('data-present-action') ?? 'draw');
    expect(order).toEqual(['notes', 'draw', 'appearance', 'exit']);
    const notes = deck.querySelector('[data-present-action="notes"]') as HTMLElement;
    act(() =>
      (notes.matches('[tabindex], button')
        ? notes
        : (notes.querySelector('[tabindex], button') as HTMLElement)
      ).focus(),
    );
    key(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(row.querySelector('button'));
  });
});

describe('the portal root while presenting', () => {
  it('opens Primer overlays inside the deck while on, and in the page again after', () => {
    const deck = document.createElement('div');
    document.body.appendChild(deck);
    let setOn: (on: boolean) => void = () => undefined;
    const Harness = () => {
      const [on, set] = useState(true);
      setOn = set;
      usePresentingPortalRoot(deck, on);
      const [shown, setShown] = useState(false);
      useEffect(() => setShown(on), [on]);
      const back = { current: null };
      return !shown
        ? null
        : createElement(
            Overlay,
            {
              returnFocusRef: back,
              onEscape: () => undefined,
              onClickOutside: () => undefined,
              'data-probe': '',
            } as never,
            'probe',
          );
    };
    mount(createElement(Harness));
    expect(deck.querySelector('[data-probe]')).not.toBeNull();
    expect(deck.querySelector('.dla-deck-portal-root')?.hasAttribute('data-deck-chrome')).toBe(
      true,
    );
    act(() => setOn(false));
    expect(deck.querySelector('.dla-deck-portal-root')).toBeNull();
  });
});

describe('a right-click while drawing', () => {
  const pointer = (type: string, x: number, y: number, extra: MouseEventInit = {}): Event => {
    const event = new MouseEvent(type, {
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      button: 0,
      ...extra,
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    return event;
  };
  const pencil = () => {
    const slides = document.createElement('div');
    document.body.appendChild(slides);
    const changes: (readonly DrawingStroke[])[] = [];
    const Harness = () => {
      const [strokes, setStrokes] = useState<readonly DrawingStroke[]>([]);
      return createElement(DrawingOverlay, {
        target: slides,
        size: { width: 1280, height: 720 },
        strokes,
        tool: 'pencil',
        colour: '#e5484d',
        onStrokes: (next) => {
          changes.push(next);
          setStrokes(next);
        },
      });
    };
    mount(createElement(Harness));
    return { svg: slides.querySelector('svg') as SVGSVGElement, changes };
  };

  it('leaves no stroke: neither the right button, nor Control-click, nor a line it interrupts', () => {
    const { svg, changes } = pencil();
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10, { button: 2 }));
      svg.dispatchEvent(pointer('pointerup', 10, 10, { button: 2 }));
      svg.dispatchEvent(pointer('pointerdown', 10, 10, { ctrlKey: true }));
      svg.dispatchEvent(pointer('pointerup', 10, 10, { ctrlKey: true }));
    });
    expect(changes).toHaveLength(0);
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10));
      svg.dispatchEvent(pointer('pointermove', 30, 30));
      svg.dispatchEvent(pointer('contextmenu', 30, 30, { button: 2 }));
      svg.dispatchEvent(pointer('pointerup', 30, 30));
    });
    expect(changes).toHaveLength(0);
    expect(svg.querySelectorAll('path')).toHaveLength(0);
  });
});

describe('DeckView', () => {
  const spec: DeckSpec = {
    deck: { title: 'Deck', template: 'datalayer' },
    slides: [
      { type: 'section', title: 'One', notes: 'Say one.' },
      { type: 'section', title: 'Two' },
    ],
  };
  const view = (props: Partial<Parameters<typeof DeckView>[0]> = {}) => {
    const host = mount(createElement(DeckView, { spec, ...props }));
    const deck = host.querySelector('.dla-deck-frame > .dla-deck') as HTMLElement | null;
    return { host, deck };
  };
  const present = (deck: HTMLElement) =>
    act(() => {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: deck });
      document.dispatchEvent(new Event('fullscreenchange'));
    });
  const rightClick = (target: Element) => {
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 50,
      clientY: 40,
    });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };
  const labels = (deck: HTMLElement) =>
    Array.from(deck.querySelectorAll('[data-present-action]')).map((each) =>
      each.getAttribute('data-present-action'),
    );
  /** Reveal is ready a little after the first render. */
  const ready = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  };

  it('presenting, takes the whole screen: no thumbnails and no button in sight, the overlay shows and hides them', async () => {
    const { deck } = view();
    await ready();
    // Open on the page: presenting starts without them all the same.
    present(deck as HTMLElement);
    const shown = () => (deck as HTMLElement).querySelector('nav[aria-label="Thumbnails"]') !== null;
    expect(shown()).toBe(false);
    expect((deck as HTMLElement).querySelector('[data-present-thumbnails-toggle]')).toBeNull();
    const fromOverlay = () => {
      rightClick(deck as HTMLElement);
      act(() => ((deck as HTMLElement).querySelector('[data-present-action="thumbnails"]') as HTMLElement).click());
    };
    fromOverlay();
    expect(shown()).toBe(true);
    fromOverlay();
    expect(shown()).toBe(false);
    window.localStorage.clear();
  });

  it('where the page may not take the screen, Present fills the window, and Escape leaves', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    const { host, deck } = view();
    await ready();
    const asked = vi.fn();
    (deck as HTMLElement).requestFullscreen = asked as never;
    const button = Array.from(host.querySelectorAll('button')).find((one) =>
      /present/i.test(one.getAttribute('aria-label') ?? one.textContent ?? ''),
    ) as HTMLElement;
    act(() => button.click());
    // Nothing the host forbids is asked for: no refusal in its console.
    expect(asked).not.toHaveBeenCalled();
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(true);
    expect((deck as HTMLElement).style.position).toBe('fixed');
    // The actions open over the deck keep Escape; closed, Escape leaves.
    rightClick(deck as HTMLElement);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(true);
    act(() => ((deck as HTMLElement).querySelector('[data-present-action="exit"]') as HTMLElement).click());
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(false);
    act(() => button.click());
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(true);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(false);
    Reflect.deleteProperty(document, 'fullscreenEnabled');
  });

  it('where taking the screen is refused, Present fills the window instead', async () => {
    const { host, deck } = view();
    await ready();
    (deck as HTMLElement).requestFullscreen = (() => Promise.reject(new Error('not allowed'))) as never;
    const button = Array.from(host.querySelectorAll('button')).find((one) =>
      /present/i.test(one.getAttribute('aria-label') ?? one.textContent ?? ''),
    ) as HTMLElement;
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect((deck as HTMLElement).hasAttribute('data-deck-filling')).toBe(true);
  });

  it('presenting, offers no thumbnails in the overlay without the control', async () => {
    const { deck } = view({ controls: ['notes', 'present'] });
    await ready();
    present(deck as HTMLElement);
    rightClick(deck as HTMLElement);
    expect(labels(deck as HTMLElement)).not.toContain('thumbnails');
  });

  it('leaves the browser its menu in the page', async () => {
    const { deck } = view();
    await ready();
    expect(deck).not.toBeNull();
    const event = rightClick(deck as HTMLElement);
    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelector('[aria-label="Deck actions"]')).toBeNull();
  });

  it('presenting, opens the owner’s actions inside the deck, and Exit fullscreen', async () => {
    const { deck } = view({ onSpecChange: () => undefined, printPath: '/d/print' });
    await ready();
    present(deck as HTMLElement);
    const event = rightClick(deck as HTMLElement);
    expect(event.defaultPrevented).toBe(true);
    expect(labels(deck as HTMLElement)).toEqual([
      'thumbnails',
      'notes',
      'appearance',
      'deck',
      'template',
      'layout',
      'edit',
      'exit',
    ]);
    expect(deck?.querySelector('[data-present-draw] [aria-label="Draw"]')).not.toBeNull();
  });

  it('offers a reader no Template or Layout, and only the controls the host allows', async () => {
    const reader = view();
    await ready();
    present(reader.deck as HTMLElement);
    rightClick(reader.deck as HTMLElement);
    expect(labels(reader.deck as HTMLElement)).toEqual(['thumbnails', 'notes', 'appearance', 'exit']);
    roots.splice(0).forEach((root) => act(() => root.unmount()));
    document.body.innerHTML = '';

    const few = view({ controls: ['notes', 'present'], onSpecChange: () => undefined });
    await ready();
    present(few.deck as HTMLElement);
    rightClick(few.deck as HTMLElement);
    expect(labels(few.deck as HTMLElement)).toEqual(['notes', 'exit']);
    expect(few.deck?.querySelector('[data-present-draw]')).toBeNull();
  });

  it('opens a panel from the overlay inside the presented deck, and closes the overlay', async () => {
    const { deck } = view({ onSpecChange: () => undefined });
    await ready();
    present(deck as HTMLElement);
    rightClick(deck as HTMLElement);
    const appearance = deck?.querySelector('[data-present-action="appearance"]') as HTMLElement;
    act(() => appearance.click());
    expect(deck?.querySelector('[aria-label="Deck actions"]')).toBeNull();
    const panel = deck?.querySelector('.dla-deck-present-panel [data-deck-panel]') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain('Appearance');
  });

  it('shows the presenting notes from the overlay', async () => {
    const { deck } = view();
    await ready();
    present(deck as HTMLElement);
    rightClick(deck as HTMLElement);
    act(() => (deck?.querySelector('[data-present-action="notes"]') as HTMLElement).click());
    expect(deck?.querySelector('[data-speaker-notes]')?.textContent).toContain('Say one.');
  });
});
