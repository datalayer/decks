/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck's mark where decks are listed: its card, a row of the list, a
 * host's own table of decks.
 *
 * @module DeckIcon
 */

import type { JSX } from 'react';
import { ProjectRoadmapIcon } from '@primer/octicons-react';
import { STEP_ICONS } from './slides/StepIcon';
import type { DeckMeta } from './types';

/** The Octicon a deck is drawn with when it names none. */
export const DEFAULT_DECK_ICON = 'project-roadmap';

export type DeckIconProps = {
  /** The deck's own fields, `spec.deck`: its `icon`, then its `emoji`. */
  deck?: Pick<DeckMeta, 'icon' | 'emoji'>;
  /** An Octicon name from `STEP_ICONS`, over the deck's. */
  icon?: string;
  /** An emoji, over the deck's: drawn when there is no icon. */
  emoji?: string;
  /** In pixels; 16 unless said. */
  size?: number;
};

/**
 * The deck's Octicon; its emoji when it names no icon (or one that is not an
 * Octicon of `STEP_ICONS`); the roadmap Octicon when it names neither.
 * Decorative: the deck's title beside it says what it is.
 */
export const DeckIcon = ({ deck, icon, emoji, size = 16 }: DeckIconProps): JSX.Element => {
  const name = icon ?? deck?.icon;
  const Octicon = name ? STEP_ICONS[name] : undefined;
  const glyph = emoji ?? deck?.emoji;
  if (!Octicon && glyph) {
    return (
      <span
        className="dla-deck-icon"
        data-deck-emoji={glyph}
        aria-hidden="true"
        style={{ display: 'inline-flex', fontSize: size, lineHeight: 1, width: size, justifyContent: 'center' }}
      >
        {glyph}
      </span>
    );
  }
  const Drawn = Octicon ?? ProjectRoadmapIcon;
  return (
    <span
      className="dla-deck-icon"
      data-deck-icon={Octicon ? name : DEFAULT_DECK_ICON}
      aria-hidden="true"
      style={{ display: 'inline-flex', lineHeight: 1 }}
    >
      <Drawn size={size} />
    </span>
  );
};

export default DeckIcon;
