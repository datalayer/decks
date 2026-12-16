/*
 * Copyright (c) 2023-2026 Datalayer, Inc.
 * Distributed under the terms of the Modified BSD License.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { datalayerTemplate } from '../templates';
import { SlideContent } from '../runtime/SlideRenderer';
import { slideTrailOf } from '../chrome/SlideTrail';
import { switchSlide } from '../slideLayouts';
import type { DeckFooterSpec, DeckTheme, SlideSpec } from '../types';

const footer: DeckFooterSpec = { enabled: false, logo: false, href: '', holder: '', slideNumbers: false };
const draw = (slide: SlideSpec): string =>
  renderToStaticMarkup(
    createElement(SlideContent, { slide, template: datalayerTemplate, theme: datalayerTemplate.theme as DeckTheme, footer, index: 1, total: 1 }),
  );

describe('a slide trail', () => {
  it('says where each step stands: done before the slide\'s own, ahead after it, all done with no current', () => {
    expect(slideTrailOf({ steps: ['A', { title: 'B', line: 'second' }, 'C'], current: 1 })).toEqual([
      { title: 'A', status: 'done' },
      { title: 'B', line: 'second', status: 'current' },
      { title: 'C', status: 'ahead' },
    ]);
    expect(slideTrailOf({ steps: ['A', 'B'] }).map(step => step.status)).toEqual(['done', 'done']);
    expect(slideTrailOf(undefined)).toEqual([]);
  });

  it('draws over every layout, the slide\'s own step marked current, and nothing without steps', () => {
    for (const slide of [
      { type: 'title', title: 'Hello', trail: { steps: ['A', 'B'], current: 0 } },
      { type: 'bullets', title: 'List', items: ['a'], trail: { steps: ['A', 'B'], current: 0 } },
    ] as SlideSpec[]) {
      const html = draw(slide);
      expect(html).toContain('class="dla-slide-trail"');
      expect(html).toContain('class="dla-slide-trail-step dla-slide-trail-step--current" aria-current="step"');
      expect(html).toContain('dla-slide-trail-step--ahead');
    }
    expect(draw({ type: 'bullets', title: 'L', items: ['a'] } as SlideSpec)).not.toContain('dla-slide-trail');
  });

  it('stays with the slide, as its accent tone does, when its layout is switched', () => {
    const trail = { steps: ['A', 'B'], current: 1 };
    const slide = { type: 'bullets', title: 'List', items: ['a', 'b'], trail, accentTone: 'success' } as SlideSpec;
    expect(switchSlide(slide, 'grid').slide).toMatchObject({ type: 'grid', trail, accentTone: 'success' });
  });
});
