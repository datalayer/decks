/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { datalayerTemplate } from '../templates';
import { BulletsSlide, DEFAULT_LAYOUTS, SLIDE_TYPES } from '../slides';
import { SLIDE_LAYOUT_LABELS, switchSlide } from '../slideLayouts';
import { NEW_SLIDE_LAYOUTS, newSlide } from '../slideOps';
import { decksCss } from '../decksCss';
import type { BulletsSlideSpec, DeckSpec, DeckTheme } from '../types';
import { validateDeck } from '../validation';

const slide: BulletsSlideSpec = { type: 'bullets-auto', title: 'Spread', items: ['One', 'Two', 'Three'] };

describe('Bullets auto', () => {
  it('is a layout of its own, offered for a new slide, drawn by the bullets slide', () => {
    expect(SLIDE_TYPES).toContain('bullets-auto');
    expect(SLIDE_LAYOUT_LABELS['bullets-auto']).toBe('Bullets auto');
    expect(DEFAULT_LAYOUTS['bullets-auto']).toBe(BulletsSlide);
    expect(NEW_SLIDE_LAYOUTS.map(each => each.type)).toContain('bullets-auto');
    expect(newSlide('bullets-auto')).toMatchObject({ type: 'bullets-auto', items: ['First point', 'Second point', 'Third point'] });
    const deck: DeckSpec = { deck: { title: 'D', template: 'datalayer' }, slides: [slide] };
    expect(validateDeck(deck)).toEqual([]);
    expect(validateDeck({ ...deck, slides: [{ type: 'bullets-auto', title: 'No items' } as never] })).not.toEqual([]);
  });

  it('marks the slide so its points share the body’s height', () => {
    const html = renderToStaticMarkup(
      createElement(BulletsSlide, {
        slide,
        template: datalayerTemplate,
        theme: datalayerTemplate.theme as DeckTheme,
        footer: null,
        index: 0,
        total: 1,
      }),
    );
    expect(html).toContain('dla-slide--bullets-auto');
    expect(html).not.toMatch(/dla-slide--bullets["\s]/);
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(decksCss).toMatch(/\.dla-slide--bullets-auto \.dla-bullets\s*\{[^}]*flex: 1 1 auto;[^}]*justify-content: space-evenly;/);
  });

  it('numbers the points of a Numbered slide, in an ordered list, spread when it autos', () => {
    const render = (type: BulletsSlideSpec['type']) =>
      renderToStaticMarkup(
        createElement(BulletsSlide, {
          slide: { ...slide, type },
          template: datalayerTemplate,
          theme: datalayerTemplate.theme as DeckTheme,
          footer: null,
          index: 0,
          total: 1,
        }),
      );
    expect(SLIDE_LAYOUT_LABELS.numbered).toBe('Numbered');
    expect(SLIDE_LAYOUT_LABELS['numbered-auto']).toBe('Numbered auto');
    expect(DEFAULT_LAYOUTS.numbered).toBe(BulletsSlide);
    const numbered = render('numbered');
    expect(numbered).toContain('<ol class="dla-bullets dla-bullets--numbered"');
    expect(numbered.match(/dla-bullet-mark--number" aria-hidden="true">(\d)</g)?.map(each => each.slice(-2, -1))).toEqual(['1', '2', '3']);
    expect(numbered).toMatch(/dla-slide--bullets["\s]/);
    expect(render('numbered-auto')).toContain('dla-slide--bullets-auto');
    expect(render('bullets')).toContain('<ul class="dla-bullets"');
    expect(switchSlide(slide, 'numbered-auto')).toMatchObject({ slide: { type: 'numbered-auto', items: ['One', 'Two', 'Three'] } });
  });

  it('turns into Bullets and back, the points kept', () => {
    const plain = switchSlide(slide, 'bullets');
    expect(plain).toMatchObject({ slide: { type: 'bullets', title: 'Spread', items: ['One', 'Two', 'Three'] } });
    const spread = switchSlide((plain as { slide: BulletsSlideSpec }).slide, 'bullets-auto');
    expect(spread).toMatchObject({ slide: { type: 'bullets-auto', items: ['One', 'Two', 'Three'] } });
  });
});

describe('a numbered block', () => {
  it('draws its points as a numbered list, inside a column as anywhere', async () => {
    const { Block } = await import('../slides/Blocks');
    const html = renderToStaticMarkup(createElement(Block, { block: { type: 'numbered', items: ['Sign in', 'Ask'] } }));
    expect(html).toMatch(/<ol[^>]*dla-bullets--numbered/);
    expect(html).toContain('Sign in');
    const deck: DeckSpec = {
      deck: { title: 'Steps', template: 'datalayer' },
      slides: [{ type: 'two-columns', title: 'Steps', columns: [{ type: 'numbered', items: ['One'] }, { type: 'text', content: 'Two' }] }],
    };
    expect(validateDeck(deck)).toEqual([]);
  });
});
