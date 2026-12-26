/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck written as YAML, the way its file and the decks server hold it.
 *
 * The keys in one order whoever wrote the deck (`deck`, `slides`, then the
 * deck's own `components`; a component as `name`, `description`, `props`,
 * `code`), and a component's code as a literal block (`code: |`), so the
 * source reads in the file as it was typed and a diff of two exports shows
 * the lines that changed.
 *
 * @module specYaml
 */

import { Document, Scalar, isMap, isScalar, isSeq, parse } from 'yaml';
import { tidyComponent } from './deckComponents/spec';
import type { DeckSpecText } from './editor/specText';
import type { DeckComponentSpec, DeckSpec, SlideSpec } from './types';

/** The deck with its keys in the order they are written. */
export const orderedDeckSpec = (spec: DeckSpec): DeckSpec => {
  const { deck, slides, components, ...rest } = spec;
  return {
    deck,
    slides,
    ...rest,
    ...(Array.isArray(components) && components.length > 0 ? { components: components.map(tidyComponent) } : {}),
  };
};

/** A document's `components`, their code written as literal blocks. */
const withCodeBlocks = (document: Document): Document => {
  const components = document.get('components');
  if (isSeq(components)) {
    for (const item of components.items) {
      const code = isMap(item) ? item.get('code', true) : undefined;
      if (isScalar(code) && typeof code.value === 'string') {
        code.type = Scalar.BLOCK_LITERAL;
      }
    }
  }
  return document;
};

/** A deck as YAML: what *Export* downloads and what is sent to the decks server. */
export const deckSpecToYaml = (spec: DeckSpec): string => withCodeBlocks(new Document(orderedDeckSpec(spec))).toString();

/**
 * One slide as YAML, for a slide file. A slide that names none of the deck's
 * own components is the slide's mapping, as it always was (`type: …`); one
 * that does is written with them (`slide: …` and `components: …`), so the
 * file draws wherever it is imported.
 */
export const slideToYaml = (slide: SlideSpec, components: DeckComponentSpec[] = []): string =>
  components.length === 0
    ? new Document(slide).toString()
    : withCodeBlocks(new Document({ slide, components: components.map(tidyComponent) })).toString();

/**
 * YAML as a format of a deck's specification (`DeckSpecText`): written as
 * *Export* writes it, read with the reason when it cannot be. What the
 * *Specification* tab of *Edit slide* shows the whole deck in, and what a
 * host gives `DeckEditor` (`specText`) to edit a deck as YAML.
 */
export const YAML_SPEC_TEXT: DeckSpecText = {
  language: 'yaml',
  stringify: deckSpecToYaml,
  parse: text => {
    if (!text.trim()) {
      return { issue: { where: 'text', message: 'The specification is empty.', severity: 'error' } };
    }
    try {
      return { value: parse(text) };
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).split('\n')[0];
      return { issue: { where: 'text', message: `Not valid YAML: ${message}`, severity: 'error' } };
    }
  },
};
