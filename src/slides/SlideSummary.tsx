/*
 * Copyright (c) 2023-2026 Datalayer, Inc.
 * Distributed under the terms of the Modified BSD License.
 */

import type { JSX } from 'react';
import { inline } from '../inline';
import type { SlideSummarySpec } from '../types';

/** The summary under a slide's columns or grid: one box spanning them, coloured by its variant. */
export const SlideSummary = ({ summary }: { summary?: SlideSummarySpec }): JSX.Element | null =>
  summary?.text ? (
    <p className={`dla-summary dla-summary--${summary.variant ?? 'default'}`} role="note" data-summary={summary.variant ?? 'default'}>
      {inline(summary.text)}
    </p>
  ) : null;
