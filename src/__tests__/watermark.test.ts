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
import { WATERMARK_LOOKS, WATERMARK_POSITIONS, watermarkOf } from '../chrome/Watermark';
import { switchSlide } from '../slideLayouts';
import type { DeckFooterSpec, DeckTheme, SlideSpec, WatermarkSpec } from '../types';

const footer: DeckFooterSpec = { enabled: false, logo: false, href: '', holder: '', slideNumbers: false };
const draw = (slide: SlideSpec, watermark?: WatermarkSpec): string =>
  renderToStaticMarkup(
    createElement(SlideContent, { slide, template: datalayerTemplate, theme: datalayerTemplate.theme as DeckTheme, footer, index: 1, total: 1, watermark }),
  );
const bullets = (more: object = {}): SlideSpec => ({ type: 'bullets', title: 'List', items: ['a'], ...more }) as SlideSpec;

describe('a watermark', () => {
  it('is none unless the deck or the slide says one', () => {
    expect(draw(bullets())).not.toContain('dla-watermark');
    expect(watermarkOf(undefined)).toBeNull();
    expect(watermarkOf('  ')).toBeNull();
    expect(watermarkOf({ look: 'stamp' })).toBeNull();
  });

  it('is the deck’s on every slide: an outline, neutral, centred, leaning 24 degrees', () => {
    expect(watermarkOf(undefined, 'Draft')).toEqual({ text: 'Draft', look: 'outline', tone: 'neutral', angle: 24, position: 'center' });
    for (const slide of [{ type: 'title', title: 'Hello' }, bullets()] as SlideSpec[]) {
      const html = draw(slide, 'Draft');
      expect(html).toContain('class="dla-watermark dla-watermark--outline dla-watermark--neutral dla-watermark--at-center"');
      expect(html).toContain('data-watermark="outline"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('--dla-watermark-angle:-24deg');
      expect(html).toContain('<span class="dla-watermark-text">Draft</span>');
    }
  });

  it('is drawn before the layout, so what the slide says is over it', () => {
    const html = draw(bullets(), 'Draft');
    expect(html.indexOf('dla-watermark')).toBeLessThan(html.indexOf('class="dla-slide'));
  });

  it('is changed by the slide, field by field, and turned off by false', () => {
    const deck: WatermarkSpec = { text: 'Draft', look: 'stamp', tone: 'danger' };
    // Only its text: the deck's look and tone stay.
    expect(watermarkOf('Ready', deck)).toMatchObject({ text: 'Ready', look: 'stamp', tone: 'danger' });
    // Only its look: the deck's text stays.
    expect(watermarkOf({ look: 'tiled', tone: 'success' }, deck)).toMatchObject({ text: 'Draft', look: 'tiled', tone: 'success' });
    expect(watermarkOf(false, deck)).toBeNull();
    expect(draw(bullets({ watermark: false }), deck)).not.toContain('dla-watermark');
    expect(draw(bullets({ watermark: 'Ready' }), deck)).toContain('dla-watermark--stamp dla-watermark--danger');
    // A slide says one where the deck says none.
    expect(draw(bullets({ watermark: { text: 'Ready', look: 'band' } }))).toContain('data-watermark="band"');
  });

  it('takes five looks, each with rules of its own, and the unknown one is the outline', () => {
    expect(WATERMARK_LOOKS).toEqual(['outline', 'solid', 'stamp', 'tiled', 'band']);
    const css = readFileSync(join(__dirname, '..', 'decks.css'), 'utf8');
    for (const look of WATERMARK_LOOKS) {
      expect(css).toContain(`.dla-deck .dla-watermark--${look} `);
      expect(draw(bullets({ watermark: { text: 'Ready', look } }))).toContain(`data-watermark="${look}"`);
    }
    expect(watermarkOf({ text: 'Ready', look: 'neon' as never })?.look).toBe('outline');
  });

  it('repeats its text all over the slide when tiled, and says it once otherwise', () => {
    const count = (html: string): number => html.split('<span class="dla-watermark-text">Ready</span>').length - 1;
    expect(count(draw(bullets({ watermark: { text: 'Ready', look: 'tiled' } })))).toBe(60);
    expect(count(draw(bullets({ watermark: { text: 'Ready', look: 'stamp' } })))).toBe(1);
  });

  it('takes a tone, an angle, an opacity and a position, each held to what can be drawn', () => {
    const html = draw(bullets({ watermark: { text: 'Ready', tone: 'success', angle: 12, opacity: 0.3, position: 'bottom-right' } }));
    expect(html).toContain('dla-watermark--success dla-watermark--at-bottom-right');
    expect(html).toContain('--dla-watermark-angle:-12deg');
    expect(html).toContain('--dla-watermark-opacity:0.3');
    expect(WATERMARK_POSITIONS).toEqual(['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right']);
    expect(watermarkOf({ text: 'Ready', angle: 400, opacity: 7, position: 'nowhere' as never })).toMatchObject({ angle: 90, opacity: 1, position: 'center' });
    // No opacity said: its look's own, from the stylesheet.
    expect(draw(bullets({ watermark: 'Ready' }))).not.toContain('--dla-watermark-opacity');
  });

  it('sets long text smaller, and stays on a slide whose layout is switched', () => {
    expect(draw(bullets({ watermark: 'Confidential draft' }))).toContain('dla-watermark--long');
    const { slide } = switchSlide(bullets({ items: ['a', 'b'], watermark: 'Ready' }), 'two-columns');
    expect(slide.watermark).toBe('Ready');
  });
});
