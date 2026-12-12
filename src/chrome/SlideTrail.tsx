/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import type { SlideTrailSpec } from '../types';

export type SlideTrailStep = { title: string; line?: string; status: 'done' | 'current' | 'ahead' };

/** The trail's steps with where each stands: before the slide's own, it, or after it; all done with no `current`. */
export const slideTrailOf = (spec: SlideTrailSpec | undefined): SlideTrailStep[] => {
  if (!spec?.steps?.length) {
    return [];
  }
  const { current } = spec;
  return spec.steps
    .map(step => (typeof step === 'string' ? { title: step } : step))
    .filter(step => step.title.trim())
    .map((step, at) => ({
      title: step.title.trim(),
      ...(step.line ? { line: step.line } : {}),
      status: current === undefined || at < current ? 'done' : at === current ? 'current' : 'ahead',
    }));
};

/**
 * A line of steps across the slide's top edge, drawn over whichever layout the
 * slide has: a dot per step, joined by the line, the slide's own step in the
 * accent. It sits in the slide's top padding and takes no pointer.
 */
export const SlideTrail = ({ spec }: { spec?: SlideTrailSpec }): JSX.Element | null => {
  const steps = slideTrailOf(spec);
  if (!steps.length) {
    return null;
  }
  return (
    <ol className="dla-slide-trail" data-slide-trail="" aria-label="Where this slide stands">
      {steps.map(step => (
        <li
          key={step.title}
          className={`dla-slide-trail-step dla-slide-trail-step--${step.status}`}
          aria-current={step.status === 'current' ? 'step' : undefined}
        >
          <span className="dla-slide-trail-dot" aria-hidden="true" />
          <span className="dla-slide-trail-title">{step.title}</span>
          {step.line ? <span className="dla-slide-trail-line">{step.line}</span> : null}
        </li>
      ))}
    </ol>
  );
};

export default SlideTrail;
