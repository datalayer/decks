/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The id of a slide: what a slide is known by whatever its place in the
 * deck, by the people who edit the deck together and by what they point at.
 *
 * @module slideId
 */

/** An id for a new slide: unique in practice, among every person and agent that adds slides to a deck. */
export const newSlideId = (): string => {
  const random = globalThis.crypto?.getRandomValues?.(new Uint32Array(2));
  const [a, b] = random ? [random[0], random[1]] : [Math.random() * 2 ** 32, Math.random() * 2 ** 32];
  return `s-${Math.floor(a).toString(36)}${Math.floor(b).toString(36)}`;
};
