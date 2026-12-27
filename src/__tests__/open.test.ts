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
import { DEFAULT_LAYOUTS, POINTS_MAX_ITEMS, PointsSlide, ROWS_FIT_ITEMS, ROWS_MAX_ITEMS, RowsSlide, SLIDE_TYPES } from '../slides';
import { convertSlide } from '../slideLayouts';
import { datalayerTemplate } from '../templates';
import type { DeckSpec, DeckTheme, RowsSlideSpec, SlideSpec } from '../types';
import { validateDeck } from '../validation';

const common = { template: datalayerTemplate, theme: datalayerTemplate.theme as DeckTheme, footer: null, index: 1, total: 1 };
const rowsOf = (count: number, detail?: string): RowsSlideSpec => ({
  type: 'rows',
  title: 'Ranked',
  items: Array.from({ length: count }, (_, at) => ({ label: String(at + 1), title: `Row ${at + 1}`, detail, status: '+1 pts' })),
});

const deck = (slide: SlideSpec): DeckSpec => ({ deck: { title: 'Open', template: 'datalayer' }, slides: [slide] });

describe('the open layouts', () => {
  it('are registered and validate', () => {
    expect(SLIDE_TYPES).toEqual(expect.arrayContaining(['points', 'rows']));
    expect(DEFAULT_LAYOUTS.points).toBe(PointsSlide);
    expect(DEFAULT_LAYOUTS.rows).toBe(RowsSlide);
    expect(validateDeck(deck({ type: 'points', items: [{ title: 'Answer' }, { marker: 'B', title: 'Read', tag: 'Billing', tone: 'success' }], footnote: 'One agent.' }))).toEqual([]);
    expect(validateDeck(deck({ type: 'rows', items: [{ label: 'Muse', title: 'Its own approval', status: 'To record', tone: 'warning' }] }))).toEqual([]);
  });

  it('refuse an item without a title, and more items than read on a slide', () => {
    const untitled = validateDeck(deck({ type: 'points', items: [{ title: ' ' }] }));
    expect(untitled.map(issue => issue.message)).toContain('A point needs a `title`.');
    const many = Array.from({ length: ROWS_MAX_ITEMS + 1 }, (_, at) => ({ title: `Row ${at}` }));
    expect(validateDeck(deck({ type: 'rows', items: many })).map(issue => issue.message)).toContain(
      `A "rows" slide holds at most ${ROWS_MAX_ITEMS} rows; split it in two.`,
    );
    expect(POINTS_MAX_ITEMS).toBe(5);
    // An empty marker is a point with none, and still a valid one.
    expect(validateDeck(deck({ type: 'points', items: [{ marker: '', title: 'Readiness' }] }))).toEqual([]);
  });

  it('scale six rows or more to the height the slide has left, so none runs under the footer', () => {
    expect(ROWS_FIT_ITEMS).toBe(6);
    const five = renderToStaticMarkup(createElement(RowsSlide, { slide: rowsOf(5, 'A sentence.'), ...common }));
    expect(five).toContain('dla-rows--dense');
    expect(five).not.toContain('dla-rows--fit');
    expect(five).not.toContain('--dla-rows-count');
    const six = renderToStaticMarkup(createElement(RowsSlide, { slide: rowsOf(6, 'A sentence.'), ...common }));
    expect(six).toContain('dla-rows--dense dla-rows--fit dla-rows--detailed');
    expect(six).toContain('style="--dla-rows-count:6"');
    // Rows of a title alone are shorter: their own measure.
    const seven = renderToStaticMarkup(createElement(RowsSlide, { slide: rowsOf(7), ...common }));
    expect(seven).toContain('dla-rows--fit');
    expect(seven).not.toContain('dla-rows--detailed');
    expect(seven).toContain('style="--dla-rows-count:7"');
    // No row is marked unless its item says `current`.
    expect(six).not.toContain('dla-row--current');
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    const fit = css.slice(css.indexOf('.dla-deck .dla-rows--fit {'), css.indexOf('.dla-deck .dla-open-footnote {'));
    // The list takes the height left and is what its rows are measured against.
    expect(fit).toContain('flex: 1 1 auto;');
    expect(fit).toContain('min-height: 0;');
    expect(fit).toContain('container-type: size;');
    expect(fit).toContain('--dla-row-share: calc(100cqh / var(--dla-rows-count, 6) / var(--dla-rows-pitch));');
    // Never larger than the dense row.
    expect(fit).toContain('font-size: clamp(15px, calc(var(--dla-row-share) * 23), 23px);');
  });

  it('keep the labels’ column to its widest label, so a number stands beside its title', () => {
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    expect(css).toContain('grid-template-columns: fit-content(25%) minmax(0, 1fr) auto;');
    expect(css).toContain('grid-template-columns: fit-content(25%) minmax(0, 1fr);');
    expect(css).not.toContain('minmax(0, 0.4fr) minmax(0, 1fr)');
  });

  it('become one another and other lists, the tag and the status kept with the detail', () => {
    const points: SlideSpec = {
      type: 'points',
      title: 'Three steps',
      items: [{ marker: 'LAND', title: 'A pilot', detail: 'One workflow.', tag: 'Paid', current: true }, { title: 'A subscription' }],
      footnote: 'Per account.',
    };
    const rows = convertSlide(points, 'rows');
    expect(rows).toEqual({
      slide: {
        type: 'rows',
        title: 'Three steps',
        items: [{ label: 'LAND', title: 'A pilot', detail: 'One workflow. — Paid', current: true }, { title: 'A subscription' }],
        footnote: 'Per account.',
      },
    });
    const flow = convertSlide({ ...points, footnote: undefined }, 'flow');
    expect('slide' in flow && flow.slide).toMatchObject({ type: 'flow', items: [{ label: 'LAND', title: 'A pilot', detail: 'One workflow. — Paid' }, { title: 'A subscription' }] });
    // A layout with no place for the footnote says so.
    expect(convertSlide(points, 'flow')).toEqual({ refused: 'A flow slide has no place for the footnote (“Per account.”).' });
    const back = convertSlide({ type: 'flow', title: 'Steps', items: [{ label: '01', title: 'Spec' }] }, 'points');
    expect(back).toEqual({ slide: { type: 'points', title: 'Steps', items: [{ marker: '01', title: 'Spec' }] } });
  });
});
