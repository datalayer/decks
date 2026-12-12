/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import type { CornerRibbonSpec, CornerRibbonTone } from '../types';

/** The ribbon's text and tone, whichever way the spec gave them. */
export const cornerRibbonOf = (
  spec: CornerRibbonSpec | undefined,
): { text: string; tone: CornerRibbonTone } | null => {
  if (!spec) {
    return null;
  }
  const { text, tone = 'accent' } = typeof spec === 'string' ? { text: spec } : spec;
  return text.trim() ? { text: text.trim(), tone } : null;
};

/** Past this many characters the band's text is set smaller, to stay on the band. */
const LONG_TEXT = 12;

/**
 * A ribbon across the slide's top-right corner, drawn over whichever layout
 * the slide has: the deck's tone behind, its contrast colour on it. It takes
 * no pointer, so nothing under it stops answering.
 */
export const CornerRibbon = ({ spec }: { spec?: CornerRibbonSpec }): JSX.Element | null => {
  const ribbon = cornerRibbonOf(spec);
  if (!ribbon) {
    return null;
  }
  return (
    <div
      className={`dla-corner-ribbon dla-corner-ribbon--${ribbon.tone}${ribbon.text.length > LONG_TEXT ? ' dla-corner-ribbon--long' : ''}`}
      data-corner-ribbon={ribbon.tone}
    >
      <span className="dla-corner-ribbon-band">{ribbon.text}</span>
    </div>
  );
};

export default CornerRibbon;
