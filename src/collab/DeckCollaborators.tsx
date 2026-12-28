/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Who else is on a deck, in its header: the avatars of
 * `@datalayer/primer-addons`, each saying the slide its person is on, and a
 * press on one going there. Beside them, that the deck is read only here,
 * that the connection to the room is lost, or that the room closed for
 * good, when it is so.
 *
 * It follows the session by itself: the header around it is not redrawn
 * when somebody moves.
 *
 * On a side of a split view (`SplitView`), the person of that side is listed
 * first, before the others.
 *
 * @module collab/DeckCollaborators
 */

import { useContext, useMemo, type JSX } from 'react';
import { Label } from '@primer/react';
import { Box, Collaborators, type Collaborator } from '@datalayer/primer-addons';
import type { DeckRoom } from './presence';
import { useDeckSessionAround, useDeckSessionState, useSessionCollaborators } from './react';
import { DeckSelfContext } from './SplitView';

export type DeckCollaboratorsProps = {
  /** The deck's room; absent inside a `DeckView` given one, which is then the deck around. */
  room?: DeckRoom;
  /** Go to the slide at this 0-based position: what a press on somebody does. */
  onGo?: (index: number) => void;
  /** How many avatars before the "+N" chip. */
  max?: number;
};

export const DeckCollaborators = ({ room, onGo, max }: DeckCollaboratorsProps): JSX.Element | null => {
  const session = useDeckSessionAround(room);
  const people = useSessionCollaborators(session);
  const { readOnly, synced, spec, problem } = useDeckSessionState(session);
  // On a side of a split view, the person of that side is listed too, first.
  const self = useContext(DeckSelfContext);
  const rows = useMemo<Collaborator[]>(() => {
    const others = people.map(each => ({
      id: each.id,
      name: each.name,
      color: each.color,
      avatarUrl: each.avatarUrl,
      focused: each.focused,
      detail: each.detail || undefined,
    }));
    return self
      ? [{ id: self.id, name: self.name, color: self.color, avatarUrl: self.avatarUrl, focused: true, detail: 'This side' }, ...others]
      : others;
  }, [people, self]);
  if (!session) {
    return null;
  }
  const go = onGo
    ? (pressed: Collaborator) => {
        const index = people.find(each => each.id === pressed.id)?.index ?? -1;
        if (index >= 0) {
          onGo(index);
        }
      }
    : undefined;
  // Joined and showing a deck, but no longer in step with the server: what is typed is kept and sent when it is back.
  const offline = Boolean(spec) && !synced && !problem;
  return (
    <Box display="flex" alignItems="center" gap={2} data-deck-collaborators="">
      {problem && (
        // The room stopped for good (refused, or its deck is gone): what is changed here goes nowhere.
        <Label variant="danger" data-deck-room-problem="" title={problem}>
          Room closed
        </Label>
      )}
      {offline && (
        <Label variant="attention" data-deck-offline="" title="Changes made here are kept and sent when the connection is back.">
          Offline
        </Label>
      )}
      {readOnly && Boolean(spec) && (
        <Label variant="secondary" data-deck-read-only="" title="You may read this deck, not change it.">
          Read only
        </Label>
      )}
      {rows.length > 0 && (
        <Collaborators collaborators={rows} onSelect={go} max={max} aria-label="People on this deck" />
      )}
    </Box>
  );
};

export default DeckCollaborators;
