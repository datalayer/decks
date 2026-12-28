/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The split view, drawn: its toggle, and the two sides.
 *
 * The first side is what the page shows anyway, and stays mounted where it
 * is when the view splits and when it closes: its deck and its connection
 * are not made again. The second side is made when the view splits and
 * unmounted when it closes: off, it costs nothing.
 *
 * Split, each side scrolls on its own, and the people of each side list the
 * person of that side too (`DeckSelfContext`, read by `DeckCollaborators`).
 *
 * @module collab/SplitView
 */

import { createContext, useId, type JSX, type ReactNode } from 'react';
import { Text, ToggleSwitch } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import type { DeckUser } from './presence';
import type { SplitViewOffer } from './splitViewState';

/**
 * Who the local person is on this side of a split view, for the people on
 * the deck to show them first; `null` elsewhere, where they are the others only.
 */
export const DeckSelfContext = createContext<DeckUser | null>(null);

export type SplitViewToggleProps = {
  /** What the page offers: nothing is drawn when `hidden`. */
  offer: SplitViewOffer;
  /** The view is split. */
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Why it cannot be switched, when `unavailable`. */
  unavailable: string;
};

export const SplitViewToggle = ({ offer, checked, onChange, unavailable }: SplitViewToggleProps): JSX.Element | null => {
  const label = useId();
  if (offer === 'hidden') {
    return null;
  }
  return (
    <Box
      data-split-view-toggle={offer}
      title={offer === 'unavailable' ? unavailable : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 8 }}
    >
      <Text id={label} sx={{ fontSize: 1, color: 'fg.muted' }}>
        Split view
      </Text>
      <ToggleSwitch
        size="small"
        aria-labelledby={label}
        checked={checked}
        disabled={offer === 'unavailable'}
        onClick={() => onChange(!checked)}
        statusLabelPosition="end"
      />
    </Box>
  );
};

export type SplitViewProps = {
  /** The view is split. */
  split: boolean;
  /** Who the person is on each side: needed while the view is split. */
  people?: { first: DeckUser; second: DeckUser };
  /** The second side: called, and mounted, only while the view is split. */
  second: () => ReactNode;
  /** How tall each side is while split, as CSS: each scrolls within it. */
  height: string;
  /** The first side: what the page shows without a split. */
  children: ReactNode;
};

export const SplitView = ({ split, people, second, height, children }: SplitViewProps): JSX.Element => {
  if (split && !people) {
    throw new Error('A split view needs who the person is on each side (`people`).');
  }
  const side = split ? ({ minWidth: 0, height, overflowY: 'auto' } as const) : undefined;
  return (
    <Box
      data-split-view={split ? 'on' : 'off'}
      style={split ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16 } : undefined}
    >
      <Box data-split-view-side="first" style={side}>
        <DeckSelfContext.Provider value={split && people ? people.first : null}>{children}</DeckSelfContext.Provider>
      </Box>
      {split && people && (
        <Box
          data-split-view-side="second"
          style={{ ...side, paddingLeft: 16, borderLeft: '1px solid var(--borderColor-default)' }}
        >
          <DeckSelfContext.Provider value={people.second}>{second()}</DeckSelfContext.Provider>
        </Box>
      )}
    </Box>
  );
};
