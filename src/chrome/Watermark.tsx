/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { CSSProperties, JSX } from 'react';
import type { CornerRibbonTone, WatermarkLook, WatermarkPosition, WatermarkSpec } from '../types';

/** The looks a watermark takes; the first is the one taken when none is said. */
export const WATERMARK_LOOKS: readonly WatermarkLook[] = ['outline', 'solid', 'stamp', 'tiled', 'band'];

/** Where a watermark sits; the first is where it sits when no position is said. */
export const WATERMARK_POSITIONS: readonly WatermarkPosition[] = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** How far it leans when no angle is said, in degrees counter-clockwise. */
export const WATERMARK_ANGLE = 24;

/** A watermark as it is drawn: every field settled. */
export type Watermark = {
  text: string;
  look: WatermarkLook;
  tone: CornerRibbonTone;
  angle: number;
  position: WatermarkPosition;
  opacity?: number;
};

const fields = (spec: WatermarkSpec | false | undefined): Exclude<WatermarkSpec, string> =>
  !spec ? {} : typeof spec === 'string' ? { text: spec } : spec;

/**
 * The watermark of one slide: the deck's, with what the slide says over it,
 * field by field. `false` on the slide draws none; so does no text at all. A
 * look or a position that is not a known one is drawn as the default, an
 * angle is held between -90 and 90, an opacity between 0 and 1.
 */
export const watermarkOf = (
  slide: WatermarkSpec | false | undefined,
  deck?: WatermarkSpec,
): Watermark | null => {
  if (slide === false) {
    return null;
  }
  const said = { ...fields(deck), ...fields(slide) };
  const text = (said.text ?? '').trim();
  if (!text) {
    return null;
  }
  const angle = typeof said.angle === 'number' && Number.isFinite(said.angle) ? said.angle : WATERMARK_ANGLE;
  const opacity = typeof said.opacity === 'number' && Number.isFinite(said.opacity) ? said.opacity : undefined;
  return {
    text,
    look: said.look && WATERMARK_LOOKS.includes(said.look) ? said.look : WATERMARK_LOOKS[0],
    tone: said.tone ?? 'neutral',
    angle: Math.max(-90, Math.min(90, angle)),
    position: said.position && WATERMARK_POSITIONS.includes(said.position) ? said.position : WATERMARK_POSITIONS[0],
    ...(opacity === undefined ? {} : { opacity: Math.max(0, Math.min(1, opacity)) }),
  };
};

/** How many times a tiled watermark repeats its text: enough to cover a slide turned by any angle. */
const TILES = 60;

/**
 * A diagonal watermark behind a slide's content, over whichever layout the
 * slide has. It is decoration: hidden from assistive technology, and it takes
 * no pointer.
 */
export const SlideWatermark = ({
  spec,
  deck,
}: {
  spec?: WatermarkSpec | false;
  deck?: WatermarkSpec;
}): JSX.Element | null => {
  const watermark = watermarkOf(spec, deck);
  if (!watermark) {
    return null;
  }
  const { text, look, tone, angle, position, opacity } = watermark;
  const style = {
    '--dla-watermark-angle': `${-angle}deg`,
    ...(opacity === undefined ? {} : { '--dla-watermark-opacity': opacity }),
  } as CSSProperties;
  return (
    <div
      className={`dla-watermark dla-watermark--${look} dla-watermark--${tone} dla-watermark--at-${position}${text.length > 12 ? ' dla-watermark--long' : ''}`}
      data-watermark={look}
      aria-hidden="true"
      style={style}
    >
      <div className="dla-watermark-turn">
        {look === 'tiled' ? (
          Array.from({ length: TILES }, (_, position) => (
            <span key={position} className="dla-watermark-text">
              {text}
            </span>
          ))
        ) : (
          <span className="dla-watermark-text">{text}</span>
        )}
      </div>
    </div>
  );
};

export default SlideWatermark;
