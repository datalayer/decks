/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, ReactElement } from 'react';
import { Code, Fragment } from '@revealjs/react';
import { DownloadIcon, StarIcon } from '@primer/octicons-react';
import { NamedDeckComponent } from '../deckComponents/DeckComponentsContext';
import type { FrameFit } from '../deckComponents/protocol';
import { EditableText, TextEditScope } from '../EditableText';
import type { SpecPath } from '../textEdit';
import { paragraphs } from '../inline';
import type { BlockSpec, BulletIcon, ColumnSpec, MetricIcon, MetricSpec } from '../types';

const MARKS: Record<Exclude<BulletIcon, 'none'>, string> = {
  dot: '●',
  check: '✓',
  arrow: '→',
};

/**
 * Reveal one element at a time, or all at once.
 *
 * A spec asks for stepping with `fragments: true` on the slide; which elements
 * step is the slide type's decision, not the spec's, which is why this is a
 * helper here rather than a field in the schema.
 */
export const stepped = (
  element: ReactElement,
  fragments: boolean | undefined,
  key: string,
): ReactElement =>
  fragments ? (
    <Fragment key={key} animation="fade-up" asChild>
      {element}
    </Fragment>
  ) : (
    element
  );

type BulletsProps = {
  items: string[];
  icon?: BulletIcon;
  fragments?: boolean;
  /** Each point led by its number (1, 2, 3…) in an ordered list; `icon` is then not drawn. */
  numbered?: boolean;
};

export const Bullets = ({
  items,
  icon = 'dot',
  fragments,
  numbered,
}: BulletsProps): JSX.Element => {
  const List = numbered ? 'ol' : 'ul';
  return (
    // A list with no marks is a plain list of lines — a set of names, say —
    // and reads as one at a tighter pitch than points with marks in front.
    <List
      className={
        numbered ? 'dla-bullets dla-bullets--numbered' : icon === 'none' ? 'dla-bullets dla-bullets--plain' : 'dla-bullets'
      }
    >
      {items.map((item, position) => {
        const key = `${position}-${item.slice(0, 24)}`;
        return stepped(
          <li key={key}>
            {numbered ? (
              <span className="dla-bullet-mark dla-bullet-mark--number" aria-hidden>
                {position + 1}
              </span>
            ) : (
              icon !== 'none' && (
                <span className={`dla-bullet-mark dla-bullet-mark--${icon}`} aria-hidden>
                  {MARKS[icon]}
                </span>
              )
            )}
            <span><EditableText at={['items', position]} text={item} /></span>
          </li>,
          fragments,
          key,
        );
      })}
    </List>
  );
};

type MetricsProps = { metrics: MetricSpec[]; fragments?: boolean };

/** Each mark of `MetricIcon`, at the value's size. */
const METRIC_ICONS: Record<MetricIcon, JSX.Element> = {
  star: <StarIcon size={40} />,
  download: <DownloadIcon size={40} />,
};

export const Metrics = ({ metrics, fragments }: MetricsProps): JSX.Element => (
  <div
    className="dla-metrics"
    // Four across is the most that stays readable at 1280 wide; past that the
    // grid wraps rather than shrinking the numbers into illegibility.
    style={{ '--dla-metrics-columns': Math.min(metrics.length, 4) } as never}
  >
    {metrics.map((metric, position) => {
      const key = `${position}-${metric.label}`;
      return stepped(
        <div className="dla-metric" key={key}>
          <div className="dla-metric-value">
            {metric.icon && (
              <span className="dla-metric-icon" data-metric-icon={metric.icon} aria-hidden="true">
                {METRIC_ICONS[metric.icon]}
              </span>
            )}
            <EditableText at={['metrics', position, 'value']} text={metric.value}>
              {metric.value}
            </EditableText>
          </div>
          <div className="dla-metric-label"><EditableText at={['metrics', position, 'label']} text={metric.label} /></div>
          {metric.detail && (
            <div className="dla-metric-detail"><EditableText at={['metrics', position, 'detail']} text={metric.detail} /></div>
          )}
        </div>,
        fragments,
        key,
      );
    })}
  </div>
);

type CodeBlockProps = {
  code: string;
  language?: string;
  lineNumbers?: boolean | string;
  caption?: string;
};

export const CodeBlock = ({
  code,
  language = 'python',
  lineNumbers,
  caption,
}: CodeBlockProps): JSX.Element => (
  <div className="dla-code">
    <Code language={language} lineNumbers={lineNumbers} trim>
      {code}
    </Code>
    {caption && <div className="dla-code-caption"><EditableText at="caption" text={caption} /></div>}
  </div>
);

type MermaidDiagramProps = { diagram: string; caption?: string };
let mermaidRenderSequence = 0;

/**
 * Compile Mermaid source after the slide reaches the browser.
 *
 * Mermaid is loaded lazily: deck rendering remains safe in server-side and
 * build-time contexts, while the generated SVG still becomes ordinary slide
 * markup that Reveal can scale and print. `strict` is important here because
 * diagram source may have arrived from a YAML file or an agent.
 */
/**
 * A CSS colour as Mermaid can read it: `#rrggbb`. Whatever the browser
 * accepts (`color-mix()`, `oklch()`, a colour with alpha) is painted on a
 * one-pixel canvas over `under`, and the pixel read back; a value the browser
 * refuses, or no canvas, leaves the value as it is.
 */
export function solidColor(value: string, under: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return value;
  }
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const context = canvas?.getContext?.('2d', { willReadFrequently: true });
  if (!canvas || !context) {
    return value;
  }
  canvas.width = 1;
  canvas.height = 1;
  context.fillStyle = under;
  context.fillRect(0, 0, 1, 1);
  const before = context.fillStyle;
  context.fillStyle = value;
  if (context.fillStyle === before && value.trim() !== under.trim()) {
    // Refused: the canvas kept its previous style.
    return value;
  }
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
}

export const MermaidDiagram = ({ diagram, caption }: MermaidDiagramProps): JSX.Element => {
  const target = useRef<HTMLDivElement>(null);
  const reactId = useId();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    const element = target.current;
    if (!element) {
      return undefined;
    }

    element.replaceChildren();
    setError(undefined);
    const render = async (): Promise<void> => {
      const { default: mermaid } = await import('mermaid');
      const styles = getComputedStyle(element);
      const token = (name: string, fallback: string): string =>
        styles.getPropertyValue(name).trim() || fallback;
      const background = solidColor(token('--dla-deck-background', '#ffffff'), '#ffffff');
      // Mermaid parses hex, rgb and hsl only: a theme's `color-mix()` or `var()`
      // is resolved by the browser to a solid colour first, over the background.
      const colour = (name: string, fallback: string): string =>
        solidColor(token(name, fallback), background);
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: token('--dla-deck-font', 'system-ui, sans-serif'),
        themeVariables: {
          background,
          primaryColor: colour('--dla-deck-surface', '#f6f8fa'),
          primaryTextColor: colour('--dla-deck-foreground', '#1f2328'),
          primaryBorderColor: colour('--dla-deck-border', '#d0d7de'),
          lineColor: colour('--dla-deck-muted', '#59636e'),
          secondaryColor: colour('--dla-deck-accent-soft', '#ddf4ff'),
          tertiaryColor: background,
        },
      });
      // StrictMode may start the effect twice before the first render settles;
      // Mermaid uses this id for temporary DOM, so every attempt needs its own.
      const id =
        `dla-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-` +
        `${++mermaidRenderSequence}`;
      const result = await mermaid.render(id, diagram);
      if (!active || !target.current) {
        return;
      }
      target.current.innerHTML = result.svg;
      result.bindFunctions?.(target.current);
    };

    void render().catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    });
    return () => {
      active = false;
      element.replaceChildren();
    };
  }, [diagram, reactId]);

  return (
    <figure className="dla-mermaid">
      <div
        ref={target}
        className={`dla-mermaid-svg${error ? ' dla-mermaid-svg--hidden' : ''}`}
        role="img"
        aria-label="Diagram"
      />
      {error && (
        <div className="dla-slide-error">Mermaid could not render this diagram: {error}</div>
      )}
      {caption && <figcaption><EditableText at="caption" text={caption} /></figcaption>}
    </figure>
  );
};

/**
 * A component named by a spec, or a visible complaint that it does not exist.
 *
 * The name is the deck's own component (code it carries, drawn in a
 * sandboxed frame) or one the host registered, the deck's first
 * (`NamedDeckComponent`). The complaint is on the slide rather than in the
 * console because a deck is usually being fixed minutes before it is
 * presented, and a blank column is not a symptom anyone reads as "nobody has
 * a component of that name".
 */
export const NamedComponent = ({
  name,
  props,
  fit,
}: {
  name: string;
  props?: Record<string, unknown>;
  /** How a component of the deck is fitted in its frame. */
  fit?: FrameFit;
}): JSX.Element => (
  <NamedDeckComponent
    name={name}
    props={props}
    fit={fit}
    unknown={
      <div className="dla-slide-error">
        Unknown component <code>{name}</code>: the deck carries no component of that name and this host registered
        none.
      </div>
    }
  />
);

export const Block = ({
  block,
  fragments,
}: {
  block: BlockSpec;
  fragments?: boolean;
}): JSX.Element => {
  switch (block.type) {
    case 'text':
      return (
        <EditableText at="content" text={block.content} multiline block>
          {paragraphs(block.content)}
        </EditableText>
      );
    case 'bullets':
      return <Bullets items={block.items} icon={block.icon} fragments={fragments} />;
    case 'numbered':
      return <Bullets items={block.items} numbered fragments={fragments} />;
    case 'metrics':
      return <Metrics metrics={block.metrics} fragments={fragments} />;
    case 'code':
      return (
        <CodeBlock
          code={block.code}
          language={block.language}
          lineNumbers={block.lineNumbers}
          caption={block.caption}
        />
      );
    case 'mermaid':
      return <MermaidDiagram diagram={block.diagram} caption={block.caption} />;
    case 'image':
      return (
        <figure className={`dla-figure${block.fit === 'cover' ? ' dla-figure--cover' : ''}`}>
          <img src={block.src} alt={block.alt ?? ''} />
          {block.caption && <figcaption><EditableText at="caption" text={block.caption} /></figcaption>}
        </figure>
      );
    case 'component':
      return <NamedComponent name={block.component} props={block.props} />;
    case 'stack':
      return (
        <div className="dla-stack">
          {block.blocks.map((inner, position) => (
            <TextEditScope key={`${position}-${inner.type}`} at={['blocks', position]}>
              <Block block={inner} fragments={fragments} />
            </TextEditScope>
          ))}
        </div>
      );
    default:
      return (
        <div className="dla-slide-error">
          Unknown block type <code>{(block as { type: string }).type}</code>.
        </div>
      );
  }
};

/**
 * `className` is forwarded because `stepped` reveals a column by cloning it
 * with Reveal's `fragment` class on top; a component that swallowed the prop
 * would silently never step.
 */
export const Column = ({
  column,
  className,
  fragments,
  at,
}: {
  column: ColumnSpec;
  className?: string;
  fragments?: boolean;
  /** Where the column sits in its slide (`['columns', 1]`, `['left']`), for its texts to be edited in place. */
  at?: SpecPath;
}): JSX.Element => (
  <div className={className ? `dla-column ${className}` : 'dla-column'}>
    <TextEditScope at={at ?? []}>
      {column.heading && <div className="dla-column-heading"><EditableText at="heading" text={column.heading} /></div>}
      <Block block={column} fragments={fragments} />
    </TextEditScope>
  </div>
);
