/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { SlideSummary } from './SlideSummary';
import type { JSX } from 'react';
import { SlideFrame } from '../chrome/SlideFrame';
import { EditableText } from '../EditableText';
import { inline } from '../inline';
import { Metrics, stepped } from './Blocks';
import { StepIcon } from './StepIcon';
import type {
  ChartSlideSpec,
  ComparisonSlideSpec,
  FeatureShowcaseSlideSpec,
  FlowSlideSpec,
  GridSlideSpec,
  MetricsSlideSpec,
  SlideComponentProps,
  TimelineSlideSpec,
} from '../types';

/** Five products, arranged around the one substrate they share. */
export const FeatureShowcaseSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<FeatureShowcaseSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    variant="feature-showcase"
  >
    <div className="dla-feature-showcase">
      <div className="dla-feature-core">
        <div className="dla-feature-core-kicker">One shared substrate</div>
        <div className="dla-feature-core-title"><EditableText at="coreTitle" text={slide.coreTitle} /></div>
        {slide.coreDetail && (
          <div className="dla-feature-core-detail"><EditableText at="coreDetail" text={slide.coreDetail} /></div>
        )}
      </div>
      {slide.features.map((feature, position) => {
        const className = `dla-feature-card dla-feature-card--${position + 1}`;
        const body = (
          <>
            <div className="dla-feature-status"><EditableText at={['features', position, 'status']} text={feature.status} /></div>
            <div className="dla-feature-title"><EditableText at={['features', position, 'title']} text={feature.title} /></div>
            {feature.detail && <div className="dla-feature-detail"><EditableText at={['features', position, 'detail']} text={feature.detail} /></div>}
          </>
        );
        return stepped(
          feature.href ? (
            <a className={className} href={feature.href} key={feature.title}>
              {body}
            </a>
          ) : (
            <div className={className} key={feature.title}>
              {body}
            </div>
          ),
          slide.fragments,
          `${position}-${feature.title}`,
        );
      })}
      {slide.channels?.length ? (
        <div className="dla-feature-channels">
          <span>Reachable from</span>
          {slide.channels.map((channel, position) => (
            <strong key={channel}>
              <EditableText at={['channels', position]} text={channel}>
                {channel}
              </EditableText>
            </strong>
          ))}
        </div>
      ) : null}
    </div>
  </SlideFrame>
);

/**
 * A causal sequence: the product loop, a funnel, or how value compounds.
 *
 * Unlike a timeline, the stages are connected by directional arrows and do
 * not imply dates. This is the missing shape for "A leads to B leads to C".
 */
export const FlowSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<FlowSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout}
    variant="flow"
  >
    <ol
      className="dla-flow"
      style={{ '--dla-flow-columns': Math.min(slide.items.length, 5) } as never}
    >
      {slide.items.map((item, position) => {
        const key = `${position}-${item.title}`;
        return stepped(
          <li key={key} className={`dla-flow-item${item.current ? ' dla-flow-item--current' : ''}`}>
            {item.icon && <StepIcon name={item.icon} />}
            <div className="dla-flow-marker">
              {item.label !== undefined ? (
                <EditableText at={['items', position, 'label']} text={item.label}>
                  {item.label}
                </EditableText>
              ) : (
                position + 1
              )}
            </div>
            <div className="dla-flow-title"><EditableText at={['items', position, 'title']} text={item.title} /></div>
            {item.detail && <div className="dla-flow-detail"><EditableText at={['items', position, 'detail']} text={item.detail} /></div>}
          </li>,
          slide.fragments,
          key,
        );
      })}
    </ol>
  </SlideFrame>
);

/** The most cells across a grid slide, and the most cells on one. */
export const GRID_MAX_COLUMNS = 6;
export const GRID_MAX_ITEMS = 12;

/** How many cells across: the spec's, or as many as fit the items in up to five. */
export const gridColumnsOf = (slide: GridSlideSpec): number => {
  if (slide.columns) {
    return Math.min(Math.max(1, Math.round(slide.columns)), GRID_MAX_COLUMNS);
  }
  const count = slide.items.length;
  return count <= 5 ? Math.max(1, count) : Math.ceil(count / Math.ceil(count / 5));
};

/**
 * Many things of one kind, as equal cells in rows. The rows share the slide's
 * height, so ten cells in two rows of five fit; a slide with two rows or more
 * sets its words smaller (`dla-grid--dense`), and a cell never spills.
 */
export const GridSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<GridSlideSpec>): JSX.Element => {
  const columns = gridColumnsOf(slide);
  const rows = Math.ceil(slide.items.length / columns);
  // Any cell highlighted: the others step back.
  const highlighting = slide.items.some(item => item.highlight);
  return (
    <SlideFrame
      theme={theme}
      footer={footer}
      index={index}
      total={total}
      title={slide.title}
      backdrop={slide.backdrop}
      subtitle={slide.subtitle}
      layout={slide.layout}
      variant="grid"
    >
      <ul
        className={`dla-grid${rows > 1 ? ' dla-grid--dense' : ''}`}
        style={{ '--dla-grid-columns': columns, '--dla-grid-rows': rows } as never}
      >
        {slide.items.map((item, position) => {
          const key = `${position}-${item.title}`;
          const body = (
            <>
              {item.icon && <span className="dla-grid-icon">{item.icon}</span>}
              {item.kicker && <span className="dla-grid-kicker"><EditableText at={['items', position, 'kicker']} text={item.kicker} /></span>}
              <span className="dla-grid-title"><EditableText at={['items', position, 'title']} text={item.title} /></span>
              {item.body && <span className="dla-grid-body"><EditableText at={['items', position, 'body']} text={item.body} /></span>}
            </>
          );
          const className = [
            'dla-grid-item',
            item.current ? 'dla-grid-item--current' : '',
            highlighting ? (item.highlight ? 'dla-grid-item--highlight' : 'dla-grid-item--faded') : '',
            item.tone ? `dla-grid-item--tone dla-grid-item--${item.tone}` : '',
          ]
            .filter(Boolean)
            .join(' ');
          return stepped(
            <li key={key} className={className} data-highlight={highlighting ? String(Boolean(item.highlight)) : undefined} data-tone={item.tone}>
              {item.href ? (
                <a className="dla-grid-link" href={item.href}>
                  {body}
                </a>
              ) : (
                body
              )}
            </li>,
            slide.fragments,
            key,
          );
        })}
      </ul>
      <SlideSummary summary={slide.summary} />
      {slide.footnote && <p className="dla-grid-footnote"><EditableText at="footnote" text={slide.footnote} /></p>}
    </SlideFrame>
  );
};

/** The numbers, big enough to read from the back of the room. */
export const MetricsSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<MetricsSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout ?? 'centered'}
    variant="metrics"
  >
    <Metrics metrics={slide.metrics} fragments={slide.fragments} />
    <SlideSummary summary={slide.summary} />
  </SlideFrame>
);

/**
 * Us against the alternatives, one row per thing that differs.
 *
 * A boolean cell is drawn as a mark rather than the word, and `highlight`
 * names the column that is the point of the slide.
 */
export const ComparisonSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<ComparisonSlideSpec>): JSX.Element => {
  const highlighted = (column: number): string =>
    column === slide.highlight ? 'dla-comparison-highlight' : '';
  return (
    <SlideFrame
      theme={theme}
      footer={footer}
      index={index}
      total={total}
      title={slide.title}
      backdrop={slide.backdrop}
      subtitle={slide.subtitle}
      variant="comparison"
    >
      <table className="dla-comparison">
        <thead>
          <tr>
            <th />
            {slide.columns.map((column, position) => (
              <th key={`${position}-${column}`} className={highlighted(position)}>
                <EditableText at={['columns', position]} text={column} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slide.rows.map((row, position) => {
            const key = `${position}-${row.label}`;
            return stepped(
              <tr key={key}>
                <th scope="row"><EditableText at={['rows', position, 'label']} text={row.label} /></th>
                {slide.columns.map((column, cell) => {
                  const value = row.values[cell];
                  return (
                    <td key={`${cell}-${column}`} className={highlighted(cell)}>
                      {typeof value === 'boolean' ? (
                        <span className={value ? 'dla-comparison-yes' : 'dla-comparison-no'}>
                          {value ? '✓' : '—'}
                        </span>
                      ) : value === undefined ? (
                        inline('—')
                      ) : (
                        <EditableText at={['rows', position, 'values', cell]} text={value} />
                      )}
                    </td>
                  );
                })}
              </tr>,
              slide.fragments,
              key,
            );
          })}
        </tbody>
      </table>
      {slide.footnote && <p className="dla-open-footnote"><EditableText at="footnote" text={slide.footnote} /></p>}
    </SlideFrame>
  );
};

/** Where this has been and where it is going, left to right. */
export const TimelineSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<TimelineSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    variant="timeline"
  >
    <ol className="dla-timeline">
      {slide.items.map((item, position) => {
        const key = `${position}-${item.when}`;
        return stepped(
          <li
            key={key}
            className={`dla-timeline-item${item.current ? ' dla-timeline-item--current' : ''}${item.icon ? ' dla-timeline-item--icon' : ''}`}
          >
            {item.icon && <StepIcon name={item.icon} />}
            <div className="dla-timeline-when">
              <EditableText at={['items', position, 'when']} text={item.when}>
                {item.when}
              </EditableText>
            </div>
            <div className="dla-timeline-title"><EditableText at={['items', position, 'title']} text={item.title} /></div>
            {item.detail && <div className="dla-timeline-detail"><EditableText at={['items', position, 'detail']} text={item.detail} /></div>}
          </li>,
          slide.fragments,
          key,
        );
      })}
    </ol>
  </SlideFrame>
);

/**
 * Bars, drawn in CSS.
 *
 * Deliberately not a charting library: what a deck needs from a chart is the
 * shape of a comparison, and a shape is a div with a width. Anything that
 * genuinely needs axes and a legend is a picture, or the `component` hatch.
 */
export const ChartSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<ChartSlideSpec>): JSX.Element => {
  const values = slide.series.map((series) => series.value);
  // A zero floor and a positive scale, so a series of zeroes renders as empty
  // bars rather than dividing by nothing.
  const max = Math.max(slide.max ?? 0, ...values, Number.EPSILON);
  return (
    <SlideFrame
      theme={theme}
      footer={footer}
      index={index}
      total={total}
      title={slide.title}
      backdrop={slide.backdrop}
      subtitle={slide.subtitle}
      variant="chart"
    >
      <div className="dla-chart">
        {slide.series.map((series, position) => {
          const key = `${position}-${series.label}`;
          const width = Math.max(0, Math.min(1, series.value / max)) * 100;
          return stepped(
            <div className="dla-chart-row" key={key}>
              <div className="dla-chart-label"><EditableText at={['series', position, 'label']} text={series.label} /></div>
              <div className="dla-chart-track">
                <div
                  className="dla-chart-bar"
                  style={
                    {
                      width: `${width}%`,
                      '--dla-chart-bar-color': series.color,
                    } as never
                  }
                >
                  {series.display ?? series.value}
                </div>
              </div>
            </div>,
            slide.fragments,
            key,
          );
        })}
      </div>
      {slide.caption && <div className="dla-chart-caption"><EditableText at="caption" text={slide.caption} /></div>}
    </SlideFrame>
  );
};
