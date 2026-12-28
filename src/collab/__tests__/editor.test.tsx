/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `DeckEditor` given a room: the deck is the room's, two editors on two
 * documents show each other's changes, undo is each person's own, and
 * nothing is saved from the editor.
 */

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoroDoc } from 'loro-crdt';
import { DeckEditor, type DeckEditorHandle, type DeckEditorState } from '../../editor';
import { setTextAt } from '../../textEdit';
import type { DeckSpec } from '../../types';
import type { DeckRoom, RoomCollaborator } from '../presence';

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

const spec: DeckSpec = {
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { id: 'one', type: 'section', title: 'One' },
    { id: 'two', type: 'bullets', title: 'Two', items: ['Fast', 'Cheap'] },
  ],
};
const titles = (deck: DeckSpec) => deck.slides.map(slide => slide.title);

let nextPeer = 500n;
const roomOf = (from?: LoroDoc, readOnly = false): DeckRoom & { others: (peers: RoomCollaborator[]) => void } => {
  const doc = new LoroDoc();
  doc.setPeerId(nextPeer);
  nextPeer += 1n;
  if (from) {
    doc.import(from.export({ mode: 'snapshot' }));
  }
  let peers: RoomCollaborator[] = [];
  const listeners = new Set<() => void>();
  return {
    doc,
    synced: true,
    readOnly,
    close: () => undefined,
    // The room's word does not change in these tests: nothing to tell.
    on: () => () => undefined,
    presence: {
      setLocal: () => undefined,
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
};
const sync = (a: LoroDoc, b: LoroDoc): void => {
  const fromA = a.export({ mode: 'update', from: b.version() });
  const fromB = b.export({ mode: 'update', from: a.version() });
  b.import(fromA);
  a.import(fromB);
};

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('the editor of a deck in a room', () => {
  it('seeds an empty room with its deck, shows no Save, and sends each change into the room', async () => {
    const room = roomOf();
    const handle = createRef<DeckEditorHandle>();
    const changes: DeckSpec[] = [];
    const states: DeckEditorState[] = [];
    const onSave = vi.fn();
    const host = mount(
      createElement(DeckEditor, {
        ref: handle,
        defaultValue: spec,
        collaboration: room,
        onSave,
        onChange: (next: DeckSpec) => changes.push(next),
        onStateChange: (state: DeckEditorState) => states.push(state),
      }),
    );
    // Until the session is loaded the editor waits.
    expect(host.querySelector('[data-deck-joining]')).not.toBeNull();
    await settle();
    expect(host.querySelector('[data-deck-joining]')).toBeNull();
    expect(host.querySelector('[data-deck-count]')?.textContent).toBe('2 slides');
    expect(host.querySelector('[data-deck-save]')).toBeNull();
    expect(titles(handle.current!.spec())).toEqual(['One', 'Two']);

    // Somebody joins the room on another document, and edits there.
    const other = roomOf(room.doc);
    const otherHandle = createRef<DeckEditorHandle>();
    const otherHost = mount(createElement(DeckEditor, { ref: otherHandle, collaboration: other }));
    await settle();
    expect(titles(otherHandle.current!.spec())).toEqual(['One', 'Two']);

    // A change here (the Specification tab applied, as an agent or a panel would change the deck).
    const before = handle.current!.spec();
    const field = (): HTMLTextAreaElement =>
      host.querySelector('textarea[aria-label^="Deck specification"]') as HTMLTextAreaElement;
    const tab = (name: string) =>
      act(() =>
        Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
          .find(button => button.textContent?.trim() === name)!
          .click(),
      );
    tab('Specification');
    act(() => {
      const value = JSON.stringify(setTextAt(before, ['slides', 0, 'title'], 'One, here'), null, 2);
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    tab('Slides');
    await settle();
    expect(titles(handle.current!.spec())).toEqual(['One, here', 'Two']);
    // The slide that did not change is the very same object: nothing redraws it.
    expect(handle.current!.spec().slides[1]).toBe(before.slides[1]);
    expect(changes).toHaveLength(1);
    expect(states[states.length - 1]).toMatchObject({ canUndo: true, canRedo: false, dirty: false });

    // It reaches the other editor; a change there reaches this one.
    await act(async () => sync(room.doc, other.doc));
    expect(titles(otherHandle.current!.spec())).toEqual(['One, here', 'Two']);
    expect(otherHost.querySelector('[data-deck-undo]')?.hasAttribute('disabled')).toBe(true);

    // Undo here undoes this person's change, and reaches the other editor too.
    act(() => handle.current!.undo());
    expect(titles(handle.current!.spec())).toEqual(['One', 'Two']);
    await act(async () => sync(room.doc, other.doc));
    expect(titles(otherHandle.current!.spec())).toEqual(['One', 'Two']);
    act(() => handle.current!.redo());
    expect(titles(handle.current!.spec())).toEqual(['One, here', 'Two']);

    // Save does nothing in a room: the room keeps the deck.
    await expect(handle.current!.save()).resolves.toBe(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('a reader in a read-only room sees the deck and the changes of the others, and changes nothing', async () => {
    const owner = roomOf();
    const ownerHandle = createRef<DeckEditorHandle>();
    mount(createElement(DeckEditor, { ref: ownerHandle, defaultValue: spec, collaboration: owner }));
    await settle();
    const reader = roomOf(owner.doc, true);
    const handle = createRef<DeckEditorHandle>();
    const went = vi.fn();
    const host = mount(createElement(DeckEditor, { ref: handle, collaboration: reader, onSlideChange: went }));
    await settle();
    expect(titles(handle.current!.spec())).toEqual(['One', 'Two']);
    expect(host.querySelector('[data-deck-undo]')).toBeNull();
    // The header says the deck is read only here.
    expect(host.querySelector('[data-deck-editor] [role="toolbar"] [data-deck-read-only]')?.textContent).toBe('Read only');
    // A person on the deck, on its second slide: a dot beside it in the rail when it is open.
    await act(async () => reader.others([{ id: 'ada', name: 'Ada', color: 'rgb(130, 80, 223)', peerIds: ['1'], selection: { slide: 'two' }, focused: true }]));
    const dots = host.querySelectorAll('[data-slide-collaborator]');
    const rail = host.querySelector('[data-slide-option]');
    expect(rail ? dots.length : 1).toBe(1);
    // And in the editor's header, once: their avatar, saying their slide. A press goes there.
    const avatars = host.querySelectorAll<HTMLElement>('[data-deck-collaborators] [data-collaborator="ada"]');
    expect(avatars).toHaveLength(1);
    const avatar = avatars[0].querySelector<HTMLButtonElement>('button');
    expect(avatar?.getAttribute('aria-label')).toBe('Ada, Slide 2');
    await act(async () => avatar?.click());
    expect(went).toHaveBeenLastCalledWith(2);
  });
});
