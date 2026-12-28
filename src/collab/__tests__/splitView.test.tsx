/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The split view: offered to who is signed in while a deck in a room is
 * open; its second connection the same person under an id of its own; the
 * second side mounted while the view is split and only then, the first one
 * never made again; each side listing its own person before the others.
 */

import { act, useContext, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoroDoc } from 'loro-crdt';

// Primer's switch announces its state through a live region jsdom does not define: the
// switch is stood in for by a button that says the same (`aria-pressed`, `disabled`).
vi.mock('@primer/react', async original => {
  const { createElement } = await import('react');
  return {
    ...(await original<typeof import('@primer/react')>()),
    ToggleSwitch: (props: { checked?: boolean; disabled?: boolean; onClick?: () => void; 'aria-labelledby'?: string }) =>
      createElement('button', {
        type: 'button',
        'data-switch': '',
        'aria-pressed': String(props.checked === true),
        'aria-labelledby': props['aria-labelledby'],
        disabled: props.disabled,
        onClick: props.onClick,
      }),
  };
});

import { DeckCollaborators } from '../DeckCollaborators';
import type { DeckRoom, RoomCollaborator } from '../presence';
import { deckCollaborationOf } from '../session';
import { DeckSelfContext, SplitView, SplitViewToggle } from '../SplitView';
import {
  SPLIT_VIEW_ID_SUFFIX,
  isSplitView,
  splitViewOffer,
  splitViewUser,
  type SplitViewOffer,
} from '../splitViewState';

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

const ADA = { id: 'ada/device', name: 'Ada Lovelace', color: '#8250df' };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

describe('what the page offers', () => {
  it('nothing to who is not signed in, nor while no deck is open', () => {
    expect(splitViewOffer({ signedIn: false, open: true, room: true })).toBe('hidden');
    expect(splitViewOffer({ signedIn: true, open: false, room: false })).toBe('hidden');
  });

  it('a toggle to who is signed in: switched only for a deck in a room, the server\'s or its space\'s', () => {
    expect(splitViewOffer({ signedIn: true, open: true, room: true })).toBe('available');
    expect(splitViewOffer({ signedIn: true, open: true, room: false })).toBe('unavailable');
  });

  it('is split only while asked for and offered: signing out closes it', () => {
    expect(isSplitView(true, 'available')).toBe(true);
    expect(isSplitView(false, 'available')).toBe(false);
    expect(isSplitView(true, 'unavailable')).toBe(false);
    expect(isSplitView(true, 'hidden')).toBe(false);
  });
});

describe('the second connection', () => {
  it('is the same person under an id of its own', () => {
    const user = { ...ADA, avatarUrl: 'https://example.test/ada.png' };
    expect(splitViewUser(user)).toEqual({ ...user, id: `ada/device${SPLIT_VIEW_ID_SUFFIX}` });
    // The person given is not changed: the first connection keeps its id.
    expect(user.id).toBe('ada/device');
  });
});

describe('the toggle', () => {
  const show = (offer: SplitViewOffer, checked: boolean, onChange: (checked: boolean) => void) =>
    act(() =>
      root.render(<SplitViewToggle offer={offer} checked={checked} onChange={onChange} unavailable="In no room." />),
    );
  const toggle = () => host.querySelector('[data-switch]') as HTMLButtonElement | null;

  it('is not drawn when nothing is offered', () => {
    show('hidden', false, () => undefined);
    expect(host.textContent).toBe('');
  });

  it('is labelled "Split view" and asks for the other state', () => {
    const asked: boolean[] = [];
    show('available', false, checked => asked.push(checked));
    expect(document.getElementById(toggle()!.getAttribute('aria-labelledby')!)!.textContent).toBe('Split view');
    act(() => toggle()!.click());
    show('available', true, checked => asked.push(checked));
    expect(toggle()!.getAttribute('aria-pressed')).toBe('true');
    act(() => toggle()!.click());
    expect(asked).toEqual([true, false]);
  });

  it('cannot be switched for a deck in no room, and says why', () => {
    const asked: boolean[] = [];
    show('unavailable', false, checked => asked.push(checked));
    act(() => toggle()!.click());
    expect(asked).toEqual([]);
    expect(host.querySelector('[data-split-view-toggle]')!.getAttribute('title')).toBe('In no room.');
  });
});

describe('the two sides', () => {
  let log: string[];
  let made: number;
  const people = { first: ADA, second: splitViewUser(ADA) };
  const Side = ({ name }: { name: string }) => {
    const self = useContext(DeckSelfContext);
    useEffect(() => {
      log.push(`${name} mounted`);
      return () => {
        log.push(`${name} unmounted`);
      };
    }, [name]);
    return <p data-side={name}>{self?.id ?? 'nobody'}</p>;
  };
  const show = (split: boolean) =>
    act(() =>
      root.render(
        <SplitView
          split={split}
          people={people}
          height="50vh"
          second={() => {
            made += 1;
            return <Side name="second" />;
          }}
        >
          <Side name="first" />
        </SplitView>,
      ),
    );
  beforeEach(() => {
    log = [];
    made = 0;
  });

  it('off, the second side is not made, and the first lists the others only', () => {
    show(false);
    expect(made).toBe(0);
    expect(log).toEqual(['first mounted']);
    expect(host.querySelector('[data-side="first"]')!.textContent).toBe('nobody');
  });

  it('on, two equal sides, each scrolling on its own, each told who its own person is', () => {
    show(true);
    expect((host.querySelector('[data-split-view="on"]') as HTMLElement).style.gridTemplateColumns).toBe(
      'minmax(0, 1fr) minmax(0, 1fr)',
    );
    for (const side of host.querySelectorAll<HTMLElement>('[data-split-view-side]')) {
      expect(side.style.overflowY).toBe('auto');
      expect(side.style.height).toBe('50vh');
    }
    expect([...host.querySelectorAll('[data-side]')].map(side => side.textContent)).toEqual([
      'ada/device',
      `ada/device${SPLIT_VIEW_ID_SUFFIX}`,
    ]);
  });

  it('splitting and closing never makes the first side again, and closing unmounts the second', () => {
    show(false);
    const first = host.querySelector('[data-side="first"]');
    show(true);
    show(false);
    show(true);
    show(false);
    expect(host.querySelector('[data-side="first"]')).toBe(first);
    expect(log).toEqual(['first mounted', 'second mounted', 'second unmounted', 'second mounted', 'second unmounted']);
  });

  it('refuses to split without who the person is on each side', () => {
    expect(() =>
      act(() =>
        root.render(
          <SplitView split height="50vh" second={() => null}>
            <p />
          </SplitView>,
        ),
      ),
    ).toThrow(/people/);
  });
});

describe('the people of a side', () => {
  const second = splitViewUser(ADA);
  /** A room with the other connection of the same person in it. */
  const roomWithTheOther = (): DeckRoom => {
    const peers: RoomCollaborator[] = [{ ...second, peerIds: ['8'], selection: null, focused: true }];
    return {
      doc: new LoroDoc(),
      synced: true,
      readOnly: false,
      close: () => undefined,
      on: (() => () => undefined) as DeckRoom['on'],
      presence: { setLocal: () => undefined, peers: () => peers, subscribe: () => () => undefined },
    };
  };
  const listed = () =>
    [...host.querySelectorAll('[data-collaborator]')].map(item => [
      item.getAttribute('data-collaborator'),
      item.querySelector('[aria-label]')!.getAttribute('aria-label'),
    ]);
  const show = async (self: typeof ADA | null) => {
    const room = roomWithTheOther();
    // The session a `DeckView` would hold: made before the people are drawn.
    deckCollaborationOf(room).retain();
    await act(async () => {
      root.render(
        <DeckSelfContext.Provider value={self}>
          <DeckCollaborators room={room} />
        </DeckSelfContext.Provider>,
      );
    });
  };

  it('are the others only, outside a split view', async () => {
    await show(null);
    expect(listed()).toEqual([[second.id, 'Ada Lovelace']]);
  });

  it('are two of one identity in a split view: the person of the side, and the other connection', async () => {
    await show(ADA);
    expect(listed()).toEqual([
      [ADA.id, 'Ada Lovelace, This side'],
      [second.id, 'Ada Lovelace'],
    ]);
  });
});
