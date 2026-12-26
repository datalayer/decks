/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { ComponentType } from 'react';
import type { ColorPalette } from '@datalayer/primer-addons';
import type { RevealConfig, TransitionStyle } from 'reveal.js';

/**
 * The schema of a deck.
 *
 * A deck is written as data — the shape below is the YAML a deck would be if
 * it were a file, expressed in TypeScript so the compiler checks it and the
 * editor completes it. Nothing here describes how anything looks: a spec says
 * `type: 'metrics'`, never `display: grid; font-size: 64px`. What a metrics
 * slide looks like is the template's business, which is what makes the same
 * spec renderable as an investor deck, a conference talk or a sales deck by
 * changing one line.
 *
 * The layers, from content to pixels:
 *
 *   spec (this file)  ->  template  ->  slide library  ->  @revealjs/react
 */

// --- Slides ---------------------------------------------------------------

/**
 * The semantic slide types.
 *
 * Each names an *intent* — "this slide states one thing", "this slide compares
 * two things" — and every template must be able to render all of them.
 */
export type SlideType =
  | 'title'
  | 'section'
  | 'statement'
  | 'bullets'
  | 'bullets-auto'
  | 'numbered'
  | 'numbered-auto'
  | 'columns'
  | 'two-columns'
  | 'three-columns'
  | 'metrics'
  | 'artifact'
  | 'image'
  | 'screenshot'
  | 'quote'
  | 'comparison'
  | 'flow'
  | 'points'
  | 'rows'
  | 'feature-showcase'
  | 'grid'
  | 'timeline'
  | 'chart'
  | 'logos'
  | 'code'
  | 'mermaid'
  | 'component'
  | 'closing';

/**
 * How the body of a slide is arranged.
 *
 * A modifier, not a type: `two-columns` with `layout: 'wide-left'` is still a
 * two-column slide, it just gives the left column the room. Templates that do
 * not honour a layout fall back to their own default arrangement.
 */
export type SlideLayout =
  '1-column' | '2-columns' | '3-columns' | 'wide-left' | 'wide-right' | 'centered' | 'full-bleed';

/** One of the deck's own tones, as a template colours them. */
export type DeckTone = 'accent' | 'danger' | 'success' | 'warning';

/**
 * The colour of a corner ribbon: one of the deck's tones, or one of the wider
 * set a deck uses to tell its parts apart (`neutral` is the foreground).
 */
export type CornerRibbonTone = DeckTone | 'done' | 'severe' | 'sponsors' | 'neutral';

/**
 * A ribbon across a slide's top-right corner: its text, or its text and tone
 * (accent by default).
 */
export type CornerRibbonSpec = string | { text: string; tone?: CornerRibbonTone };

/**
 * How a watermark is drawn:
 * - `outline` (the default): large letters, their contour alone;
 * - `solid`: large letters, filled, faint;
 * - `stamp`: a rubber stamp, its text in a double frame;
 * - `tiled`: the text repeated over the whole slide, small;
 * - `band`: a wash across the slide from edge to edge, the text on it.
 */
export type WatermarkLook = 'outline' | 'solid' | 'stamp' | 'tiled' | 'band';

/** Where a watermark sits on the slide: its centre, or one of its corners (clear of the footer). */
export type WatermarkPosition = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * A diagonal watermark in a slide's background, behind what the slide says:
 * its text, or its text with how it looks. Text of a word or two, such as
 * `DRAFT`, `CONFIDENTIAL` or `READY`.
 */
export type WatermarkSpec =
  | string
  | {
      text?: string;
      /** `outline` when unsaid. */
      look?: WatermarkLook;
      /** One of the deck's tones; `neutral` (the foreground) when unsaid. */
      tone?: CornerRibbonTone;
      /** Degrees, counter-clockwise from the horizontal: `24` when unsaid, between -90 and 90. */
      angle?: number;
      /** From 0 to 1, in place of its look's own. */
      opacity?: number;
      /** `center` when unsaid. A `tiled` or `band` watermark covers the slide wherever it is put. */
      position?: WatermarkPosition;
    };

/** What every slide may say, whatever its type. */
export type SlideBase = {
  /** Stable identifier, used for the deck outline and for deep links. */
  id?: string;
  title?: string;
  subtitle?: string;
  /**
   * Speaker notes, on every slide type: the argument the slide is making, the
   * slide being only the evidence.
   *
   * Shown to the presenter by the reading view's *Notes* button — under the
   * deck, or over its bottom edge while presenting — and read aloud, as
   * captions, by *Play* when the host gives a voice (`DecksHost.useNarrator`).
   * Never printed: the print view draws the slides alone. Also carried to
   * Reveal as `data-notes`; its notes plugin is not registered, because it
   * opens a speaker window from an HTML file a bundled build does not serve.
   */
  notes?: string;
  /**
   * The audiences this slide is for: one key, or several (a list, or one
   * string with commas). The slide is then shown only to a reader whose link
   * names one of them (`?showOn=funding,test`), in the page, presenting and
   * in the PDF, the deck's owner included (who edits every slide from
   * `?showOn=*`). Absent, the slide is always shown. Not access control
   * (see `showOn.ts`).
   */
  showOn?: string | string[];
  layout?: SlideLayout;
  /** Slide background, as Reveal understands it (colour, gradient or image). */
  background?: string;
  backgroundImage?: string;
  transition?: TransitionStyle;
  /** Hide the deck footer on this slide — for a full-bleed image, say. */
  footer?: boolean;
  /**
   * A component (the deck's own, or one the host registered) drawn behind the slide, edge to edge.
   *
   * For the design system's hero drawings, which position themselves to fill
   * whatever box they are given. The slide's own content sits on top, so the
   * backdrop is atmosphere, not information — nothing a reader needs may be
   * only in it.
   */
  backdrop?: string;
  /** Reveal each body element in turn rather than all at once. */
  fragments?: boolean;
  /**
   * A ribbon across the slide's top-right corner, on every layout — a label
   * such as `PAIN 3`, `NEW` or `DRAFT`, read before the slide is.
   */
  cornerRibbon?: CornerRibbonSpec;
  /**
   * A diagonal watermark in this slide's background. Over the deck's
   * (`deck.watermark`): what it says here replaces what the deck says, field
   * by field, and `false` draws none on this slide.
   */
  watermark?: WatermarkSpec | false;
  /**
   * A line of steps across the slide's top edge, on every layout: where this
   * slide stands in a sequence several slides share (four questions, say, each
   * answered on its own slide). `current` is the step this slide is, from 0;
   * the steps before it are drawn done, and with no `current` all of them are.
   */
  trail?: SlideTrailSpec;
  /**
   * Draws the slide's accent in one of the ribbon's tones: what the slide
   * draws in the accent (rules, markers, frames, a component's boxes) takes
   * the colour of the part of the deck it belongs to.
   */
  accentTone?: CornerRibbonTone;
};

/** A slide's trail: its steps, each a word and an optional line under it, and which one the slide is. */
export type SlideTrailSpec = {
  steps: (string | { title: string; line?: string })[];
  current?: number;
};

/** A block of content, used wherever a slide holds more than one thing. */
export type BlockSpec =
  | { type: 'text'; content: string }
  | { type: 'bullets'; items: string[]; icon?: BulletIcon }
  /** Points led by their number: steps in order. */
  | { type: 'numbered'; items: string[] }
  | {
      type: 'image';
      src: string;
      alt?: string;
      caption?: string;
      fit?: 'contain' | 'cover';
    }
  | {
      type: 'code';
      code: string;
      language?: string;
      lineNumbers?: boolean | string;
      caption?: string;
    }
  | { type: 'mermaid'; diagram: string; caption?: string }
  | { type: 'metrics'; metrics: MetricSpec[] }
  | { type: 'component'; component: string; props?: Record<string, unknown> }
  /** Several blocks, one above the other — a picture and the words under it. */
  | { type: 'stack'; blocks: BlockSpec[] };

/** The mark in front of a bullet. `none` gives a plain list of lines. */
export type BulletIcon = 'dot' | 'check' | 'arrow' | 'none';

/** The mark beside a metric's value, from a closed set: what the number counts. */
export type MetricIcon = 'star' | 'download';

export type MetricSpec = {
  value: string;
  label: string;
  detail?: string;
  /** A mark beside the value: a star for stars, a download for downloads. */
  icon?: MetricIcon;
};

export type ColumnSpec = BlockSpec & {
  /** A heading above the column, when the column is a thing of its own. */
  heading?: string;
};

export type TimelineItemSpec = {
  /** An icon over the step, to illustrate it: an Octicon's name from `STEP_ICONS` (`cloud`, `people`…), or an emoji. */
  icon?: string;
  /** When — a year, a quarter, a step number. */
  when: string;
  title: string;
  detail?: string;
  /** Marks the step the story is at now. */
  current?: boolean;
};

export type FlowItemSpec = {
  /** An icon over the stage, to illustrate it: an Octicon's name from `STEP_ICONS` (`cloud`, `people`…), or an emoji. */
  icon?: string;
  /** A compact step marker such as "01", "LAND", or "CI". */
  label?: string;
  title: string;
  detail?: string;
  /** Emphasises the step where value is captured or the customer is today. */
  current?: boolean;
};

export type PointItemSpec = {
  /** An icon over the point, to illustrate it: an Octicon's name from `STEP_ICONS` (`cloud`, `people`…), or an emoji. */
  icon?: string;
  /** What leads the point, set large: a number, or a word such as "LAND". Its position when unsaid; `''` draws none. */
  marker?: string;
  title: string;
  /** One sentence under the title. */
  detail?: string;
  /** A short line under the point, in small capitals: where it comes from, what it applies to. */
  tag?: string;
  /** Emphasises the one point the slide is about. */
  current?: boolean;
  /** Draws the point's rule and marker in one of the deck's tones. */
  tone?: DeckTone;
};

export type RowItemSpec = {
  /** What the row is about, in front of it: a name, a question, a step. */
  label?: string;
  title: string;
  /** A few words after the title, in the muted colour. */
  detail?: string;
  /** A short status at the end of the row: "Live", "To record", "Product · Billing". */
  status?: string;
  /** The colour of the status, from the deck's tones; muted when unsaid. */
  tone?: DeckTone;
  /** Emphasises the one row the slide is about. */
  current?: boolean;
};

export type FeatureShowcaseItemSpec = {
  title: string;
  status: string;
  href?: string;
  detail?: string;
};

export type GridItemSpec = {
  title: string;
  /** A line over the title: what the cell answers, its category, its status. */
  kicker?: string;
  /** A sentence or two under the title. */
  body?: string;
  /** A short mark in the corner badge: a step number, a symbol, an emoji. */
  icon?: string;
  href?: string;
  /** Emphasises the one cell that is the point of the slide. */
  current?: boolean;
  /**
   * Picks this cell out of the grid: as soon as one cell of a slide is
   * highlighted, the cells that are not are drawn faded and greyed, and the
   * highlighted ones in full with an accent frame — "of these eight, these
   * two". On screen and in the PDF alike.
   */
  highlight?: boolean;
  /**
   * Draws this cell in one of the deck's tones — a frame and a wash — to
   * draw the eye to it while every other cell stays as it is (unlike
   * `highlight`, which fades the rest).
   */
  tone?: DeckTone;
};

export type ComparisonRowSpec = {
  label: string;
  /** One cell per column of the comparison, in the columns' own order. */
  values: Array<string | boolean>;
};

export type ChartSeriesSpec = {
  label: string;
  value: number;
  /** Overrides the accent, for the one bar that is the point of the chart. */
  color?: string;
  /** What to print on the bar; defaults to the value itself. */
  display?: string;
};

export type LogoSpec = {
  name: string;
  /** An image, when there is one; otherwise the name is set as a wordmark. */
  src?: string;
  href?: string;
};

export type TitleSlideSpec = SlideBase & {
  type: 'title';
  title: string;
  /** A line under the title — the date, the venue, the audience. */
  meta?: string;
  /**
   * A component (the deck's own, or the host's) beside the title — the marks of the two parties,
   * on a deck that is about a partnership.
   */
  visual?: string;
  visualProps?: Record<string, unknown>;
};

export type SectionSlideSpec = SlideBase & { type: 'section'; title: string };

export type StatementSlideSpec = SlideBase & {
  type: 'statement';
  /** The one sentence the slide exists to make; a newline starts a line of its own. */
  statement: string;
  attribution?: string;
};

/**
 * A title and points under it. `numbered` leads each point by its number
 * (1, 2, 3…) instead of a mark. The `-auto` kinds (*Bullets auto*,
 * *Numbered auto*) spread the points over the slide's height: the
 * space between them grows with fewer points and shrinks with more.
 */
export type BulletsSlideSpec = SlideBase & {
  type: 'bullets' | 'bullets-auto' | 'numbered' | 'numbered-auto';
  items: string[];
  icon?: BulletIcon;
};

/** How a slide's summary reads: its colour, from the deck's theme. */
export type SlideSummaryVariant = 'default' | 'accent' | 'success' | 'warning' | 'danger';

/**
 * A summary under a slide's columns or grid, spanning them: the one sentence the
 * slide leaves behind, in a box coloured by its variant.
 */
export type SlideSummarySpec = {
  text: string;
  /** `default` when unsaid. */
  variant?: SlideSummaryVariant;
};

export type ColumnsSlideSpec = SlideBase & {
  type: 'columns' | 'two-columns' | 'three-columns';
  /** A box under the columns, spanning them. */
  summary?: SlideSummarySpec;
  /** The columns, in reading order. */
  columns?: ColumnSpec[];
  /** The two-column spelling, which reads better for exactly two. */
  left?: ColumnSpec;
  right?: ColumnSpec;
};

export type MetricsSlideSpec = SlideBase & {
  type: 'metrics';
  metrics: MetricSpec[];
  /** A box under the numbers, spanning them: what they leave out, a `warning` flash. */
  summary?: SlideSummarySpec;
};

/** The visual evidence on an artifact slide: a file now, or a component (the deck's own, or the host's). */
export type ArtifactVisualSpec =
  | {
      src: string;
      component?: never;
      props?: never;
      alt?: string;
      caption?: string;
      fit?: 'contain' | 'cover';
    }
  | {
      component: string;
      props?: Record<string, unknown>;
      src?: never;
      alt?: string;
      caption?: string;
      fit?: never;
    };

/** A product capture with the few callouts an audience should notice. */
export type ArtifactSlideSpec = SlideBase & {
  type: 'artifact';
  title: string;
  visual: ArtifactVisualSpec;
  items?: string[];
  icon?: BulletIcon;
};

export type ImageSlideSpec = SlideBase & {
  type: 'image' | 'screenshot';
  src: string;
  alt?: string;
  caption?: string;
  fit?: 'contain' | 'cover';
};

export type QuoteSlideSpec = SlideBase & {
  type: 'quote';
  quote: string;
  author?: string;
  role?: string;
};

export type ComparisonSlideSpec = SlideBase & {
  type: 'comparison';
  /** The headers of the things being compared. */
  columns: string[];
  rows: ComparisonRowSpec[];
  /** Index of the column to highlight — ours, usually. */
  highlight?: number;
  /** A line under the table: its scope, a caveat, the risk it leaves open. */
  footnote?: string;
};

export type TimelineSlideSpec = SlideBase & {
  type: 'timeline';
  items: TimelineItemSpec[];
};

export type FlowSlideSpec = SlideBase & {
  type: 'flow';
  /** Three to five stages read best across a 16:9 slide. */
  items: FlowItemSpec[];
};

/**
 * Two to five points side by side, with no cell around them: a rule, a large
 * marker, a title and one sentence each. For the few things a slide says in
 * parallel, when a grid's boxes would weigh more than its words.
 */
export type PointsSlideSpec = SlideBase & {
  type: 'points';
  items: PointItemSpec[];
  /** A box under the points, spanning them. */
  summary?: SlideSummarySpec;
  /** A line under the points: a source, a scope, a caveat. */
  footnote?: string;
  /** Under the footnote: a few partners' marks in a row, after a line saying what they are partners for. */
  partners?: { label?: string; logos: LogoSpec[] };
};

/**
 * A ledger: one line per thing, read across, with a hairline between lines and
 * no cell. Each row is a label, what is said of it and a status at its end.
 * Up to seven read on one 16:9 slide.
 */
export type RowsSlideSpec = SlideBase & {
  type: 'rows';
  items: RowItemSpec[];
  /** A box under the rows, spanning them. */
  summary?: SlideSummarySpec;
  /** A line under the rows: a source, a scope, a caveat. */
  footnote?: string;
};

/** Five capabilities orbiting the one substrate they share. */
export type FeatureShowcaseSlideSpec = SlideBase & {
  type: 'feature-showcase';
  title: string;
  coreTitle: string;
  coreDetail?: string;
  features: FeatureShowcaseItemSpec[];
  channels?: string[];
};

/**
 * Many things of one kind, as equal cells in rows: the features of a product,
 * the members of a team, the cases of a catalogue. Up to ten read on one 16:9
 * slide — two rows of five — before the words get too small.
 */
export type GridSlideSpec = SlideBase & {
  type: 'grid';
  /** A box under the cells, spanning them, above the footnote. */
  summary?: SlideSummarySpec;
  /** Cells across; defaults to as many as fit the items in up to five. */
  columns?: number;
  items: GridItemSpec[];
  /** A line under the grid: its source, its scope or its date. */
  footnote?: string;
};

export type ChartSlideSpec = SlideBase & {
  type: 'chart';
  /** Bars, drawn in CSS: a deck chart is a shape, not a visualisation. */
  chart?: 'bars' | 'columns';
  series: ChartSeriesSpec[];
  /** The top of the scale; defaults to the largest value. */
  max?: number;
  caption?: string;
};

export type LogosSlideSpec = SlideBase & { type: 'logos'; logos: LogoSpec[] };

export type CodeSlideSpec = SlideBase & {
  type: 'code';
  code: string;
  language?: string;
  lineNumbers?: boolean | string;
  caption?: string;
};

/** A Mermaid diagram compiled to SVG in the browser. */
export type MermaidSlideSpec = SlideBase & {
  type: 'mermaid';
  /** Mermaid source, such as `flowchart LR\n  A --> B`. */
  diagram: string;
  caption?: string;
};

/**
 * The escape hatch: an arbitrary React component, by name.
 *
 * By name and not by reference, so a spec stays data. The name is one of the
 * deck's own `components` (code the deck carries, drawn in a sandboxed
 * frame), or one the host registered (`registerDeckComponents`); the deck's
 * own comes first.
 */
export type ComponentSlideSpec = SlideBase & {
  type: 'component';
  component: string;
  props?: Record<string, unknown>;
};

/** The deliberate last frame: gratitude, invitation, and a way to continue. */
export type ClosingSlideSpec = SlideBase & {
  type: 'closing';
  title: string;
  cta?: string;
  /** Where the call to action goes: with it, the `cta` is a button that opens this address in a new tab. */
  ctaHref?: string;
  contact?: string;
};

export type SlideSpec =
  | TitleSlideSpec
  | SectionSlideSpec
  | StatementSlideSpec
  | BulletsSlideSpec
  | ColumnsSlideSpec
  | MetricsSlideSpec
  | ArtifactSlideSpec
  | ImageSlideSpec
  | QuoteSlideSpec
  | ComparisonSlideSpec
  | FlowSlideSpec
  | PointsSlideSpec
  | RowsSlideSpec
  | FeatureShowcaseSlideSpec
  | GridSlideSpec
  | TimelineSlideSpec
  | ChartSlideSpec
  | LogosSlideSpec
  | CodeSlideSpec
  | MermaidSlideSpec
  | ComponentSlideSpec
  | ClosingSlideSpec;

// --- Decks ----------------------------------------------------------------

export type DeckMeta = {
  title: string;
  subtitle?: string;
  /**
   * What the deck is about, in a sentence or two: on its card in the list of
   * decks and in what the deck tools answer, never on a slide.
   */
  description?: string;
  /**
   * One emoji for the deck, drawn beside its title where decks are listed:
   * `🚀`, `💊`. A single emoji, not words.
   */
  emoji?: string;
  /**
   * The deck's icon, by its Octicon name from `STEP_ICONS` (`rocket`,
   * `shield-check`, `stack`…), drawn by `DeckIcon` on its card and in the
   * list of decks.
   */
  icon?: string;
  /** The name of a template in `deckTemplates`. */
  template: string;
  transition?: TransitionStyle;
  /** Overrides for the footer the template defines. */
  footer?: Partial<DeckFooterSpec>;
  /** Anything Reveal takes, for the deck that needs one thing changed. */
  config?: Omit<RevealConfig, 'plugins'>;
  /** Who may read it. Absent means anyone with the address. */
  access?: DeckAccessSpec;
  /**
   * The theme variant to draw the deck — and the page around it — in.
   *
   * One of the application's own: `datalayer`, `matrix`, `ivory`, `sun`, and
   * the rest. Absent means the reader's own theme, which is the right default:
   * a deck is a view of the application and should look like the rest of it
   * unless it has a reason not to.
   *
   * The override lasts exactly as long as the deck is on screen. It is never
   * written to the reader's preference, so leaving the deck — or closing the
   * tab on it — gives them their own theme back untouched.
   */
  theme?: string;
  /** The colour mode to draw it in: `light`, `dark`, or `auto`. */
  colorMode?: 'light' | 'dark' | 'auto';
  /**
   * A diagonal watermark in the background of every slide. A slide changes it
   * with its own `watermark`, or turns it off with `watermark: false`.
   */
  watermark?: WatermarkSpec;
};

/**
 * Who may read a deck.
 *
 * Both of these are DOORMATS, not locks, and the distinction matters enough to
 * write down: a deck is a bundle of JavaScript served to the browser, so its
 * text and its password are readable by anyone willing to open the network
 * tab. They keep a link from being idly forwarded and opened; they do not keep
 * a determined reader out. A deck that must not be read by the wrong person
 * needs a server that refuses to send it, which is a different thing from
 * this.
 */
export type DeckAccessSpec = {
  /**
   * A shared password the reader types once.
   *
   * Also accepted as `?deckPassword=…` on the address, so a link can be sent
   * ready to open; the parameter is taken off the URL once it has been used,
   * so it is not left in the history or in the next link the reader copies.
   * A correct password is remembered in a cookie, per deck.
   */
  password?: string;
  /**
   * Whether the reader has to be signed in.
   *
   * An anonymous reader is shown the way in rather than the deck.
   */
  authenticated?: boolean;
};

export type DeckFooterSpec = {
  /** Draw the footer at all. */
  enabled: boolean;
  /** The Datalayer lines-and-wordmark logo, bottom left. */
  logo: boolean;
  /** Where the logo links to. */
  href: string;
  /** The name in the copyright line. */
  holder: string;
  /**
   * The first year of the copyright range. The last is always the current
   * year, which is read at render time rather than written into a spec, so a
   * deck reused next year does not date itself.
   */
  since?: number;
  /** Print `3 / 17` at the bottom right. */
  slideNumbers: boolean;
  /** A line of text between the logo and the copyright. */
  note?: string;
};

/**
 * A React component the deck carries as code.
 *
 * A slide names a component (`type: 'component'`, a column or block of
 * `type: 'component'`, a title's or an artifact's `visual`, a `backdrop`);
 * the name is looked up in the deck's own `components` first, then in what
 * the host registered (`registerDeckComponents`). A component of the deck
 * travels with it: exported, imported, stored and shared, it is drawn
 * wherever the deck is.
 *
 * Its code never runs in the page that shows the deck: it is compiled and
 * drawn inside a sandboxed frame with no network (`deckComponents/`), and
 * may import only what `COMPONENT_IMPORT_SURFACE` lists.
 */
export type DeckComponentSpec = {
  /** What slides name it by: a React component's name, such as `RevenueChart`. Unique in the deck. */
  name: string;
  /** Its source, TSX: one module whose default export is the component. */
  code: string;
  /** What it draws, in a sentence: for the editor's list and for an agent reading the deck. */
  description?: string;
  /** Example props (JSON data), drawn by the editor's preview when a slide gives none. */
  props?: Record<string, unknown>;
};

export type DeckSpec = {
  deck: DeckMeta;
  slides: SlideSpec[];
  /** The React components the deck carries as code, which its slides name. */
  components?: DeckComponentSpec[];
};

// --- Templates ------------------------------------------------------------

/**
 * The visual identity of a deck, as tokens.
 *
 * These become CSS custom properties on the deck root — `--dla-deck-accent`
 * and friends — which is how a slide component stays template-agnostic: it
 * spends a token and never knows which template funded it.
 *
 * Every value is a CSS colour *expression*, so a token may just as well be
 * `var(--fgColor-default)`. That is not a detail: a deck is a view of the
 * application, sitting under the same header as everything else, and a deck
 * that ignored the theme the reader picked would look like a foreign object
 * on the page. The templates that follow the application say so in `var()`;
 * the templates that are their own thing name their colours outright.
 */
export type DeckTheme = {
  /**
   * Which end of the scale this template's own colours sit at.
   *
   * Only used for the things that cannot be expressed as a token — the
   * `color-scheme` of form controls and scrollbars inside the deck. A
   * template that follows the application leaves it `'inherit'`.
   */
  colorScheme: 'light' | 'dark' | 'inherit';
  fontFamily: string;
  fontFamilyMono: string;
  /** The page behind the slides. */
  background: string;
  /** A second surface, for cards and panels laid on the background. */
  surface: string;
  foreground: string;
  /** Secondary text: captions, labels, the footer. */
  muted: string;
  accent: string;
  /** A wash of the accent, for fills behind text. */
  accentSoft: string;
  /** What is legible *on* the accent. */
  accentContrast: string;
  border: string;
  /** Behind a code block, which wants to sit apart from the slide. */
  codeBackground: string;
  /** Under a screenshot, to lift it off the slide. */
  shadow: string;
  /** What a spec that does not add up is drawn in. */
  danger: string;
  /** What a spec draws on to mean progress, growth, or "this is working". */
  success: string;
  /** What a spec draws on to mean caution: a step forward that is not there yet. */
  warning: string;
  /** A fourth, fifth and sixth tone, for a ribbon that tells a deck's parts apart. */
  done: string;
  severe: string;
  sponsors: string;
  /**
   * Syntax colours for code slides.
   *
   * Written here rather than imported from one of Reveal's highlight themes:
   * those are stylesheets of literal colours that would sit in the page for
   * as long as the tab is open, contradict every template but the one they
   * happen to suit, and — being scoped to `.hljs` rather than to the deck —
   * reach code blocks that are not on a slide at all.
   */
  code: {
    keyword: string;
    string: string;
    comment: string;
    number: string;
    /** Function and type names. */
    name: string;
  };
  /** Titles, in the deck's 1280x720 coordinate space. */
  titleSize: string;
  headingSize: string;
  bodySize: string;
  headingWeight: number;
  /**
   * How the Datalayer logo is drawn.
   *
   * Left empty by the templates that follow the application: the logo reads
   * the theme store itself and comes out right in all eight variants. Only a
   * template with a palette of its own has to say.
   */
  logo: {
    inverse?: boolean;
    colored?: boolean;
    primaryColor?: string;
    secondaryColor?: string;
    textColor?: string;
  };
};

/** What the application is wearing, when a template wants to know. */
export type DeckThemeContext = {
  palette: ColorPalette;
  colorMode: 'light' | 'dark';
};

/**
 * A template's theme: fixed, or asked for at render time.
 *
 * The function form is what lets a template say "the application's accent,
 * whichever of the eight themes is on" without hard-coding eight palettes.
 */
export type DeckThemeResolver = DeckTheme | ((context: DeckThemeContext) => DeckTheme);

/** What a slide component is handed. */
export type SlideComponentProps<S extends SlideSpec = SlideSpec> = {
  slide: S;
  template: DeckTemplate;
  /**
   * The template's theme, already resolved against the application's — so a
   * slide component never has to know that a theme can be a function.
   */
  theme: DeckTheme;
  /**
   * The footer as it applies to *this* slide — the template's, with the deck's
   * overrides on top, and `null` when the slide turned it off. Resolved once
   * by the renderer so no slide component has to know the precedence.
   */
  footer: DeckFooterSpec | null;
  /** 1-based, over the whole deck. */
  index: number;
  total: number;
};

export type SlideComponent = ComponentType<SlideComponentProps<any>>;

export type DeckTemplate = {
  /** The name a spec refers to it by. */
  name: string;
  label: string;
  description: string;
  theme: DeckThemeResolver;
  footer: DeckFooterSpec;
  /**
   * Per-type overrides of the slide library.
   *
   * A template that wants its title slides drawn differently names a
   * component here; every type it leaves out falls back to the default
   * library, so a template is a few tokens and the handful of slides it
   * genuinely wants its own version of.
   */
  layouts?: Partial<Record<SlideType, SlideComponent>>;
  /** Reveal options this template implies, e.g. a slower transition. */
  config?: Omit<RevealConfig, 'plugins'>;
};
