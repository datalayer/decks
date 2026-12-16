/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck's specification as text: how the editor's *Specification* tab
 * writes the deck and reads what was typed.
 *
 * The engine holds a deck as a value and has no opinion on its file format,
 * so the format is the host's: JSON here, with no dependency; a host that
 * stores YAML gives a `DeckSpecText` of its own (`language: 'yaml'`) built on
 * its YAML library.
 *
 * @module editor/specText
 */

import { validateDeckSpec, type DeckIssue, type DeckSpecValidation } from '../validation';
import type { DeckSpec } from '../types';

/** What reading a text came to: the value it holds, or why it holds none. */
export type DeckTextRead = { value: unknown; issue?: undefined } | { value?: undefined; issue: DeckIssue };

/** A text format for a deck's specification. */
export type DeckSpecText = {
  /** The name of the format, for the text editor's highlighting: `json`, `yaml`. */
  language: string;
  /** The deck, written. */
  stringify: (spec: DeckSpec) => string;
  /** The value a text holds. Never throws: a text that cannot be read answers an issue. */
  parse: (text: string) => DeckTextRead;
};

/** JSON, indented by two: the format the engine offers by itself. */
export const JSON_SPEC_TEXT: DeckSpecText = {
  language: 'json',
  stringify: spec => JSON.stringify(spec, null, 2),
  parse: text => {
    if (!text.trim()) {
      return { issue: { where: 'text', message: 'The specification is empty.', severity: 'error' } };
    }
    try {
      return { value: JSON.parse(text) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { issue: { where: 'text', message: `Not valid JSON: ${message}`, severity: 'error' } };
    }
  },
};

/** A text, read in its format and validated as a deck: the issues of either step. */
export const validateDeckText = (text: string, format: DeckSpecText = JSON_SPEC_TEXT): DeckSpecValidation => {
  const read = format.parse(text);
  if (read.issue) {
    return { issues: [read.issue], valid: false };
  }
  return validateDeckSpec(read.value);
};
