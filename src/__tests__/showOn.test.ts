/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { describe, expect, it } from 'vitest';
import { showOnKeysOf, slideShownOn, specShownOn } from '../showOn';
import { validateDeck } from '../validation';
import type { DeckSpec, SlideSpec } from '../types';

const slide = (id: string, showOn?: unknown): SlideSpec =>
  ({ id, type: 'title', title: id, ...(showOn === undefined ? {} : { showOn }) }) as SlideSpec;

const deck: DeckSpec = {
  deck: { title: 'A deck' } as DeckSpec['deck'],
  slides: [slide('always'), slide('funding', 'funding'), slide('either', ['Test', 'partners']), slide('commas', 'a, b')],
};

const ids = (keys: string[]) => specShownOn(deck, keys).slides.map(each => each.id);

describe('showOn: slides for some audiences only', () => {
  it('reads the keys a link names', () => {
    expect(showOnKeysOf('')).toEqual([]);
    expect(showOnKeysOf('?showOn=funding,test')).toEqual(['funding', 'test']);
    expect(showOnKeysOf('?showOn= Funding &showOn=TEST,,')).toEqual(['funding', 'test']);
  });

  it('always shows a slide that says none', () => {
    expect(slideShownOn(slide('a'), [])).toBe(true);
    expect(slideShownOn(slide('a', ''), [])).toBe(true);
    expect(slideShownOn(slide('a', []), ['x'])).toBe(true);
  });

  it('shows a slide only to a link that names one of its keys, whatever the case', () => {
    expect(ids([])).toEqual(['always']);
    expect(ids(['funding'])).toEqual(['always', 'funding']);
    expect(ids(['test'])).toEqual(['always', 'either']);
    expect(ids(['funding', 'test', 'b'])).toEqual(['always', 'funding', 'either', 'commas']);
    expect(ids(['other'])).toEqual(['always']);
    expect(specShownOn(deck, ['*'])).toBe(deck);
  });

  it('hands back the same deck when every slide is shown', () => {
    expect(specShownOn(deck, ['funding', 'test', 'a'])).toBe(deck);
  });

  it('is a key or a list of keys', () => {
    const issuesOf = (showOn: unknown) =>
      validateDeck({ ...deck, slides: [slide('a', showOn)] }).filter(issue => issue.message.includes('showOn'));
    expect(issuesOf('funding')).toEqual([]);
    expect(issuesOf(['funding', 'test'])).toEqual([]);
    expect(issuesOf(3)).toHaveLength(1);
    expect(issuesOf(['funding', 3])).toHaveLength(1);
  });
});
