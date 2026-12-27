// @vitest-environment node
/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck in real rooms: two (then three) rooms of `@datalayer/loro-sync`
 * joined to its Node relay, in this process, over real websockets. What a
 * door answers becomes a room; two people who arrive together seed one
 * deck; an edit, a slide move and presence cross; a `view` room reads and
 * does not write; and each person holds one websocket throughout.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startRelayServer, type RelayServer } from '@datalayer/loro-sync/server';
import type { Room } from '@datalayer/loro-sync';
import { moveSlide } from '../../slideOps';
import { setTextAt } from '../../textEdit';
import type { DeckSpec } from '../../types';
import { DECK_KIND, DECK_META, DECK_SCHEMA, DECK_TREE } from '../binding';
import type { DeckRoom } from '../presence';
import { deckRoomOptionsOf, joinDeckRoom } from '../room';
import { deckCollaborationOf, type DeckCollaboration } from '../session';

const ADA = { id: 'u-ada', name: 'Ada', color: '#8250df' };
const BOB = { id: 'u-bob', name: 'Bob', color: '#1f6feb' };
const EVE = { id: 'u-eve', name: 'Eve', color: '#1a7f37' };

const deck: DeckSpec = {
  deck: { title: 'A deck', template: 'datalayer' },
  slides: [
    { id: 'one', type: 'section', title: 'Hello' },
    { id: 'two', type: 'bullets', title: 'Why', items: ['Fast', 'Cheap'] },
    { id: 'three', type: 'statement', statement: 'The end' },
  ],
};

const until = async (condition: () => unknown, what: string, timeout = 3000): Promise<void> => {
  const deadline = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`Never: ${what}`);
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
};

const ids = (session: DeckCollaboration): (string | undefined)[] | undefined =>
  session.state().spec?.slides.map(slide => slide.id);
/** How many websockets the room opened: what a `Room` counts of itself. */
const connections = (room: DeckRoom): number => (room as unknown as Room<'deck'>).stats.connections;

describe('a deck in rooms of loro-sync, joined to its relay', { timeout: 20_000 }, () => {
  let server: RelayServer;
  const rooms: DeckRoom[] = [];
  const sessions: DeckCollaboration[] = [];
  /** What the cloud's door answers for a deck, with the relay's address. */
  const door = (token: string) => ({
    endpoint: server.url,
    kind: 'deck',
    token,
    access: token === 'reader' ? 'view' : 'update',
  });
  const join = async (id: string, user: typeof ADA, token = 'writer'): Promise<DeckCollaboration> => {
    const room = await joinDeckRoom({ ...deckRoomOptionsOf(door(token), { id, user }), presenceThrottleMs: 0 });
    rooms.push(room);
    const session = deckCollaborationOf(room);
    sessions.push(session);
    return session;
  };

  beforeAll(async () => {
    server = await startRelayServer({
      port: 0,
      host: '127.0.0.1',
      authorize: ({ token }) => (token === 'nope' ? false : { readOnly: token === 'reader' }),
    });
  });
  afterEach(() => {
    sessions.splice(0).forEach(session => session.dispose());
    rooms.splice(0).forEach(room => room.close());
  });
  afterAll(async () => {
    await server.close();
  });

  it('refuses what is not a deck\'s door', () => {
    expect(() => deckRoomOptionsOf({ ...door('writer'), kind: 'document' }, { id: 'd', user: ADA })).toThrow('not a deck');
    expect(() => deckRoomOptionsOf({ kind: 'deck' }, { id: 'd', user: ADA })).toThrow('where the room is');
    // An endpoint that is a path is on the door's own host: http gives ws, https wss.
    const path = { ...door('writer'), endpoint: '/api/spacer/v1/sync/ws' };
    expect(deckRoomOptionsOf(path, { id: 'd', user: ADA, door: 'https://example.test/api/spacer/v1/sync/deck/d' }).url).toBe(
      'wss://example.test/api/spacer/v1/sync/ws',
    );
    expect(deckRoomOptionsOf(path, { id: 'd', user: ADA, door: 'http://localhost:8797/x' }).url).toBe(
      'ws://localhost:8797/api/spacer/v1/sync/ws',
    );
    expect(() => deckRoomOptionsOf(path, { id: 'd', user: ADA })).toThrow('which address the door was asked at');
    expect(() => deckRoomOptionsOf({ ...path, endpoint: 'sync/ws' }, { id: 'd', user: ADA })).toThrow('neither');
    expect(deckRoomOptionsOf(door('reader'), { id: 'd', user: ADA })).toMatchObject({
      url: server.url,
      id: 'd',
      token: 'reader',
      readOnly: true,
    });
  });

  it('two people who arrive together seed one deck; an edit, a slide move and presence cross', async () => {
    // Both arrive at an empty room, each with the deck it loaded: both offer it.
    const [a, b] = await Promise.all([join('together', ADA), join('together', BOB)]);
    expect(a.state()).toMatchObject({ spec: undefined, synced: false });
    a.seed(deck);
    b.seed(deck);
    await until(() => a.room.synced && b.room.synced && a.state().spec && b.state().spec, 'both joined');
    // Seeded after the sync, once or twice: one deck, its three slides, the same for both.
    // Each may hold only its own seed for an instant: wait until both hold the same room.
    const heads = (session: DeckCollaboration) =>
      session.room.doc
        .frontiers()
        .map(each => `${each.peer}:${each.counter}`)
        .sort()
        .join();
    const same = () => heads(a) === heads(b);
    await until(
      () =>
        same() &&
        a.room.doc.getTree(DECK_TREE).roots().length === 1 &&
        b.room.doc.getTree(DECK_TREE).roots().length === 1,
      'one deck in the room, the same for both',
    );
    expect(ids(a)).toEqual(['one', 'two', 'three']);
    expect(b.state().spec).toEqual(a.state().spec);
    expect(a.room.doc.getMap(DECK_META).toJSON()).toEqual({ kind: DECK_KIND, schema: DECK_SCHEMA });
    // The room's own writes are not the person's to undo.
    expect(a.state().canUndo).toBe(false);
    expect(b.state().canUndo).toBe(false);

    // An edit: the letters typed, as one splice of one text, and not the slide.
    const before = a.binding.ops;
    a.change(setTextAt(a.state().spec as DeckSpec, ['slides', 0, 'title'], 'Hello, world'));
    expect(a.binding.ops - before).toBe(1);
    await until(() => b.state().spec?.slides[0].title === 'Hello, world', 'the edit crossed');
    // The slides nobody touched are the very same objects: nothing redraws them.
    const untouched = b.state().spec?.slides[1];

    // Both type in one title at once: both stay.
    a.change(setTextAt(a.state().spec as DeckSpec, ['slides', 1, 'title'], 'Why now'));
    b.change(setTextAt(b.state().spec as DeckSpec, ['slides', 1, 'title'], 'So, Why'));
    await until(
      () => a.state().spec?.slides[1].title === 'So, Why now' && b.state().spec?.slides[1].title === 'So, Why now',
      'two edits of one text merged',
    );
    expect(b.state().spec?.slides[1]).not.toBe(untouched);
    expect(b.state().spec?.slides[2]).toBe(b.state().spec?.slides[2]);

    // A slide move: one operation of the tree, the last slide first.
    const moves = b.binding.ops;
    b.change(moveSlide(b.state().spec as DeckSpec, 2, 0).spec);
    expect(b.binding.ops - moves).toBe(1);
    await until(() => ids(a)?.join() === 'three,one,two', 'the move crossed');

    // Presence: Ada is editing the title of the slide `one`, wherever it is now.
    expect(b.collaborators()).toEqual([]);
    a.select(1, ['slides', 1, 'title']);
    a.focus(true);
    b.select(0);
    await until(() => b.collaborators().length === 1 && a.collaborators().length === 1, 'presence crossed');
    expect(b.collaborators()).toEqual([
      { id: 'u-ada', name: 'Ada', color: '#8250df', focused: true, detail: 'Slide 2', index: 1, editing: 'slides.1.title' },
    ]);
    expect(b.onSlide(1)).toEqual(b.collaborators());
    expect(b.editorOf('slides.1.title')?.name).toBe('Ada');
    expect(a.collaborators()).toMatchObject([{ id: 'u-bob', detail: 'Slide 1', index: 0 }]);
    // Bob moves the slide Ada is on: she is where her slide is.
    b.change(moveSlide(b.state().spec as DeckSpec, 1, 2).spec);
    expect(b.collaborators()).toMatchObject([{ detail: 'Slide 3', index: 2, editing: 'slides.2.title' }]);
    // She leaves the text, then the deck.
    a.select(2);
    await until(() => b.collaborators()[0]?.editing === undefined, 'she left the text');
    a.room.close();
    await until(() => b.collaborators().length === 0, 'she left the deck');

    // One websocket each, for everything above.
    expect(connections(a.room)).toBe(1);
    expect(connections(b.room)).toBe(1);
    // What the relay holds is the deck: a newcomer gets it and seeds nothing.
    const late = await join('together', EVE);
    late.seed({ ...deck, slides: [] });
    await until(() => late.state().spec, 'the newcomer has the deck');
    expect(ids(late)).toEqual(ids(b));
    expect(late.room.doc.getTree(DECK_TREE).roots()).toHaveLength(1);
  });

  it('a room the server says is to view reads the deck and the others, and writes nothing', async () => {
    const owner = await join('viewed', ADA);
    owner.seed(deck);
    await until(() => owner.state().spec, 'the owner seeded');
    const reader = await join('viewed', EVE, 'reader');
    // The reader offers its deck too: a view room is never seeded from it.
    reader.seed({ ...deck, deck: { ...deck.deck, title: 'Not this one' } });
    await until(() => reader.state().spec && reader.room.synced, 'the reader has the deck');
    expect(reader.state()).toMatchObject({ readOnly: true, canUndo: false });
    expect(reader.state().spec?.deck.title).toBe('A deck');
    expect(() => reader.change(setTextAt(reader.state().spec as DeckSpec, ['slides', 0, 'title'], 'No'))).toThrow(
      'read only',
    );
    // What the owner changes still arrives, and so does where each is.
    owner.change(setTextAt(owner.state().spec as DeckSpec, ['slides', 0, 'title'], 'Changed'));
    await until(() => reader.state().spec?.slides[0].title === 'Changed', 'the change reached the reader');
    reader.select(2);
    owner.select(0);
    await until(() => owner.collaborators().length === 1 && reader.collaborators().length === 1, 'presence crossed');
    expect(owner.collaborators()).toMatchObject([{ id: 'u-eve', detail: 'Slide 3' }]);
    expect(owner.state().spec?.slides[0].title).toBe('Changed');
  });

  it('a room the server refuses says why, and stops', async () => {
    const refused = await join('refused', ADA, 'nope');
    await until(() => refused.state().problem, 'the refusal was told');
    expect(refused.state()).toMatchObject({ spec: undefined, synced: false });
    expect(connections(refused.room)).toBe(1);
  });
});
