/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck in a conversation: what `deck_show` answered, drawn by the deck's
 * own slide layouts, one slide at a time.
 *
 * Each slide is its content (`SlideContent`) at the deck's 1280×720, scaled
 * to the width the conversation gives, as a vignette of the *Slides* sidebar
 * is: no Reveal. The page holds a run of slides; going past its ends asks
 * for the next run (one call of `deck_show`, by the host).
 *
 * Left out, and said where it shows: a deck's own components (their code is
 * never sent to this page) and Mermaid diagrams.
 *
 * @module view/DeckShown
 */

import type { JSX } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { themeConfigs, type ThemeVariant } from '@datalayer/primer-addons';
import { DecksHostProvider, type DecksHost } from '../host';
import { cssVariables, useDeckLook } from '../runtime/DeckRenderer';
import { SlideContent } from '../runtime/SlideRenderer';
import { DeckComponentsProvider } from '../deckComponents/scope';
import { registerDeckComponents } from '../registry/components';
import type { DeckMeta, DeckSpec, SlideSpec } from '../types';
import type { ViewHost } from './host';

const SLIDE_WIDTH = 1280;
const SLIDE_HEIGHT = 720;

/** What `deck_show` answers, for this page. */
export type DeckShownData = {
  deck: DeckMeta;
  /** The slides of the run, in order. */
  slides: SlideSpec[];
  /** Where the run starts in the deck, from 0. */
  offset: number;
  total_slides: number;
  /** The slide to open on, from 0 in the deck. */
  slide: number;
  /** The names of the deck's own components: their code is not sent here. */
  components: string[];
  query: { room_id: string; offset?: number; limit?: number; slide?: number };
};

const noticed = new Set<string>();

/**
 * A notice where each of the deck's own components would be drawn: a slide
 * that names one says where it is drawn. Called before the deck is drawn.
 */
export const noticeDeckComponents = (names: readonly string[]): void => {
  const fresh = names.filter(name => !noticed.has(name));
  if (!fresh.length) {
    return;
  }
  registerDeckComponents(
    Object.fromEntries(
      fresh.map(name => [
        name,
        (): JSX.Element => (
          <div className="dla-slide-error">
            The component {name} is drawn in the deck's own page, not in a conversation.
          </div>
        ),
      ]),
    ),
  );
  fresh.forEach(name => noticed.add(name));
};

type SlideBoxProps = {
  spec: DeckSpec;
  slide: SlideSpec;
  number: number;
  total: number;
};

/** One slide at the width of the conversation. */
const SlideBox = ({ spec, slide, number, total }: SlideBoxProps): JSX.Element => {
  const { template, theme, footer } = useDeckLook(spec);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) {
      return undefined;
    }
    const measure = (): void => setScale(node.clientWidth / SLIDE_WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const variables = cssVariables(theme);
  const painted: CSSProperties = {
    ...variables,
    position: 'absolute',
    top: 0,
    left: 0,
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
    overflow: 'hidden',
    lineHeight: 1,
    color: 'var(--dla-deck-foreground)',
    colorScheme: 'var(--dla-deck-color-scheme)' as CSSProperties['colorScheme'],
    fontFamily: 'var(--dla-deck-font)',
    // A picture behind a slide is drawn where it is written in the deck
    // (`data:`); one kept elsewhere is not fetched by this page.
    background: slide.backgroundImage?.startsWith('data:image/')
      ? `center / cover no-repeat url(${JSON.stringify(slide.backgroundImage)}), ${slide.background ?? 'var(--dla-deck-background)'}`
      : (slide.background ?? 'var(--dla-deck-background)'),
  };
  return (
    <div ref={box} className="dla-shown-slide" style={{ height: scale ? SLIDE_HEIGHT * scale : undefined }}>
      {scale > 0 && (
        <div className="dla-deck dla-deck-vignette" style={painted}>
          <div className="dla-deck-vignette-slides" style={{ width: '100%', height: '100%' }}>
            <section style={{ height: '100%', textAlign: 'left' }}>
              {/* The deck's own components are not given: a notice stands for each (`noticeDeckComponents`). */}
              <DeckComponentsProvider
                components={undefined}
                variables={variables as unknown as Record<string, string | number>}
              >
                <SlideContent
                  slide={slide}
                  template={template}
                  theme={theme}
                  footer={footer}
                  index={number}
                  total={total}
                  watermark={spec.deck?.watermark}
                />
              </DeckComponentsProvider>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};

export type DeckShownProps = {
  data: DeckShownData;
  host: ViewHost;
};

/** A deck, one slide at a time, with what moves through it. */
export const DeckShown = ({ data, host }: DeckShownProps): JSX.Element => {
  const { deck, slides, offset, total_slides: total } = data;
  const first = offset;
  const last = offset + slides.length - 1;
  const [current, setCurrent] = useState(data.slide);
  // A new run (another page of the deck, a refresh) says where it opens.
  useEffect(() => setCurrent(data.slide), [data]);
  const at = Math.min(Math.max(current, first), Math.max(last, first));
  const slide = slides[at - first];

  const decksHost = useMemo<Partial<DecksHost>>(() => {
    // The theme the deck asks for, where it is one this package knows.
    const theme: ThemeVariant = deck.theme && deck.theme in themeConfigs ? (deck.theme as ThemeVariant) : 'datalayer';
    const colorMode = deck.colorMode === 'light' || deck.colorMode === 'dark' ? deck.colorMode : host.theme;
    return { useTheme: () => ({ theme, colorMode }) };
  }, [deck.theme, deck.colorMode, host.theme]);
  const spec = useMemo<DeckSpec>(() => ({ deck, slides }), [deck, slides]);

  const go = (to: number): void => {
    if (to < 0 || to >= total || host.busy) {
      return;
    }
    if (to >= first && to <= last) {
      setCurrent(to);
      return;
    }
    // Past the run in hand: the run that holds the slide asked for.
    const limit = data.query.limit ?? slides.length;
    void host.show({ offset: Math.floor(to / limit) * limit, slide: to });
  };
  const reachable = (to: number): boolean =>
    to >= 0 && to < total && !host.busy && ((to >= first && to <= last) || host.calls);

  return (
    <DecksHostProvider host={decksHost}>
      <div
        className="dla-shown"
        tabIndex={0}
        onKeyDown={event => {
          if (event.key === 'ArrowRight' || event.key === 'PageDown') {
            event.preventDefault();
            go(at + 1);
          } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
            event.preventDefault();
            go(at - 1);
          }
        }}
      >
        <div className="dla-bar">
          <h1>{deck.title || 'Deck'}</h1>
          <span className="dla-grow" />
          <span className="dla-dim" aria-live="polite">
            {total ? `Slide ${at + 1} of ${total}` : 'No slide'}
          </span>
          <button type="button" disabled={!reachable(at - 1)} onClick={() => go(at - 1)}>
            Previous
          </button>
          <button type="button" disabled={!reachable(at + 1)} onClick={() => go(at + 1)}>
            Next
          </button>
          {host.calls && (
            <button type="button" disabled={host.busy} onClick={() => void host.show({ slide: at })}>
              Refresh
            </button>
          )}
        </div>
        {slide ? (
          <SlideBox key={slide.id ?? at} spec={spec} slide={slide} number={at + 1} total={total} />
        ) : (
          <p className="dla-dim">This deck has no slide yet.</p>
        )}
        {slide?.notes && <p className="dla-shown-notes dla-dim">{slide.notes}</p>}
      </div>
    </DecksHostProvider>
  );
};

export default DeckShown;
