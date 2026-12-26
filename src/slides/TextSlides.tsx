/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import { Fragment, type JSX } from 'react';
import { SlideFrame } from '../chrome/SlideFrame';
import { EditableText } from '../EditableText';
import { inline } from '../inline';
import { Bullets } from './Blocks';
import type {
  BulletsSlideSpec,
  QuoteSlideSpec,
  SlideComponentProps,
  StatementSlideSpec,
} from '../types';

/**
 * One sentence, large, and nothing to read it against.
 *
 * Centred unless the spec says otherwise: a statement slide that is left
 * aligned still works, and a spec that wants that says `layout: '1-column'`.
 */
export const StatementSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<StatementSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout ?? 'centered'}
    variant="statement"
  >
    <div>
      <p className="dla-statement">
        <EditableText at="statement" text={slide.statement} multiline>
          {/* A newline in the spec is a line of its own on the slide. */}
          {slide.statement.split('\n').map((line, position) => (
            <Fragment key={`${position}-${line.slice(0, 24)}`}>
              {position > 0 && <br />}
              {inline(line.trim())}
            </Fragment>
          ))}
        </EditableText>
      </p>
      {slide.attribution && (
        <p className="dla-statement-attribution"><EditableText at="attribution" text={slide.attribution} /></p>
      )}
    </div>
  </SlideFrame>
);

/**
 * The workhorse: a title and a handful of points under it. As `numbered`
 * each point is led by its number; as `bullets-auto` or `numbered-auto`
 * the points take the slide's height, evenly spaced.
 */
export const BulletsSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<BulletsSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout}
    // `dla-slide--bullets-auto` spreads either list; `dla-slide--bullets` keeps the bullets' pitch.
    variant={slide.type.endsWith('-auto') ? 'bullets-auto' : 'bullets'}
  >
    <Bullets items={slide.items} icon={slide.icon} fragments={slide.fragments} numbered={slide.type.startsWith('numbered')} />
  </SlideFrame>
);

/** Somebody else's words, with their name under them. */
export const QuoteSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<QuoteSlideSpec>): JSX.Element => (
  <SlideFrame
    theme={theme}
    footer={footer}
    index={index}
    total={total}
    title={slide.title}
    backdrop={slide.backdrop}
    subtitle={slide.subtitle}
    layout={slide.layout ?? 'centered'}
    variant="quote"
  >
    <figure style={{ margin: 0 }}>
      <blockquote className="dla-quote"><EditableText at="quote" text={slide.quote} /></blockquote>
      {slide.author && (
        <figcaption>
          <div className="dla-quote-author"><EditableText at="author" text={slide.author} /></div>
          {slide.role && <div className="dla-quote-role"><EditableText at="role" text={slide.role} /></div>}
        </figcaption>
      )}
    </figure>
  </SlideFrame>
);
