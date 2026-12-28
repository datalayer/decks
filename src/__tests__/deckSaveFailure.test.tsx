/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A failed save is said in a sliding panel, with the server's own reason.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeckSaveFailure } from '../DeckSaveFailure';
import { refusalOf, saveFailureOf } from '../plugin/store';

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

const panel = () => document.querySelector('[data-deck-save-failure]');

/** The panel's close button, by its accessible name (Primer puts it in a tooltip). */
const closeButton = (): HTMLButtonElement | undefined =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => {
    const label =
      button.getAttribute('aria-label') ??
      (button.getAttribute('aria-labelledby') ?? '')
        .split(' ')
        .map(id => document.getElementById(id)?.textContent ?? '')
        .join(' ');
    return label.trim() === 'Close panel';
  });

describe('a failed save', () => {
  it('slides a panel in with the reason, and stays until dismissed', async () => {
    act(() => root.render(createElement(DeckSaveFailure, { error: 'Could not save: busy', onRetry: () => undefined })));
    expect(panel()?.textContent).toContain('Could not save: busy');
    expect(document.body.textContent).toContain('The deck was not saved');
    expect(panel()?.textContent).toContain('Try again');
    const close = closeButton();
    expect(close).toBeDefined();
    act(() => close!.click());
    // It slides out (260 ms), then is gone.
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 400));
    });
    // Dismissed: the same failure does not come back by itself.
    act(() => root.render(createElement(DeckSaveFailure, { error: 'Could not save: busy', onRetry: () => undefined })));
    expect(panel()).toBeNull();
    // Another failure does.
    act(() => root.render(createElement(DeckSaveFailure, { error: 'Could not save: gone', onRetry: () => undefined })));
    expect(panel()?.textContent).toContain('gone');
  });

  it('says nothing while saves succeed', () => {
    act(() => root.render(createElement(DeckSaveFailure, { error: undefined, onRetry: () => undefined })));
    expect(panel()).toBeNull();
  });
});

describe('the reason a save failed', () => {
  const answer = (status: number, body: unknown) =>
    new Response(body === undefined ? 'oops' : JSON.stringify(body), { status });

  it('is the server’s own words', async () => {
    expect(await refusalOf(answer(400, { detail: 'Not a deck id: ..' }))).toBe('Not a deck id: .. (HTTP 400)');
    expect(await refusalOf(answer(503, { detail: 'being written by another process; try again.' }))).toBe(
      'being written by another process; try again.',
    );
    expect(await refusalOf(answer(503, undefined))).toContain('busy');
    expect(await refusalOf(answer(500, undefined))).toBe('HTTP 500');
  });

  it('says when the server cannot be reached', () => {
    expect(saveFailureOf(new TypeError('Failed to fetch'))).toBe('the decks server cannot be reached.');
    expect(saveFailureOf(new Error('HTTP 409'))).toBe('HTTP 409');
  });
});
