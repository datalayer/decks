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
 *   `footer`, `backdrop`, `fragments`).
 * - **A list** — bullets, columns, grid, metrics, timeline, flow — becomes
 *   any other list, item for item:
 *   - a bullet is an item's title; going to bullets, an item is one line,
 *     `title — body`;
 *   - a column (a heading and its text) is an item's title and body; a column
 *     holding anything but text (bullets, a picture, code…) is kept only by
 *     the columns layouts;
 *   - a metric is a value (the title) and a label (the body), so metrics
 *     need every item to have both;
 *   - a timeline's date, a flow step's label and a grid item's kicker are the
 *     same thing; going to a list without one, it leads the title
 *     (`kicker: title`); a timeline needs every item to have one;
 *   - a grid item's link is kept by a grid only (the others refuse), its icon
 *     and the "current" mark are decoration and dropped;
 *   - `two-columns` needs exactly two items, `three-columns` three, a grid at
 *     most twelve.
 * - **A statement or a quote** is one sentence and who said it: each becomes
 *   the other, or a list of one item.
 * - **A title, section or closing slide** is its title and subtitle; a title
 *   slide's `meta` and a closing slide's call to action are the same line. A
 *   title slide's picture (`visual`) and a closing slide's contact are kept
 *   only by their own layout.
 * - **A slide whose content only its own layout draws** — a picture, a
 *   screenshot, a visual, a table, a chart, logos, code, a diagram, the
 *   feature showcase, a component — is refused: there is nothing another
 *   layout could show of it.
 *
 * @module slideLayouts
 */

import { GRID_MAX_ITEMS, SLIDE_TYPES, columnsOf } from './slides';
import type {
  ColumnSpec,
  ColumnsSlideSpec,
  SlideBase,
  SlideSpec,
  SlideType,
} from './types';

/** The name the panel shows for each layout. */
export const SLIDE_LAYOUT_LABELS: Record<SlideType, string> = {
  title: 'Title',
  section: 'Section',
  statement: 'Statement',
  bullets: 'Bullets',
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
};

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
  const { id, notes, background, backgroundImage, transition, footer, backdrop, fragments } = slide;
  const base: SlideBase = { id, notes, background, backgroundImage, transition, footer, backdrop, fragments };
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
    case 'closing':
      return {
        heading,
        subtitle,
        line: slide.cta,
        kept: slide.contact ? 'its contact' : undefined,
      };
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
      };
    case 'grid':
      return {
        heading,
        subtitle,
        items: slide.items.map(({ title, body, kicker, href, current }) => ({ title, body, kicker, href, current })),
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
    default:
      return { heading, subtitle, kept: OWN_CONTENT[slide.type] ?? 'content of its own' };
  }
};

/** The kicker in front of the title, for a list that has no place for one. */
const led = (item: Item): string => (item.kicker ? `${item.kicker}: ${item.title}` : item.title);

const LIST_TYPES: readonly SlideType[] = [
  'bullets',
  'columns',
  'two-columns',
  'three-columns',
  'grid',
  'metrics',
  'timeline',
  'flow',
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
): SlideConversion => {
  // The columns layouts keep columns whole, whatever they hold.
  if (isColumns(to) && content.columns) {
    const wanted = COLUMN_COUNT[to];
    if (wanted && content.columns.length !== wanted) {
      return { refused: `${A(to)} slide has ${wanted} columns, and this one has ${content.columns.length}.` };
    }
    return { slide: { ...head, ...(layout ? { layout } : {}), type: to, columns: content.columns } };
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
      return {
        slide: {
          ...head,
          type: 'bullets',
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
  if (LIST_TYPES.includes(to)) {
    return toList(to, content, head, isColumns(to) && isColumns(slide.type) ? slide.layout : undefined);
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

/** Which layouts this slide can go to, and why not the others. */
export const slideLayoutChoices = (
  slide: SlideSpec,
): { type: SlideType; label: string; refused?: string }[] =>
  slideLayouts().map(({ type, label }) => {
    const result = convertSlide(slide, type);
    return 'refused' in result ? { type, label, refused: result.refused } : { type, label };
  });
