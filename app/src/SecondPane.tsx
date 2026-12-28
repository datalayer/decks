/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The second side of the split view: the open deck once more, in a view of
 * its own, on a connection of its own to the deck's room.
 *
 * The room is the local server's for a deck it keeps, and the deck's room
 * on Datalayer for a deck of a space.
 *
 * Nothing is shared with the first side but the room's server: this side
 * asks the door for itself (its own token), joins the room for itself (its
 * own Loro document, websocket, session and presence) and is somebody else
 * in it (`splitViewUser`: the same name, colour and avatar). A change made
 * on one side reaches the other through the server.
 *
 * It is a view of the room and nothing more: its deck is the room's, never
 * the catalog's (it seeds nothing, saves nothing, and the toolbar's
 * commands and the agent's tools work on the first side), with its own
 * slide on screen. In a room that only lets the person view, it is read-only
 * as the first side is.
 *
 * Mounted while the view is split, and only then: unmounted, its room is
 * closed and its presence withdrawn.
 */

import { useEffect, useMemo, useState, type JSX } from 'react';
import { Flash, Spinner, Text } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import { DeckView, deckId, type DeckEntry } from '@datalayer/decks';
import { isDeckRoom, splitViewUser, useDeckCollaboration, type DeckRoomOptions } from '@datalayer/decks/collab';
import { isSpaceRoomDeck, spaceDeckRoomOptions, useDecksState } from '@datalayer/decks/plugin';
import { localDeckCollaboration, localDeckUser, type DecksCollaborationConfig } from './collaboration';

export type SecondPaneProps = {
  /** The open deck. */
  deck: DeckEntry;
  /** Where the server is, and the rooms it keeps: none when it keeps none (a deck of a space has its own). */
  backendUrl: string;
  collaboration?: DecksCollaborationConfig;
};

export function SecondPane({ deck, backendUrl, collaboration }: SecondPaneProps): JSX.Element {
  const id = deckId(deck);
  const source = deck.source;
  const spaceRoom = isSpaceRoomDeck(deck);
  // The same door (the server's, or the space's for a deck of a space), asked as the second connection.
  const resolve = useMemo(
    () =>
      spaceRoom
        ? () => spaceDeckRoomOptions(id, splitViewUser)
        : collaboration
          ? localDeckCollaboration(backendUrl, collaboration, splitViewUser(localDeckUser(collaboration.identity)))
          : () => undefined,
    [backendUrl, collaboration, spaceRoom, id],
  );
  const [door, setDoor] = useState<{ id: string; options?: DeckRoomOptions; error?: string }>();
  useEffect(() => {
    let current = true;
    // The door reads where the deck is from, and its id: asked once per deck opened.
    Promise.resolve(resolve({ ...deck, id })).then(
      answered => {
        if (!current) {
          return;
        }
        if (!answered || isDeckRoom(answered)) {
          setDoor({ id, error: 'This deck has no room to join a second time.' });
        } else {
          setDoor({ id, options: answered });
        }
      },
      (error: unknown) => {
        if (current) {
          setDoor({ id, error: error instanceof Error ? error.message : String(error) });
        }
      },
    );
    return () => {
      current = false;
    };
    // The deck's content changes at every edit: only where it is asks the door again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolve, id, source]);
  const here = door?.id === id ? door : undefined;
  // Joined here, for as long as this side is mounted; no seed: the first side's deck is the room's.
  const room = useDeckCollaboration(here?.options);
  const { controls, editText } = useDecksState();
  const problem = here?.error ?? room.problem;
  return (
    <Box data-deck-second-pane={id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Text as="p" sx={{ m: 0, fontSize: 1, color: 'fg.muted' }}>
        A second connection to this deck&apos;s room.
      </Text>
      {problem ? (
        <Flash variant="danger">This deck&apos;s room could not be joined a second time: {problem}</Flash>
      ) : room.spec && room.room ? (
        <DeckView
          spec={room.spec}
          controls={controls}
          wide
          thumbnailsOpen={false}
          // Its own choices (appearance, panels), apart from the first side's.
          deckKey={`${id}#split-view`}
          onSpecChange={room.readOnly ? undefined : spec => void room.change(spec)}
          editText={!room.readOnly && editText === true}
          collaboration={room.room}
        />
      ) : (
        <Spinner size="medium" />
      )}
    </Box>
  );
}

export default SecondPane;
