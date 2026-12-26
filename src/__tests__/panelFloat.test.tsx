/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A side panel floats over the page on request, and is dragged by its header,
 * so the slide takes the whole width.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeckPanelFloatContext, DeckSidePanel, type DeckPanelFloat } from '../DeckPanels';
import { MIN_PANEL_HEIGHT, MIN_PANEL_WIDTH, PANEL_EDGES, keptInView, panelEdgeSx, resizedPanel } from '../DeckView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** A button's accessible name: its label, or the tooltip Primer points it at. */
const nameOf = (button: Element): string | null =>
  button.getAttribute('aria-label') ??
  (button.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .map(id => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();

const panel = (float?: DeckPanelFloat) =>
  createElement(
    DeckPanelFloatContext.Provider,
    { value: float },
    createElement(DeckSidePanel, { id: 'p', title: 'Layout', onClose: () => undefined, children: 'body' }),
  );

describe('the float control', () => {
  it('docked, offers to float; pressed, asks for it', () => {
    const onToggle = vi.fn();
    act(() => root.render(panel({ floating: false, onToggle, onDragStart: vi.fn() })));
    const button = host.querySelector<HTMLButtonElement>('[data-deck-panel-float]')!;
    expect(nameOf(button)).toBe('Float Layout over the slide');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(host.querySelector('[data-deck-panel-handle]')).toBeNull();
    act(() => button.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('floating, offers to dock, and its header starts a drag (not its buttons)', () => {
    const onDragStart = vi.fn();
    act(() => root.render(panel({ floating: true, onToggle: vi.fn(), onDragStart })));
    expect(nameOf(host.querySelector('[data-deck-panel-float]')!)).toBe('Dock Layout beside the slide');
    expect(host.querySelector('[data-deck-panel-floating]')).not.toBeNull();
    const handle = host.querySelector<HTMLElement>('[data-deck-panel-handle]')!;
    act(() => {
      handle.querySelector('h3')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    expect(onDragStart).toHaveBeenCalledTimes(1);
    act(() => {
      handle.querySelector('button')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    expect(onDragStart).toHaveBeenCalledTimes(1);
  });

  it('presenting (no float given), shows no such control', () => {
    act(() => root.render(panel(undefined)));
    expect(host.querySelector('[data-deck-panel-float]')).toBeNull();
  });
});

describe('a dragged panel stays in sight', () => {
  it('keeps its header on screen', () => {
    expect(keptInView({ x: -50, y: -10 }, 320)).toEqual({ x: 0, y: 0 });
    const far = keptInView({ x: 99999, y: 99999 }, 320);
    expect(far.x).toBe(window.innerWidth - 120);
    expect(far.y).toBe(window.innerHeight - 48);
  });
});

describe('a floating panel resized by its borders', () => {
  const start = { left: 400, top: 100, width: 460, height: 500 };
  const viewport = { width: 1200, height: 800 };

  it('follows the pointer on the border held, the opposite border staying put', () => {
    expect(resizedPanel(start, 'e', 60, 0, viewport)).toEqual({ left: 400, top: 100, width: 520, height: 500 });
    expect(resizedPanel(start, 'w', -100, 0, viewport)).toEqual({ left: 300, top: 100, width: 560, height: 500 });
    expect(resizedPanel(start, 's', 0, 80, viewport)).toEqual({ left: 400, top: 100, width: 460, height: 580 });
    expect(resizedPanel(start, 'nw', -50, -40, viewport)).toEqual({ left: 350, top: 60, width: 510, height: 540 });
  });

  it('is never smaller than its least size, and never leaves the window', () => {
    expect(resizedPanel(start, 'e', -1000, 0, viewport).width).toBe(MIN_PANEL_WIDTH);
    expect(resizedPanel(start, 'w', 1000, 0, viewport)).toMatchObject({ left: 860 - MIN_PANEL_WIDTH, width: MIN_PANEL_WIDTH });
    expect(resizedPanel(start, 'n', 0, 1000, viewport)).toMatchObject({ top: 600 - MIN_PANEL_HEIGHT, height: MIN_PANEL_HEIGHT });
    expect(resizedPanel(start, 'e', 5000, 0, viewport).width).toBe(800);
    expect(resizedPanel(start, 's', 0, 5000, viewport).height).toBe(700);
    expect(resizedPanel(start, 'nw', -5000, -5000, viewport)).toEqual({ left: 0, top: 0, width: 860, height: 600 });
  });

  it('has a grip on each border and corner, each with the cursor of its direction', () => {
    expect(PANEL_EDGES).toHaveLength(8);
    expect(panelEdgeSx('n')).toMatchObject({ top: 0, left: 0, right: 0, height: '6px', cursor: 'ns-resize' });
    expect(panelEdgeSx('e')).toMatchObject({ right: 0, top: 0, bottom: 0, width: '6px', cursor: 'ew-resize' });
    expect(panelEdgeSx('se')).toMatchObject({ right: 0, bottom: 0, width: '14px', height: '14px', cursor: 'nwse-resize' });
    expect(Number(panelEdgeSx('se').zIndex)).toBeGreaterThan(Number(panelEdgeSx('e').zIndex));
  });
});
