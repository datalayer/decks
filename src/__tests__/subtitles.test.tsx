/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { everyLayout } from '../examples/everyLayout';
import { SLIDE_TYPES } from '../slides';
import { switchSlide } from '../slideLayouts';
import { datalayerTemplate, resolveLayout } from '../templates';
import type { DeckTheme, SlideSpec, SlideType } from '../types';
import { validateDeck } from '../validation';

const SUBTITLE = 'A line under the title';

/** The reference deck's first slide of a type, with the subtitle in place of its own. */
const slideOf = (type: SlideType): SlideSpec => {
  const found = everyLayout.slides.find(slide => slide.type === type);
  if (!found) {
    throw new Error(`The everyLayout example has no "${type}" slide.`);
  }
  return { ...found, subtitle: SUBTITLE } as SlideSpec;
};

const render = (slide: SlideSpec): string => {
  const Layout = resolveLayout(datalayerTemplate, slide.type);
  if (!Layout) {
    throw new Error(`No layout for "${slide.type}".`);
  }
  return renderToStaticMarkup(
    createElement(Layout, {
      slide,
      template: datalayerTemplate,
      theme: datalayerTemplate.theme as DeckTheme,
      footer: null,
      index: 1,
      total: 1,
    }),
  );
};

describe('a subtitle on every layout', () => {
  it.each(SLIDE_TYPES)('%s draws the subtitle and validates with it', type => {
    const slide = slideOf(type);
    expect(render(slide)).toContain(SUBTITLE);
    // Errors only: the example's registered components are the host's to register (a warning here).
    const issues = validateDeck({ deck: { title: 'Subtitles', template: 'datalayer' }, slides: [slide] });
    expect(issues.filter(issue => issue.severity !== 'warning')).toEqual([]);
  });

  it('a full-bleed picture without a title still shows its subtitle', () => {
    const html = render({ type: 'image', src: '/a.png', alt: 'A picture', layout: 'full-bleed', subtitle: SUBTITLE });
    expect(html).toContain('dla-slide-subtitle');
    expect(html).toContain(SUBTITLE);
  });

  it('a quote draws it under its title, in the frame', () => {
    const html = render(slideOf('quote'));
    expect(html).toMatch(/class="dla-slide-subtitle"[^]*A line under the title/);
  });
});

describe('a subtitle across layouts', () => {
  const conversions: [SlideType, SlideType][] = [
    ['bullets', 'grid'],
    ['bullets', 'statement'],
    ['statement', 'quote'],
    ['quote', 'section'],
    ['title', 'closing'],
    ['metrics', 'timeline'],
    ['grid', 'two-columns'],
    ['code', 'bullets'],
    ['image', 'bullets'],
    ['bullets', 'image'],
  ];

  it.each(conversions)('%s → %s keeps it', (from, to) => {
    const { slide } = switchSlide(slideOf(from), to);
    expect(slide.type).toBe(to);
    expect(slide.subtitle).toBe(SUBTITLE);
    expect(render(slide)).toContain(SUBTITLE);
  });
});
