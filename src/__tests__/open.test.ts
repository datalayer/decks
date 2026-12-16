/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUTS, POINTS_MAX_ITEMS, PointsSlide, ROWS_MAX_ITEMS, RowsSlide, SLIDE_TYPES } from '../slides';
import { convertSlide } from '../slideLayouts';
import type { DeckSpec, SlideSpec } from '../types';
import { validateDeck } from '../validation';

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
