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
 * @module DeckThumbnails
 */

import type { JSX, KeyboardEvent } from 'react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Text } from '@primer/react';
import { Box, scrollbarSx } from '@datalayer/primer-addons';
import { DeckThemeScope, type DecksTheme } from './host';
import { cssVariables, useDeckLook } from './runtime/DeckRenderer';
import { SlideContent } from './runtime/SlideRenderer';
import type { DeckSpec, SlideSpec } from './types';

/** The local-storage key under which a closed sidebar is remembered. */
export const THUMBNAILS_KEY = 'dla-deck-thumbnails';

/**
 * Whether the sidebar is open: open unless this browser closed it. Open when
 * storage cannot be read (a private window).
 */
export const readThumbnails = (): boolean => {
  try {
    return window.localStorage.getItem(THUMBNAILS_KEY) !== 'closed';
  } catch {
    return true;
  }
};

/** Remember the sidebar closed, or forget that it was. */
export const writeThumbnails = (open: boolean): void => {
  try {
    if (open) {
      window.localStorage.removeItem(THUMBNAILS_KEY);
    } else {
      window.localStorage.setItem(THUMBNAILS_KEY, 'closed');
    }
  } catch {
    // Storage refused: the choice holds while the page is open.
  }
};

/** The sidebar's open state, kept in this browser. */
export const useThumbnails = (): [boolean, (open: boolean) => void] => {
  const [open, setOpen] = useState(readThumbnails);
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
  /** The list that scrolls, which says when the vignette is near sight. */
  root: HTMLElement | null;
};

/** One slide, drawn small once it is near sight, and kept once drawn. */
const Vignette = ({ spec, slide, number, root }: VignetteProps): JSX.Element => {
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
              <SlideContent
                slide={slide}
                template={template}
                theme={theme}
                footer={footer}
                index={number}
                total={spec.slides.length}
                watermark={spec.deck?.watermark}
              />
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
};

/**
 * The list of vignettes, a labelled navigation holding a listbox: one tab
 * stop, the arrow keys (and Home, End) moving within it and the deck with
 * them — the selection follows the keyboard, as in a slide sorter — and
 * Enter or Space moving the deck to the slide reached. The slide on screen
 * is the one selected, and is scrolled into view as the deck moves.
 */
export const DeckThumbnails = ({ id, spec, theme, current, onGo }: DeckThumbnailsProps): JSX.Element => {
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
    const seen = nav.getBoundingClientRect();
    const there = option.getBoundingClientRect();
    if (there.top < seen.top) {
      nav.scrollTop += there.top - seen.top;
    } else if (there.bottom > seen.bottom) {
      nav.scrollTop += there.bottom - seen.bottom;
    }
  }, [current, nav]);
  const focus = (position: number) => {
    const next = Math.min(count - 1, Math.max(0, position));
    setFocused(next);
    nav?.querySelector<HTMLElement>(`[data-slide-option="${next}"]`)?.focus();
    // The deck follows the keyboard: the slide reached is the one shown.
    if (next !== focused) {
      onGo(next);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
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
        sx={{ height: '100%', overflowY: 'auto', bg: 'canvas.default', ...scrollbarSx }}
        ref={setNav}
      >
        <Box
          as="ul"
          role="listbox"
          aria-label="Thumbnails"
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
                data-slide-option={position}
                tabIndex={position === focused ? 0 : -1}
                onClick={() => {
                  setFocused(position);
                  onGo(position);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 2,
                  cursor: 'pointer',
                  borderRadius: 2,
                  outline: 'none',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'accent.fg', outlineOffset: '2px' },
                }}
              >
                <Text
                  aria-hidden="true"
                  sx={{
                    width: 20,
                    textAlign: 'right',
                    fontSize: 0,
                    fontWeight: selected ? 'bold' : 'normal',
                    color: selected ? 'accent.fg' : 'fg.muted',
                  }}
                >
                  {position + 1}
                </Text>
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
                  <Vignette spec={spec} slide={slide} number={position + 1} root={nav} />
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
