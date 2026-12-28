/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import { DeckFooter } from '../chrome/DeckFooter';
import { SlideBackdrop } from '../chrome/SlideBackdrop';
import { inline } from '../inline';
import { EditableText } from '../EditableText';
import { NamedDeckComponent, useResolvedDeckComponent } from '../deckComponents/DeckComponentsContext';
import type {
  ClosingSlideSpec,
  SectionSlideSpec,
  SlideComponentProps,
  TitleSlideSpec,
} from '../types';

/**
 * The final frame: visually conclusive, quieter than a title slide, and with
 * an explicit invitation to continue the conversation.
 */
export const ClosingSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<ClosingSlideSpec>): JSX.Element => (
  <div className="dla-slide dla-slide--closing">
    <SlideBackdrop name={slide.backdrop} />
    <div className="dla-closing">
      <div className="dla-closing-rule" aria-hidden />
      <h2 className="dla-closing-title"><EditableText at="title" text={slide.title} /></h2>
      {slide.subtitle && <p className="dla-closing-subtitle"><EditableText at="subtitle" text={slide.subtitle} /></p>}
      {slide.cta &&
        (slide.ctaHref ? (
          // A real button: a link that opens its address in a new tab, the deck staying where it is.
          <a
            className="dla-closing-cta dla-closing-cta--link"
            href={slide.ctaHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={event => event.stopPropagation()}
            onKeyDown={event => event.stopPropagation()}
          >
            {inline(slide.cta)}
          </a>
        ) : (
          <p className="dla-closing-cta"><EditableText at="cta" text={slide.cta} /></p>
        ))}
      {slide.contact && <div className="dla-closing-contact"><EditableText at="contact" text={slide.contact} /></div>}
    </div>
    {footer && <DeckFooter footer={footer} theme={theme} index={index} total={total} />}
  </div>
);

/**
 * The first slide: the name of the thing, and who is saying it.
 *
 * It does not use `SlideFrame`, because the frame's job is a head above a body
 * and a title slide is one block, vertically centred, with the footer under
 * it. Everything else in the library goes through the frame.
 */
export const TitleSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<TitleSlideSpec>): JSX.Element => {
  const visual = useResolvedDeckComponent(slide.visual);
  return (
    <div className="dla-slide dla-slide--title">
      <SlideBackdrop name={slide.backdrop} />
      <div className="dla-slide-hero">
        <div className="dla-slide-hero-rule" />
        <h1 className="dla-slide-hero-title"><EditableText at="title" text={slide.title} /></h1>
        {slide.subtitle && <p className="dla-slide-hero-subtitle"><EditableText at="subtitle" text={slide.subtitle} /></p>}
        {slide.meta && <div className="dla-slide-hero-meta"><EditableText at="meta" text={slide.meta} /></div>}
        {visual && (
          // Under the words, in their column: the title is the slide and the
          // visual is its signature, not a second subject beside it.
          // A component of the deck's own is a frame: it takes the column's width, and its content's height.
          <div className="dla-slide-hero-visual" style={visual.kind === 'deck' ? { alignSelf: 'stretch' } : undefined}>
            <NamedDeckComponent name={slide.visual} props={slide.visualProps} />
          </div>
        )}
      </div>
      {footer && <DeckFooter footer={footer} theme={theme} index={index} total={total} />}
    </div>
  );
};

/**
 * A divider: the deck changing subject, with nothing else on the slide.
 */
export const SectionSlide = ({
  slide,
  theme,
  footer,
  index,
  total,
}: SlideComponentProps<SectionSlideSpec>): JSX.Element => (
  <div className="dla-slide dla-slide--section">
    <SlideBackdrop name={slide.backdrop} />
    <div className="dla-slide-hero">
      <div className="dla-slide-eyebrow">{String(index).padStart(2, '0')}</div>
      <h2 className="dla-slide-hero-title"><EditableText at="title" text={slide.title} /></h2>
      {slide.subtitle && <p className="dla-slide-hero-subtitle"><EditableText at="subtitle" text={slide.subtitle} /></p>}
    </div>
    {footer && <DeckFooter footer={footer} theme={theme} index={index} total={total} />}
  </div>
);
