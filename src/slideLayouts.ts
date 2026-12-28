/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * One slide in another layout: the *Layout* panel.
 *
 * The layouts are the slide types of the library (`SLIDE_TYPES`), each with
 * a name. Switching keeps what the slide says or refuses with a sentence —
 * never a slide quietly shorter than it was. How content is carried:
 *
 * - **Always kept**: the slide's `title` and `subtitle`, its `notes`, and how
 *   it is drawn (`id`, `background`, `backgroundImage`, `transition`,
 *   `footer`, `backdrop`, `fragments`, `cornerRibbon`, `watermark`, `trail`,
 *   `accentTone`).
 * - **A list** — bullets, columns, grid, metrics, timeline, flow, points, rows — becomes
 *   any other list, item for item:
 *   - a bullet is an item's title; going to bullets, an item is one line,
 *     `title — body`;
 *   - a column (a heading and its text) is an item's title and body; a column
 *     holding anything but text (bullets, a picture, code…) is kept only by
 *     the columns layouts;
 *   - a metric is a value (the title) and a label (the body), so metrics
 *     need every item to have both;
 *   - a timeline's date, a flow step's label, a point's marker, a row's label
 *     and a grid item's kicker are the same thing; a point's tag and a row's
 *     status follow the detail (`detail — tag`) in any other list; going to
 *     a list without a kicker, it leads the title (`kicker: title`); a timeline needs every item to have one;
 *   - a grid item's link is kept by a grid only (the others refuse), its icon
 *     and the "current" mark are decoration and dropped;
 *   - `two-columns` needs exactly two items, `three-columns` three, a grid at
 *     most twelve;
 *   - a metric's icon is decoration and dropped, as a grid item's is;
 *   - the summary under columns, a grid or metrics is kept by the columns
 *     layouts, a grid and metrics, a grid's footnote by a grid only; any
 *     other layout refuses.
 * - **A statement or a quote** is one sentence and who said it: each becomes
 *   the other, or a list of one item.
 * - **A title, section or closing slide** is its title and subtitle; a title
 *   slide's `meta` and a closing slide's call to action are the same line. A
 *   title slide's picture (`visual`), a closing slide's contact and its call
 *   to action's link (`ctaHref`) are kept only by their own layout.
 * - **A slide whose content only its own layout draws** — a picture, a
 *   screenshot, a visual, a table, a chart, logos, code, a diagram, the
 *   feature showcase, a component — is refused: there is nothing another
 *   layout could show of it.
 *
 * @module slideLayouts
 */

import { GRID_MAX_ITEMS, POINTS_MAX_ITEMS, ROWS_MAX_ITEMS, SLIDE_TYPES, columnsOf } from './slides';
import type {
  ColumnSpec,
  ColumnsSlideSpec,
  SlideBase,
  SlideSpec,
  SlideSummarySpec,
  SlideType,
} from './types';

/** The name the panel shows for each layout. */
export const SLIDE_LAYOUT_LABELS: Record<SlideType, string> = {
  title: 'Title',
  section: 'Section',
  statement: 'Statement',
  bullets: 'Bullets',
  'bullets-auto': 'Bullets auto',
  numbered: 'Numbered',
  'numbered-auto': 'Numbered auto',
  columns: 'Columns',
  'two-columns': 'Two columns',
  'three-columns': 'Three columns',
  metrics: 'Metrics',
  artifact: 'Artifact',
  image: 'Image',
  screenshot: 'Screenshot',
  quote: 'Quote',
  comparison: 'Comparison',
  flow: 'Flow',
  points: 'Points',
  rows: 'Rows',
  'feature-showcase': 'Feature showcase',
  grid: 'Grid',
  timeline: 'Timeline',
  chart: 'Chart',
  logos: 'Logos',
  code: 'Code',
  mermaid: 'Diagram',
  component: 'Component',
  closing: 'Closing',
};

/** Every layout the library offers, in its order. */
export const slideLayouts = (): { type: SlideType; label: string }[] =>
  SLIDE_TYPES.map(type => ({ type, label: SLIDE_LAYOUT_LABELS[type] }));

/** What a slide holds that only its own layout draws. */
const OWN_CONTENT: Partial<Record<SlideType, string>> = {
  artifact: 'a visual beside its points',
  image: 'a picture',
  screenshot: 'a screenshot',
  comparison: 'a table',
  chart: 'a chart',
  logos: 'logos',
  code: 'code',
  mermaid: 'a diagram',
  'feature-showcase': 'five features around a core',
  component: 'a component',
};

/** A point's tag or a row's status, said after the detail: another list has no place of its own for it. */
const withAside = (detail?: string, aside?: string): string | undefined =>
  [detail, aside].filter(Boolean).join(' — ') || undefined;

/** The open layouts: both keep a summary and a footnote. */
const isOpen = (type: SlideType): type is 'points' | 'rows' => type === 'points' || type === 'rows';

/** What switching came to: the slide in its new layout, or why not. */
export type SlideConversion = { slide: SlideSpec } | { refused: string };

type Item = {
  title: string;
  body?: string;
  kicker?: string;
  href?: string;
  current?: boolean;
};

/** What a slide says, apart from how it is drawn. */
type Content = {
  heading?: string;
  subtitle?: string;
  items?: Item[];
  /** A columns slide's columns, as written: the columns layouts keep them whole. */
  columns?: ColumnSpec[];
  statement?: { text: string; by?: string };
  /** A title slide's meta, a closing slide's call to action. */
  line?: string;
  /** What only the source's own layout keeps, named for the refusal. */
  kept?: string;
  /** The summary under columns, a grid or metrics: the columns layouts, a grid and metrics keep it. */
  summary?: SlideSummarySpec;
  /** A grid's footnote: a grid keeps it. */
  footnote?: string;
};

/** What a list layout carries besides its items, when it can hold it. */
type Extras = { summary?: SlideSummarySpec; footnote?: string };

const a = (type: SlideType): string => {
  const label = SLIDE_LAYOUT_LABELS[type].toLowerCase();
  return /^[aeiou]/.test(label) ? `an ${label}` : `a ${label}`;
};

/** The same, starting a sentence. */
const A = (type: SlideType): string => {
  const said = a(type);
  return said.charAt(0).toUpperCase() + said.slice(1);
};

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** How the slide is drawn, carried to any layout. */
const drawing = (slide: SlideSpec): SlideBase => {
  const { id, notes, background, backgroundImage, transition, footer, backdrop, fragments, cornerRibbon, watermark, trail, accentTone } = slide;
  const base: SlideBase = { id, notes, background, backgroundImage, transition, footer, backdrop, fragments, cornerRibbon, watermark, trail, accentTone };
  for (const key of Object.keys(base) as (keyof SlideBase)[]) {
    if (base[key] === undefined) {
      delete base[key];
    }
  }
  return base;
};

const textOfColumn = (column: ColumnSpec): Item | undefined => {
  if (column.type !== 'text') {
    return undefined;
  }
  return column.heading
    ? { title: column.heading, body: column.content || undefined }
    : { title: column.content };
};

const contentOf = (slide: SlideSpec): Content => {
  const heading = slide.title;
  const subtitle = slide.subtitle;
  switch (slide.type) {
    case 'title':
      return {
        heading,
        subtitle,
        line: slide.meta,
        kept: slide.visual ? 'its picture' : undefined,
      };
    case 'section':
      return { heading, subtitle };
    case 'closing': {
      // The contact and the button's address: only a closing slide has a place for them.
      const kept = [
        slide.contact ? 'its contact' : undefined,
        slide.ctaHref ? `its call to action's link (${slide.ctaHref})` : undefined,
      ].filter(Boolean);
      return {
        heading,
        subtitle,
        line: slide.cta,
        kept: kept.length ? kept.join(' and ') : undefined,
      };
    }
    case 'statement':
      return { heading, subtitle, statement: { text: slide.statement, by: slide.attribution } };
    case 'quote':
      return {
        heading,
        subtitle,
        statement: {
          text: slide.quote,
          by: [slide.author, slide.role].filter(Boolean).join(', ') || undefined,
        },
      };
    case 'bullets':
    case 'bullets-auto':
    case 'numbered':
    case 'numbered-auto':
      return { heading, subtitle, items: slide.items.map(title => ({ title })) };
    case 'columns':
    case 'two-columns':
    case 'three-columns': {
      const columns = columnsOf(slide);
      const items = columns.map(textOfColumn);
      return {
        heading,
        subtitle,
        columns,
        items: items.every(Boolean) ? (items as Item[]) : undefined,
        kept: items.every(Boolean) ? undefined : 'a column that is not text',
        summary: slide.summary,
      };
    }
    case 'metrics':
      return {
        heading,
        subtitle,
        items: slide.metrics.map(metric => ({
          title: metric.value,
          body: metric.detail ? `${metric.label} — ${metric.detail}` : metric.label,
        })),
        summary: slide.summary,
      };
    case 'grid':
      return {
        heading,
        subtitle,
        items: slide.items.map(({ title, body, kicker, href, current }) => ({ title, body, kicker, href, current })),
        summary: slide.summary,
        footnote: slide.footnote,
      };
    case 'timeline':
      return {
        heading,
        subtitle,
        items: slide.items.map(item => ({
          title: item.title,
          body: item.detail,
          kicker: item.when,
          current: item.current,
        })),
      };
    case 'flow':
      return {
        heading,
        subtitle,
        items: slide.items.map(item => ({
          title: item.title,
          body: item.detail,
          kicker: item.label,
          current: item.current,
        })),
      };
    case 'points':
      return {
        heading,
        subtitle,
        items: slide.items.map(item => ({
          title: item.title,
          body: withAside(item.detail, item.tag),
          kicker: item.marker,
          current: item.current,
        })),
        summary: slide.summary,
        footnote: slide.footnote,
      };
    case 'rows':
      return {
        heading,
        subtitle,
        items: slide.items.map(item => ({
          title: item.title,
          body: withAside(item.detail, item.status),
          kicker: item.label,
          current: item.current,
        })),
        summary: slide.summary,
        footnote: slide.footnote,
      };
    default:
      return { heading, subtitle, kept: OWN_CONTENT[slide.type] ?? 'content of its own' };
  }
};

/** The kicker in front of the title, for a list that has no place for one. */
const led = (item: Item): string => (item.kicker ? `${item.kicker}: ${item.title}` : item.title);

const LIST_TYPES: readonly SlideType[] = [
  'bullets',
  'bullets-auto',
  'numbered',
  'numbered-auto',
  'columns',
  'two-columns',
  'three-columns',
  'grid',
  'metrics',
  'timeline',
  'flow',
  'points',
  'rows',
];

const isColumns = (type: SlideType): type is ColumnsSlideSpec['type'] =>
  type === 'columns' || type === 'two-columns' || type === 'three-columns';

/** The items a list layout is made from: a list's, or one from a statement. */
const itemsFor = (content: Content): Item[] | undefined =>
  content.items ??
  (content.statement ? [{ title: content.statement.text, body: content.statement.by }] : undefined);

const COLUMN_COUNT: Partial<Record<SlideType, number>> = { 'two-columns': 2, 'three-columns': 3 };

const toList = (
  to: SlideType,
  content: Content,
  head: SlideBase,
  layout: SlideBase['layout'],
  extras: Extras,
): SlideConversion => {
  const summary = extras.summary ? { summary: extras.summary } : {};
  // The columns layouts keep columns whole, whatever they hold.
  if (isColumns(to) && content.columns) {
    const wanted = COLUMN_COUNT[to];
    if (wanted && content.columns.length !== wanted) {
      return { refused: `${A(to)} slide has ${wanted} columns, and this one has ${content.columns.length}.` };
    }
    return { slide: { ...head, ...(layout ? { layout } : {}), type: to, columns: content.columns, ...summary } };
  }
  if (content.kept) {
    return { refused: `This slide holds ${content.kept}, which ${a(to)} slide has no place for.` };
  }
  if (content.line) {
    return { refused: `${A(to)} slide has no place for the line under the title (“${content.line}”).` };
  }
  const items = itemsFor(content);
  if (!items || items.length === 0) {
    return { refused: `There is nothing to list: ${a(to)} slide needs items, and this slide has none.` };
  }
  if (to !== 'grid' && items.some(item => item.href)) {
    return { refused: `The items link somewhere, and ${a(to)} slide has no links: only a grid keeps them.` };
  }
  switch (to) {
    case 'bullets':
    case 'bullets-auto':
    case 'numbered':
    case 'numbered-auto':
      return {
        slide: {
          ...head,
          type: to,
          items: items.map(item => (item.body ? `${led(item)} — ${item.body}` : led(item))),
        },
      };
    case 'columns':
    case 'two-columns':
    case 'three-columns': {
      const wanted = COLUMN_COUNT[to];
      if (wanted && items.length !== wanted) {
        return { refused: `${A(to)} slide has ${wanted} columns, and this slide has ${plural(items.length, 'item')}.` };
      }
      return {
        slide: {
          ...head,
          type: to,
          columns: items.map(item =>
            item.body
              ? { type: 'text', heading: led(item), content: item.body }
              : { type: 'text', content: led(item) },
          ),
          ...summary,
        },
      };
    }
    case 'grid':
      if (items.length > GRID_MAX_ITEMS) {
        return { refused: `A grid holds at most ${GRID_MAX_ITEMS} items, and this slide has ${items.length}.` };
      }
      return {
        slide: {
          ...head,
          type: 'grid',
          items: items.map(({ title, body, kicker, href, current }) => {
            const item: { title: string; body?: string; kicker?: string; href?: string; current?: boolean } = {
              title,
            };
            if (kicker) item.kicker = kicker;
            if (body) item.body = body;
            if (href) item.href = href;
            if (current) item.current = current;
            return item;
          }),
          ...summary,
          ...(extras.footnote ? { footnote: extras.footnote } : {}),
        },
      };
    case 'metrics':
      if (items.some(item => !item.body)) {
        return {
          refused: 'A metric is a value and a label, and some of these items have only one line.',
        };
      }
      return {
        slide: {
          ...head,
          type: 'metrics',
          metrics: items.map(item => ({ value: led(item), label: item.body as string })),
          ...summary,
        },
      };
    case 'timeline':
      if (items.some(item => !item.kicker)) {
        return { refused: 'A timeline item needs a date, and some of these items have none.' };
      }
      return {
        slide: {
          ...head,
          type: 'timeline',
          items: items.map(item => ({
            when: item.kicker as string,
            title: item.title,
            ...(item.body ? { detail: item.body } : {}),
            ...(item.current ? { current: true } : {}),
          })),
        },
      };
    case 'flow':
      return {
        slide: {
          ...head,
          type: 'flow',
          items: items.map(item => ({
            ...(item.kicker ? { label: item.kicker } : {}),
            title: item.title,
            ...(item.body ? { detail: item.body } : {}),
            ...(item.current ? { current: true } : {}),
          })),
        },
      };
    case 'points':
      if (items.length > POINTS_MAX_ITEMS) {
        return { refused: `A points slide holds at most ${POINTS_MAX_ITEMS} points, and this slide has ${items.length}.` };
      }
      return {
        slide: {
          ...head,
          type: 'points',
          items: items.map(item => ({
            ...(item.kicker ? { marker: item.kicker } : {}),
            title: item.title,
            ...(item.body ? { detail: item.body } : {}),
            ...(item.current ? { current: true } : {}),
          })),
          ...summary,
          ...(extras.footnote ? { footnote: extras.footnote } : {}),
        },
      };
    case 'rows':
      if (items.length > ROWS_MAX_ITEMS) {
        return { refused: `A rows slide holds at most ${ROWS_MAX_ITEMS} rows, and this slide has ${items.length}.` };
      }
      return {
        slide: {
          ...head,
          type: 'rows',
          items: items.map(item => ({
            ...(item.kicker ? { label: item.kicker } : {}),
            title: item.title,
            ...(item.body ? { detail: item.body } : {}),
            ...(item.current ? { current: true } : {}),
          })),
          ...summary,
          ...(extras.footnote ? { footnote: extras.footnote } : {}),
        },
      };
    default:
      return { refused: `${A(to)} slide is not a list.` };
  }
};

/**
 * The slide in the layout `to`, or the sentence saying why it cannot be.
 *
 * Pure: the slide given is not changed. Switching to the layout it already
 * has gives it back as it is.
 */
export const convertSlide = (slide: SlideSpec, to: SlideType): SlideConversion => {
  if (slide.type === to) {
    return { slide };
  }
  if (!SLIDE_TYPES.includes(to)) {
    return { refused: `There is no layout “${to}”.` };
  }
  const content = contentOf(slide);
  const base = drawing(slide);
  const head: SlideBase = {
    ...base,
    ...(content.heading ? { title: content.heading } : {}),
    ...(content.subtitle ? { subtitle: content.subtitle } : {}),
  };
  const own = OWN_CONTENT[to];
  if (own && to !== 'component') {
    return { refused: `${A(to)} slide shows ${own}, which this slide does not have: add it in the specification.` };
  }
  if (to === 'component') {
    return { refused: 'A component slide draws a registered component, which this slide does not name: add it in the specification.' };
  }
  // The summary and the footnote: kept where the layout has a place for them, else said.
  if (content.summary && !isColumns(to) && to !== 'grid' && to !== 'metrics' && !isOpen(to)) {
    return { refused: `${A(to)} slide has no place for the summary (“${content.summary.text}”).` };
  }
  if (content.footnote && to !== 'grid' && !isOpen(to)) {
    return { refused: `${A(to)} slide has no place for the footnote (“${content.footnote}”).` };
  }
  if (LIST_TYPES.includes(to)) {
    return toList(to, content, head, isColumns(to) && isColumns(slide.type) ? slide.layout : undefined, {
      summary: content.summary,
      footnote: content.footnote,
    });
  }
  if (content.kept) {
    return { refused: `This slide holds ${content.kept}, which ${a(to)} slide has no place for.` };
  }
  const items = content.items;
  if (to === 'statement' || to === 'quote') {
    const said =
      content.statement ??
      (items && items.length === 1 ? { text: items[0].title, by: items[0].body } : undefined);
    if (!said) {
      return {
        refused: items?.length
          ? `${A(to)} slide is one sentence, and this slide has ${plural(items.length, 'item')}.`
          : `${A(to)} slide needs a sentence to show, and this slide has none.`,
      };
    }
    if (content.line) {
      return { refused: `${A(to)} slide has no place for the line under the title (“${content.line}”).` };
    }
    if (items?.length === 1 && (items[0].kicker || items[0].href)) {
      return { refused: `${A(to)} slide has no place for the item's ${items[0].href ? 'link' : 'kicker'}.` };
    }
    return to === 'statement'
      ? { slide: { ...head, type: 'statement', statement: said.text, ...(said.by ? { attribution: said.by } : {}) } }
      : { slide: { ...head, type: 'quote', quote: said.text, ...(said.by ? { author: said.by } : {}) } };
  }
  // A title, a section, a closing: a title and a line under it.
  if (items?.length) {
    return { refused: `${A(to)} slide has no room for this slide's ${plural(items.length, 'item')}.` };
  }
  if (content.statement) {
    return { refused: `${A(to)} slide has no place for the statement (“${content.statement.text}”).` };
  }
  if (!content.heading) {
    return { refused: `${A(to)} slide needs a title, and this slide has none.` };
  }
  const title = content.heading;
  if (to === 'title') {
    return { slide: { ...head, type: 'title', title, ...(content.line ? { meta: content.line } : {}) } };
  }
  if (to === 'closing') {
    return { slide: { ...head, type: 'closing', title, ...(content.line ? { cta: content.line } : {}) } };
  }
  if (content.line) {
    return { refused: `A section slide has no place for the line under the title (“${content.line}”).` };
  }
  return { slide: { ...head, type: 'section', title } };
};

/** A grey frame for a picture layout the slide had no picture for: to replace in the specification. */
export const PICTURE_PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#88888844"/></svg>');

/** What a forced switch fills in for a component layout the slide named none for. */
export const COMPONENT_PLACEHOLDER = 'Placeholder';

/** The keys whose strings are what a slide says, wherever they sit in it. */
const TEXT_KEYS = new Set(['title', 'label', 'text', 'body', 'statement', 'quote', 'name', 'heading', 'content', 'detail', 'kicker', 'when', 'value', 'coreTitle', 'author', 'attribution', 'meta', 'cta', 'caption']);

/** Every sentence a slide shows, title and subtitle apart, in reading order. */
const linesOf = (slide: SlideSpec): string[] => {
  const skip = new Set(['id', 'type', 'title', 'subtitle', 'notes', ...Object.keys(drawing(slide))]);
  const lines: string[] = [];
  const walk = (value: unknown, key?: string): void => {
    if (typeof value === 'string') {
      const text = value.trim();
      if (text && (key === undefined || TEXT_KEYS.has(key)) && !/^(https?:|data:|\/)/.test(text)) {
        lines.push(text);
      }
    } else if (Array.isArray(value)) {
      value.forEach(each => walk(each));
    } else if (value && typeof value === 'object') {
      for (const [inner, each] of Object.entries(value)) {
        if (!['props', 'src', 'href', 'icon', 'component', 'layout'].includes(inner)) {
          walk(each, inner);
        }
      }
    }
  };
  for (const [key, value] of Object.entries(slide)) {
    if (!skip.has(key)) {
      walk(value, Array.isArray(value) ? undefined : key);
    }
  }
  return [...new Set(lines)].slice(0, 12);
};

/** A switch to a layout: the slide in it, and what could not come along, when something could not. */
export type SlideSwitch = { slide: SlideSpec; lost?: string };

/**
 * The slide in the layout `to`, always: what {@link convertSlide} carries when it
 * can; else the title, the line under it and the slide's sentences poured into
 * the new layout as far as it holds them, a placeholder where it needs what the
 * slide does not have (a picture, a component), and `lost` saying what could
 * not come along. Nothing is changed until the host applies it.
 */
export const switchSlide = (slide: SlideSpec, to: SlideType): SlideSwitch => {
  const kept = convertSlide(slide, to);
  if ('slide' in kept) {
    return { slide: kept.slide };
  }
  if (!SLIDE_TYPES.includes(to)) {
    return { slide, lost: kept.refused };
  }
  const content = contentOf(slide);
  const head: SlideBase = {
    ...drawing(slide),
    ...(content.heading ? { title: content.heading } : {}),
    ...(content.subtitle ? { subtitle: content.subtitle } : {}),
  };
  const lines = linesOf(slide);
  const first = content.heading ?? lines[0] ?? 'Untitled';
  const texts = lines.length ? lines : [first];
  const splitInto = (count: number) =>
    Array.from({ length: count }, (_, at) => {
      const items = texts.filter((_, index) => index % count === at);
      return { type: 'bullets' as const, items: items.length ? items : ['…'] };
    });
  let placeholder = false;
  const made = ((): Record<string, unknown> => {
    switch (to) {
      case 'title':
      case 'section':
      case 'closing':
        return { type: to, title: first };
      case 'statement':
        return { type: to, statement: texts[0] };
      case 'quote':
        return { type: to, quote: texts[0] };
      case 'bullets':
      case 'bullets-auto':
      case 'numbered':
      case 'numbered-auto':
        return { type: to, items: texts };
      case 'columns':
      case 'two-columns':
        return { type: to, columns: splitInto(2) };
      case 'three-columns':
        return { type: to, columns: splitInto(3) };
      case 'metrics':
        return { type: to, metrics: texts.slice(0, 4).map(label => ({ value: '—', label })) };
      case 'artifact':
        placeholder = true;
        return { type: to, title: first, visual: { src: PICTURE_PLACEHOLDER, alt: 'A picture to add' }, items: texts };
      case 'image':
      case 'screenshot':
        placeholder = true;
        return { type: to, src: PICTURE_PLACEHOLDER, alt: first, caption: texts[0] };
      case 'comparison':
        // The row labels are the table's own first column: one header, one value a row.
        return { type: to, columns: ['Note'], rows: texts.map(label => ({ label, values: ['—'] })) };
      case 'flow':
        return { type: to, items: texts.slice(0, 6).map(title => ({ title })) };
      case 'points':
        return { type: to, items: texts.slice(0, POINTS_MAX_ITEMS).map(title => ({ title })) };
      case 'rows':
        return { type: to, items: texts.slice(0, ROWS_MAX_ITEMS).map(title => ({ title })) };
      case 'timeline':
        return { type: to, items: texts.map((title, index) => ({ when: `Step ${index + 1}`, title })) };
      case 'feature-showcase':
        return {
          type: to,
          title: first,
          coreTitle: first,
          features: Array.from({ length: 5 }, (_, index) => ({ title: texts[index] ?? '…', status: '—' })),
        };
      case 'grid':
        return { type: to, items: texts.slice(0, GRID_MAX_ITEMS).map(title => ({ title })) };
      case 'chart':
        placeholder = true;
        return { type: to, series: texts.map(label => ({ label, value: 1 })) };
      case 'logos':
        return { type: to, logos: texts.map(name => ({ name })) };
      case 'code':
        return { type: to, code: texts.join('\n') };
      case 'mermaid':
        return {
          type: to,
          diagram: [
            'flowchart LR',
            ...texts.slice(0, 6).map((text, index) => `  n${index}["${text.replace(/"/g, "'")}"]`),
            ...texts.slice(1, 6).map((_, index) => `  n${index} --> n${index + 1}`),
          ].join('\n'),
        };
      case 'component':
        placeholder = true;
        return { type: to, component: slide.type === 'component' ? slide.component : COMPONENT_PLACEHOLDER };
    }
  })();
  const lost = placeholder
    ? `${kept.refused} A placeholder stands in for what the layout needs: replace it in the specification.`
    : kept.refused;
  return { slide: { ...head, ...made } as SlideSpec, lost };
};

/** Which layouts this slide can go to, and why not the others. */
export const slideLayoutChoices = (
  slide: SlideSpec,
): { type: SlideType; label: string; refused?: string }[] =>
  slideLayouts().map(({ type, label }) => {
    const result = convertSlide(slide, type);
    return 'refused' in result ? { type, label, refused: result.refused } : { type, label };
  });
