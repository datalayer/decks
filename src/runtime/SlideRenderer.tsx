/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import { Slide } from '@revealjs/react';
import { resolveLayout } from '../templates';
import { TextEditScope } from '../EditableText';
import type { SpecPath } from '../textEdit';
import { CornerRibbon } from '../chrome/CornerRibbon';
import { SlideTrail } from '../chrome/SlideTrail';
import { SlideWatermark } from '../chrome/Watermark';
import type {
  DeckFooterSpec,
  DeckTemplate,
  DeckTheme,
  SlideSpec,
  WatermarkSpec,
} from '../types';

type SlideRendererProps = {
  slide: SlideSpec;
  template: DeckTemplate;
  theme: DeckTheme;
  footer: DeckFooterSpec;
  index: number;
  total: number;
  /** The deck's watermark (`deck.watermark`), which the slide's own goes over. */
  watermark?: WatermarkSpec;
};

type SlideRendererOwnProps = SlideRendererProps & {
  /**
   * The slide's texts are editable in place (`EditableText`): each edit is
   * handed here with its path from the deck's root (`['slides', index - 1, …]`).
   */
  onEditText?: (path: SpecPath, text: string) => void;
};

/**
 * What a slide draws inside its `<section>`: whichever component the template
 * says draws this type. Reveal's slide below wraps it; a slide drawn without
 * Reveal (a vignette of the *Slides* sidebar) takes it alone.
 *
 * This is the whole of the resolution the spec asked for —
 * `template.layouts[slide.type] ?? library[slide.type]` — and it is the only
 * place that knows a slide has a type at all.
 */
export const SlideContent = ({
  slide,
  template,
  theme,
  footer,
  index,
  total,
  watermark,
}: SlideRendererProps): JSX.Element => {
  const Layout = resolveLayout(template, slide.type);
  // The corner ribbon, over every layout (a template's own included).
  const ribbon = <CornerRibbon spec={slide.cornerRibbon} />;
  // The trail of steps, over every layout too, in the slide's top padding.
  const trail = <SlideTrail spec={slide.trail} />;
  // The watermark, behind every layout: before it in the page, so the layout's content is drawn over it.
  const mark = <SlideWatermark spec={slide.watermark} deck={watermark} />;
  const toned = slide.accentTone && slide.accentTone !== 'accent';
  const content = Layout ? (
    <>
    {mark}
    <Layout
      slide={slide}
      template={template}
      theme={theme}
      // `footer: false` on a slide turns it off for that slide alone; the
      // spec's other footer settings are the deck's and are already merged.
      footer={slide.footer === false || !footer.enabled ? null : footer}
      index={index}
      total={total}
    />
    {trail}
    {ribbon}
    </>
  ) : (
    <div className="dla-slide">
      <div className="dla-slide-error">
        No layout for slide type <code>{slide.type}</code>.
      </div>
    </div>
  );
  // A tone of its own: a wrapper with no box (`display: contents`) that sets the accent for all the slide draws.
  return toned ? (
    <div className={`dla-slide-tone dla-slide-tone--${slide.accentTone}`} data-slide-tone={slide.accentTone}>
      {content}
    </div>
  ) : (
    content
  );
};

/** One slide: the `<section>` Reveal wants, around its content. */
export const SlideRenderer = ({ onEditText, ...props }: SlideRendererOwnProps): JSX.Element => {
  const { slide } = props;
  const content = <SlideContent {...props} />;
  return (
    <Slide
      id={slide.id}
      notes={slide.notes}
      background={slide.background}
      backgroundImage={slide.backgroundImage}
      transition={slide.transition}
    >
      {onEditText ? (
        <TextEditScope at={['slides', props.index - 1]} commit={onEditText}>
          {content}
        </TextEditScope>
      ) : (
        content
      )}
    </Slide>
  );
};

export default SlideRenderer;
