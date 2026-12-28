/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The Deck panel: the deck's own fields, its footer, and its `deck:` as YAML.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeckSettingsPanel, deckMetaFromText, withDeckMeta, withFooter } from '../DeckSettingsPanel';
import type { DeckSpec } from '../types';
import { validateDeck } from '../validation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const spec: DeckSpec = {
  deck: { title: 'Q3 review', subtitle: 'Where we are', template: 'datalayer' },
  slides: [{ type: 'title', title: 'Q3 review' }],
};

describe('the deck’s fields', () => {
  it('drops an emptied optional field, and keeps the title', () => {
    const next = withDeckMeta(spec, { ...spec.deck, subtitle: '', description: 'The quarter, in numbers.' });
    expect(next.deck).toEqual({ title: 'Q3 review', template: 'datalayer', description: 'The quarter, in numbers.' });
    expect(next.slides).toBe(spec.slides);
    expect(validateDeck(next)).toEqual([]);
  });

  it('changes one footer field, and drops the footer when nothing is left in it', () => {
    const on = withFooter(spec.deck, 'holder', 'Datalayer, Inc.');
    expect(on.footer).toEqual({ holder: 'Datalayer, Inc.' });
    const numbers = withFooter(on, 'slideNumbers', false);
    expect(numbers.footer).toEqual({ holder: 'Datalayer, Inc.', slideNumbers: false });
    const off = withFooter(withFooter(numbers, 'slideNumbers', undefined), 'holder', '');
    expect(off.footer).toBeUndefined();
    expect('footer' in off).toBe(false);
  });

  it('reads `deck:` back from YAML, and says why when it cannot', () => {
    const read = deckMetaFromText(spec, 'title: Q4 review\ntemplate: datalayer\ndescription: Next.\n');
    expect('spec' in read && read.spec.deck).toEqual({ title: 'Q4 review', template: 'datalayer', description: 'Next.' });
    expect(deckMetaFromText(spec, 'title: [')).toHaveProperty('problem');
    expect(deckMetaFromText(spec, '- a list')).toEqual({ problem: expect.stringContaining('mapping') });
    expect(deckMetaFromText(spec, 'template: datalayer\n')).toEqual({ problem: expect.stringContaining('title') });
  });
});

describe('the Deck panel', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const draw = (onChange: (next: DeckSpec) => void) =>
    act(() => {
      root.render(createElement(DeckSettingsPanel, { id: 'deck-panel', spec, onChange, onClose: () => undefined }));
    });

  const type = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
    act(() => {
      element.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('shows the deck’s fields, its footer and its YAML', () => {
    draw(() => undefined);
    const field = (name: string) => host.querySelector<HTMLInputElement>(`[data-deck-field="${name}"]`);
    expect(field('title')?.value).toBe('Q3 review');
    expect(field('subtitle')?.value).toBe('Where we are');
    for (const name of ['description', 'emoji', 'footer.enabled', 'footer.logo', 'footer.slideNumbers', 'footer.holder', 'footer.since', 'footer.note', 'footer.href']) {
      expect(field(name), name).not.toBeNull();
    }
    expect(host.textContent).toContain('live editing');
    expect(host.querySelector('textarea[data-deck-field="spec"]')?.textContent ?? '').toContain('title: Q3 review');
  });

  it('hands over the deck as each field changes', () => {
    const changes: DeckSpec[] = [];
    draw(next => changes.push(next));
    type(host.querySelector<HTMLInputElement>('[data-deck-field="title"]')!, 'Q4 review');
    expect(changes.at(-1)?.deck.title).toBe('Q4 review');
    type(host.querySelector<HTMLTextAreaElement>('[data-deck-field="description"]')!, 'The quarter.');
    expect(changes.at(-1)?.deck.description).toBe('The quarter.');
    act(() => {
      host.querySelector<HTMLInputElement>('[data-deck-field="footer.slideNumbers"]')!.click();
    });
    expect(changes.at(-1)?.deck.footer).toEqual({ slideNumbers: false });
  });
});
