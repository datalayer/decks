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
import { SlideContent } from '../runtime/SlideRenderer';
import { cornerRibbonOf } from '../chrome/CornerRibbon';
import { switchSlide } from '../slideLayouts';
import type { DeckFooterSpec, DeckTheme, SlideSpec } from '../types';

const footer: DeckFooterSpec = { enabled: false, logo: false, href: '', holder: '', slideNumbers: false };
const draw = (slide: SlideSpec): string =>
  renderToStaticMarkup(
    createElement(SlideContent, { slide, template: datalayerTemplate, theme: datalayerTemplate.theme as DeckTheme, footer, index: 1, total: 1 }),
  );

describe('a corner ribbon', () => {
  it('draws over every layout, a title slide as a bullets slide, in the accent by default', () => {
    for (const slide of [
      { type: 'title', title: 'Hello', cornerRibbon: 'Pain 1' },
      { type: 'bullets', title: 'List', items: ['a'], cornerRibbon: 'Pain 1' },
    ] as SlideSpec[]) {
      const html = draw(slide);
      expect(html).toContain('class="dla-corner-ribbon dla-corner-ribbon--accent"');
      expect(html).toContain('<span class="dla-corner-ribbon-band">Pain 1</span>');
    }
  });

  it('takes a tone, and draws nothing without text', () => {
    expect(draw({ type: 'bullets', title: 'L', items: ['a'], cornerRibbon: { text: 'Draft', tone: 'warning' } } as SlideSpec)).toContain(
      'dla-corner-ribbon--warning',
    );
    expect(draw({ type: 'bullets', title: 'L', items: ['a'] } as SlideSpec)).not.toContain('dla-corner-ribbon');
    expect(draw({ type: 'bullets', title: 'L', items: ['a'], cornerRibbon: { text: 'Trust', tone: 'done' } } as SlideSpec)).toContain(
      'class="dla-corner-ribbon dla-corner-ribbon--done"',
    );
    expect(draw({ type: 'bullets', title: 'L', items: ['a'], cornerRibbon: { text: 'Market and model', tone: 'severe' } } as SlideSpec)).toContain(
      'class="dla-corner-ribbon dla-corner-ribbon--severe dla-corner-ribbon--long"',
    );
    expect(cornerRibbonOf('  ')).toBeNull();
    expect(cornerRibbonOf({ text: 'New' })).toEqual({ text: 'New', tone: 'accent' });
  });

  it('draws a slide in a tone of its own, in a wrapper that makes no box, and none for the accent', () => {
    const html = draw({ type: 'bullets', title: 'L', items: ['a'], accentTone: 'severe' } as SlideSpec);
    expect(html).toContain('<div class="dla-slide-tone dla-slide-tone--severe" data-slide-tone="severe">');
    expect(draw({ type: 'bullets', title: 'L', items: ['a'], accentTone: 'accent' } as SlideSpec)).not.toContain('dla-slide-tone');
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    expect(css).toContain('.dla-deck .dla-slide-tone {\n  display: contents;');
    for (const tone of ['danger', 'success', 'warning', 'done', 'severe', 'sponsors', 'neutral']) {
      expect(css).toContain(`.dla-deck .dla-slide-tone--${tone} {\n  --dla-deck-accent: `);
    }
  });

  it('is kept when the slide changes layout, and styled in the deck’s stylesheet', () => {
    const { slide } = switchSlide({ type: 'bullets', title: 'L', items: ['a', 'b'], cornerRibbon: 'Pain 2' } as SlideSpec, 'two-columns');
    expect(slide.cornerRibbon).toBe('Pain 2');
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    for (const tone of ['danger', 'success', 'warning', 'done', 'severe', 'sponsors', 'neutral', 'long']) {
      expect(css).toContain(`.dla-deck .dla-corner-ribbon--${tone} .dla-corner-ribbon-band`);
    }
  });
});
