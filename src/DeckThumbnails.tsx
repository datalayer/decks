/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The *Thumbnails* sidebar: every slide of the deck as a small numbered vignette
 * on the left of the deck, the one on screen outlined in the accent colour.
 * A click — or Enter on the one the arrow keys reached — moves the deck there.
 *
 * A vignette is the slide's own content (`SlideContent`), drawn in the deck's
 * theme (`useDeckLook`) at the deck's 1280×720 and scaled down by CSS: no
 * Reveal per vignette. Each is drawn once it comes near the sidebar's visible
 * part, so a deck of thirty slides draws only what is looked at.
 *
 * For the deck's owner (`edit`) it is a slide sorter too: a toolbar above the
 * vignettes adds a slide, copies the current one, moves it up or down and
 * deletes it; a vignette is dragged to where it goes; and the keyboard does
 * the same from the list (Alt+↑ and Alt+↓ move, Ctrl/⌘+D copies, Delete
 * removes). What happened is said in a live region.
 *
 * @module DeckThumbnails
 */

import type { JSX, KeyboardEvent } from 'react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IconButton, Text } from '@primer/react';
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, PlusIcon, TrashIcon } from '@primer/octicons-react';
import { Box } from '@datalayer/primer-addons';
import { DeckThemeScope, type DecksTheme } from './host';
import { cssVariables, useDeckLook } from './runtime/DeckRenderer';
import { SlideContent } from './runtime/SlideRenderer';
import { DeckComponentsProvider, type DeckComponentOrder } from './deckComponents/scope';
import type { DeckSpec, SlideSpec } from './types';
import { useSlideCollaborators, type DeckPeople } from './collab/react';

/** The local-storage key under which the reader's choice is remembered: `open` or `closed`. */
export const THUMBNAILS_KEY = 'dla-deck-thumbnails';

/**
 * Whether the sidebar is open: as this browser last chose, else as the host
 * starts it (`initially`), which also holds when storage cannot be read (a
 * private window).
 */
export const readThumbnails = (initially = true): boolean => {
  try {
    const chosen = window.localStorage.getItem(THUMBNAILS_KEY);
    return chosen === null ? initially : chosen === 'open';
  } catch {
    return initially;
  }
};

/** Remember the sidebar open or closed. */
export const writeThumbnails = (open: boolean): void => {
  try {
    window.localStorage.setItem(THUMBNAILS_KEY, open ? 'open' : 'closed');
  } catch {
    // Storage refused: the choice holds while the page is open.
  }
};

/** The sidebar's open state, kept in this browser. */
export const useThumbnails = (initially = true): [boolean, (open: boolean) => void] => {
  const [open, setOpen] = useState(() => readThumbnails(initially));
  const choose = (next: boolean) => {
    writeThumbnails(next);
    setOpen(next);
  };
  return [open, choose];
};

/** A vignette's width; its height is 9/16 of it. */
export const VIGNETTE_WIDTH = 160;
const SLIDE_WIDTH = 1280;
const SLIDE_HEIGHT = 720;
const SCALE = VIGNETTE_WIDTH / SLIDE_WIDTH;

/** What a vignette says: "Slide N: its title", or "Slide N" when it has none. */
export const vignetteLabel = (slide: SlideSpec, number: number): string =>
  slide.title ? `Slide ${number}: ${slide.title}` : `Slide ${number}`;

type VignetteProps = {
  spec: DeckSpec;
  slide: SlideSpec;
  number: number;
  componentOrder?: DeckComponentOrder;
  /** The list that scrolls, which says when the vignette is near sight. */
  root: HTMLElement | null;
};

/** One slide, drawn small once it is near sight, and kept once drawn. */
const Vignette = ({ spec, slide, number, root, componentOrder }: VignetteProps): JSX.Element => {
  const { template, theme, footer } = useDeckLook(spec);
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = box.current;
    if (seen || !node) {
      return undefined;
    }
    // Where there is no observer (a test's DOM), there is nothing to wait for.
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setSeen(true);
        }
      },
      { root, rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen, root]);
  const painted: CSSProperties = {
    ...cssVariables(theme),
    position: 'absolute',
    top: 0,
    left: 0,
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    transform: `scale(${SCALE})`,
    transformOrigin: 'top left',
    overflow: 'hidden',
    pointerEvents: 'none',
    lineHeight: 1,
    color: 'var(--dla-deck-foreground)',
    colorScheme: 'var(--dla-deck-color-scheme)' as CSSProperties['colorScheme'],
    fontFamily: 'var(--dla-deck-font)',
    background: slide.backgroundImage
      ? `center / cover no-repeat url(${JSON.stringify(slide.backgroundImage)}), ${slide.background ?? 'var(--dla-deck-background)'}`
      : (slide.background ?? 'var(--dla-deck-background)'),
  };
  return (
    <Box
      ref={box}
      data-slide-vignette={number}
      sx={{ position: 'relative', width: VIGNETTE_WIDTH, height: (VIGNETTE_WIDTH * 9) / 16, overflow: 'hidden' }}
    >
      {seen && (
        // The deck's class, for its stylesheet; inert, for a slide's links
        // and buttons are not the sidebar's.
        <div className="dla-deck dla-deck-vignette" style={painted} aria-hidden="true" inert>
          <div className="dla-deck-vignette-slides" style={{ width: '100%', height: '100%' }}>
            <section style={{ height: '100%', textAlign: 'left' }}>
              <DeckComponentsProvider
                components={spec.components}
                order={componentOrder}
                variables={cssVariables(theme) as unknown as Record<string, string | number>}
              >
                <SlideContent
                  slide={slide}
                  template={template}
                  theme={theme}
                  footer={footer}
                  index={number}
                  total={spec.slides.length}
                  watermark={spec.deck?.watermark}
                />
              </DeckComponentsProvider>
            </section>
          </div>
        </div>
      )}
    </Box>
  );
};

export type DeckThumbnailsProps = {
  id: string;
  spec: DeckSpec;
  /** The deck's theme in force, which the vignettes are drawn in. */
  theme: DecksTheme;
  /** The slide on screen, 0-based. */
  current: number;
  /** Move the deck to this slide, 0-based. */
  onGo: (index: number) => void;
  /** The deck is the reader's to change: the sidebar is a slide sorter too. */
  edit?: ThumbnailsEdit;
  /** As the deck beside it: whose component draws a name both have (`DeckComponentOrder`). */
  componentOrder?: DeckComponentOrder;
  /**
   * Where the others on the deck are (a deck's session): a dot in their
   * colour beside the slide each is on. Each slide follows its own people,
   * so somebody moving redraws two rows of dots and nothing else.
   */
  people?: DeckPeople;
};

/** The others on one slide: a dot each, in their colour, and their names for a screen reader (`saidBy`). */
const SlideCollaborators = ({
  people,
  position,
  saidBy,
}: {
  people: DeckPeople;
  position: number;
  saidBy: string;
}): JSX.Element => {
  const there = useSlideCollaborators(people, position);
  return (
    <>
      <span id={saidBy} hidden>
        {there.length > 0 ? `${there.map(each => each.name).join(', ')} here` : ''}
      </span>
      {there.map(each => (
        <Box
          key={each.id}
          as="span"
          title={each.editing ? `${each.name} is editing this slide` : `${each.name} is on this slide`}
          data-slide-collaborator={each.id}
          sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0 }}
          style={{ backgroundColor: each.color, opacity: each.focused ? 1 : 0.5 }}
        />
      ))}
    </>
  );
};

/** What the sidebar of an owner's deck does to its slides; every index 0-based. */
export type ThumbnailsEdit = {
  /** *New slide* was pressed: the host offers the layouts (`button` gets the focus back). */
  onNew: (button: HTMLElement | null) => void;
  /** Whether the host's layout chooser is open, and its id, for the button to say. */
  newOpen?: boolean;
  newControls?: string;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onMove: (from: number, to: number) => void;
};

/**
 * The list of vignettes, a labelled navigation holding a listbox: one tab
 * stop, the arrow keys (and Home, End) moving within it and the deck with
 * them — the selection follows the keyboard, as in a slide sorter — and
 * Enter or Space moving the deck to the slide reached. The slide on screen
 * is the one selected, and is scrolled into view as the deck moves.
 */
export const DeckThumbnails = ({ id, spec, theme, current, onGo, edit, componentOrder, people }: DeckThumbnailsProps): JSX.Element => {
  // What the last change to the slides was, said to a screen reader.
  const [said, setSaid] = useState('');
  // The vignette being dragged, and the one it is held over.
  const [dragged, setDragged] = useState<number | undefined>();
  const [over, setOver] = useState<number | undefined>();
  // A change the keyboard made (one refused, at either end, is none): the focus follows the slide to where it lands.
  const follow = useRef(false);
  // The navigation, which scrolls: where the vignettes are looked for.
  const [nav, setNav] = useState<HTMLElement | null>(null);
  // The vignette the keyboard is on: the current one until the arrows move.
  const [focused, setFocused] = useState(current);
  const count = spec.slides.length;
  useEffect(() => {
    setFocused(current);
    // Scrolled within the sidebar only: the page itself stays where it is.
    const option = nav?.querySelector<HTMLElement>(`[data-slide-option="${current}"]`);
    if (!nav || !option) {
      return;
    }
    if (follow.current) {
      follow.current = false;
      option.focus();
    }
    const seen = nav.getBoundingClientRect();
    const there = option.getBoundingClientRect();
    if (there.top < seen.top) {
      nav.scrollTop += there.top - seen.top;
    } else if (there.bottom > seen.bottom) {
      nav.scrollTop += there.bottom - seen.bottom;
    }
  }, [current, nav, count, spec.slides]);
  const focus = (position: number) => {
    const next = Math.min(count - 1, Math.max(0, position));
    setFocused(next);
    nav?.querySelector<HTMLElement>(`[data-slide-option="${next}"]`)?.focus();
    // The deck follows the keyboard: the slide reached is the one shown.
    if (next !== focused) {
      onGo(next);
    }
  };
  const move = (from: number, to: number, fromKeyboard = false) => {
    if (!edit || to < 0 || to >= count || to === from) {
      return;
    }
    edit.onMove(from, to);
    follow.current = fromKeyboard;
    setSaid(`Slide ${from + 1} moved to position ${to + 1} of ${count}.`);
  };
  const duplicate = (position: number, fromKeyboard = false) => {
    edit?.onDuplicate(position);
    follow.current = fromKeyboard;
    setSaid(`Slide ${position + 1} copied as slide ${position + 2}.`);
  };
  const remove = (position: number, fromKeyboard = false) => {
    if (!edit || count <= 1) {
      return;
    }
    edit.onDelete(position);
    follow.current = fromKeyboard;
    setSaid(`Slide ${position + 1} deleted; ${count - 1} left.`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (edit) {
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        move(focused, focused + (event.key === 'ArrowUp' ? -1 : 1), true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        duplicate(focused, true);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        remove(focused, true);
        return;
      }
    }
    const moves: Record<string, number> = {
      ArrowDown: focused + 1,
      ArrowRight: focused + 1,
      ArrowUp: focused - 1,
      ArrowLeft: focused - 1,
      Home: 0,
      End: count - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      focus(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onGo(focused);
    }
  };
  return (
    <DeckThemeScope theme={theme}>
      <Box
        as="nav"
        id={id}
        aria-label="Thumbnails"
        data-deck-chrome=""
        data-prevent-swipe=""
        sx={{ height: '100%', width: '100%', overflowY: 'auto', bg: 'canvas.default' }}
        ref={setNav}
      >
        {edit && (
          <Box
            role="toolbar"
            aria-label="Slides"
            data-slides-toolbar=""
            sx={{
              position: 'sticky',
              top: 0,
              zIndex: 1,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 1,
              px: 2,
              py: 1,
              bg: 'canvas.default',
              borderBottomWidth: 1,
              borderBottomStyle: 'solid',
              borderBottomColor: 'border.default',
            }}
          >
            <IconButton
              icon={PlusIcon}
              aria-label="New slide"
              aria-expanded={Boolean(edit.newOpen)}
              aria-controls={edit.newOpen ? edit.newControls : undefined}
              size="small"
              variant="invisible"
              onClick={event => edit.onNew(event.currentTarget)}
              data-slides-new=""
            />
            <IconButton
              icon={CopyIcon}
              aria-label={`Duplicate slide ${current + 1}`}
              size="small"
              variant="invisible"
              onClick={() => duplicate(current)}
              data-slides-duplicate=""
            />
            <IconButton
              icon={ArrowUpIcon}
              aria-label={`Move slide ${current + 1} up`}
              size="small"
              variant="invisible"
              disabled={current === 0}
              onClick={() => move(current, current - 1)}
              data-slides-up=""
            />
            <IconButton
              icon={ArrowDownIcon}
              aria-label={`Move slide ${current + 1} down`}
              size="small"
              variant="invisible"
              disabled={current >= count - 1}
              onClick={() => move(current, current + 1)}
              data-slides-down=""
            />
            <IconButton
              icon={TrashIcon}
              aria-label={`Delete slide ${current + 1}`}
              size="small"
              variant="invisible"
              disabled={count <= 1}
              onClick={() => remove(current)}
              data-slides-delete=""
            />
          </Box>
        )}
        {edit && (
          <Box
            role="status"
            aria-live="polite"
            data-slides-said=""
            sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}
          >
            {said}
          </Box>
        )}
        <Box
          as="ul"
          role="listbox"
          aria-label="Thumbnails"
          aria-description={
            edit ? 'Alt+Up and Alt+Down move the slide, Control+D copies it, Delete removes it.' : undefined
          }
          onKeyDown={onKeyDown}
          sx={{ listStyle: 'none', m: 0, p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}
        >
          {spec.slides.map((slide, position) => {
            const selected = position === current;
            return (
              <Box
                as="li"
                key={slide.id ?? `${position}-${slide.type}`}
                role="option"
                aria-selected={selected}
                aria-label={vignetteLabel(slide, position + 1)}
                // Who else is on the slide, said after its name: written by the dots themselves.
                aria-describedby={people ? `${id}-here-${position}` : undefined}
                data-slide-option={position}
                tabIndex={position === focused ? 0 : -1}
                onClick={() => {
                  setFocused(position);
                  onGo(position);
                }}
                draggable={edit ? true : undefined}
                onDragStart={
                  edit
                    ? event => {
                        setDragged(position);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(position));
                      }
                    : undefined
                }
                onDragOver={
                  edit && dragged !== undefined
                    ? event => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        setOver(position);
                      }
                    : undefined
                }
                onDrop={
                  edit && dragged !== undefined
                    ? event => {
                        event.preventDefault();
                        move(dragged, position);
                        setDragged(undefined);
                        setOver(undefined);
                      }
                    : undefined
                }
                onDragEnd={
                  edit
                    ? () => {
                        setDragged(undefined);
                        setOver(undefined);
                      }
                    : undefined
                }
                data-slide-drop={over === position && dragged !== undefined && dragged !== position ? '' : undefined}
                sx={{
                  opacity: dragged === position ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 2,
                  cursor: 'pointer',
                  borderRadius: 2,
                  // Where the dragged slide lands: dashed around the slide it takes the place of.
                  outline: over === position && dragged !== undefined && dragged !== position ? '2px dashed' : 'none',
                  outlineColor: 'accent.emphasis',
                  outlineOffset: '2px',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'accent.fg', outlineOffset: '2px' },
                }}
              >
                <Box sx={{ width: 20, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
                  <Text
                    aria-hidden="true"
                    sx={{
                      fontSize: 0,
                      fontWeight: selected ? 'bold' : 'normal',
                      color: selected ? 'accent.fg' : 'fg.muted',
                    }}
                  >
                    {position + 1}
                  </Text>
                  {/* Who else is on this slide: a dot each, in their colour. */}
                  {people ? <SlideCollaborators people={people} position={position} saidBy={`${id}-here-${position}`} /> : null}
                </Box>
                <Box
                  sx={{
                    borderRadius: 2,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: selected ? 'accent.emphasis' : 'border.default',
                    overflow: 'hidden',
                    lineHeight: 0,
                  }}
                >
                  <Vignette spec={spec} slide={slide} number={position + 1} root={nav} componentOrder={componentOrder} />
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
    </DeckThemeScope>
  );
};

export default DeckThumbnails;
