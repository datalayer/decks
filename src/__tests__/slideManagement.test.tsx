/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Managing a deck's slides: the pure operations (a new slide in a layout, a
 * copy, one removed, one moved), the owner's Thumbnails sidebar as a slide
 * sorter (toolbar, keyboard, what happened said aloud), the *New slide*
 * gallery and the *Edit slide* fields.
 */

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeckThumbnails } from '../DeckThumbnails';
import { DeckView } from '../DeckView';
import { BLOCK_TYPE_LABELS, NewSlidePanel, SlidePanel, slideFromSpec, slideLists, slideTextFields, switchBlock } from '../DeckPanels';
import { SLIDE_LAYOUT_LABELS } from '../slideLayouts';
import {
  NEW_SLIDE_LAYOUTS,
  duplicateSlideAt,
  insertSlideAt,
  moveSlide,
  newSlide,
  removeSlideAt,
} from '../slideOps';
import { SLIDE_TYPES } from '../slides';
import { validateDeck } from '../validation';
import type { DeckSpec, SlideSpec } from '../types';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'section', title: 'One', id: 'one' },
    { type: 'bullets', title: 'Two', items: ['Fast', 'Cheap'] },
    { type: 'section', title: 'Three' },
  ],
};
const titles = (deck: DeckSpec) => deck.slides.map(slide => slide.title);

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};
const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
  });
const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('slide operations', () => {
  it('offers every layout but component for a new slide, the text ones first', () => {
    const offered = NEW_SLIDE_LAYOUTS.map(each => each.type);
    expect(offered.slice(0, 3)).toEqual(['title', 'section', 'bullets']);
    expect(offered).not.toContain('component');
    expect([...offered].sort()).toEqual(SLIDE_TYPES.filter(each => each !== 'component').sort());
  });

  it('starts a slide in each layout that the deck can draw without an error', () => {
    for (const { type } of NEW_SLIDE_LAYOUTS) {
      const slide = newSlide(type);
      expect(slide.type).toBe(type);
      const errors = validateDeck({ ...spec, slides: [slide] }).filter(issue => issue.severity !== 'warning');
      expect(errors, type).toEqual([]);
    }
    expect(() => newSlide('nope' as never)).toThrow('There is no slide layout nope.');
  });

  it('inserts, clamped to the deck, and shows the slide', () => {
    const slide: SlideSpec = { type: 'section', title: 'New' };
    expect(titles(insertSlideAt(spec, 1, slide).spec)).toEqual(['One', 'New', 'Two', 'Three']);
    expect(insertSlideAt(spec, 99, slide)).toMatchObject({ index: 3 });
    expect(insertSlideAt(spec, -4, slide).index).toBe(0);
    // The deck given is left as it was.
    expect(spec.slides).toHaveLength(3);
  });

  it('copies a slide after itself, with an id of its own', () => {
    const copied = duplicateSlideAt(spec, 0);
    expect(titles(copied.spec)).toEqual(['One', 'One', 'Two', 'Three']);
    expect(copied.index).toBe(1);
    expect(copied.spec.slides[1].id).toBe('one-copy');
    expect(duplicateSlideAt(copied.spec, 0).spec.slides[1].id).toBe('one-copy-2');
    // A slide that had no id is copied with one all the same: every new slide has an id.
    expect(duplicateSlideAt(spec, 1).spec.slides[2].id).toMatch(/^s-/);
  });

  it('removes a slide, never the last one', () => {
    expect(titles(removeSlideAt(spec, 1).spec)).toEqual(['One', 'Three']);
    expect(removeSlideAt(spec, 2).index).toBe(1);
    expect(() => removeSlideAt({ ...spec, slides: [spec.slides[0]] }, 0)).toThrow('A deck needs at least one slide.');
    expect(() => removeSlideAt(spec, 7)).toThrow('There is no slide 8; the deck has 3.');
  });

  it('moves a slide, and gives the same deck back when it does not move', () => {
    expect(titles(moveSlide(spec, 0, 2).spec)).toEqual(['Two', 'Three', 'One']);
    expect(moveSlide(spec, 2, 0)).toMatchObject({ index: 0 });
    expect(moveSlide(spec, 1, 1).spec).toBe(spec);
    expect(moveSlide(spec, 1, 99).index).toBe(2);
  });
});

describe('the slide sorter', () => {
  const theme = { theme: 'datalayer', colorMode: 'light' } as const;
  const sorter = (current = 1) => {
    const calls: string[] = [];
    const host = mount(
      createElement(DeckThumbnails, {
        id: 's',
        spec,
        theme,
        current,
        onGo: () => undefined,
        edit: {
          onNew: () => calls.push('new'),
          onDuplicate: (index: number) => calls.push(`duplicate ${index}`),
          onDelete: (index: number) => calls.push(`delete ${index}`),
          onMove: (from: number, to: number) => calls.push(`move ${from} ${to}`),
        },
      }),
    );
    return { host, calls };
  };

  it('has no toolbar for a reader', () => {
    const html = renderToStaticMarkup(
      createElement(DeckThumbnails, { id: 's', spec, theme, current: 0, onGo: () => undefined }),
    );
    expect(html).not.toContain('role="toolbar"');
    expect(html).not.toContain('draggable');
  });

  it('names every tool after the slide it acts on, and disables what cannot be done', () => {
    const { host } = sorter(0);
    const toolbar = host.querySelector('[role="toolbar"][aria-label="Slides"]') as HTMLElement;
    // Primer names an icon button by its tooltip (`aria-labelledby`), or by `aria-label` when disabled.
    const names = Array.from(toolbar.querySelectorAll('button')).map(
      button =>
        button.getAttribute('aria-label') ??
        document.getElementById(button.getAttribute('aria-labelledby') ?? '')?.textContent,
    );
    expect(names).toEqual(['New slide', 'Duplicate slide 1', 'Move slide 1 up', 'Move slide 1 down', 'Delete slide 1']);
    expect((toolbar.querySelector('[data-slides-up]') as HTMLButtonElement).disabled).toBe(true);
    expect((toolbar.querySelector('[data-slides-down]') as HTMLButtonElement).disabled).toBe(false);
    expect(host.querySelectorAll('[role="option"][draggable="true"]')).toHaveLength(3);
  });

  it('acts from the toolbar and says what happened', () => {
    const { host, calls } = sorter(1);
    const press = (name: string) => act(() => (host.querySelector(`[data-slides-${name}]`) as HTMLButtonElement).click());
    press('new');
    press('duplicate');
    press('up');
    press('down');
    press('delete');
    expect(calls).toEqual(['new', 'duplicate 1', 'move 1 0', 'move 1 2', 'delete 1']);
    expect(host.querySelector('[data-slides-said]')?.textContent).toBe('Slide 2 deleted; 2 left.');
    expect(host.querySelector('[data-slides-said]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('acts from the keyboard: Alt+arrows move, Ctrl+D copies, Delete removes', () => {
    const { host, calls } = sorter(1);
    const list = host.querySelector('[role="listbox"]') as HTMLElement;
    key(list, 'ArrowUp', { altKey: true });
    key(list, 'ArrowDown', { altKey: true });
    key(list, 'd', { ctrlKey: true });
    key(list, 'Delete');
    expect(calls).toEqual(['move 1 0', 'move 1 2', 'duplicate 1', 'delete 1']);
    expect(list.getAttribute('aria-description')).toContain('Alt+Up');
  });

  it('leaves the focus alone after a keyboard move that could not be made', () => {
    const noop = () => undefined;
    const edit = { onNew: noop, onDuplicate: noop, onDelete: noop, onMove: noop };
    const at = (current: number) =>
      createElement(DeckThumbnails, { id: 't', spec, theme, current, onGo: noop, edit });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(at(0)));
    // Already the first: nothing moves, so nothing is followed later.
    key(host.querySelector('[role="listbox"]') as HTMLElement, 'ArrowUp', { altKey: true });
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    act(() => root.render(at(1)));
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});

describe('the owner’s deck', () => {
  const Owner = ({ onSpec }: { onSpec: (next: DeckSpec) => void }) => {
    const [held, setHeld] = useState(spec);
    return createElement(DeckView, {
      spec: held,
      onSpecChange: (next: DeckSpec) => {
        setHeld(next);
        onSpec(next);
      },
    });
  };

  it('keeps the slide tools from a reader', () => {
    const html = renderToStaticMarkup(createElement(DeckView, { spec }));
    expect(html).not.toContain('aria-label="Slides"');
    expect(html).not.toContain('>Edit slide<');
    expect(renderToStaticMarkup(createElement(DeckView, { spec, onSpecChange: () => undefined }))).toContain('>Edit slide<');
  });

  it('adds a slide in a layout after the current one, from the gallery', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { onSpec: next => seen.push(next) }));
    await ready();
    act(() => (host.querySelector('[data-slides-new]') as HTMLButtonElement).click());
    const tile = host.querySelector('[data-new-slide="statement"]') as HTMLButtonElement;
    expect(tile.getAttribute('aria-label')).toBe('New Statement slide');
    act(() => tile.click());
    await ready();
    expect(seen[0].slides.map(slide => slide.type)).toEqual(['section', 'statement', 'bullets', 'section']);
    // The gallery closes, and the new slide is the one selected.
    expect(host.querySelector('[data-new-slide]')).toBeNull();
    const selected = Array.from(host.querySelectorAll('[role="option"]')).map(each => each.getAttribute('aria-selected'));
    expect(selected).toEqual(['false', 'true', 'false', 'false']);
  });

  it('copies, moves and deletes the current slide', async () => {
    const seen: DeckSpec[] = [];
    const host = mount(createElement(Owner, { onSpec: next => seen.push(next) }));
    await ready();
    act(() => (host.querySelector('[data-slides-down]') as HTMLButtonElement).click());
    await ready();
    expect(titles(seen[0])).toEqual(['Two', 'One', 'Three']);
    act(() => (host.querySelector('[data-slides-duplicate]') as HTMLButtonElement).click());
    await ready();
    expect(titles(seen[1])).toEqual(['Two', 'One', 'One', 'Three']);
    act(() => (host.querySelector('[data-slides-delete]') as HTMLButtonElement).click());
    await ready();
    expect(titles(seen[2])).toEqual(['Two', 'One', 'Three']);
  });
});

describe('the panels', () => {
  it('lists the layouts of a new slide as named buttons', () => {
    const html = renderToStaticMarkup(
      createElement(NewSlidePanel, { id: 'n', after: 2, onChoose: () => undefined, onClose: () => undefined }),
    );
    expect(html).toContain('added after slide 2');
    expect(html.match(/data-new-slide=/g)).toHaveLength(NEW_SLIDE_LAYOUTS.length);
  });

  it('edits what a slide says as fields, the points one per line', () => {
    const changes: SlideSpec[] = [];
    const host = mount(
      createElement(SlidePanel, {
        id: 'e',
        spec,
        slide: spec.slides[1],
        number: 2,
        onChange: (slide: SlideSpec) => changes.push(slide),
        onClose: () => undefined,
      }),
    );
    const fields = Array.from(host.querySelectorAll('[data-slide-field]')).map(each => each.getAttribute('data-slide-field'));
    expect(fields).toEqual(['type', 'title', 'subtitle', 'items', 'notes']);
    // Every field has a label.
    host.querySelectorAll<HTMLElement>('[data-slide-field]').forEach(field => {
      expect(host.querySelector(`label[for="${field.id}"]`)).not.toBeNull();
    });
    type(host.querySelector('[data-slide-field="title"]') as HTMLInputElement, 'Second');
    type(host.querySelector('[data-slide-field="items"]') as HTMLTextAreaElement, 'Fast\nCheap\nGood');
    type(host.querySelector('[data-slide-field="notes"]') as HTMLTextAreaElement, 'Say it slowly.');
    expect(changes[0]).toMatchObject({ title: 'Second' });
    expect(changes[1]).toMatchObject({ items: ['Fast', 'Cheap', 'Good'] });
    expect(changes[2]).toMatchObject({ notes: 'Say it slowly.' });
  });

  it('drops an optional field emptied, and shows the lines a layout has', () => {
    const changes: SlideSpec[] = [];
    const quote = { type: 'quote', quote: 'Ship it.', author: 'Someone', notes: 'n' } as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: quote, number: 1, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    const fields = Array.from(host.querySelectorAll('[data-slide-field]')).map(each => each.getAttribute('data-slide-field'));
    expect(fields).toEqual(['type', 'title', 'subtitle', 'quote', 'author', 'role', 'notes']);
    type(host.querySelector('[data-slide-field="notes"]') as HTMLTextAreaElement, '');
    expect('notes' in changes[0]).toBe(false);
  });

  it('opens on the slide’s layout in a dropdown of every layout, and another one changes the slide at once', () => {
    const changes: SlideSpec[] = [];
    const bullets = { type: 'bullets', title: 'Plan', items: ['One', 'Two'], notes: 'n' } as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: bullets, number: 2, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    const layout = host.querySelector('select[data-slide-field="type"]') as HTMLSelectElement;
    expect(layout.value).toBe('bullets');
    expect(Array.from(layout.options).map(option => option.value)).toEqual([...SLIDE_TYPES]);
    expect(Array.from(layout.options).map(option => option.textContent)).toContain(SLIDE_LAYOUT_LABELS['numbered-auto']);
    act(() => {
      layout.value = 'numbered';
      layout.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(changes[0]).toMatchObject({ type: 'numbered', title: 'Plan', items: ['One', 'Two'], notes: 'n' });
  });

  it('says what a layout change lost, and puts the slide back', () => {
    const changes: SlideSpec[] = [];
    const image = { type: 'image', title: 'The room', src: 'https://example.com/room.png', notes: 'n' } as SlideSpec;
    let shown: SlideSpec = image;
    const Host = () => {
      const [slide, setSlide] = useState<SlideSpec>(image);
      shown = slide;
      return createElement(SlidePanel, {
        id: 'e',
        spec,
        slide,
        number: 1,
        onChange: (next: SlideSpec) => {
          changes.push(next);
          setSlide(next);
        },
        onClose: () => undefined,
      });
    };
    const host = mount(createElement(Host));
    const layout = host.querySelector('select[data-slide-field="type"]') as HTMLSelectElement;
    act(() => {
      layout.value = 'quote';
      layout.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(shown.type).toBe('quote');
    expect(host.querySelector('[data-slide-layout-lost]')?.textContent).toContain('did not come along');
    act(() => (host.querySelector('[data-slide-layout-back]') as HTMLButtonElement).click());
    expect(shown).toEqual(image);
    expect(host.querySelector('[data-slide-layout-lost]')).toBeNull();
  });

  it('offers a block’s type from a dropdown, and carries what the block said to its new kind', () => {
    const changes: SlideSpec[] = [];
    const two = {
      type: 'two-columns',
      title: 'Before and after',
      columns: [
        { type: 'text', title: 'Before', content: 'Private chats' },
        { type: 'text', title: 'After', content: 'One live session' },
      ],
      notes: 'n',
    } as unknown as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: two, number: 2, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    const kind = host.querySelector('select[data-slide-cell="columns.1.type"]') as HTMLSelectElement;
    expect(kind.value).toBe('text');
    expect(Array.from(kind.options).map(option => option.textContent)).toEqual(Object.values(BLOCK_TYPE_LABELS));
    expect(host.querySelector('input[data-slide-cell="columns.1.type"]')).toBeNull();
    act(() => {
      kind.value = 'bullets';
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect((changes[0] as unknown as { columns: unknown[] }).columns[1]).toEqual({ type: 'bullets', items: ['One live session'], title: 'After' });
    expect(switchBlock({ type: 'code', code: 'print(1)', caption: 'Hello' }, 'text')).toEqual({ type: 'text', content: 'print(1)' });
    expect(switchBlock({ type: 'text', content: 'Revenue' }, 'metrics')).toEqual({ type: 'metrics', metrics: [{ value: '—', label: 'Revenue' }] });
  });

  it('edits a column of bullets as fields: its type, and its points one per line', () => {
    const changes: SlideSpec[] = [];
    const three = {
      type: 'three-columns',
      title: 'From an example',
      columns: [
        { type: 'bullets', items: ['reactor.datalayer.tech'], icon: 'check' },
        { type: 'bullets', items: ['…'] },
        { type: 'text', content: 'One install' },
      ],
    } as unknown as SlideSpec;
    expect(slideLists(three)).toEqual([
      { key: 'columns', kind: 'rows', values: (three as any).columns, columns: ['type', 'items', 'icon', 'content'] },
    ]);
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: three, number: 1, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    expect((host.querySelector('select[data-slide-cell="columns.0.type"]') as HTMLSelectElement).value).toBe('bullets');
    const items = host.querySelector('textarea[data-slide-cell="columns.0.items"]') as HTMLTextAreaElement;
    expect(items.value).toBe('reactor.datalayer.tech');
    // A block shows its own fields: a bullets column has no Content, a text column no Items.
    expect(host.querySelector('[data-slide-cell="columns.0.content"]')).toBeNull();
    expect(host.querySelector('[data-slide-cell="columns.2.content"]')).not.toBeNull();
    expect(host.querySelector('[data-slide-cell="columns.2.items"]')).toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(items, 'One\nTwo');
      items.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect((changes.at(-1) as any).columns[0]).toEqual({ type: 'bullets', items: ['One', 'Two'], icon: 'check' });
    const mark = host.querySelector('select[data-slide-cell="columns.0.icon"]') as HTMLSelectElement;
    expect(Array.from(mark.options).map(option => option.value)).toEqual(['dot', 'check', 'arrow', 'none']);
    act(() => (host.querySelector('[data-slide-add="columns"]') as HTMLButtonElement).click());
    expect((changes.at(-1) as any).columns[3]).toEqual({ type: 'text', content: '…' });
    expect(switchBlock({ type: 'bullets', items: ['One', 'Two'] }, 'text')).toEqual({ type: 'text', content: 'One\nTwo' });
    expect(switchBlock({ type: 'bullets', items: ['One', 'Two'] }, 'numbered')).toEqual({ type: 'numbered', items: ['One', 'Two'] });
    expect(BLOCK_TYPE_LABELS.numbered).toBe('Numbered');
  });

  it('writes a block’s code, diagram and text over several lines', () => {
    const two = {
      type: 'two-columns',
      title: 'Code',
      columns: [
        { type: 'code', code: 'a = 1\nb = 2', language: 'python' },
        { type: 'text', content: 'Line one' },
      ],
    } as unknown as SlideSpec;
    const host = mount(createElement(SlidePanel, { id: 'e', spec, slide: two, number: 1, onChange: () => undefined, onClose: () => undefined }));
    expect((host.querySelector('textarea[data-slide-cell="columns.0.code"]') as HTMLTextAreaElement).value).toBe('a = 1\nb = 2');
    expect(host.querySelector('textarea[data-slide-cell="columns.1.content"]')).not.toBeNull();
    expect(host.querySelector('input[data-slide-cell="columns.0.language"]')).not.toBeNull();
  });

  it('shows the whole slide as its specification, and edits it', () => {
    const changes: SlideSpec[] = [];
    const chart = { type: 'chart', title: 'Revenue by region', chart: { kind: 'bar', data: [{ label: 'South', value: 50 }] }, notes: 'n' } as unknown as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: chart, number: 3, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    // On the Specification tab, of the slide: the first tab holds the fields alone.
    expect(host.querySelector('[data-slide-field="spec"]')).toBeNull();
    act(() => (host.querySelector('[data-tab="spec"]') as HTMLButtonElement).click());
    const field = host.querySelector('[data-slide-field="spec"]') as HTMLTextAreaElement;
    expect(field.value).toContain('type: chart\ntitle: Revenue by region\n');
    expect(parseYaml(field.value)).toEqual(chart);
    type(field, 'type: chart\ntitle: [By');
    expect(changes).toHaveLength(0);
    expect(host.textContent).toContain('Not YAML yet');
    type(field, stringifyYaml({ ...chart, title: 'By region' }));
    expect(changes[0]).toMatchObject({ title: 'By region', chart: { kind: 'bar' } });
  });

  it('shows every text field of the layout, said yet or not', () => {
    const changes: SlideSpec[] = [];
    const closing = { type: 'closing', title: 'Your turn', cta: 'Replace these slides with your story', notes: 'n' } as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: closing, number: 10, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    const fields = Array.from(host.querySelectorAll('[data-slide-field]')).map(each => each.getAttribute('data-slide-field'));
    expect(fields).toEqual(['type', 'title', 'subtitle', 'cta', 'ctaHref', 'contact', 'notes']);
    expect((host.querySelector('[data-slide-field="title"]') as HTMLInputElement).value).toBe('Your turn');
    type(host.querySelector('[data-slide-field="contact"]') as HTMLInputElement, 'hello@example.com');
    expect(changes[0]).toMatchObject({ contact: 'hello@example.com', title: 'Your turn' });
    expect(slideTextFields({ type: 'bullets', items: [], kicker: 'Now' } as unknown as SlideSpec)).toEqual(['title', 'subtitle', 'kicker']);
  });

  it('edits a chart’s bars as rows: label and value, added and removed', () => {
    const changes: SlideSpec[] = [];
    const chart = {
      type: 'chart',
      title: 'A chart',
      series: [
        { label: 'Your story', value: 70 },
        { label: 'Your evidence', value: 25 },
      ],
    } as unknown as SlideSpec;
    const host = mount(
      createElement(SlidePanel, { id: 'e', spec, slide: chart, number: 6, onChange: (slide: SlideSpec) => changes.push(slide), onClose: () => undefined }),
    );
    expect(host.textContent).toContain('Bars');
    const value = host.querySelector('[data-slide-cell="series.1.value"]') as HTMLInputElement;
    expect(value.value).toBe('25');
    type(value, '30');
    expect((changes[0] as any).series[1]).toEqual({ label: 'Your evidence', value: 30 });
    type(host.querySelector('[data-slide-cell="series.0.label"]') as HTMLInputElement, 'Story');
    expect((changes[1] as any).series[0].label).toBe('Story');
    act(() => (host.querySelector('[data-slide-add="series"]') as HTMLButtonElement).click());
    expect((changes[2] as any).series).toHaveLength(3);
    expect((changes[2] as any).series[2]).toEqual({ label: '', value: 0 });
    act(() => (host.querySelector('[data-slide-remove="series.0"]') as HTMLButtonElement).click());
    expect((changes[3] as any).series).toEqual([{ label: 'Your evidence', value: 25 }]);
  });

  it('edits metrics as rows of value, label and detail', () => {
    const metrics = { type: 'metrics', title: 'Numbers', metrics: [{ value: '3', label: 'minutes', detail: 'a good length' }, { value: '9', label: 'slides' }] } as unknown as SlideSpec;
    expect(slideLists(metrics)).toEqual([{ key: 'metrics', kind: 'rows', values: (metrics as any).metrics, columns: ['value', 'label', 'detail'] }]);
  });

  it('refuses a specification that names no layout', () => {
    expect(slideFromSpec('{"title":"x"}')).toHaveProperty('problem');
    expect(slideFromSpec('[]')).toHaveProperty('problem');
    expect(slideFromSpec('{"type":"title","title":"x"}')).toEqual({ slide: { type: 'title', title: 'x' } });
    expect(slideFromSpec('type: title\ntitle: x\n')).toEqual({ slide: { type: 'title', title: 'x' } });
  });
});

describe('the Edit slide button', () => {
  it('has an icon of its own, not the drawing pencil', async () => {
    const { readFileSync } = await import('fs');
    const { join } = await import('path');
    // The toolbar's items: where the deck's buttons are.
    const items = readFileSync(join(__dirname, '..', 'toolbar', 'items.tsx'), 'utf8');
    expect(items).not.toContain('PencilIcon');
    expect(items).toContain("panelItem('edit', 'slide', FileCodeIcon, toolbar => toolbar.editLabel)");
  });
});
