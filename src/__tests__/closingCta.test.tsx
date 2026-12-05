/*
 * Copyright (c) 2025-2026 Datalayer, Inc.
 * Distributed under the terms of the Modified BSD License.
 */

/**
 * A closing slide's call to action: with an address, a real button that opens
 * it in a new tab; without one, the words alone.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClosingSlide } from '../slides/TitleSlides';
import type { ClosingSlideSpec } from '../types';

const draw = (slide: ClosingSlideSpec): string =>
  renderToStaticMarkup(createElement(ClosingSlide as any, { slide, theme: undefined, index: 4, total: 5 }));

describe('the closing call to action', () => {
  it('is a link that opens its address in a new tab', () => {
    const html = draw({ id: 'start', type: 'closing', title: 'Start', cta: 'Try an agent', ctaHref: 'https://datalayer.ai' });
    expect(html).toContain('<a class="dla-closing-cta dla-closing-cta--link" href="https://datalayer.ai" target="_blank" rel="noopener noreferrer">');
    expect(html).toContain('Try an agent');
  });

  it('stays words without an address', () => {
    const html = draw({ id: 'start', type: 'closing', title: 'Start', cta: 'Try an agent' });
    expect(html).toContain('<p class="dla-closing-cta">Try an agent</p>');
    expect(html).not.toContain('<a ');
  });
});
