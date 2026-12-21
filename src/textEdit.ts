/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A text of a deck written over: the one pure change behind inline editing.
 *
 * A text on a slide is reached by its path in the spec, from the deck's root:
 * `['slides', 2, 'title']`, `['slides', 4, 'items', 1, 'detail']`,
 * `['slides', 5, 'columns', 0, 'heading']`. The path must end on a text the
 * spec already holds: a field is changed, never added, and the deck's shape
 * stays what it was. What a registered component is given (`props`,
 * `visualProps`) is the component's and is never reached.
 *
 * @module textEdit
 */

import type { DeckSpec } from './types';

/** A path into a deck's spec: object keys and array positions, from the root. */
export type SpecPath = readonly (string | number)[];

/** The keys under which a spec hands values to a registered component: opaque, never edited. */
const OPAQUE_KEYS = new Set(['props', 'visualProps']);

const describe = (path: SpecPath): string => path.map(String).join('.');

const writeAt = (node: unknown, path: SpecPath, at: number, text: string): unknown => {
  if (at === path.length) {
    if (typeof node !== 'string') {
      throw new Error(`There is no text at ${describe(path)}.`);
    }
    return node === text ? node : text;
  }
  const key = path[at];
  if (Array.isArray(node)) {
    if (typeof key !== 'number' || !Number.isInteger(key) || key < 0 || key >= node.length) {
      throw new Error(`There is no text at ${describe(path)}.`);
    }
    const next = writeAt(node[key], path, at + 1, text);
    if (next === node[key]) {
      return node;
    }
    const copy = [...node];
    copy[key] = next;
    return copy;
  }
  if (node !== null && typeof node === 'object') {
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(node, key)) {
      throw new Error(`There is no text at ${describe(path)}.`);
    }
    const record = node as Record<string, unknown>;
    const next = writeAt(record[key], path, at + 1, text);
    return next === record[key] ? node : { ...record, [key]: next };
  }
  throw new Error(`There is no text at ${describe(path)}.`);
};

/** The text the spec holds at `path`, or `undefined` when the path ends on no text. */
export const textAt = (spec: DeckSpec, path: SpecPath): string | undefined => {
  let node: unknown = spec;
  for (const key of path) {
    if (node === null || typeof node !== 'object') {
      return undefined;
    }
    node = (node as Record<string | number, unknown>)[key];
  }
  return typeof node === 'string' ? node : undefined;
};

/**
 * The deck with the text at `path` replaced by `text`. Changes nothing it was
 * given: what the path goes through is copied, the rest is shared. The same
 * text answers the same deck. Refuses a path that ends on no text, and one
 * through what a component is given.
 */
export const setTextAt = (spec: DeckSpec, path: SpecPath, text: string): DeckSpec => {
  if (path.length === 0) {
    throw new Error('A text has a path into the deck.');
  }
  if (path.some(key => typeof key === 'string' && OPAQUE_KEYS.has(key))) {
    throw new Error(`The text at ${describe(path)} is a component's: it is not edited here.`);
  }
  return writeAt(spec, path, 0, text) as DeckSpec;
};
