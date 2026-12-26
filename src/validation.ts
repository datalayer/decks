/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { hasDeckComponent as hasHostComponent } from './registry/components';
import { COMPONENT_NAME, COMPONENT_NAME_RULE } from './deckComponents/spec';
import { DEFAULT_LAYOUTS, GRID_MAX_COLUMNS, STEP_ICONS, GRID_MAX_ITEMS, POINTS_MAX_ITEMS, ROWS_MAX_ITEMS, columnsOf } from './slides';
import { deckTemplates } from './templates';
import type { BlockSpec, ColumnsSlideSpec, DeckComponentSpec, DeckSpec, SlideSpec } from './types';

/**
 * How much an issue matters.
 *
 * `error` — the spec cannot be drawn as written, and a host should not save
 * it. `warning` — it names a component or a backdrop that the deck does not
 * carry (`components`) and this host has not registered: another host may
 * have it, and the slide draws a notice where it would be, so the deck is
 * still a deck.
 */
export type DeckIssueSeverity = 'error' | 'warning';

export type DeckIssue = {
  /** `deck`, or `slides[3]`, or `slides[3].columns[1]`, or `line 4, column 7`. */
  where: string;
  message: string;
  /** `error` unless said otherwise; see {@link DeckIssueSeverity}. */
  severity?: DeckIssueSeverity;
};

/**
 * What a slide must say before it can be drawn.
 *
 * TypeScript already refuses most of this at the keyboard. This exists for
 * what a type cannot check — that the template exists, that the named
 * component is the deck's or registered — and for the specs that arrive as plain data rather
 * than as a checked literal.
 */
export const REQUIRED: Partial<Record<SlideSpec['type'], string[]>> = {
  title: ['title'],
  section: ['title'],
  statement: ['statement'],
  bullets: ['items'],
  'bullets-auto': ['items'],
  numbered: ['items'],
  'numbered-auto': ['items'],
  metrics: ['metrics'],
  artifact: ['title', 'visual'],
  image: ['src'],
  screenshot: ['src'],
  quote: ['quote'],
  comparison: ['columns', 'rows'],
  flow: ['items'],
  points: ['items'],
  rows: ['items'],
  'feature-showcase': ['title', 'coreTitle', 'features'],
  grid: ['items'],
  timeline: ['items'],
  chart: ['series'],
  logos: ['logos'],
  code: ['code'],
  mermaid: ['diagram'],
  component: ['component'],
  closing: ['title'],
};

/** Every component a block names, through any stacks it is made of. */
const namedComponents = (block: BlockSpec): string[] => {
  if (block.type === 'component') {
    return [block.component];
  }
  if (block.type === 'stack') {
    return block.blocks.flatMap(namedComponents);
  }
  return [];
};

/** What a name nobody has is told: neither the deck carries it nor the host registered it. */
const unknownComponent = (kind: string, name: string): string =>
  `Unknown ${kind} "${name}": the deck carries no component of that name (\`components\`) and this host registered none.`;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What is wrong with the deck's own components (`components`): each a name
 * that is a component's, once, and code. Errors: a deck whose components do
 * not add up is not saved.
 */
export const validateDeckComponents = (components: unknown): DeckIssue[] => {
  if (components === undefined) {
    return [];
  }
  if (!Array.isArray(components)) {
    return [{ where: 'components', message: 'A deck’s `components` is a list, each with a `name` and its `code`.' }];
  }
  const issues: DeckIssue[] = [];
  const seen = new Set<string>();
  components.forEach((component: unknown, index) => {
    const where = `components[${index}]`;
    if (!isPlainRecord(component)) {
      issues.push({ where, message: 'A component is an object with a `name` and its `code`.' });
      return;
    }
    const { name, code, description, props } = component as Partial<Record<keyof DeckComponentSpec, unknown>>;
    if (typeof name !== 'string' || !COMPONENT_NAME.test(name)) {
      issues.push({ where, message: COMPONENT_NAME_RULE });
    } else if (seen.has(name)) {
      issues.push({ where, message: `The deck has two components named ${name}: a name is used once.` });
    } else {
      seen.add(name);
    }
    if (typeof code !== 'string' || !code.trim()) {
      issues.push({ where, message: 'A component needs `code`: a TSX module whose default export is the component.' });
    }
    if (description !== undefined && typeof description !== 'string') {
      issues.push({ where, message: 'A component’s `description` is text (a string).' });
    }
    if (props !== undefined && !isPlainRecord(props)) {
      issues.push({ where, message: 'A component’s `props` is an object of example props (data).' });
    }
  });
  return issues;
};

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

/**
 * Whether a value is one emoji: a pictograph or a flag, with what joins and
 * dresses it (a skin tone, a zero-width joiner), short, and no letters,
 * digits or spaces around it.
 */
const isOneEmoji = (value: unknown): boolean =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 16 &&
  /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value) &&
  !/[\p{L}\p{N}\s]/u.test(value);

/**
 * Everything wrong with a spec, rather than the first thing.
 *
 * A list, because the caller shows all of them at once: finding one problem
 * per reload is how a ten-slide deck takes an afternoon.
 */
export const validateDeck = (spec: DeckSpec): DeckIssue[] => {
  const issues: DeckIssue[] = [];

  if (!spec.deck?.title) {
    issues.push({ where: 'deck', message: 'A deck needs a `title`.' });
  }
  if (spec.deck?.template && !deckTemplates[spec.deck.template]) {
    issues.push({
      where: 'deck',
      message:
        `Unknown template "${spec.deck.template}". Known: ` +
        `${Object.keys(deckTemplates).join(', ')}.`,
    });
  }
  const icon = (spec.deck as { icon?: unknown } | undefined)?.icon;
  if (icon !== undefined && (typeof icon !== 'string' || !STEP_ICONS[icon])) {
    issues.push({
      where: 'deck',
      message: `Unknown deck \`icon\` "${String(icon)}". Known: ${Object.keys(STEP_ICONS).join(', ')}.`,
    });
  }
  const emoji = (spec.deck as { emoji?: unknown } | undefined)?.emoji;
  if (emoji !== undefined && !isOneEmoji(emoji)) {
    issues.push({ where: 'deck', message: 'A deck’s `emoji` is one emoji (`🚀`), not words.' });
  }
  issues.push(...validateDeckComponents((spec as { components?: unknown }).components));
  if (!spec.slides?.length) {
    issues.push({ where: 'slides', message: 'A deck needs at least one slide.' });
    return issues;
  }

  // A name means something when the deck carries a component of that name, or the host registered one.
  const own = new Set<string>();
  const carried = (spec as { components?: unknown }).components;
  if (Array.isArray(carried)) {
    for (const component of carried) {
      if (isPlainRecord(component) && typeof component.name === 'string') {
        own.add(component.name);
      }
    }
  }
  const hasDeckComponent = (name: string): boolean => own.has(name) || hasHostComponent(name);

  spec.slides.forEach((slide, index) => {
    const where = `slides[${index}]`;
    if (!DEFAULT_LAYOUTS[slide.type]) {
      issues.push({
        where,
        message:
          `Unknown slide type "${slide.type}". Known: ` +
          `${Object.keys(DEFAULT_LAYOUTS).join(', ')}.`,
      });
      return;
    }

    // Speaker notes are text, on any slide: shown to the presenter and read
    // aloud by Play, so a list or an object there would be neither.
    const notes = (slide as { notes?: unknown }).notes;
    if (notes !== undefined && typeof notes !== 'string') {
      issues.push({ where, message: 'A slide’s `notes` are text (a string).' });
    }

    // The audiences a slide is for: a key, or a list of keys.
    const showOn = (slide as { showOn?: unknown }).showOn;
    if (
      showOn !== undefined &&
      typeof showOn !== 'string' &&
      !(Array.isArray(showOn) && showOn.every(key => typeof key === 'string'))
    ) {
      issues.push({ where, message: 'A slide’s `showOn` is a key or a list of keys (text).' });
    }

    for (const field of REQUIRED[slide.type] ?? []) {
      if (isEmpty((slide as unknown as Record<string, unknown>)[field])) {
        issues.push({
          where,
          message: `A "${slide.type}" slide needs \`${field}\`.`,
        });
      }
    }

    if (
      slide.type === 'feature-showcase' &&
      Array.isArray(slide.features) &&
      slide.features.length !== 5
    ) {
      issues.push({
        where,
        message: 'A "feature-showcase" slide needs exactly five features.',
      });
    }

    if (slide.type === 'grid') {
      if (
        slide.columns !== undefined &&
        !(Number.isInteger(slide.columns) && slide.columns >= 1 && slide.columns <= GRID_MAX_COLUMNS)
      ) {
        issues.push({
          where,
          message: `A "grid" slide's \`columns\` is a whole number from 1 to ${GRID_MAX_COLUMNS}.`,
        });
      }
      // A list of cells, nothing else: an object here would pass the check
      // above (it is not empty) and break the slide as it draws.
      if (slide.items != null && !Array.isArray(slide.items)) {
        issues.push({
          where: `${where}.items`,
          message: 'A "grid" slide\'s `items` is a list of cells, each with a `title`.',
        });
      }
      if (Array.isArray(slide.items)) {
        if (slide.items.length > GRID_MAX_ITEMS) {
          issues.push({
            where,
            message: `A "grid" slide holds at most ${GRID_MAX_ITEMS} items; split it in two.`,
          });
        }
        slide.items.forEach((item, position) => {
          if (!item || typeof item.title !== 'string' || !item.title.trim()) {
            issues.push({ where: `${where}.items[${position}]`, message: 'A grid item needs a `title`.' });
          }
        });
      }
    }

    if (slide.type === 'points' || slide.type === 'rows') {
      const [most, one] = slide.type === 'points' ? [POINTS_MAX_ITEMS, 'point'] : [ROWS_MAX_ITEMS, 'row'];
      if (!Array.isArray(slide.items)) {
        issues.push({ where, message: `A "${slide.type}" slide's \`items\` is a list of ${one}s, each with a \`title\`.` });
      } else {
        if (slide.items.length > most) {
          issues.push({ where, message: `A "${slide.type}" slide holds at most ${most} ${one}s; split it in two.` });
        }
        slide.items.forEach((item, position) => {
          if (!item || typeof item.title !== 'string' || !item.title.trim()) {
            issues.push({ where: `${where}.items[${position}]`, message: `A ${one} needs a \`title\`.` });
          }
        });
      }
    }

    if (slide.type === 'title' && slide.visual && !hasDeckComponent(slide.visual)) {
      issues.push({
        where,
        message: unknownComponent('visual', slide.visual),
        severity: 'warning',
      });
    }

    if (slide.backdrop && !hasDeckComponent(slide.backdrop)) {
      issues.push({
        where,
        message: unknownComponent('backdrop', slide.backdrop),
        severity: 'warning',
      });
    }

    if (slide.type === 'component' && !hasDeckComponent(slide.component)) {
      issues.push({
        where,
        message: unknownComponent('component', slide.component),
        severity: 'warning',
      });
    }

    if (
      slide.type === 'artifact' &&
      slide.visual?.component &&
      !hasDeckComponent(slide.visual.component)
    ) {
      issues.push({
        where,
        message: unknownComponent('artifact component', slide.visual.component),
        severity: 'warning',
      });
    }

    if (
      slide.type === 'columns' ||
      slide.type === 'two-columns' ||
      slide.type === 'three-columns'
    ) {
      // Whichever spelling the spec used, read the way the slide reads it.
      const columns = columnsOf(slide as ColumnsSlideSpec);
      if (columns.length === 0) {
        issues.push({
          where,
          message: 'A columns slide needs `columns`, or `left` and `right`.',
        });
      }
      for (const [position, column] of columns.entries()) {
        for (const name of namedComponents(column)) {
          if (!hasDeckComponent(name)) {
            issues.push({
              where: `${where}.columns[${position}]`,
              message: unknownComponent('component', name),
              severity: 'warning',
            });
          }
        }
      }
    }
  });

  return issues;
};

/** What {@link validateDeckSpec} makes of a specification. */
export type DeckSpecValidation = {
  /**
   * The spec, when there is one to draw: parsed if it came as text, and
   * shaped like a deck. Present even when there are issues, so a host can
   * show what it would look like while saying what is wrong.
   */
  spec?: DeckSpec;
  /** Everything wrong with it, the errors before the warnings. */
  issues: DeckIssue[];
  /** Whether it may be used: no issue is an error. Warnings do not count. */
  valid: boolean;
};

/**
 * Where a JSON parser stopped, as a person counts it.
 *
 * Engines say it differently: V8 as a `position` in the text, and lately as
 * `line … column …`; Firefox as `line … column …` too. Whichever came, it is
 * turned into a line and a column, which is what somebody editing the text
 * can find.
 */
const whereParsingStopped = (text: string, message: string): string => {
  const lineColumn = /line (\d+) column (\d+)/i.exec(message);
  if (lineColumn) {
    return `line ${lineColumn[1]}, column ${lineColumn[2]}`;
  }
  const position = /position (\d+)/i.exec(message);
  if (position) {
    const before = text.slice(0, Number(position[1]));
    const lines = before.split('\n');
    return `line ${lines.length}, column ${lines[lines.length - 1].length + 1}`;
  }
  return 'text';
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Validate a deck specification as a host receives one: as text somebody
 * typed or uploaded, or as data from anywhere.
 *
 * {@link validateDeck} takes a `DeckSpec` and trusts its shape; this is what
 * comes before it. Text is parsed as JSON and a parse error is reported with
 * the line and column it stopped at. The result must be a deck — a `deck`
 * object and a `slides` array, each slide an object with a `type` — and only
 * then is it validated slide by slide. Every issue carries a severity, the
 * errors come first, and `valid` says whether any of them is an error.
 *
 * What a host does with it: refuse to save what is not `valid`, show every
 * issue, and — when `spec` is there — keep drawing it, since a deck with one
 * unusable slide is still a deck.
 */
export const validateDeckSpec = (input: unknown): DeckSpecValidation => {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (!input.trim()) {
      return {
        issues: [{ where: 'text', message: 'The specification is empty.', severity: 'error' }],
        valid: false,
      };
    }
    try {
      data = JSON.parse(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        issues: [
          {
            where: whereParsingStopped(input, message),
            message: `Not valid JSON: ${message}`,
            severity: 'error',
          },
        ],
        valid: false,
      };
    }
  }

  if (!isRecord(data) || !isRecord(data.deck) || !Array.isArray(data.slides)) {
    return {
      issues: [
        {
          where: 'deck',
          message: 'A deck is `{ "deck": { "title": … }, "slides": [ … ] }`.',
          severity: 'error',
        },
      ],
      valid: false,
    };
  }

  // A slide that is not an object with a type cannot even be looked up.
  const malformed: DeckIssue[] = [];
  data.slides.forEach((slide, index) => {
    if (!isRecord(slide) || typeof slide.type !== 'string' || !slide.type) {
      malformed.push({
        where: `slides[${index}]`,
        message: 'A slide is an object with a `type`.',
        severity: 'error',
      });
    }
  });
  if (malformed.length > 0) {
    return { issues: malformed, valid: false };
  }

  const spec = data as unknown as DeckSpec;
  const issues = validateDeck(spec).map(issue => ({
    ...issue,
    severity: issue.severity ?? ('error' as const),
  }));
  // Errors first: they are what stands between the author and a save.
  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return {
    spec,
    issues,
    valid: !issues.some(issue => issue.severity === 'error'),
  };
};
