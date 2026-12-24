/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What a component's frame runs: bundled by `scripts/frame-runtime.mjs` into
 * the text `frameRuntime.ts` holds. Never imported by the page.
 *
 * @module deckComponents/frame/entry
 */

import { startDeckFrame } from './runtime';

startDeckFrame();
