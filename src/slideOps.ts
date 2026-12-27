/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The slides of a deck, managed: a new one in a layout, a copy, one removed,
 * one moved. Pure functions over a spec: each answers the deck as it becomes
 * and the slide to show afterwards, and changes nothing it was given. The
 * Thumbnails sidebar of an owner's deck calls them, and so may any host.
 *
 * @module slideOps
 */

import { SLIDE_TYPES } from './slides';
import { newSlideId } from './slideId';
import { SLIDE_LAYOUT_LABELS, switchSlide } from './slideLayouts';
import type { DeckSpec, SlideSpec, SlideType } from './types';

/** A change to a deck's slides: the deck after it, and the slide to show, 0-based. */
export type SlidesChange = { spec: DeckSpec; index: number };

/**
 * The layouts a new slide is offered in: every one of the library but
 * `component`, which draws what a host registered and has nothing to start
 * from. The text layouts come first, as they are what a slide usually is.
 */
const FIRST_OFFERED: SlideType[] = ['title', 'section', 'bullets', 'two-columns', 'three-columns', 'image', 'statement'];
export const NEW_SLIDE_LAYOUTS: { type: SlideType; label: string }[] = [
  ...FIRST_OFFERED.filter(type => SLIDE_TYPES.includes(type)),
  ...SLIDE_TYPES.filter(type => !FIRST_OFFERED.includes(type) && type !== 'component'),
].map(type => ({ type, label: SLIDE_LAYOUT_LABELS[type] }));

/** What a new slide says until its author writes over it. */
const SEED: SlideSpec = {
  type: 'bullets',
  title: 'New slide',
  items: ['First point', 'Second point', 'Third point'],
};

/**
 * A slide to start from in the layout `type`: a title and three points poured
 * into it (`switchSlide`), with a placeholder where the layout needs a
 * picture, and an id of its own (`newSlideId`): a slide is known by its id
 * wherever it is moved. Refuses a layout the library does not have.
 */
export const newSlide = (type: SlideType): SlideSpec => {
  if (!SLIDE_TYPES.includes(type)) {
    throw new Error(`There is no slide layout ${type}.`);
  }
  return { ...switchSlide(SEED, type).slide, id: newSlideId() };
};

const assertIndex = (spec: DeckSpec, index: number): void => {
  if (!Number.isInteger(index) || index < 0 || index >= spec.slides.length) {
    throw new Error(`There is no slide ${index + 1}; the deck has ${spec.slides.length}.`);
  }
};

/** An id no slide of the deck has: `base`, or `base-2`, `base-3`… */
const freeId = (spec: DeckSpec, base: string): string => {
  const taken = new Set(spec.slides.map(slide => slide.id));
  if (!taken.has(base)) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
};

/** Put `slide` at the 0-based position `at` (clamped to the deck), and show it. */
export const insertSlideAt = (spec: DeckSpec, at: number, slide: SlideSpec): SlidesChange => {
  const index = Math.max(0, Math.min(Math.trunc(at) || 0, spec.slides.length));
  const slides = [...spec.slides];
  slides.splice(index, 0, slide);
  return { spec: { ...spec, slides }, index };
};

/**
 * The layout a slide added after the one at `index` takes when none is
 * chosen: that slide's, or `bullets` where its layout is not one a new slide
 * is offered in (`component`).
 */
export const layoutAfter = (spec: DeckSpec, index: number): SlideType => {
  assertIndex(spec, index);
  const current = spec.slides[index].type;
  return NEW_SLIDE_LAYOUTS.some(each => each.type === current) ? current : 'bullets';
};

/**
 * A new slide right after the one at `index`, and shown: in the layout
 * `type`, or the current slide's (`layoutAfter`) when none is chosen.
 */
export const addSlideAfter = (spec: DeckSpec, index: number, type?: SlideType): SlidesChange =>
  insertSlideAt(spec, index + 1, newSlide(type ?? layoutAfter(spec, index)));

/**
 * A copy of the slide at `index`, right after it, and shown, with an id of
 * its own: two slides never share an id.
 */
export const duplicateSlideAt = (spec: DeckSpec, index: number): SlidesChange => {
  assertIndex(spec, index);
  const source = spec.slides[index];
  const copy: SlideSpec = { ...source, id: source.id ? freeId(spec, `${source.id}-copy`) : newSlideId() };
  return insertSlideAt(spec, index + 1, copy);
};

/** The deck without the slide at `index`; the one that takes its place is shown. A deck keeps one slide. */
export const removeSlideAt = (spec: DeckSpec, index: number): SlidesChange => {
  assertIndex(spec, index);
  if (spec.slides.length === 1) {
    throw new Error('A deck needs at least one slide.');
  }
  const slides = spec.slides.filter((_, position) => position !== index);
  return { spec: { ...spec, slides }, index: Math.min(index, slides.length - 1) };
};

/** The slide at `from` moved to the position `to` (clamped to the deck), and shown there. */
export const moveSlide = (spec: DeckSpec, from: number, to: number): SlidesChange => {
  assertIndex(spec, from);
  const target = Math.max(0, Math.min(Math.trunc(to), spec.slides.length - 1));
  if (target === from) {
    return { spec, index: from };
  }
  const slides = [...spec.slides];
  const [moved] = slides.splice(from, 1);
  slides.splice(target, 0, moved);
  return { spec: { ...spec, slides }, index: target };
};
