/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What a deck keeps only for the slide and panel it belongs to: a layout
 * tried in the Layout panel holds while Layout stays open on that slide as it
 * was (another panel, the toolbar's toggle or a replaced spec drop it), and a
 * line still being drawn when the slide changes is dropped, never saved on
 * the next slide.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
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

const roots: Root[] = [];
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

// Reveal fits its text on a delayed timer that asks the window for an animation frame: let it run
// while the window is still there, or it throws after the environment is torn down.
afterAll(() => new Promise<void>(done => setTimeout(done, 1200)));

const spec = (): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'bullets', title: 'Why', items: ['Fast', 'Cheap'] },
    { type: 'section', title: 'Two' },
  ],
});

type Props = Parameters<typeof DeckView>[0];

const view = (props: Props) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(DeckView, props)));
  return { host, render: (next: Props) => act(() => root.render(createElement(DeckView, next))) };
};

/** Reveal is ready a little after the first render. */
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

const button = (host: HTMLElement, label: string): HTMLButtonElement => {
  const found = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
    each => each.textContent?.trim() === label,
  );
  if (!found) {
    throw new Error(`No ${label} button`);
  }
  return found;
};

/** The deck's first slide, as drawn: its list while no layout is tried on it. */
const firstSlide = (host: HTMLElement): string => host.querySelector('.slides > section')?.textContent ?? '';

describe('a layout tried on a slide', () => {
  const tryTitle = async (props: Props) => {
    const shown = view(props);
    await ready();
    act(() => button(shown.host, 'Layout').click());
    act(() => shown.host.querySelector<HTMLElement>('[data-layout="title"]')!.click());
    expect(firstSlide(shown.host)).not.toContain('Fast');
    return shown;
  };

  it('is dropped by the toolbar toggle that closes Layout', async () => {
    const { host } = await tryTitle({ spec: spec(), onSpecChange: () => undefined });
    act(() => button(host, 'Layout').click());
    expect(firstSlide(host)).toContain('Fast');
  });

  it('is dropped by opening another panel', async () => {
    const { host } = await tryTitle({ spec: spec(), onSpecChange: () => undefined });
    act(() => button(host, 'Appearance').click());
    expect(firstSlide(host)).toContain('Fast');
    // Back to Layout: nothing is tried any more.
    act(() => button(host, 'Layout').click());
    expect(firstSlide(host)).toContain('Fast');
    expect(host.querySelector('[data-layout-pending]')).toBeNull();
  });

  it('is dropped when the spec replaces the slide it was tried on', async () => {
    const onSpecChange = () => undefined;
    const { host, render } = await tryTitle({ spec: spec(), onSpecChange });
    const next = spec();
    next.slides[0] = { type: 'bullets', title: 'Why', items: ['Fast', 'Cheap', 'Open'] };
    render({ spec: next, onSpecChange });
    expect(firstSlide(host)).toContain('Open');
    expect(host.querySelector('[data-layout-pending]')).toBeNull();
  });
});

/** A pointer event jsdom can dispatch: it lacks PointerEvent. */
const pointer = (type: string, x: number, y: number): Event => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
};

const drawingLayer = (host: HTMLElement): SVGSVGElement => {
  const svg = host.querySelector<SVGSVGElement>('svg.dla-deck-drawing');
  if (!svg) {
    throw new Error('No drawing layer');
  }
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) });
  return svg;
};

describe('a line drawn across a change of slide', () => {
  it('is dropped with its gesture, not saved on the next slide', async () => {
    const deck = spec();
    const { host, render } = view({ spec: deck, slide: 1 });
    await ready();
    act(() => host.querySelector<HTMLElement>('[role="group"][aria-label="Draw"] button')!.click());
    const first = drawingLayer(host);
    act(() => {
      first.dispatchEvent(pointer('pointerdown', 10, 10));
      first.dispatchEvent(pointer('pointermove', 20, 15));
    });
    render({ spec: deck, slide: 2 });
    await ready();
    act(() => {
      first.dispatchEvent(pointer('pointermove', 30, 20));
      first.dispatchEvent(pointer('pointerup', 30, 20));
    });
    expect(drawingLayer(host).querySelectorAll('path')).toHaveLength(0);
    // The layer still draws on the new slide.
    const second = drawingLayer(host);
    act(() => {
      second.dispatchEvent(pointer('pointerdown', 10, 10));
      second.dispatchEvent(pointer('pointerup', 10, 10));
    });
    expect(drawingLayer(host).querySelectorAll('path')).toHaveLength(1);
  });
});

describe('the deck title', () => {
  it('shows the deck’s emoji before its title, as its leading visual (the user, 21 December 2026)', () => {
    const { host } = view({ spec: { ...spec(), deck: { ...spec().deck, emoji: '🏛️', icon: 'law' } } });
    const heading = host.querySelector('h2') as HTMLElement;
    const mark = heading.firstElementChild as HTMLElement;
    expect(mark.getAttribute('data-deck-emoji')).toBe('🏛️');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(heading.textContent).toBe('🏛️Deck');
  });

  it('shows the title alone when the deck names no emoji', () => {
    const { host } = view({ spec: spec() });
    const heading = host.querySelector('h2') as HTMLElement;
    expect(heading.querySelector('[data-deck-emoji]')).toBeNull();
    expect(heading.textContent).toBe('Deck');
  });
});
