/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Slides shown to some audiences only.
 *
 * A slide may say `showOn`: one key or several. It is then part of the deck
 * only for a reader whose link names one of them, `?showOn=funding,test`.
 * A slide that says no `showOn` is always shown. Keys compare without regard
 * to case or surrounding spaces. The link applies to everybody, the deck's
 * owner included; `?showOn=*` shows every slide.
 *
 * It is not access control: the whole deck reaches the browser, and anybody
 * with the link can add the parameter. A deck that must not be read is
 * protected by its password (`deck.access`).
 */

import type { DeckSpec, SlideSpec } from './types';

/** The query parameter that names the audiences a link is for: `?showOn=funding,test`. */
export const DECK_SHOW_ON_PARAM = 'showOn';

/** The key that names every audience: `?showOn=*` shows every slide (the owner's link to edit them all). */
export const SHOW_ON_EVERY = '*';

const keysOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [])
    .map(key => String(key).trim().toLowerCase())
    .filter(Boolean);

/** The keys an address names (`showOn=a,b`, or the parameter repeated); none when it names none. */
export const showOnKeysOf = (search?: string): string[] => {
  const query = search ?? (typeof window === 'undefined' ? '' : window.location.search);
  return new URLSearchParams(query).getAll(DECK_SHOW_ON_PARAM).flatMap(keysOf);
};

/** Whether a slide is shown to a reader whose link names `keys`. */
export const slideShownOn = (slide: SlideSpec, keys: readonly string[]): boolean => {
  const asked = keysOf((slide as { showOn?: unknown }).showOn);
  return asked.length === 0 || keys.includes(SHOW_ON_EVERY) || asked.some(key => keys.includes(key));
};

/** The deck as a reader whose link names `keys` sees it: the same spec when every slide is shown. */
export const specShownOn = (spec: DeckSpec, keys: readonly string[]): DeckSpec => {
  const slides = spec.slides.filter(slide => slideShownOn(slide, keys));
  return slides.length === spec.slides.length ? spec : { ...spec, slides };
};
