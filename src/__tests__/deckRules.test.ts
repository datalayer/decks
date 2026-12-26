/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The rules a deck is checked by, given to the Python half.
 *
 * `datalayer decks repair` checks every stored deck the way the interface does
 * (`validation.ts`). Python cannot import from `src/`, so the rules it needs
 * (the slide types, the templates, the icons, the required fields, the
 * limits, a component's name and what it may import) are kept in `datalayer_decks/deck_rules.json`, and this test fails
 * when that file and the TypeScript differ. `DECK_RULES_WRITE=1` rewrites it.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUTS } from '../slides';
import { GRID_MAX_COLUMNS, GRID_MAX_ITEMS } from '../slides/DataSlides';
import { POINTS_MAX_ITEMS, ROWS_MAX_ITEMS } from '../slides/OpenSlides';
import { STEP_ICONS } from '../slides/StepIcon';
import { deckTemplates } from '../templates';
import { REQUIRED } from '../validation';
import { COMPONENT_NAME } from '../deckComponents/spec';
import { COMPONENT_IMPORT_SURFACE } from '../deckComponents/surface';

const target = resolve(__dirname, '../../datalayer_decks/deck_rules.json');

const rules = {
  slideTypes: Object.keys(DEFAULT_LAYOUTS),
  templates: Object.keys(deckTemplates),
  icons: Object.keys(STEP_ICONS),
  required: REQUIRED,
  gridMaxColumns: GRID_MAX_COLUMNS,
  gridMaxItems: GRID_MAX_ITEMS,
  pointsMaxItems: POINTS_MAX_ITEMS,
  rowsMaxItems: ROWS_MAX_ITEMS,
  // The components a deck carries as code: what one may be named, and what one may import.
  componentName: COMPONENT_NAME.source,
  componentImports: COMPONENT_IMPORT_SURFACE,
};

describe('the deck rules the Python half checks by', () => {
  it('are the TypeScript ones', () => {
    if (process.env.DECK_RULES_WRITE === '1') {
      writeFileSync(target, JSON.stringify(rules, null, 2) + '\n');
    }
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual(rules);
  });
});
