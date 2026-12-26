/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StatementSlide } from '../slides/TextSlides';

const render = (statement: string): string =>
  renderToStaticMarkup(
    createElement(StatementSlide, {
      slide: { type: 'statement', statement },
      template: {} as never,
      theme: {} as never,
      footer: null,
      index: 0,
      total: 1
    } as never)
  );

describe('a statement slide', () => {
  it('starts a line of its own at each newline, its marks kept on each line', () => {
    const html = render('One ++space++ for all,\nwith ^^nothing lost^^.');
    expect(html).toContain('One <mark class="dla-key">space</mark> for all,<br/>with <mark class="dla-key dla-key--gain">nothing lost</mark>.');
  });

  it('stays one line without a newline', () => {
    expect(render('Data is a deck.')).not.toContain('<br');
  });
});
