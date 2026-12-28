/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The app's left sidebar is hidden and shown from a header button, and the
 * choice is kept in this browser.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_SIDEBAR_KEY, AppSidebarToggle, readAppSidebar, useAppSidebar } from '../plugin/AppSidebar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** A button's accessible name: its label, or the tooltip Primer points it at. */
const nameOf = (button: Element): string =>
  button.getAttribute('aria-label') ??
  (button.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .map(id => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();

/** The toggle and the aside it controls, as the app lays them out. */
function Page() {
  const [open, setOpen] = useAppSidebar();
  return createElement(
    'div',
    null,
    createElement(AppSidebarToggle, { open, onToggle: setOpen, controls: 'side' }),
    createElement('aside', { id: 'side', hidden: !open }, 'Decks'),
  );
}

const toggle = () => host.querySelector('[data-decks-sidebar-toggle]') as HTMLButtonElement;
const aside = () => host.querySelector('aside') as HTMLElement;

describe('the app sidebar', () => {
  it('starts open when this browser never chose', () => {
    expect(readAppSidebar()).toBe(true);
    act(() => root.render(createElement(Page)));
    expect(aside().hidden).toBe(false);
    expect(nameOf(toggle())).toBe('Hide sidebar');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-controls')).toBe('side');
  });

  it('hides on a click, says Show sidebar, and remembers it', () => {
    act(() => root.render(createElement(Page)));
    act(() => toggle().click());
    expect(aside().hidden).toBe(true);
    expect(nameOf(toggle())).toBe('Show sidebar');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(window.localStorage.getItem(APP_SIDEBAR_KEY)).toBe('closed');
    act(() => toggle().click());
    expect(aside().hidden).toBe(false);
    expect(window.localStorage.getItem(APP_SIDEBAR_KEY)).toBe('open');
  });

  it('opens closed when this browser last hid it', () => {
    window.localStorage.setItem(APP_SIDEBAR_KEY, 'closed');
    act(() => root.render(createElement(Page)));
    expect(aside().hidden).toBe(true);
    expect(toggle().getAttribute('data-decks-sidebar-toggle')).toBe('closed');
  });
});
