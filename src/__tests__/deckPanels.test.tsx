/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The buttons above a deck and the three side panels: which buttons show
 * (`controls`, `onSpecChange`), Appearance (saved into the spec for its
 * owner, per viewer for a reader), Template (Blank among them) and Layout
 * (content carried, or a sentence why not).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AS_THE_DECK_ASKS,
  appearanceOverride,
  applyAppearance,
  ownerAppearance,
  readViewerAppearance,
  viewerAppearanceKey,
  writeViewerAppearance,
} from '../appearance';
import { DECK_CONTROLS, READER_DECK_CONTROLS, parseDeckControls } from '../deckControls';
import { AppearancePanel, LayoutPanel, TemplatePanel } from '../DeckPanels';
import { DeckPrintView } from '../DeckPrintView';
import { DeckView, printAddressOf } from '../DeckView';
import { resolvePrintEntry, stashDeckForPrint, stashedDeckForPrint } from '../printStash';
import { clearDecks, deckPrintPath, registerDecks } from '../registry/catalog';
import { convertSlide, slideLayoutChoices, slideLayouts, switchSlide } from '../slideLayouts';
import { SLIDE_TYPES } from '../slides';
import { BLANK_FOOTER, applyTemplate, deckTemplates } from '../templates';
import type { DeckSpec, SlideSpec } from '../types';
import { validateDeck } from '../validation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The deck's theme scope (a primer-addons provider) asks the system's colour
// mode, which jsdom does not answer.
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

const deck = (slides: SlideSpec[], meta: Partial<DeckSpec['deck']> = {}): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer', ...meta },
  slides,
});

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('controls', () => {
  it('lists fourteen buttons, Thumbnails first, the readers without Template, Layout, Edit slide and Import', () => {
    expect(DECK_CONTROLS).toEqual(['thumbnails', 'notes', 'export', 'import', 'play', 'video', 'present', 'draw', 'appearance', 'deck', 'template', 'slides', 'layout', 'edit']);
    expect(READER_DECK_CONTROLS).toContain('export');
    expect(READER_DECK_CONTROLS).not.toContain('import');
    expect(READER_DECK_CONTROLS).not.toContain('edit');
    expect(READER_DECK_CONTROLS).toContain('draw');
    expect(READER_DECK_CONTROLS).toContain('thumbnails');
    expect(READER_DECK_CONTROLS).not.toContain('template');
    expect(READER_DECK_CONTROLS).not.toContain('deck');
    expect(READER_DECK_CONTROLS).not.toContain('layout');
  });

  it('parses a list in the toolbar order, all when absent, and refuses a typo', () => {
    expect(parseDeckControls()).toEqual([...DECK_CONTROLS]);
    expect(parseDeckControls('present, notes')).toEqual(['notes', 'present']);
    expect(parseDeckControls(['layout', 'appearance'])).toEqual(['appearance', 'layout']);
    expect(() => parseDeckControls('notes,slide')).toThrow('Unknown deck control: slide');
  });

  const toolbar = (props: Partial<Parameters<typeof DeckView>[0]>) =>
    renderToStaticMarkup(createElement(DeckView, { spec: deck([{ type: 'section', title: 'S' }]), ...props }));

  it('shows Template and Layout to the owner only; Appearance to everybody', () => {
    const reader = toolbar({});
    expect(reader).toContain('Appearance');
    expect(reader).not.toContain('Template');
    expect(reader).not.toContain('>Layout<');
    const owner = toolbar({ onSpecChange: () => undefined });
    expect(owner).toContain('Template');
    expect(owner).toContain('Layout');
    expect(owner).toContain('aria-expanded="false"');
  });

  it('hides what controls leave out', () => {
    const html = toolbar({ controls: ['notes'], onSpecChange: () => undefined, printPath: '/d/print' });
    expect(html).toContain('Notes');
    expect(html).not.toContain('Download PDF');
    expect(html).not.toContain('Appearance');
    expect(html).not.toContain('Template');
    expect(html).not.toContain('Drawing tools');
  });

  it('offers Draw to a reader and to the owner, a split button off at first', () => {
    for (const html of [toolbar({}), toolbar({ onSpecChange: () => undefined })]) {
      expect(html).toContain('role="group" aria-label="Draw"');
      expect(html).toContain('aria-haspopup="true"');
      expect(html).toContain('Drawing tools');
      expect(html).toContain('aria-pressed="false"');
      expect(html).toContain('Pencil');
    }
  });
});

describe('appearance', () => {
  const themed = deck([], { theme: 'matrix', colorMode: 'dark' });

  it('lays nothing over the site, the spec’s theme as made, or the pick', () => {
    expect(appearanceOverride(themed, { source: 'site' })).toEqual({});
    expect(appearanceOverride(themed, AS_THE_DECK_ASKS)).toEqual({ variant: 'matrix', colorMode: 'dark' });
    expect(appearanceOverride(themed, { source: 'custom', variant: 'earth', colorMode: 'light' })).toEqual({
      variant: 'earth',
      colorMode: 'light',
    });
    expect(appearanceOverride(deck([], { theme: 'nope' }))).toEqual({ variant: undefined, colorMode: undefined });
  });

  it('writes the owner’s choice into the spec', () => {
    const cleared = applyAppearance(themed, { source: 'site' });
    expect(cleared.deck.theme).toBeUndefined();
    expect(cleared.deck.colorMode).toBeUndefined();
    const set = applyAppearance(deck([]), { source: 'custom', variant: 'sand', colorMode: 'auto' });
    expect(set.deck).toMatchObject({ theme: 'sand', colorMode: 'auto' });
    expect(ownerAppearance(set)).toEqual({ source: 'custom', variant: 'sand', colorMode: 'auto' });
    expect(ownerAppearance(deck([]))).toEqual({ source: 'site' });
  });

  it('keeps a reader’s choice per deck in local storage', () => {
    writeViewerAppearance('a/b', { source: 'custom', variant: 'earth', colorMode: 'dark' });
    expect(readViewerAppearance('a/b')).toEqual({ source: 'custom', variant: 'earth', colorMode: 'dark' });
    expect(readViewerAppearance('other')).toEqual(AS_THE_DECK_ASKS);
    writeViewerAppearance('a/b', AS_THE_DECK_ASKS);
    expect(window.localStorage.getItem(viewerAppearanceKey('a/b'))).toBeNull();
    window.localStorage.setItem(viewerAppearanceKey('bad'), '{not json');
    expect(readViewerAppearance('bad')).toEqual(AS_THE_DECK_ASKS);
  });

  it('offers the reader the deck’s own theme, and picks a custom one', () => {
    const onChoose = vi.fn();
    const host = mount(
      createElement(AppearancePanel, {
        id: 'p',
        spec: themed,
        choice: AS_THE_DECK_ASKS,
        owner: false,
        current: { theme: 'datalayer', colorMode: 'light' },
        onChoose,
        onClose: () => undefined,
      }),
    );
    expect(host.textContent).toContain('As the deck was made');
    expect(host.textContent).toContain('kept in this browser');
    const custom = host.querySelector<HTMLInputElement>('input[value="custom"]')!;
    act(() => custom.click());
    expect(onChoose).toHaveBeenCalledWith({ source: 'custom', variant: 'datalayer', colorMode: 'light' });
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    const host = mount(
      createElement(AppearancePanel, {
        id: 'p',
        spec: deck([]),
        choice: { source: 'site' },
        owner: true,
        current: { theme: 'datalayer', colorMode: 'light' },
        onChoose: () => undefined,
        onClose,
      }),
    );
    const panel = host.querySelector('[data-deck-panel]')!;
    expect(panel.getAttribute('role')).toBe('region');
    expect(host.textContent).not.toContain('As the deck was made');
    act(() => {
      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('template', () => {
  it('has a Blank template with no footer', () => {
    expect(deckTemplates.blank.label).toBe('Blank');
    expect(deckTemplates.blank.footer).toEqual(BLANK_FOOTER);
    expect(BLANK_FOOTER.enabled).toBe(false);
  });

  it('applies a template, Blank taking the spec’s footer out', () => {
    const withFooter = deck([], { footer: { note: 'Datalayer' } });
    expect(applyTemplate(withFooter, 'blank').deck).toEqual({ title: 'Deck', template: 'blank' });
    expect(applyTemplate(withFooter, 'datalayer-ink').deck.footer).toEqual({ note: 'Datalayer' });
    expect(() => applyTemplate(withFooter, 'nope')).toThrow('Unknown template "nope"');
  });

  it('lists the templates as radios, the chosen one checked', () => {
    const onChoose = vi.fn();
    const host = mount(
      createElement(TemplatePanel, { id: 't', spec: deck([]), onChoose, onClose: () => undefined }),
    );
    const radios = Array.from(host.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(radios.map(radio => radio.dataset.template)).toEqual(Object.keys(deckTemplates));
    expect(host.querySelector('[data-template="datalayer"]')!.getAttribute('aria-checked')).toBe('true');
    act(() => host.querySelector<HTMLElement>('[data-template="blank"]')!.click());
    expect(onChoose).toHaveBeenCalledWith('blank');
  });
});

describe('layout', () => {
  const bullets: SlideSpec = {
    type: 'bullets',
    title: 'Why',
    notes: 'Say it.',
    items: ['Fast', 'Cheap'],
  };

  it('offers every slide type of the library', () => {
    expect(slideLayouts().map(layout => layout.type)).toEqual(SLIDE_TYPES);
  });

  it('carries a list to another list, keeping title and notes', () => {
    const grid = convertSlide(bullets, 'grid');
    expect(grid).toEqual({
      slide: { type: 'grid', title: 'Why', notes: 'Say it.', items: [{ title: 'Fast' }, { title: 'Cheap' }] },
    });
    const two = convertSlide(bullets, 'two-columns');
    expect(two).toEqual({
      slide: {
        type: 'two-columns',
        title: 'Why',
        notes: 'Say it.',
        columns: [
          { type: 'text', content: 'Fast' },
          { type: 'text', content: 'Cheap' },
        ],
      },
    });
    const back = convertSlide((grid as { slide: SlideSpec }).slide, 'bullets');
    expect(back).toEqual({ slide: bullets });
  });

  it('makes valid slides', () => {
    const timeline: SlideSpec = {
      type: 'timeline',
      title: 'When',
      items: [
        { when: '2025', title: 'Start', detail: 'Founded' },
        { when: '2026', title: 'Grow', current: true },
      ],
    };
    for (const { type, refused } of slideLayoutChoices(timeline)) {
      if (refused) continue;
      const result = convertSlide(timeline, type) as { slide: SlideSpec };
      expect(validateDeck(deck([result.slide])), type).toEqual([]);
    }
    expect(convertSlide(timeline, 'bullets')).toEqual({
      slide: { type: 'bullets', title: 'When', items: ['2025: Start — Founded', '2026: Grow'] },
    });
  });

  it('refuses with a sentence where the content would not fit', () => {
    const say = (slide: SlideSpec, to: SlideSpec['type']) => (convertSlide(slide, to) as { refused: string }).refused;
    expect(say(bullets, 'title')).toBe("A title slide has no room for this slide's 2 items.");
    expect(say(bullets, 'metrics')).toContain('a value and a label');
    expect(say(bullets, 'timeline')).toContain('needs a date');
    expect(say(bullets, 'three-columns')).toContain('3 columns, and this slide has 2 items');
    expect(say(bullets, 'code')).toContain('add it in the specification');
    expect(say({ type: 'code', code: 'x = 1' }, 'bullets')).toContain('holds code');
    expect(say({ type: 'grid', items: [{ title: 'A', href: '/a' }] }, 'bullets')).toContain('only a grid keeps them');
  });

  it('turns a statement into a quote and a section into a title', () => {
    expect(convertSlide({ type: 'statement', statement: 'Data is a deck.', attribution: 'Us' }, 'quote')).toEqual({
      slide: { type: 'quote', quote: 'Data is a deck.', author: 'Us' },
    });
    expect(convertSlide({ type: 'section', title: 'Part two', subtitle: 'How' }, 'title')).toEqual({
      slide: { type: 'title', title: 'Part two', subtitle: 'How' },
    });
  });

  it('previews any layout on the slide, applies it only on Apply, says what it loses first, and cancels', () => {
    const onChoose = vi.fn();
    const onPreview = vi.fn();
    const host = mount(
      createElement(LayoutPanel, { id: 'l', slide: bullets, number: 3, onChoose, onPreview, onClose: () => undefined }),
    );
    expect(host.textContent).toContain('Slide 3');
    expect(host.querySelector('[data-layout="bullets"]')!.getAttribute('aria-pressed')).toBe('true');
    // No tile is disabled: one that loses content is marked, and chosen like any other.
    expect(host.querySelector('[aria-disabled="true"]')).toBeNull();
    const title = host.querySelector<HTMLElement>('[data-layout="title"]')!;
    expect(title.hasAttribute('data-layout-loses')).toBe(true);
    act(() => title.click());
    // Chosen, not applied: shown on the slide at once, the warning at the top says what is lost, with Apply and Cancel.
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'title' }));
    expect(onChoose).not.toHaveBeenCalled();
    const status = host.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Some of it will be lost');
    expect(status.textContent).toContain('no room');
    // Cancel drops the choice and shows the slide as it was; nothing was changed.
    act(() => host.querySelector<HTMLElement>('[data-layout-cancel]')!.click());
    expect(onPreview).toHaveBeenLastCalledWith(undefined);
    expect(onChoose).not.toHaveBeenCalled();
    expect(host.querySelector('[data-layout-pending]')).toBeNull();
    // A layout that keeps everything says so; Apply changes the slide.
    act(() => host.querySelector<HTMLElement>('[data-layout="grid"]')!.click());
    expect(status.textContent).toContain('Everything the slide says comes along.');
    act(() => host.querySelector<HTMLElement>('[data-layout-apply]')!.click());
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ type: 'grid' }));
    expect(onPreview).toHaveBeenLastCalledWith(undefined);
    // Applied: Revert puts the slide back as it was.
    expect(host.querySelector('[data-layout-applied]')).not.toBeNull();
  });

  it('pours a slide into any layout, a placeholder where the layout needs what the slide lacks', () => {
    for (const { type } of slideLayoutChoices(bullets)) {
      const { slide, lost } = switchSlide(bullets, type);
      expect(slide.type).toBe(type);
      expect(validateDeck(deck([slide])).filter(issue => issue.severity !== 'warning')).toEqual([]);
      if (lost) expect(typeof lost).toBe('string');
    }
    expect(switchSlide(bullets, 'image').lost).toContain('placeholder');
  });

  it('keeps a closing slide’s button link only in a closing slide, and says so first', () => {
    const closing: SlideSpec = { type: 'closing', title: 'Thanks', cta: 'Start now', ctaHref: 'https://datalayer.app' };
    const refused = (convertSlide(closing, 'title') as { refused: string }).refused;
    expect(refused).toContain("call to action's link (https://datalayer.app)");
    expect(switchSlide(closing, 'title').lost).toContain('https://datalayer.app');
    expect(slideLayoutChoices(closing).find(choice => choice.type === 'title')?.refused).toBeDefined();
    // Without the link, the call to action is the title slide's line, nothing lost.
    expect(convertSlide({ type: 'closing', title: 'Thanks', cta: 'Start now' }, 'title')).toEqual({
      slide: { type: 'title', title: 'Thanks', meta: 'Start now' },
    });
  });

  it('carries a metrics summary to a grid and back, and says it is lost on bullets', () => {
    const summary = { text: 'What they leave out.', variant: 'warning' as const };
    const metrics: SlideSpec = {
      type: 'metrics',
      title: 'Numbers',
      metrics: [{ value: '1', label: 'one', icon: 'download' }, { value: '2', label: 'two' }],
      summary,
    };
    const grid = convertSlide(metrics, 'grid');
    expect(grid).toEqual({
      slide: { type: 'grid', title: 'Numbers', items: [{ title: '1', body: 'one' }, { title: '2', body: 'two' }], summary },
    });
    expect(convertSlide((grid as { slide: SlideSpec }).slide, 'metrics')).toEqual({
      slide: { type: 'metrics', title: 'Numbers', metrics: [{ value: '1', label: 'one' }, { value: '2', label: 'two' }], summary },
    });
    expect(convertSlide(metrics, 'bullets')).toEqual({ refused: 'A bullets slide has no place for the summary (“What they leave out.”).' });
    expect(switchSlide(metrics, 'bullets').lost).toContain('summary');
  });

  it('carries a summary and a footnote where the layout holds them, and says what is lost elsewhere', () => {
    const summary = { text: 'One platform.', variant: 'accent' as const };
    const grid: SlideSpec = {
      type: 'grid',
      title: 'What',
      items: [{ title: 'A' }, { title: 'B' }],
      summary,
      footnote: 'Source: us.',
    };
    expect(convertSlide(grid, 'two-columns')).toEqual({ refused: 'A two columns slide has no place for the footnote (“Source: us.”).' });
    expect(switchSlide(grid, 'two-columns').lost).toContain('footnote');
    expect(convertSlide(grid, 'bullets')).toEqual({ refused: 'A bullets slide has no place for the summary (“One platform.”).' });
    const noFootnote: SlideSpec = { type: 'grid', title: 'What', items: [{ title: 'A' }, { title: 'B' }], summary };
    expect(convertSlide(noFootnote, 'two-columns')).toEqual({
      slide: {
        type: 'two-columns',
        title: 'What',
        columns: [
          { type: 'text', content: 'A' },
          { type: 'text', content: 'B' },
        ],
        summary,
      },
    });
    const columns: SlideSpec = {
      type: 'columns',
      title: 'What',
      columns: [
        { type: 'text', content: 'A' },
        { type: 'text', content: 'B' },
      ],
      summary,
    };
    expect(convertSlide(columns, 'grid')).toEqual({
      slide: { type: 'grid', title: 'What', items: [{ title: 'A' }, { title: 'B' }], summary },
    });
    expect(convertSlide(columns, 'two-columns')).toEqual({
      slide: { type: 'two-columns', title: 'What', columns: columns.columns, summary },
    });
    expect((convertSlide(columns, 'timeline') as { refused: string }).refused).toContain('summary');
    expect(switchSlide(columns, 'quote').lost).toContain('summary');
  });

  it('makes a comparison of one header and one value a row, the row labels its first column', () => {
    const { slide } = switchSlide(bullets, 'comparison');
    expect(slide).toMatchObject({ type: 'comparison', columns: ['Note'] });
    for (const row of (slide as { rows: { values: string[] }[] }).rows) {
      expect(row.values).toHaveLength(1);
    }
  });
});

describe('print', () => {
  it('puts the theme in force on the print address', () => {
    expect(printAddressOf('/decks/a/print', { theme: 'earth', colorMode: 'dark' })).toBe(
      '/decks/a/print?theme=earth&mode=dark',
    );
    expect(printAddressOf('/decks/a/print?theme=x', { theme: 'sun', colorMode: 'auto' })).toBe(
      '/decks/a/print?theme=sun&mode=auto',
    );
  });

  it('leaves the deck on screen for the print tab, whatever the query', () => {
    const spec = deck([{ type: 'section', title: 'S' }]);
    stashDeckForPrint('/decks/spacer/x/print', spec);
    expect(stashedDeckForPrint('/decks/spacer/x/print?theme=sun')).toEqual(spec);
    expect(stashedDeckForPrint('/decks/other/print')).toBeUndefined();
  });

  it('prints a deck the tab’s catalog lacks from what the opening page left, behind its password', () => {
    clearDecks();
    const left = deck([{ type: 'section', title: 'Only here' }], { title: 'Session', access: { password: 'p' } });
    const path = deckPrintPath({ collection: 'spacer', slug: 'x' });
    stashDeckForPrint(path, left);
    const entry = resolvePrintEntry('spacer', 'x', `${path}?theme=sun`);
    expect(entry).toEqual({ collection: 'spacer', slug: 'x', spec: left, source: 'session' });
    expect(resolvePrintEntry('spacer', 'y', deckPrintPath({ collection: 'spacer', slug: 'y' }))).toBeUndefined();
    // The deck's own access still gates it.
    const host = mount(createElement(DeckPrintView, { entry }));
    expect(host.textContent).not.toContain('There is no deck at this address.');
    expect(host.querySelector('[aria-label="Deck password"]')).not.toBeNull();
    // The catalog's deck wins over what was left.
    const catalogued = deck([{ type: 'section', title: 'Saved' }]);
    registerDecks([{ collection: 'spacer', slug: 'x', spec: catalogued }]);
    expect(resolvePrintEntry('spacer', 'x', path)?.spec).toBe(catalogued);
    clearDecks();
  });

  it('takes a print address for a whole deck: a standalone deck of the first name is not the deck at both', () => {
    clearDecks();
    const standalone = deck([{ type: 'section', title: 'Standalone' }]);
    registerDecks([{ slug: 'spacer', spec: standalone }]);
    const left = deck([{ type: 'section', title: 'Left' }]);
    const path = deckPrintPath({ collection: 'spacer', slug: 'x' });
    stashDeckForPrint(path, left);
    expect(resolvePrintEntry('spacer', 'x', path)?.spec.slides[0].title).toBe('Left');
    expect(resolvePrintEntry('spacer', undefined, deckPrintPath({ slug: 'spacer' }))?.spec).toBe(standalone);
    clearDecks();
  });

  it('asks the password of a deck that replaces the one left at the same address', () => {
    const open = { collection: 'spacer', slug: 'x', spec: deck([{ type: 'section', title: 'Left' }]), source: 'session' as const };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(DeckPrintView, { entry: open })));
    expect(host.querySelector('[aria-label="Deck password"]')).toBeNull();
    const locked = { collection: 'spacer', slug: 'x', spec: deck([{ type: 'section', title: 'Saved' }], { access: { password: 'p' } }) };
    act(() => root.render(createElement(DeckPrintView, { entry: locked })));
    expect(host.querySelector('[aria-label="Deck password"]')).not.toBeNull();
  });

  it('resolves the application’s print page through the stash too', () => {
    const app = readFileSync(join(__dirname, '..', '..', 'app', 'src', 'App.tsx'), 'utf8');
    expect(app).toContain('resolvePrintEntry(first, second, window.location.pathname)');
  });
});
