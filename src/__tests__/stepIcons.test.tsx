/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { inline } from '../inline';
import { STEP_ICON_NAMES, StepIcon } from '../slides';
import type { DeckSpec } from '../types';
import { validateDeck } from '../validation';

describe('a step icon', () => {
  it('draws the Octicon of its name, and the text of a name that is none', () => {
    expect(STEP_ICON_NAMES).toEqual(expect.arrayContaining(['cloud', 'people', 'shield-check', 'terminal']));
    const cloud = renderToStaticMarkup(<StepIcon name="cloud" />);
    expect(cloud).toContain('class="dla-step-icon"');
    expect(cloud).toContain('<svg');
    const emoji = renderToStaticMarkup(<StepIcon name="🧮" />);
    expect(emoji).toContain('🧮');
    expect(emoji).not.toContain('<svg');
  });

  it('is accepted on a timeline step, a flow stage and a point', () => {
    const spec: DeckSpec = {
      deck: { title: 'Icons', template: 'blank' },
      slides: [
        { type: 'timeline', title: 'Then to now', items: [{ when: '2021', title: 'Editor', icon: 'code' }] },
        { type: 'flow', title: 'How', items: [{ title: 'Laptop', icon: 'device-desktop' }, { title: 'Cloud', icon: 'cloud' }] },
        { type: 'points', title: 'Three', items: [{ title: 'Policy', icon: 'shield-check' }, { title: 'Rights', icon: 'lock' }] },
      ],
    };
    expect(validateDeck(spec)).toEqual([]);
  });
});

describe('key words', () => {
  it('reads ++key++ as the accent and ^^gain^^ as the success tone, beside the other marks', () => {
    const html = renderToStaticMarkup(<p>{inline('One ++space++ where ^^nothing is lost^^, **always** ==never==.')}</p>);
    expect(html).toContain('<mark class="dla-key">space</mark>');
    expect(html).toContain('<mark class="dla-key dla-key--gain">nothing is lost</mark>');
    expect(html).toContain('<strong>always</strong>');
    expect(html).toContain('<mark class="dla-alert">never</mark>');
  });

  it('leaves a lone plus or caret as it is', () => {
    expect(renderToStaticMarkup(<p>{inline('C++ and 2^10')}</p>)).toBe('<p>C++ and 2^10</p>');
  });
});
