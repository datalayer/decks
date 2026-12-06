/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Presenting, the toolbar is out of sight: fullscreen shows the deck alone.
 * A right-click on the deck brings its actions back, in an overlay at the
 * pointer — the same actions the toolbar offers, as the host allows them,
 * and *Exit fullscreen* (the user, 30 November 2026).
 *
 * The overlay is a Primer `Overlay` holding an `ActionList`, and the drawing
 * tools are the toolbar's own split button. It is drawn inside the
 * fullscreen element — Primer's portal root is moved there while presenting
 * (`usePresentingPortalRoot`), so the split button's menu shows too — and in
 * the deck's theme. The keyboard: the focus goes into it, the arrows, Home,
 * End and Tab move between its items (Tab wraps), Enter runs one, Escape
 * closes it and gives the focus back; a click outside closes it, and so does
 * running an action.
 *
 * Everything drawn over the presented deck carries `data-deck-chrome`: Reveal
 * leaves the keys pressed in it alone (see `DeckRenderer`), its swipe too
 * (`data-prevent-swipe`), and a right-click in it opens nothing.
 *
 * @module PresentMenu
 */

import type { ElementType, JSX, KeyboardEvent, ReactNode, RefObject } from 'react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionList, Overlay, registerPortalRoot } from '@primer/react';
import { Box, SCROLLBAR_CLASS, ScrollbarStyles } from '@datalayer/primer-addons';
import { DECK_CHROME_ATTRIBUTE } from './deckChrome';

/** Primer's own default portal root, created on demand at the end of the body. */
const PRIMER_PORTAL_ROOT_ID = '__primerPortalRoot__';

/**
 * While `on` (presenting), Primer's overlays open inside `element`, the
 * fullscreen deck: fullscreen shows nothing outside it, and a menu opened in
 * the body would open out of sight. Put back when presenting ends.
 */
export const usePresentingPortalRoot = (element: HTMLElement | null, on: boolean): void => {
  useLayoutEffect(() => {
    if (!element || !on) {
      return undefined;
    }
    const root = document.createElement('div');
    root.className = 'dla-deck-portal-root';
    root.setAttribute(DECK_CHROME_ATTRIBUTE, '');
    root.setAttribute('data-prevent-swipe', '');
    Object.assign(root.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      width: '100%',
      zIndex: '60',
    });
    element.appendChild(root);
    registerPortalRoot(root);
    return () => {
      // Primer's own back, or a detached element, which makes Primer make its own again.
      registerPortalRoot(
        document.getElementById(PRIMER_PORTAL_ROOT_ID) ?? document.createElement('div'),
      );
      root.remove();
    };
  }, [element, on]);
};

type KeyboardLock = { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };

/**
 * Escape kept for the page while `on` and fullscreen: it closes the overlay
 * or the panel instead of leaving fullscreen too (Keyboard Lock — Chromium;
 * elsewhere the browser still leaves fullscreen on Escape). Holding Escape
 * still leaves.
 */
export const useEscapeKept = (on: boolean): void => {
  useEffect(() => {
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
    if (!on || !document.fullscreenElement || !keyboard?.lock) {
      return undefined;
    }
    keyboard.lock(['Escape']).catch(() => undefined);
    return () => keyboard.unlock?.();
  }, [on]);
};

/** One action of the overlay. */
export type PresentMenuItem = {
  id: string;
  label: string;
  icon: ElementType;
  onSelect: () => void;
  disabled?: boolean;
  /** A toggle that is on (the notes shown, a panel open). */
  active?: boolean;
  variant?: 'default' | 'danger';
  /** The section it sits in; sections keep their first order, a line between each. */
  group: string;
};

/** Where the overlay opens: the pointer, in the deck element's coordinates. */
export type PresentMenuPosition = { x: number; y: number };

const FOCUSABLE =
  'button:not([disabled]), [tabindex]:not([tabindex="-1"]):not([aria-disabled="true"])';
const MARGIN = 8;

/**
 * The overlay itself, at `at` in `container` (the deck element), its items
 * in their sections, and `draw` — the drawing tools — in a row of its own
 * after the section named `drawAfter` (first when there is none such).
 */
export const PresentMenu = ({
  at,
  container,
  items,
  draw,
  drawAfter,
  onClose,
}: {
  at: PresentMenuPosition;
  container: HTMLElement;
  items: readonly PresentMenuItem[];
  draw?: ReactNode;
  drawAfter?: string;
  onClose: () => void;
}): JSX.Element => {
  const overlay = useRef<HTMLDivElement>(null);
  // The focus goes back where it was when the overlay opened.
  const returnFocus = useRef<HTMLElement | null>(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  // Kept inside the deck: moved left and up when the pointer is too near an edge.
  const [place, setPlace] = useState(at);
  useLayoutEffect(() => {
    const node = overlay.current;
    if (!node) {
      setPlace(at);
      return;
    }
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    const room = { width: container.clientWidth, height: container.clientHeight };
    setPlace({
      x: room.width > 0 ? Math.max(MARGIN, Math.min(at.x, room.width - width - MARGIN)) : at.x,
      y: room.height > 0 ? Math.max(MARGIN, Math.min(at.y, room.height - height - MARGIN)) : at.y,
    });
  }, [at, container]);
  useEscapeKept(true);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const node = overlay.current;
    // Keys in the split button's own menu are its own (it is a child here, portaled elsewhere).
    if (!node || !node.contains(event.target as Node)) {
      return;
    }
    const all = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (all.length === 0) {
      return;
    }
    const now = all.indexOf(document.activeElement as HTMLElement);
    const go = (next: number) => {
      event.preventDefault();
      all[(next + all.length) % all.length].focus();
    };
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        go(now + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        go(now < 0 ? all.length - 1 : now - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(all.length - 1);
        break;
      case 'Tab':
        go(event.shiftKey ? (now < 0 ? all.length - 1 : now - 1) : now + 1);
        break;
      default:
        break;
    }
  };

  const groups: string[] = [];
  for (const item of items) {
    if (!groups.includes(item.group)) {
      groups.push(item.group);
    }
  }
  const run = (item: PresentMenuItem) => {
    onClose();
    item.onSelect();
  };

  return (
    <Overlay
      ref={overlay}
      role="dialog"
      aria-label="Deck actions"
      className={`dla-deck-present-menu ${SCROLLBAR_CLASS}`}
      data-deck-chrome=""
      data-prevent-swipe=""
      top={place.y}
      left={place.x}
      width="auto"
      height="auto"
      returnFocusRef={returnFocus as RefObject<HTMLElement>}
      onEscape={onClose}
      onClickOutside={onClose}
      onKeyDown={onKeyDown}
      // Never the browser's menu over this one.
      onContextMenu={(event) => event.preventDefault()}
      style={{
        minWidth: 220,
        maxHeight: Math.max(160, container.clientHeight - 2 * MARGIN),
        overflowY: 'auto',
      }}
    >
      <ScrollbarStyles />
      <ActionList>
        {draw && !(drawAfter && groups.includes(drawAfter)) && (
          <Box as="li" role="none" data-present-draw="" sx={{ listStyle: 'none', px: 2, py: 1 }}>
            {draw}
          </Box>
        )}
        {groups.map((group, position) => (
          <Fragment key={group}>
            {position > 0 && <ActionList.Divider />}
            {items
              .filter((item) => item.group === group)
              .map((item) => {
                const Icon = item.icon;
                return (
                  <ActionList.Item
                    key={item.id}
                    data-present-action={item.id}
                    disabled={item.disabled}
                    variant={item.variant}
                    active={item.active}
                    onSelect={() => run(item)}
                  >
                    <ActionList.LeadingVisual>
                      <Icon />
                    </ActionList.LeadingVisual>
                    {item.label}
                  </ActionList.Item>
                );
              })}
            {draw && group === drawAfter && (
              <Box
                as="li"
                role="none"
                data-present-draw=""
                sx={{ listStyle: 'none', px: 2, py: 1 }}
              >
                {draw}
              </Box>
            )}
          </Fragment>
        ))}
      </ActionList>
    </Overlay>
  );
};
