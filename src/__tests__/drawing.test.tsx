/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Drawing on a slide: points in slide coordinates, the eraser's hit test
 * and sweep, and the overlay — the pencil's line, the eraser removing what it
 * touches, clicks let through with no tool, a touch kept from Reveal — and
 * the toolbar's split button (the tool on and off, Eraser, Clear slide).
 */

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@primer/react';
import { DrawControl, DrawingOverlay, useDeckDrawing, type DeckDrawingState } from '../DeckDrawing';
import {
  eraseAt,
  pathOf,
  strokeTouched,
  sweep,
  toSlidePoint,
  type DrawingStroke,
  type DrawingTool,
} from '../drawing';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Primer's overlay asks for media queries, which jsdom does not answer.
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
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const line = (id: string, points: [number, number][], width = 4): DrawingStroke => ({
  id,
  colour: '#e5484d',
  width,
  points,
});

describe('drawing', () => {
  it('reads a screen point in slide coordinates, at any scale', () => {
    const rect = { left: 100, top: 50, width: 640, height: 360 };
    expect(toSlidePoint(420, 230, rect, { width: 1280, height: 720 })).toEqual([640, 360]);
    expect(toSlidePoint(100, 50, rect, { width: 1280, height: 720 })).toEqual([0, 0]);
  });

  it('draws a path through the points, a dot for one', () => {
    expect(pathOf([[1, 2], [3.25, 4]])).toBe('M1 2L3.3 4');
    expect(pathOf([[5, 5]])).toBe('M5 5l0.01 0');
    expect(pathOf([])).toBe('');
  });

  it('touches a stroke near its line, its width counted, and not one further off', () => {
    const stroke = line('a', [[0, 0], [100, 0]]);
    expect(strokeTouched(stroke, [50, 10], 10)).toBe(true);
    expect(strokeTouched(stroke, [50, 13], 10)).toBe(false);
    expect(strokeTouched(stroke, [110, 0], 10)).toBe(true);
    expect(strokeTouched(line('dot', [[0, 0]]), [5, 5], 10)).toBe(true);
  });

  it('erases the strokes it touches, whole, and leaves the list as it was when none', () => {
    const strokes = [line('a', [[0, 0], [100, 0]]), line('b', [[0, 200], [100, 200]])];
    expect(eraseAt(strokes, [50, 0]).map(stroke => stroke.id)).toEqual(['b']);
    expect(eraseAt(strokes, [50, 100])).toBe(strokes);
  });

  it('sweeps a quick move into points one radius apart', () => {
    const points = sweep([0, 0], [100, 0], 10);
    expect(points).toHaveLength(10);
    expect(points[points.length - 1]).toEqual([100, 0]);
  });
});

/** A pointer event jsdom can dispatch: it lacks PointerEvent. */
const pointer = (type: string, x: number, y: number, pointerType = 'mouse'): Event => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
};

/** The overlay in a `.slides` box laid out 640×360 at the origin: half the slide's size. */
const overlay = (tool: DrawingTool | undefined, initial: DrawingStroke[] = [], width?: number) => {
  const slides = document.createElement('div');
  slides.className = 'slides';
  document.body.appendChild(slides);
  const changes: (readonly DrawingStroke[])[] = [];
  const Harness = () => {
    const [strokes, setStrokes] = useState<readonly DrawingStroke[]>(initial);
    return createElement(DrawingOverlay, {
      target: slides,
      size: { width: 1280, height: 720 },
      strokes,
      tool,
      colour: '#0090ff',
      width,
      onStrokes: next => {
        changes.push(next);
        setStrokes(next);
      },
    });
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Harness)));
  const svg = slides.querySelector('svg') as SVGSVGElement;
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) });
  return { slides, svg, changes };
};

describe('the overlay', () => {
  it('draws a line with the pencil, in slide coordinates', () => {
    const { svg, changes } = overlay('pencil');
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10));
      svg.dispatchEvent(pointer('pointermove', 20, 15));
      svg.dispatchEvent(pointer('pointerup', 20, 15));
    });
    expect(changes).toHaveLength(1);
    const [stroke] = changes[0];
    expect(stroke.points).toEqual([[20, 20], [40, 30]]);
    expect(stroke.colour).toBe('#0090ff');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.getAttribute('viewBox')).toBe('0 0 1280 720');
  });

  it('draws a new stroke at the size chosen, earlier strokes keeping theirs', () => {
    const { svg, changes } = overlay('pencil', [line('before', [[0, 0], [10, 10]], 4)], 14);
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 100, 100));
      svg.dispatchEvent(pointer('pointerup', 100, 100));
    });
    expect(changes[0].map(stroke => stroke.width)).toEqual([4, 14]);
    expect([...svg.querySelectorAll('path')].map(path => path.getAttribute('stroke-width'))).toEqual(['4', '14']);
  });

  it('removes the strokes the eraser touches', () => {
    const { svg, changes } = overlay('eraser', [line('a', [[0, 100], [400, 100]]), line('b', [[0, 600], [400, 600]])]);
    expect(svg.querySelectorAll('path')).toHaveLength(2);
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 100, 50));
      svg.dispatchEvent(pointer('pointerup', 100, 50));
    });
    expect(changes.at(-1)?.map(stroke => stroke.id)).toEqual(['b']);
    expect(svg.querySelectorAll('path')).toHaveLength(1);
  });

  it('lets every click through with no tool, the strokes still shown', () => {
    const { svg, changes } = overlay(undefined, [line('a', [[0, 0], [10, 10]])]);
    expect(svg.style.pointerEvents).toBe('none');
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10));
      svg.dispatchEvent(pointer('pointerup', 10, 10));
    });
    expect(changes).toHaveLength(0);
    expect(svg.querySelectorAll('path')).toHaveLength(1);
  });

  it('keeps a touch from Reveal, and lets a mouse press reach it', () => {
    const { slides, svg } = overlay('pencil');
    const reveal = vi.fn();
    slides.addEventListener('pointerdown', reveal);
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10, 'touch'));
      svg.dispatchEvent(pointer('pointerup', 10, 10, 'touch'));
    });
    expect(reveal).not.toHaveBeenCalled();
    act(() => {
      svg.dispatchEvent(pointer('pointerdown', 10, 10, 'mouse'));
      svg.dispatchEvent(pointer('pointerup', 10, 10, 'mouse'));
    });
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('listens on the SVG drawn into the current target: one that comes after the tool, or replaces another', () => {
    const changes: (readonly DrawingStroke[])[] = [];
    let place: (target: HTMLElement | null) => void = () => undefined;
    const Harness = () => {
      const [target, setTarget] = useState<HTMLElement | null>(null);
      const [strokes, setStrokes] = useState<readonly DrawingStroke[]>([]);
      place = setTarget;
      return createElement(DrawingOverlay, {
        target,
        size: { width: 1280, height: 720 },
        strokes,
        tool: 'pencil',
        colour: '#0090ff',
        onStrokes: next => {
          changes.push(next);
          setStrokes(next);
        },
      });
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(Harness)));
    const draw = (slides: HTMLElement) => {
      const svg = slides.querySelector('svg') as SVGSVGElement;
      svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) });
      act(() => {
        svg.dispatchEvent(pointer('pointerdown', 10, 10));
        svg.dispatchEvent(pointer('pointerup', 10, 10));
      });
    };
    const first = document.createElement('div');
    document.body.appendChild(first);
    act(() => place(first));
    draw(first);
    expect(changes).toHaveLength(1);
    const second = document.createElement('div');
    document.body.appendChild(second);
    act(() => place(second));
    draw(second);
    expect(changes).toHaveLength(2);
  });
});

describe('the Draw button', () => {
  const control = () => {
    let state: DeckDrawingState | undefined;
    const Harness = () => {
      const drawing = useDeckDrawing();
      state = drawing;
      return createElement(ThemeProvider, null, createElement(DrawControl, { drawing, index: 0 }));
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(Harness)));
    return { host, state: () => state as DeckDrawingState };
  };
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find(
      each =>
        each.getAttribute('aria-label') === name ||
        each.textContent?.trim() === name ||
        // Primer's IconButton is named by its tooltip.
        document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent === name,
    ) as HTMLButtonElement;
  const item = (name: string) =>
    [...document.querySelectorAll('[role^="menuitem"]')].find(each => each.textContent?.includes(name)) as HTMLElement;

  it('switches the tool on and off from its main part', () => {
    const { state } = control();
    expect(button('Pencil').getAttribute('aria-pressed')).toBe('false');
    act(() => button('Pencil').click());
    expect(state().on).toBe(true);
    expect(button('Pencil').getAttribute('aria-pressed')).toBe('true');
    act(() => button('Pencil').click());
    expect(state().on).toBe(false);
  });

  it('picks the eraser from its menu, which switches it on', () => {
    const { state } = control();
    const caret = button('Drawing tools');
    expect(caret.getAttribute('aria-haspopup')).toBe('true');
    act(() => caret.click());
    expect(caret.getAttribute('aria-expanded')).toBe('true');
    act(() => item('Eraser').click());
    expect(state()).toMatchObject({ tool: 'eraser', on: true });
    expect(button('Eraser')).toBeTruthy();
  });

  it('offers the pencil in S, M, L and XL, M at first; a size picked switches the pencil on', () => {
    const { state } = control();
    expect(state().width).toBe(4);
    act(() => button('Drawing tools').click());
    const sizes = ['S', 'M', 'L', 'XL'].map(name =>
      [...document.querySelectorAll('[role="menuitemradio"]')].find(each => each.textContent?.trim() === name),
    );
    expect(sizes.every(Boolean)).toBe(true);
    expect(sizes[1]?.getAttribute('aria-checked')).toBe('true');
    act(() => (sizes[3] as HTMLElement).click());
    expect(state()).toMatchObject({ width: 14, tool: 'pencil', on: true });
  });

  it('clears the slide, offered only once it has a drawing', () => {
    const { state } = control();
    act(() => button('Drawing tools').click());
    expect(item('Clear slide').getAttribute('aria-disabled')).toBe('true');
    act(() => state().setStrokes(0, [line('a', [[0, 0]])]));
    expect(item('Clear slide').getAttribute('aria-disabled')).not.toBe('true');
    act(() => item('Clear slide').click());
    expect(state().drawings[0]).toBeUndefined();
  });
});
