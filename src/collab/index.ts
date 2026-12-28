/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks/collab`: a deck edited by several people at once, over
 * Loro. The binding of a deck to a Loro document (its schema is written at
 * the top of `binding.ts`), the session of a room, the presence of the
 * people on it, and the hooks the views use.
 *
 * @module collab
 */

export {
  DECK_COMPONENTS,
  DECK_KIND,
  DECK_LOCAL_ORIGIN,
  DECK_META,
  DECK_SCHEMA,
  DECK_SEED_ORIGIN,
  DECK_TREE,
  DeckBinding,
  OPAQUE_KEYS,
  TEXT_KEYS,
  shared,
  type DeckBindingOptions,
  type DeckRemoteChange,
} from './binding';
export { newSlideId } from '../slideId';
export {
  isDeckRoom,
  isDeckSelection,
  pathKey,
  type DeckCollaborationSource,
  type DeckCollaborator,
  type DeckPresenceValue,
  type DeckRoom,
  type DeckRoomError,
  type DeckRoomOptions,
  type DeckRoomPresence,
  type DeckSelection,
  type DeckUser,
  type RoomCollaborator,
} from './presence';
export { DeckDoorRefusal, deckRoomOptionsOf, joinDeckRoom, type DeckDoorAnswer, type JoinedDeckRoom } from './room';
export {
  DATALAYER_SOURCE,
  datalayerDeckRoomDoorUrl,
  datalayerDeckRooms,
  type DatalayerRoomsSession,
  type SpaceDeckRooms,
} from './spaceRooms';
export { DeckCollaboration, deckCollaborationOf, type DeckCollaborationState } from './session';
export {
  DeckCollaborationContext,
  loadDeckCollaboration,
  useDeckCollaboration,
  useDeckCollaborators,
  useDeckPresence,
  useDeckSession,
  useDeckSessionAround,
  useDeckSessionState,
  useJoinedDeckRoom,
  useSessionCollaborators,
  useSlideCollaborators,
  useTextEditor,
  type DeckCollaborationHandle,
  type DeckPeople,
} from './react';
export { DeckCollaborators, type DeckCollaboratorsProps } from './DeckCollaborators';
export { DeckSelfContext, SplitView, SplitViewToggle, type SplitViewProps, type SplitViewToggleProps } from './SplitView';
export {
  SPLIT_VIEW_ID_SUFFIX,
  isSplitView,
  splitViewOffer,
  splitViewUser,
  type SplitViewOffer,
} from './splitViewState';
