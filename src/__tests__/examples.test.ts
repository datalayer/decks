/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What the examples promise: that `everyLayout` really is every layout, and
 * that the decks the package ships are valid decks.
 *
 * The first assertion is the one that matters over time. A new slide type is
 * a new entry in `DEFAULT_LAYOUTS`, and nothing else in the repository would
 * notice that the reference deck never learned to show it — so this does.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { everyLayout, exampleDeckComponents, exampleDecks } from '../examples';
import { cornerRibbonOf } from '../chrome/CornerRibbon';
import { registerDeckComponents } from '../registry/components';
import { SLIDE_LAYOUTS, SLIDE_TYPES } from '../slides';
import { validateDeck } from '../validation';
import type { SlideSpec } from '../types';

const typesOf = (slides: SlideSpec[]): Set<string> => new Set(slides.map((slide) => slide.type));

describe('the example decks', () => {
  let undo: (() => void) | undefined;

  afterEach(() => {
    undo?.();
    undo = undefined;
  });

  it('shows every semantic slide type in the reference deck', () => {
    const shown = typesOf(everyLayout.slides);
    expect([...SLIDE_TYPES].filter((type) => !shown.has(type))).toEqual([]);
  });

  it('shows every layout in the reference deck', () => {
    const shown = new Set(everyLayout.slides.map((slide) => slide.layout).filter(Boolean));
    expect(SLIDE_LAYOUTS.filter((layout) => !shown.has(layout))).toEqual([]);
    // The list is the type's: a layout added to `SlideLayout` is added here, or this stops compiling.
    const all: Record<NonNullable<SlideSpec['layout']>, true> = {
      '1-column': true,
      '2-columns': true,
      '3-columns': true,
      'wide-left': true,
      'wide-right': true,
      centered: true,
      'full-bleed': true,
    };
    expect(Object.keys(all).sort()).toEqual([...SLIDE_LAYOUTS].sort());
  });

  it('names nothing in the reference deck it does not also ship', () => {
    // Unregistered first: the engine is expected to say so rather than draw
    // a blank, and this is the notice a host sees before it registers them.
    const before = validateDeck(everyLayout);
    expect(before.length).toBeGreaterThan(0);
    expect(
      before.every((issue) =>
        /Unknown (component|backdrop|artifact component)/.test(issue.message),
      ),
    ).toBe(true);

    undo = registerDeckComponents(exampleDeckComponents);
    expect(validateDeck(everyLayout)).toEqual([]);
  });

  it('puts a ribbon on some slides of every deck, and every tone in the reference deck', () => {
    const tones = (slides: SlideSpec[]) =>
      slides.flatMap((slide) => cornerRibbonOf(slide.cornerRibbon)?.tone ?? []);
    for (const { slug, spec } of exampleDecks) {
      expect([slug, tones(spec.slides).length > 0]).toEqual([slug, true]);
    }
    expect(tones(everyLayout.slides).sort()).toEqual([
      'accent',
      'danger',
      'done',
      'neutral',
      'severe',
      'sponsors',
      'success',
      'warning',
    ]);
  });

  it('ships decks that validate', () => {
    undo = registerDeckComponents(exampleDeckComponents);
    for (const entry of exampleDecks) {
      expect({ [entry.slug]: validateDeck(entry.spec) }).toEqual({ [entry.slug]: [] });
    }
  });
});
