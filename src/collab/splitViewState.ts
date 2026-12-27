/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The split view of a deck's room: the same deck open twice on one page,
 * side by side, each side with its own connection to the room, so one
 * signed-in person sees what two collaborators see of each other.
 *
 * A room's people are one per user id, whatever their tabs, and never the
 * local person. The second connection is therefore somebody else for the
 * room: the same name, colour and avatar under an id of its own. Each side
 * then lists the other, marks the slide it is on and the text it edits,
 * through the path any two collaborators take.
 *
 * Whose room it is does not matter: the local server's for a deck it keeps,
 * its space's on Datalayer for a deck of a space. Both sides ask that room's
 * door, each for itself.
 *
 * Nothing of a room is loaded here: what a page's header and its tests read.
 *
 * @module collab/splitViewState
 */

import type { DeckUser } from './presence';

/** What follows the person's id in the id of their second connection. */
export const SPLIT_VIEW_ID_SUFFIX = '#split-view';

/** Who the second connection is in the room: the same person, told apart by its id alone. */
export const splitViewUser = (user: DeckUser): DeckUser => ({
  ...user,
  id: `${user.id}${SPLIT_VIEW_ID_SUFFIX}`,
});

/**
 * What the page offers of the split view: no toggle (`hidden`: nobody is
 * signed in, or no deck is open), a toggle that cannot be switched
 * (`unavailable`: the open deck is in no room) or one that can (`available`).
 */
export type SplitViewOffer = 'hidden' | 'unavailable' | 'available';

export const splitViewOffer = (page: {
  /** Somebody is signed in. */
  signedIn: boolean;
  /** A deck is open. */
  open: boolean;
  /** The open deck is in a room: the server's, or its space's for a deck of a space. */
  room: boolean;
}): SplitViewOffer => (!page.signedIn || !page.open ? 'hidden' : page.room ? 'available' : 'unavailable');

/** Whether the view is split: asked for, and offered now. */
export const isSplitView = (wanted: boolean, offer: SplitViewOffer): boolean => wanted && offer === 'available';
