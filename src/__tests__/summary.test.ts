/*
 * Copyright (c) 2023-2026 Datalayer, Inc.
 * Distributed under the terms of the Modified BSD License.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { datalayerTemplate } from '../templates';
import { ColumnsSlide, GridSlide, MetricsSlide } from '../slides';
import type { ColumnsSlideSpec, DeckTheme, GridSlideSpec, MetricsSlideSpec } from '../types';

const common = { template: datalayerTemplate, theme: datalayerTemplate.theme as DeckTheme, footer: null, index: 1, total: 1 };

describe('a slide summary', () => {
  it('spans a columns slide under its columns, coloured by its variant', () => {
    const slide: ColumnsSlideSpec = {
      type: 'three-columns',
      title: 'Three',
      columns: [
        { type: 'bullets', items: ['a'] },
        { type: 'bullets', items: ['b'] },
        { type: 'bullets', items: ['c'] },
      ],
      summary: { text: 'One **sentence** to keep.', variant: 'success' },
    };
    const html = renderToStaticMarkup(createElement(ColumnsSlide, { slide, ...common }));
    expect(html).toContain('class="dla-summary dla-summary--success"');
    expect(html).toContain('<strong>sentence</strong>');
    // After the columns, not inside them.
    expect(html.indexOf('dla-summary')).toBeGreaterThan(html.indexOf('dla-columns'));
  });

  it('spans a grid under its cells, above its footnote, default when no variant is said', () => {
    const slide: GridSlideSpec = {
      type: 'grid',
      title: 'Grid',
      items: [{ title: 'x' }, { title: 'y' }],
      summary: { text: 'Kept.' },
      footnote: 'Source.',
    };
    const html = renderToStaticMarkup(createElement(GridSlide, { slide, ...common }));
    expect(html).toContain('dla-summary--default');
    expect(html.indexOf('dla-summary')).toBeLessThan(html.indexOf('dla-grid-footnote'));
  });

  it('spans a metrics slide under its numbers, as a warning flash', () => {
    const slide: MetricsSlideSpec = {
      type: 'metrics',
      title: 'Numbers',
      metrics: [{ value: '1', label: 'one', icon: 'download' }, { value: '2', label: 'two', icon: 'star' }],
      summary: { text: 'What they leave out.', variant: 'warning' },
    };
    const html = renderToStaticMarkup(createElement(MetricsSlide, { slide, ...common }));
    expect(html).toContain('class="dla-summary dla-summary--warning"');
    // Each icon beside its value, an octicon's svg.
    expect(html).toContain('data-metric-icon="download"');
    expect(html).toContain('data-metric-icon="star"');
    expect(html).toContain('octicon-star');
    expect(html.indexOf('dla-summary')).toBeGreaterThan(html.indexOf('two'));
  });

  it('draws nothing without a summary, and every variant has its colour', () => {
    const html = renderToStaticMarkup(
      createElement(ColumnsSlide, { slide: { type: 'two-columns', title: 'T', left: { type: 'text', content: 'l' }, right: { type: 'text', content: 'r' } }, ...common }),
    );
    expect(html).not.toContain('dla-summary');
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    for (const variant of ['accent', 'success', 'warning', 'danger']) {
      expect(css).toContain(`.dla-summary--${variant}`);
    }
  });
});
