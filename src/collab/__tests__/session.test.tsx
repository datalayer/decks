/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck in a room, as its views have it: the session two people share
 * through their documents, the presence they publish, the editor given a
 * room, and the plugin's store bound to one.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoroDoc } from 'loro-crdt';
import { EditableText, TextEditScope, TextPresenceContext } from '../../EditableText';
import { DeckThumbnails } from '../../DeckThumbnails';
import { mergeText, setTextAt } from '../../textEdit';
import { moveSlide, newSlide, duplicateSlideAt } from '../../slideOps';
import type { DeckSpec } from '../../types';
import type { DeckPresenceValue, DeckRoom, DeckRoomError, RoomCollaborator } from '../presence';
import { deckCollaborationOf } from '../session';
import { useDeckCollaboration, useDeckCollaborators, type DeckCollaborationHandle } from '../react';
import { deckById, deckId, registerDecks, unregisterDeck } from '../../registry/catalog';
import { bindDeckRoom, deckRoomOf, replaceDeck, updateSlide } from '../../plugin/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const deck = (count: number): DeckSpec => ({
  deck: { title: 'A deck', template: 'datalayer' },
  slides: Array.from({ length: count }, (_, at) => ({
    id: `slide-${at + 1}`,
    type: 'bullets' as const,
    title: `Slide ${at + 1}`,
    items: ['First point', 'Second point'],
  })),
});

type TestRoom = DeckRoom & {
  published: Partial<DeckPresenceValue>[];
  /** What the others are said to be, and the room's listeners told. */
  others: (peers: RoomCollaborator[]) => void;
  /** The server's word, as a room tells it: synced, read only, an error. */
  says: (event: 'synced' | 'readOnly', value: boolean) => void;
  fails: (message: string) => void;
};

let nextPeer = 100n;
const roomOf = (from?: LoroDoc, readOnly = false, synced = true): TestRoom => {
  const doc = new LoroDoc();
  doc.setPeerId(nextPeer);
  nextPeer += 1n;
  if (from) {
    doc.import(from.export({ mode: 'snapshot' }));
  }
  let peers: RoomCollaborator[] = [];
  const listeners = new Set<() => void>();
  const published: Partial<DeckPresenceValue>[] = [];
  const told = { synced: new Set<(value: boolean) => void>(), readOnly: new Set<(value: boolean) => void>() };
  const errors = new Set<(error: DeckRoomError) => void>();
  const room: TestRoom = {
    doc,
    synced,
    readOnly,
    close: () => undefined,
    on: ((event: 'synced' | 'readOnly' | 'error', listener: never) => {
      const set = (event === 'error' ? errors : told[event]) as Set<unknown>;
      set.add(listener);
      return () => set.delete(listener);
    }) as DeckRoom['on'],
    says: (event, value) => {
      (room as { synced: boolean; readOnly: boolean })[event] = value;
      told[event].forEach(listener => listener(value));
    },
    fails: message => errors.forEach(listener => listener({ code: 'refused', message, fatal: true })),
    published,
    presence: {
      setLocal: value => published.push(value),
      peers: () => peers,
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    others: next => {
      peers = next;
      listeners.forEach(listener => listener());
    },
  };
  return room;
};

const sync = (a: LoroDoc, b: LoroDoc): void => {
  const fromA = a.export({ mode: 'update', from: b.version() });
  const fromB = b.export({ mode: 'update', from: a.version() });
  b.import(fromA);
  a.import(fromB);
};

const ada = (selection: unknown, focused = true): RoomCollaborator => ({
  id: 'ada',
  name: 'Ada',
  color: '#8250df',
  peerIds: ['7'],
  selection,
  focused,
});

describe('texts merged', () => {
  it('keeps both changes of different parts of a text, and mine of the same part', () => {
    expect(mergeText('Slide 1', 'Our Slide 1', 'Slide 1 of many')).toBe('Our Slide 1 of many');
    expect(mergeText('Slide 1', 'Slide 1 of many', 'Our Slide 1')).toBe('Our Slide 1 of many');
    expect(mergeText('one two three', 'one 2 three', 'one two 3')).toBe('one 2 3');
    expect(mergeText('one two three', 'one 2 three', 'one deux three')).toBe('one 2 three');
    expect(mergeText('same', 'same', 'theirs')).toBe('theirs');
    expect(mergeText('same', 'mine', 'same')).toBe('mine');
  });
});

describe('new slides', () => {
  it('have an id of their own, and so has a copy', () => {
    const one = newSlide('bullets');
    const two = newSlide('bullets');
    expect(one.id).toMatch(/^s-/);
    expect(two.id).not.toBe(one.id);
    const copied = duplicateSlideAt({ deck: { title: 'A', template: 'datalayer' }, slides: [{ type: 'section', title: 'No id' }] }, 0);
    expect(copied.spec.slides[1].id).toMatch(/^s-/);
  });
});

describe('the session of a room', () => {
  it('is one per room, seeds an empty room once, and tells its listeners each change', () => {
    const room = roomOf();
    const session = deckCollaborationOf(room);
    expect(deckCollaborationOf(room)).toBe(session);
    expect(session.state().spec).toBeUndefined();
    const told = vi.fn();
    session.subscribe(told);
    session.seed(deck(3));
    session.seed(deck(5));
    expect(session.state().spec?.slides).toHaveLength(3);
    expect(told).toHaveBeenCalledTimes(1);
    const before = session.state();
    const bound = session.change(setTextAt(before.spec as DeckSpec, ['slides', 0, 'title'], 'Changed'));
    expect(session.state().spec).toBe(bound);
    expect(session.state().canUndo).toBe(true);
    expect(told).toHaveBeenCalledTimes(2);
    // The same deck again: nothing changes, nobody is told.
    session.change(bound);
    expect(told).toHaveBeenCalledTimes(2);
    session.undo();
    expect(session.state().spec?.slides[0].title).toBe('Slide 1');
    expect(session.state().canRedo).toBe(true);
    session.dispose();
  });

  it('seeds a room only once it is synced and may be written, and follows the room\'s word', () => {
    const waiting = roomOf(undefined, false, false);
    const session = deckCollaborationOf(waiting);
    const told = vi.fn();
    session.subscribe(told);
    session.seed(deck(2));
    // Not synced: an empty document only means nothing arrived yet.
    expect(session.state()).toMatchObject({ spec: undefined, synced: false, readOnly: false });
    waiting.says('synced', true);
    expect(session.state().spec?.slides).toHaveLength(2);
    expect(session.state().synced).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);

    // The deck arrived before the sync was over: the deck offered is dropped.
    const late = roomOf(waiting.doc, false, false);
    const joined = deckCollaborationOf(late);
    joined.seed(deck(5));
    late.says('synced', true);
    expect(joined.state().spec?.slides).toHaveLength(2);

    // A room the server says may only be viewed: never seeded, never changed.
    const reader = roomOf(undefined, false, false);
    const viewing = deckCollaborationOf(reader);
    viewing.seed(deck(2));
    reader.says('readOnly', true);
    reader.says('synced', true);
    expect(viewing.state()).toMatchObject({ spec: undefined, readOnly: true });
    expect(viewing.readOnly).toBe(true);
    expect(() => viewing.binding.seed(deck(2))).toThrow('read only');
    // The server changes its word: the deck offered goes in.
    reader.says('readOnly', false);
    expect(viewing.state().spec?.slides).toHaveLength(2);

    // A room that stopped for good says why.
    reader.fails('The server refused the connection.');
    expect(viewing.state().problem).toBe('The server refused the connection.');
  });

  it('two people who seed one empty room in the same instant keep one deck, the same', async () => {
    const a = deckCollaborationOf(roomOf());
    const b = deckCollaborationOf(roomOf());
    a.seed(deck(3));
    b.seed(deck(3));
    sync(a.room.doc, b.room.doc);
    expect(a.state().spec?.slides.map(slide => slide.id)).toEqual(['slide-1', 'slide-2', 'slide-3']);
    expect(b.state().spec).toEqual(a.state().spec);
    // The root that is not the deck leaves the document, and both still agree.
    await Promise.resolve();
    sync(a.room.doc, b.room.doc);
    expect(a.room.doc.getTree('deck').roots()).toHaveLength(1);
    expect(b.room.doc.getTree('deck').roots().map(root => root.id)).toEqual(
      a.room.doc.getTree('deck').roots().map(root => root.id),
    );
    // And the deck is edited by both from there.
    a.change(setTextAt(a.state().spec as DeckSpec, ['slides', 0, 'title'], 'From A'));
    b.change(setTextAt(b.state().spec as DeckSpec, ['slides', 2, 'title'], 'From B'));
    sync(a.room.doc, b.room.doc);
    expect(a.state().spec?.slides.map(slide => slide.title)).toEqual(['From A', 'Slide 2', 'From B']);
    expect(b.state().spec).toEqual(a.state().spec);
  });

  it('publishes where the person is only when it changes, by slide id and path in the slide', () => {
    const room = roomOf();
    const session = deckCollaborationOf(room);
    session.seed(deck(3));
    session.select(1);
    session.select(1);
    session.focus(true);
    expect(room.published).toEqual([{ selection: { slide: 'slide-2' }, focused: true }]);
    session.select(1, ['slides', 1, 'items', 0]);
    session.select(1, ['slides', 1, 'items', 0]);
    session.focus(false);
    session.select(2);
    expect(room.published.slice(1)).toEqual([
      { selection: { slide: 'slide-2', path: ['items', 0] }, focused: true },
      { selection: { slide: 'slide-2', path: ['items', 0] }, focused: false },
      { selection: { slide: 'slide-3' }, focused: false },
    ]);
  });

  it('says where the others are, and again when their slide moves', () => {
    const room = roomOf();
    const session = deckCollaborationOf(room);
    session.seed(deck(3));
    expect(session.collaborators()).toEqual([]);
    room.others([ada({ slide: 'slide-3', path: ['title'] })]);
    const rows = session.collaborators();
    expect(rows).toEqual([
      { id: 'ada', name: 'Ada', color: '#8250df', focused: true, detail: 'Slide 3', index: 2, editing: 'slides.2.title' },
    ]);
    // Told again with nothing new: the same rows, nobody re-renders.
    const told = vi.fn();
    session.subscribe(told);
    room.others([ada({ slide: 'slide-3', path: ['title'] })]);
    expect(session.collaborators()).toBe(rows);
    expect(told).not.toHaveBeenCalled();
    // Where each is, for what draws it: the same answers until they change.
    expect(session.onSlide(2)).toEqual(rows);
    expect(session.onSlide(2)).toBe(session.onSlide(2));
    expect(session.onSlide(0)).toBe(session.onSlide(1));
    expect(session.editorOf('slides.2.title')).toBe(rows[0]);
    expect(session.editorOf('slides.0.title')).toBeUndefined();
    // Somebody moving is not a change of the deck: its state is the same object.
    const state = session.state();
    room.others([ada({ slide: 'slide-2' })]);
    expect(told).toHaveBeenCalledTimes(1);
    expect(session.state()).toBe(state);
    room.others([ada({ slide: 'slide-3', path: ['title'] })]);
    session.change(moveSlide(session.state().spec as DeckSpec, 2, 0).spec);
    expect(session.collaborators()[0]).toMatchObject({ detail: 'Slide 1', index: 0, editing: 'slides.0.title' });
    // Somebody on no slide of this deck, or who published something else.
    room.others([ada({ slide: 'gone' }), { ...ada(null, false), id: 'bob', name: 'Bob' }]);
    expect(session.collaborators().map(each => [each.id, each.detail, each.index, each.focused])).toEqual([
      ['ada', '', -1, true],
      ['bob', '', -1, false],
    ]);
  });

  it('a change made from the deck a view had drawn keeps what arrived since', () => {
    const a = deckCollaborationOf(roomOf());
    a.seed(deck(2));
    const b = deckCollaborationOf(roomOf(a.room.doc));
    const drawn = a.state().spec as DeckSpec;
    b.change(setTextAt(b.state().spec as DeckSpec, ['slides', 0, 'title'], 'Slide 1 of many'));
    sync(a.room.doc, b.room.doc);
    // The text was edited here from what was drawn before B's change arrived.
    a.change(setTextAt(drawn, ['slides', 0, 'title'], 'Our Slide 1'), drawn);
    sync(a.room.doc, b.room.doc);
    expect(a.state().spec?.slides[0].title).toBe('Our Slide 1 of many');
    expect(b.state().spec).toEqual(a.state().spec);
  });
});

describe('the views of a deck in a room', () => {
  let root: Root | undefined;
  let host: HTMLElement | undefined;
  const mount = async (element: JSX.Element): Promise<HTMLElement> => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(element);
    });
    return host;
  };
  const settle = async (): Promise<void> => {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
  };
  afterEach(async () => {
    await act(async () => root?.unmount());
    host?.remove();
    root = undefined;
    host = undefined;
  });

  it('useDeckCollaboration seeds an empty room, follows it, and changes it', async () => {
    const room = roomOf();
    const seen: DeckCollaborationHandle[] = [];
    const Probe = (): null => {
      seen.push(useDeckCollaboration(room, { seed: deck(2) }));
      return null;
    };
    await mount(createElement(Probe));
    await settle();
    const last = (): DeckCollaborationHandle => seen[seen.length - 1];
    expect(last().spec?.slides).toHaveLength(2);
    expect(last().readOnly).toBe(false);
    const renders = seen.length;
    await act(async () => {
      last().change(setTextAt(last().spec as DeckSpec, ['slides', 1, 'title'], 'Changed here'));
    });
    expect(last().spec?.slides[1].title).toBe('Changed here');
    expect(last().spec?.slides[0]).toBe(seen[renders - 1].spec?.slides[0]);
    expect(last().canUndo).toBe(true);
    // Somebody else changes the deck: it shows here.
    const other = deckCollaborationOf(roomOf(room.doc));
    other.change(setTextAt(other.state().spec as DeckSpec, ['slides', 0, 'title'], 'Changed there'));
    await act(async () => sync(room.doc, other.room.doc));
    expect(last().spec?.slides.map(slide => slide.title)).toEqual(['Changed there', 'Changed here']);
    await act(async () => last().undo());
    expect(last().spec?.slides.map(slide => slide.title)).toEqual(['Changed there', 'Slide 2']);
  });

  it('useDeckCollaborators gives the rows a Collaborators component takes', async () => {
    const room = roomOf();
    deckCollaborationOf(room).seed(deck(3));
    const seen: (readonly unknown[])[] = [];
    const Probe = (): null => {
      seen.push(useDeckCollaborators(room));
      return null;
    };
    await mount(createElement(Probe));
    await settle();
    await act(async () => room.others([ada({ slide: 'slide-2' })]));
    expect(seen[seen.length - 1]).toEqual([
      { id: 'ada', name: 'Ada', color: '#8250df', focused: true, detail: 'Slide 2', index: 1 },
    ]);
  });

  it('a text somebody else is editing is outlined in their colour, and an edit here is told', async () => {
    const edit = vi.fn();
    const editing = new Map([['slides.0.title', { name: 'Ada', color: 'rgb(130, 80, 223)' }]]);
    const listeners = new Set<() => void>();
    const presence = {
      edit,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      editorOf: (path: string) => editing.get(path),
    };
    const page = await mount(
      createElement(
        TextPresenceContext.Provider,
        { value: presence },
        createElement(
          TextEditScope,
          { at: ['slides', 0], commit: () => undefined },
          createElement(EditableText, { at: 'title', text: 'A title' }),
          createElement(EditableText, { at: ['items', 1], text: 'A point' }),
        ),
      ),
    );
    const [title, point] = [...page.querySelectorAll<HTMLElement>('[data-deck-editable]')];
    expect(title.getAttribute('data-deck-editing-by')).toBe('Ada');
    expect(title.style.outline).toContain('rgb(130, 80, 223)');
    expect(title.title).toBe('Ada is editing this text');
    // Their name, on the text, in their colour.
    const label = title.querySelector<HTMLElement>('[data-collaborator-cursor-label]');
    expect(label?.textContent).toBe('Ada');
    expect(label?.style.backgroundColor).toBe('rgb(130, 80, 223)');
    expect(point.getAttribute('data-deck-editing-by')).toBeNull();
    expect(point.style.outline).toBe('');
    await act(async () => {
      point.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(edit).toHaveBeenLastCalledWith(['slides', 0, 'items', 1]);
    await act(async () => {
      page.querySelector<HTMLElement>('[contenteditable]')?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(edit).toHaveBeenLastCalledWith(undefined);
    // Ada moves to the other text: the texts follow by themselves.
    editing.clear();
    editing.set('slides.0.items.1', { name: 'Ada', color: 'rgb(130, 80, 223)' });
    await act(async () => listeners.forEach(listener => listener()));
    const [first, second] = [...page.querySelectorAll<HTMLElement>('[data-deck-editable]')];
    expect(first.getAttribute('data-deck-editing-by')).toBeNull();
    expect(second.getAttribute('data-deck-editing-by')).toBe('Ada');
  });

  it('the slide rail marks the slides the others are on, a dot each in their colour', async () => {
    const room = roomOf();
    const session = deckCollaborationOf(room);
    session.seed(deck(3));
    room.others([
      { ...ada({ slide: 'slide-2' }), color: 'rgb(130, 80, 223)' },
      { ...ada({ slide: 'slide-2' }), id: 'bob', name: 'Bob', color: 'rgb(9, 105, 218)' },
    ]);
    const page = await mount(
      createElement(DeckThumbnails, {
        id: 'thumbnails',
        spec: deck(3),
        theme: { theme: 'datalayer', colorMode: 'light' } as never,
        current: 0,
        onGo: () => undefined,
        people: session,
      }),
    );
    const options = [...page.querySelectorAll<HTMLElement>('[data-slide-option]')];
    expect(options.map(option => option.querySelectorAll('[data-slide-collaborator]').length)).toEqual([0, 2, 0]);
    const dots = [...options[1].querySelectorAll<HTMLElement>('[data-slide-collaborator]')];
    expect(dots.map(dot => [dot.getAttribute('data-slide-collaborator'), dot.title, dot.style.backgroundColor])).toEqual([
      ['ada', 'Ada is on this slide', 'rgb(130, 80, 223)'],
      ['bob', 'Bob is on this slide', 'rgb(9, 105, 218)'],
    ]);
    const said = (option: HTMLElement): string | null | undefined =>
      page.querySelector(`#${option.getAttribute('aria-describedby')}`)?.textContent;
    expect(said(options[1])).toBe('Ada, Bob here');
    expect(said(options[0])).toBe('');
    // Ada moves to the first slide: the dots follow, by themselves.
    await act(async () =>
      room.others([
        { ...ada({ slide: 'slide-1' }), color: 'rgb(130, 80, 223)' },
        { ...ada({ slide: 'slide-2' }), id: 'bob', name: 'Bob', color: 'rgb(9, 105, 218)' },
      ]),
    );
    expect(options.map(option => option.querySelectorAll('[data-slide-collaborator]').length)).toEqual([1, 1, 0]);
    expect(said(options[0])).toBe('Ada here');
  });
});

describe('the plugin store bound to a room', () => {
  it('seeds the room, sends changes into it and not to the backend, and adopts what the others change', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no backend in a room'));
    const entry = { collection: 'rooms', slug: 'shared', spec: deck(3), source: 'session' as const };
    const id = deckId(entry);
    registerDecks([entry]);
    const room = roomOf();
    const leave = await bindDeckRoom(id, room);
    try {
      expect(deckRoomOf(id)).toBe(room);
      await expect(bindDeckRoom(id, roomOf())).rejects.toThrow('already in a room');
      const session = deckCollaborationOf(room);
      expect(session.state().spec).toEqual(deck(3));
      expect(deckById(id)?.spec).toBe(session.state().spec);
      // An agent replaces slide 2: its title alone changes in the room (its words out, the new ones in), nothing is fetched.
      const before = session.binding.ops;
      await updateSlide(id, 2, { ...deck(3).slides[1], title: 'Replaced' });
      expect(session.binding.ops - before).toBe(2);
      expect(session.state().spec?.slides[1].title).toBe('Replaced');
      expect(deckById(id)?.spec).toBe(session.state().spec);
      expect(fetched).not.toHaveBeenCalled();
      // Somebody else changes the deck: the catalog's copy follows.
      const other = deckCollaborationOf(roomOf(room.doc));
      other.change(setTextAt(other.state().spec as DeckSpec, ['slides', 0, 'title'], 'Changed there'));
      sync(room.doc, other.room.doc);
      expect(deckById(id)?.spec.slides.map(slide => slide.title)).toEqual(['Changed there', 'Replaced', 'Slide 3']);
      // The whole deck given again, as new objects: nothing to send.
      const quiet = session.binding.ops;
      await replaceDeck(id, { spec: JSON.parse(JSON.stringify(deckById(id)?.spec)) as DeckSpec });
      expect(session.binding.ops).toBe(quiet);
    } finally {
      leave();
      unregisterDeck(id);
      fetched.mockRestore();
    }
    expect(deckRoomOf(id)).toBeUndefined();
  });
});
