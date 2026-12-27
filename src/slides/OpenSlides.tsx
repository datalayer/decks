/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The open layouts: lists drawn with rules and type, and no cell around an
 * item. `points` sets a few things side by side, `rows` one under another.
 *
 * @module slides/OpenSlides
 */

import { StepIcon } from './StepIcon';
import type { JSX } from 'react';
import { SlideFrame } from '../chrome/SlideFrame';
import { EditableText } from '../EditableText';
import { stepped } from './Blocks';
import { SlideSummary } from './SlideSummary';
import type { PointsSlideSpec, RowsSlideSpec, SlideComponentProps } from '../types';

/** As many points as read side by side on a 16:9 slide. */
export const POINTS_MAX_ITEMS = 5;

/** As many rows as read on a 16:9 slide. */
export const ROWS_MAX_ITEMS = 7;

/** From this many rows, the rows share the height the slide has left: none runs under the footer. */
export const ROWS_FIT_ITEMS = 6;

/** Two to five points side by side: a rule, a marker, a title, a sentence. */
export const PointsSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<PointsSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout}
    variant="points"
  >
    <ol
      className={`dla-points${slide.items.length > 3 ? ' dla-points--dense' : ''}`}
      style={{ '--dla-points-columns': Math.min(Math.max(slide.items.length, 1), POINTS_MAX_ITEMS) } as never}
    >
      {slide.items.map((item, position) => {
        const key = `${position}-${item.title}`;
        const className = [
          'dla-point',
          item.current ? 'dla-point--current' : '',
          item.tone ? `dla-point--${item.tone}` : '',
        ]
          .filter(Boolean)
          .join(' ');
        return stepped(
          <li key={key} className={className} data-tone={item.tone}>
            {item.icon && <StepIcon name={item.icon} size={36} />}
            {item.marker !== '' && !(item.icon && item.marker === undefined) && (
              <div className="dla-point-marker">{item.marker ?? position + 1}</div>
            )}
            <div className="dla-point-title"><EditableText at={['items', position, 'title']} text={item.title} /></div>
            {item.detail && <div className="dla-point-detail"><EditableText at={['items', position, 'detail']} text={item.detail} /></div>}
            {item.tag && <div className="dla-point-tag"><EditableText at={['items', position, 'tag']} text={item.tag} /></div>}
          </li>,
          slide.fragments,
          key,
        );
      })}
    </ol>
    <SlideSummary summary={slide.summary} />
    {slide.footnote && <p className="dla-open-footnote"><EditableText at="footnote" text={slide.footnote} /></p>}
    {slide.partners && slide.partners.logos.length > 0 && (
      <div className="dla-open-partners">
        {slide.partners.label && <span className="dla-open-partners-label"><EditableText at={['partners', 'label']} text={slide.partners.label} /></span>}
        {slide.partners.logos.map(logo => {
          const mark = logo.src ? <img src={logo.src} alt={logo.name} /> : <span>{logo.name}</span>;
          return logo.href ? (
            <a key={logo.name} className="dla-open-partner" href={logo.href} target="_blank" rel="noopener noreferrer">
              {mark}
            </a>
          ) : (
            <span key={logo.name} className="dla-open-partner">
              {mark}
            </span>
          );
        })}
      </div>
    )}
  </SlideFrame>
);

/** A ledger: a label, what is said of it and a status, one line per thing. */
export const RowsSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<RowsSlideSpec>): JSX.Element => {
  // A column is drawn only when a row uses it, so the titles take the room.
  const labelled = slide.items.some(item => item.label);
  const statused = slide.items.some(item => item.status);
  // Many rows are scaled to the height left for them, by how many they are and whether they carry a sentence.
  const fit = slide.items.length >= ROWS_FIT_ITEMS;
  const detailed = slide.items.some(item => item.detail);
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
      variant="rows"
    >
      <ul
        className={[
          'dla-rows',
          labelled ? 'dla-rows--labelled' : '',
          statused ? 'dla-rows--statused' : '',
          slide.items.length > 3 ? 'dla-rows--dense' : '',
          fit ? 'dla-rows--fit' : '',
          fit && detailed ? 'dla-rows--detailed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={fit ? ({ '--dla-rows-count': slide.items.length } as never) : undefined}
      >
        {slide.items.map((item, position) => {
          const key = `${position}-${item.title}`;
          return stepped(
            <li key={key} className={`dla-row${item.current ? ' dla-row--current' : ''}`}>
              {labelled && <div className="dla-row-label">{item.label ? <EditableText at={['items', position, 'label']} text={item.label} /> : null}</div>}
              <div className="dla-row-main">
                <span className="dla-row-title"><EditableText at={['items', position, 'title']} text={item.title} /></span>
                {item.detail && <span className="dla-row-detail"><EditableText at={['items', position, 'detail']} text={item.detail} /></span>}
              </div>
              {statused && (
                <div className={`dla-row-status${item.tone ? ` dla-row-status--${item.tone}` : ''}`} data-tone={item.tone}>
                  {item.status ? <EditableText at={['items', position, 'status']} text={item.status} /> : null}
                </div>
              )}
            </li>,
            slide.fragments,
            key,
          );
        })}
      </ul>
      <SlideSummary summary={slide.summary} />
      {slide.footnote && <p className="dla-open-footnote"><EditableText at="footnote" text={slide.footnote} /></p>}
    </SlideFrame>
  );
};
