/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import { NamedDeckComponent, useResolvedDeckComponent } from '../deckComponents/DeckComponentsContext';

/**
 * The layer behind a slide's content, filled by a component: the deck's own
 * (in a sandboxed frame that fills the layer) or one the host registered.
 *
 * Inert on purpose — `pointer-events: none` in the stylesheet — so a drawing
 * with its own links or hover states cannot intercept a click meant for the
 * slide. An unknown name draws nothing: a missing backdrop is a slide with
 * no atmosphere, which is not worth an error box over the content.
 */
export const SlideBackdrop = ({ name }: { name?: string }): JSX.Element | null => {
  const resolved = useResolvedDeckComponent(name);
  if (!name || !resolved) {
    return null;
  }
  return (
    <div className="dla-slide-backdrop" aria-hidden>
      <NamedDeckComponent name={name} fit="fill" />
    </div>
  );
};

export default SlideBackdrop;
