/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { datalayerTemplate } from '../templates';
import { DEFAULT_LAYOUTS, GRID_MAX_ITEMS, GridSlide, SLIDE_TYPES, gridColumnsOf } from '../slides';
import type { DeckSpec, DeckTheme, GridSlideSpec } from '../types';
import { validateDeck, validateDeckSpec } from '../validation';

const items = (count: number) => Array.from({ length: count }, (_, position) => ({ title: `Item ${position + 1}` }));
const grid = (slide: Partial<GridSlideSpec>): DeckSpec => ({
  deck: { title: 'Grid', template: 'datalayer' },
  slides: [{ type: 'grid', title: 'Ten things', items: items(10), ...slide } as GridSlideSpec],
});

describe('grid slide', () => {
  it('is registered and validates ten items in five columns', () => {
    expect(SLIDE_TYPES).toContain('grid');
    expect(DEFAULT_LAYOUTS.grid).toBe(GridSlide);
    expect(
      validateDeck(
        grid({
          columns: 5,
          items: [{ title: 'Studio', kicker: 'A pain', body: 'An answer.', icon: '01', href: '/features/studio' }, ...items(9)],
          footnote: 'A source.',
        }),
      ),
    ).toEqual([]);
  });

  it('arranges the cells: the spec’s columns, or up to five across', () => {
    const of = (count: number, columns?: number) => gridColumnsOf({ type: 'grid', items: items(count), columns });
    expect(of(10, 5)).toBe(5);
    expect(of(3)).toBe(3);
    expect(of(5)).toBe(5);
    expect(of(10)).toBe(5);
    expect(of(8)).toBe(4);
    expect(of(7)).toBe(4);
    expect(of(12)).toBe(4);
    expect(of(4, 9)).toBe(6);
  });

  it('refuses a grid without items, an item without a title, a bad column count and too many items', () => {
    const messages = (spec: DeckSpec) => validateDeck(spec).map(issue => issue.message);
    expect(messages(grid({ items: [] }))).toEqual(['A "grid" slide needs `items`.']);
    expect(messages(grid({ items: [{ title: '' }] }))).toEqual(['A grid item needs a `title`.']);
    expect(messages(grid({ columns: 0 }))).toEqual([expect.stringContaining('`columns` is a whole number')]);
    expect(messages(grid({ columns: 2.5 }))).toEqual([expect.stringContaining('`columns` is a whole number')]);
    expect(messages(grid({ items: items(GRID_MAX_ITEMS + 1) }))).toEqual([expect.stringContaining('at most')]);
    // Not a list: refused with a sentence, never handed to the slide (which reads it as one).
    const notAList = grid({ items: { title: 'A' } as unknown as GridSlideSpec['items'] });
    expect(messages(notAList)).toEqual(['A "grid" slide\'s `items` is a list of cells, each with a `title`.']);
    expect(validateDeck(notAList)[0]).toMatchObject({ where: expect.stringContaining('.items') });
    expect(validateDeckSpec(notAList).valid).toBe(false);
  });

  it('fits ten cells: the rows share the height, a dense grid sets smaller words, a cell never spills', () => {
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    expect(css).toContain('grid-auto-rows: minmax(0, 1fr);');
    expect(css).toMatch(/\.dla-deck \.dla-grid-item \{[^}]*overflow: hidden;/);
    expect(css).toContain('.dla-deck .dla-grid--dense .dla-grid-body');
    // Theme-aware: every colour of the grid is a deck token.
    const rules = css.slice(css.indexOf('/* --- Grid'), css.indexOf('/* --- Flow'));
    expect(rules).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
    expect(rules).toContain('var(--dla-deck-accent)');
  });
});

describe('grid highlight', () => {
  const render = (slide: Partial<GridSlideSpec>) =>
    renderToStaticMarkup(
      createElement(GridSlide, {
        slide: { type: 'grid', title: 'Eight', items: items(4), ...slide } as GridSlideSpec,
        template: datalayerTemplate,
        theme: datalayerTemplate.theme as DeckTheme,
        footer: null,
        index: 1,
        total: 1,
      }),
    );

  it('fades the cells that are not highlighted, once one is', () => {
    const html = render({
      items: [{ title: 'A' }, { title: 'B', highlight: true }, { title: 'C', highlight: true }, { title: 'D' }],
    });
    expect(html.match(/dla-grid-item--highlight/g)).toHaveLength(2);
    expect(html.match(/dla-grid-item--faded/g)).toHaveLength(2);
    expect(html).toContain('data-highlight="true"');
  });

  it('changes nothing when no cell is highlighted', () => {
    const html = render({});
    expect(html).not.toContain('--faded');
    expect(html).not.toContain('data-highlight');
  });

  it('is drawn in deck tokens, greyed for the others, and valid in a spec', () => {
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    expect(css).toMatch(/\.dla-grid-item--faded \{[^}]*filter: grayscale\(1\);/);
    expect(css).toMatch(/\.dla-grid-item--highlight \{[^}]*var\(--dla-deck-accent\)/);
    expect(validateDeck(grid({ items: [{ title: 'A', highlight: true }, { title: 'B' }] }))).toEqual([]);
  });
});

describe('a grid cell in a tone', () => {
  it('draws the one cell in the deck’s tone and leaves every other cell as it is', () => {
    const html = renderToStaticMarkup(
      createElement(GridSlide, {
        slide: { type: 'grid', title: 'G', items: [{ title: 'a' }, { title: 'b', tone: 'danger' }, { title: 'c' }] },
        template: datalayerTemplate,
        theme: datalayerTemplate.theme as DeckTheme,
        footer: null,
        index: 1,
        total: 1,
      }),
    );
    expect(html).toContain('class="dla-grid-item dla-grid-item--tone dla-grid-item--danger" data-tone="danger"');
    expect(html).not.toContain('dla-grid-item--faded');
    expect(html.match(/class="dla-grid-item"/g)).toHaveLength(2);
  });
});
