/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The reading view: the deck in a 16:9 frame with its title, a Present button
 * and a way to the print view. Which deck, and at which slide, is the host's
 * to decide — from a route, from a list, from a command. This only draws.
 *
 * @module DeckView
 */

import type { JSX, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DECK_SHOW_ON_PARAM, showOnKeysOf, specShownOn } from './showOn';
import { createPortal } from 'react-dom';
import { ActionList, ActionMenu, Button, ButtonGroup, Flash, Heading, IconButton, Text } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import {
  ColumnsIcon,
  CopyIcon,
  DashIcon,
  NoteIcon,
  PaintbrushIcon,
  FileCodeIcon,
  GearIcon,
  ProjectTemplateIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  ScreenFullIcon,
  ScreenNormalIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SquareFillIcon,
  TriangleDownIcon,
  VideoIcon,
} from '@primer/octicons-react';
import type { RevealApi } from 'reveal.js';
import { DeckRenderer } from './runtime/DeckRenderer';
import { DeckIcon } from './DeckIcon';
import { setTextAt, type SpecPath } from './textEdit';
import { DeckThemeScope, useDecksHost, useDecksNarrator, useDecksTheme, type DecksTheme } from './host';
import { PlaybackCaptions, SpeakerNotes, useDeckPlayback } from './DeckPlayback';
import {
  DeckVideoPanel,
  useDeckVideo,
  type DeckVideoPublisher,
} from './video/DeckVideoPanel';

import { getDeckThemeOverride, setDeckThemeOverride } from './deckThemeOverride';
import {
  AS_THE_DECK_ASKS,
  appearanceOverride,
  applyAppearance,
  ownerAppearance,
  useViewerAppearance,
  type DeckAppearance,
} from './appearance';
import { DECK_CONTROLS, OWNER_DECK_CONTROLS, type DeckControl } from './deckControls';
import {
  AppearancePanel,
  LayoutPanel,
  NewSlidePanel,
  SlidePanel,
  TemplatePanel,
  DeckPanelFloatContext,
  deckPanelId,
  type DeckPanel,
  type DeckPanelFloat,
} from './DeckPanels';
import { DeckSettingsPanel } from './DeckSettingsPanel';
import {
  NEW_SLIDE_LAYOUTS,
  addSlideAfter,
  duplicateSlideAt,
  layoutAfter,
  moveSlide,
  removeSlideAt,
  type SlidesChange,
} from './slideOps';
import { SLIDE_LAYOUT_LABELS } from './slideLayouts';
import { DrawControl, DrawingOverlay, useDeckDrawing } from './DeckDrawing';
import { DeckThumbnails, VIGNETTE_WIDTH, useThumbnails, type ThumbnailsEdit } from './DeckThumbnails';
import { inDeckChrome } from './deckChrome';
import {
  PresentMenu,
  useEscapeKept,
  usePresentingPortalRoot,
  type PresentMenuItem,
  type PresentMenuPosition,
} from './PresentMenu';
import { stashDeckForPrint } from './printStash';
import { DeckTransfer } from './DeckTransfer';
import { applyTemplate } from './templates';
import type { DeckComponentOrder } from './deckComponents/scope';
import type { DeckSpec, SlideSpec, SlideType } from './types';

/**
 * The room to leave around a deck whose top is `top` down the page: that top,
 * plus the same amount of air underneath it. A deck further down than half
 * the window is scrolled to, not read from the top of the page, so it leaves
 * the room of a header: what it counted above it would leave it no width.
 */
export const deckChromeOf = (top: number, windowHeight: number): number => {
  const room = Math.max(120, Math.round(top + 48));
  return room > windowHeight / 2 ? 120 : room;
};

/**
 * How much of the window the application is using around the deck.
 *
 * Measured rather than assumed, because this page renders under two different
 * chromes: the anonymous header alone, and the authenticated header with a
 * sidebar and whatever the layout puts around a view. The deck is 16:9 and
 * capped at the room that is left, and this is what "the room that is left"
 * comes to on this particular page.
 *
 * Safe against a feedback loop: the value only ever changes the deck's width
 * and height, and neither moves the frame's own top edge.
 */
const useChromeHeight = (element: React.RefObject<HTMLElement | null>): number => {
  const [chrome, setChrome] = useState(260);
  useLayoutEffect(() => {
    const measure = () => {
      const node = element.current;
      if (!node) {
        return;
      }
      setChrome(deckChromeOf(node.getBoundingClientRect().top + window.scrollY, window.innerHeight));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [element]);
  return chrome;
};

/** The query parameter that asks a deck to open presenting: `?deckPresent=true`. */
export const DECK_PRESENT_PARAM = 'deckPresent';

/** Whether the address asks to present (`deckPresent=true`). */
export const presentAskedOnAddress = (search?: string): boolean => {
  const query = search ?? (typeof window === 'undefined' ? '' : window.location.search);
  return new URLSearchParams(query).get(DECK_PRESENT_PARAM) === 'true';
};

/**
 * Presenting: the deck itself filling the screen.
 *
 * The element is `.dla-deck` inside the frame, not the frame — that is the one
 * Reveal measures and the one its own `f` shortcut fullscreens, and a Present
 * button that picked a different element would put the two out of step.
 */
const useFullscreen = (
  frame: React.RefObject<HTMLElement | null>,
): [boolean, () => void] => {
  const [fullscreen, setFullscreen] = useState(false);
  // A link that asks to present (`?deckPresent=true`) presents as the deck
  // arrives: a browser lets nothing take the screen before the reader's first
  // click or key, so the deck fills the window instead, with the presenting
  // chrome, and stays so: taking the screen on a later click would lay every
  // slide out again under the reader's eyes. The browser's own fullscreen
  // (F11) is the reader's to add.
  const [filling, setFilling] = useState<boolean>(presentAskedOnAddress);
  const deck = useCallback(
    () => frame.current?.querySelector('.dla-deck') as HTMLElement | null,
    [frame],
  );
  useEffect(() => {
    // Listened for rather than assumed: Escape and the browser's own controls
    // leave fullscreen without going through the button.
    const sync = () => {
      const on = document.fullscreenElement === deck();
      setFullscreen(on);
      if (!on) {
        // Leaving fullscreen leaves presenting, the window-filling kind too.
        setFilling(false);
      }
    };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [deck]);
  const enter = useCallback(() => {
    const node = deck();
    const asked = node?.requestFullscreen?.();
    // An embedded deck ignores the keyboard until it has been clicked; Reveal
    // takes focus on a `pointerdown` on the deck itself. Pressing a button
    // beside the deck is not that, so a presenter would land in fullscreen
    // with dead arrow keys. Tell Reveal what the click would have told it.
    node?.dispatchEvent(new Event('pointerdown'));
    return Promise.resolve(asked);
  }, [deck]);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    if (filling) {
      setFilling(false);
      return;
    }
    void enter().catch(() => undefined);
  }, [enter, filling]);
  // Filling the window: the deck element laid over the page, as fullscreen
  // would lay it over the screen. Reveal measures it again on `resize`.
  useEffect(() => {
    if (!filling) {
      return;
    }
    let node: HTMLElement | null = null;
    let before = '';
    let frameId = 0;
    const lay = () => {
      node = deck();
      if (!node) {
        frameId = window.requestAnimationFrame(lay);
        return;
      }
      before = node.getAttribute('style') ?? '';
      Object.assign(node.style, {
        position: 'fixed',
        inset: '0',
        width: '100vw',
        height: '100vh',
        zIndex: '2147483000',
      });
      node.setAttribute('data-deck-filling', '');
      window.dispatchEvent(new Event('resize'));
      // The arrow keys are the deck's at once, as after a click on it.
      node.dispatchEvent(new Event('pointerdown'));
    };
    lay();
    return () => {
      window.cancelAnimationFrame(frameId);
      if (node) {
        node.setAttribute('style', before);
        node.removeAttribute('data-deck-filling');
        window.dispatchEvent(new Event('resize'));
      }
    };
  }, [deck, filling]);
  return [fullscreen || filling, toggle];
};

/**
 * The print address with the theme in force on it, so the PDF is the deck as
 * the reader sees it — their *Appearance* choice included.
 */
export const printAddressOf = (
  printPath: string,
  theme: { theme: string; colorMode: string },
): string => {
  const [base, query = ''] = printPath.split('?');
  const params = new URLSearchParams(query);
  params.set('theme', theme.theme);
  params.set('mode', theme.colorMode);
  // The PDF is of the slides the reader's link is for.
  const shownOn = showOnKeysOf();
  if (shownOn.length > 0) {
    params.set(DECK_SHOW_ON_PARAM, shownOn.join(','));
  }
  return `${base}?${params.toString()}`;
};

export type DeckViewProps = {
  spec: DeckSpec;
  /**
   * The toolbar's buttons to show, in any order (they keep the toolbar's);
   * every one when absent (`DECK_CONTROLS`). `thumbnails` shows and hides the
   * vignettes of every slide on the left of the deck (open or closed as
   * this browser last chose, and as `thumbnailsOpen` says before that). A button shown still needs what
   * it works with: a print path for Export's PDF, a narrator for `play`, a narrator
   * that synthesizes for `video`, and `onSpecChange` for `template`,
   * `layout` and `edit` (*Edit slide*: what the slide says, as fields), which
   * change the deck. With `onSpecChange` the Thumbnails sidebar is a slide
   * sorter too: add a slide in a layout, copy, move and delete. `appearance` works for everybody: saved
   * into the deck with `onSpecChange`, kept for the reader without. `draw`
   * too: a Pencil, an Eraser and Clear slide over the slide on screen (the
   * `d` key switches it on and off), the strokes kept per slide while the
   * deck is open and never saved into the spec. `export` downloads the deck
   * (or the slide on screen) as YAML, for everybody; `import` loads a deck or
   * slide file into the deck, with `onSpecChange` (disabled without).
   */
  controls?: readonly DeckControl[];
  /** Whether the thumbnails start open, until this browser chooses; they do when absent. */
  thumbnailsOpen?: boolean;
  /**
   * The host's page already frames the deck: no gutter of its own, and a wider
   * column, where the owner's whole toolbar holds on one line.
   */
  wide?: boolean;
  /**
   * The deck is the reader's to change: *Appearance*, *Template*, *Layout*,
   * *Edit slide* and the Thumbnails sidebar's slide tools hand the changed
   * spec here, for the host to show and save. Absent, the deck is read only —
   * none of those but *Appearance*, which is then the reader's own, kept in
   * their browser under `deckKey`.
   */
  onSpecChange?: (spec: DeckSpec) => void;
  /**
   * The deck's identity, for what a reader keeps about it in their browser
   * (their *Appearance* choice). Absent, that choice lasts the page's life.
   */
  deckKey?: string;
  /**
   * Where the deck prints itself, when it has such a place. Opened in a tab of
   * its own by Export's PDF (see `DeckPrintPage` for why a tab),
   * with the theme in force on its address and the deck as it is on screen
   * left for that tab (`stashDeckForPrint`).
   */
  printPath?: string;
  /**
   * Whose component draws a name both the deck and the host have. The deck's
   * own code, in its frame, by default. `host-first` is for a deck the host
   * ships itself: its registered components draw, in the page, and the deck's
   * copies only where the host has none. Never set it for a deck the host did
   * not write (see `DeckComponentOrder`).
   */
  componentOrder?: DeckComponentOrder;
  /**
   * The deck with its components, for a host that draws `spec` without them
   * (a catalog entry with `loadComponents`, drawn host first: pass
   * `() => wholeDeckSpec(entry)`). Export awaits it before it writes the
   * specification (YAML, JSON, a slide's YAML), and Import before it reads a
   * file into the deck; a load that fails is said where a refused file is.
   * A picture of what is on screen (PNG, PowerPoint, video) and the print
   * view do not ask for it. The slide panel of a deck shown read only
   * (`inspect`) awaits it when its *Components* tab or the deck's
   * specification is opened. A deck that is the reader's to change
   * (`onSpecChange`) is given whole in `spec`.
   */
  wholeSpec?: () => Promise<DeckSpec>;
  /**
   * A reader who cannot change the deck (no `onSpecChange`) is offered the
   * slide panel all the same, as *Inspect slide*, where `controls` names
   * `edit`: the slide's fields, the deck's components (code and preview) and
   * the specification of the slide and of the deck, none of it changed.
   * For a deck whose source is the reader's to read: an example they may
   * copy. Absent, the panel is the owner's alone.
   */
  inspect?: boolean;
  /** The slide to show, 1-based; the first when absent. */
  slide?: number;
  /** The reader moved to another slide. */
  onSlideChange?: (slide: number) => void;
  /**
   * Where the video *Video* makes is kept, when the host keeps it: *Video*
   * reads as its label and hands it the video once made. Absent, the
   * host's `DecksHost.videoPublisher`, if it gave one.
   */
  videoPublisher?: DeckVideoPublisher;
  /**
   * The slides' texts are editable in place, for the deck's owner (with
   * `onSpecChange`): hovering a text marks it, a double-click edits it as
   * plain text, Enter or leaving it hands the changed deck to `onSpecChange`
   * and Escape drops the edit. What a registered component draws stays as it
   * is. Off by default: a reader's deck, or one bundled with the host, is
   * never edited.
   */
  editText?: boolean;
  /**
   * The deck is read only and the reader may start a deck of their own from
   * it (an example): *Make a copy* is offered where the editing controls
   * would be, and pressed, calls this. Never shown to the deck's owner.
   */
  onCopy?: () => void;
  /**
   * Drawn beside the deck's title: what the host says of the deck as a whole,
   * such as whether its changes are saved (the decks plugin's Save).
   */
  status?: ReactNode;
};

/**
 * Draw the whole page in the theme the deck asked for — or the one its
 * *Appearance* panel chose (`choice`, see `appearance.ts`) — for as long as it
 * is shown. `DeckView` no longer does: it draws its deck in a `DeckThemeScope`
 * and leaves the page alone. This stays for a host whose page is the deck.
 *
 * Checked against the registry rather than cast: a spec naming a theme that
 * does not exist should leave the reader's own alone rather than send the
 * provider to its default, which is neither.
 *
 * Exported for a host that draws a deck with `DeckRenderer` alone — a slide
 * made a picture (`renderSlideImage`) in the theme its public page shows.
 */
export const useDeckTheme = (spec: DeckSpec, choice: DeckAppearance = AS_THE_DECK_ASKS): void => {
  const { variant, colorMode } = appearanceOverride(spec, choice);
  useEffect(() => {
    if (!variant && !colorMode) {
      return undefined;
    }
    // What was asked before, put back on the way out: a deck drawn inside a
    // page that already shows one (a slide picked as its picture, over its
    // editor) must not take the page's theme away when it goes.
    const before = getDeckThemeOverride();
    setDeckThemeOverride({ variant, colorMode });
    // Cleared on the way out — and on a spec change, which is what makes
    // moving from one deck to another land in the right theme.
    return () => setDeckThemeOverride(before);
  }, [variant, colorMode]);
};

/** A floating panel's width, as its column's beside the deck. */
const PANEL_WIDTH = 320;
/** The slide's panel is wider: its tabs on one line, room for a component's code and the deck's YAML. */
const SLIDE_PANEL_WIDTH = 460;
const panelWidthOf = (panel: string | undefined): number => (panel === 'slide' ? SLIDE_PANEL_WIDTH : PANEL_WIDTH);
type PanelPlace = { x: number; y: number };
// Floating is the default since 1.0.28: a new key, so a docked choice made before starts afloat.
const PANEL_FLOAT_KEY = 'dla-decks-panel-floating';

/** Whether the panel floated, and where, the last time (this browser); afloat until docked. */
const readPanelFloat = (): { floating: boolean; at?: PanelPlace } => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PANEL_FLOAT_KEY) ?? 'null');
    if (saved && typeof saved.floating === 'boolean') {
      const at =
        saved.at && Number.isFinite(saved.at.x) && Number.isFinite(saved.at.y)
          ? keptInView(saved.at, PANEL_WIDTH)
          : undefined;
      return { floating: saved.floating, at };
    }
  } catch {
    // No storage (a private window): afloat, as by default.
  }
  return { floating: true };
};

const writePanelFloat = (value: { floating: boolean; at?: PanelPlace }): void => {
  try {
    window.localStorage.setItem(PANEL_FLOAT_KEY, JSON.stringify(value));
  } catch {
    // Not remembered; it still floats.
  }
};

/** The borders and corners a floating panel is resized by. */
export const PANEL_EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
export type PanelEdge = (typeof PANEL_EDGES)[number];
export type PanelBox = { left: number; top: number; width: number; height: number };
/** The least a floating panel is resized to. */
export const MIN_PANEL_WIDTH = 280;
export const MIN_PANEL_HEIGHT = 220;

/**
 * A floating panel's box after its border `edge` followed the pointer by
 * (`dx`, `dy`): the opposite border stays where it is, the panel is never
 * smaller than its least size and never leaves the window.
 */
export const resizedPanel = (
  start: PanelBox,
  edge: PanelEdge,
  dx: number,
  dy: number,
  viewport: { width: number; height: number },
): PanelBox => {
  let { left, top, width, height } = start;
  const right = start.left + start.width;
  const bottom = start.top + start.height;
  if (edge.includes('e')) {
    width = Math.min(Math.max(start.width + dx, MIN_PANEL_WIDTH), viewport.width - start.left);
  }
  if (edge.includes('w')) {
    left = Math.min(Math.max(start.left + dx, 0), right - MIN_PANEL_WIDTH);
    width = right - left;
  }
  if (edge.includes('s')) {
    height = Math.min(Math.max(start.height + dy, MIN_PANEL_HEIGHT), viewport.height - start.top);
  }
  if (edge.includes('n')) {
    top = Math.min(Math.max(start.top + dy, 0), bottom - MIN_PANEL_HEIGHT);
    height = bottom - top;
  }
  return { left, top, width, height };
};

const PANEL_EDGE_CURSORS: Record<PanelEdge, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

/** Where a resize grip sits on a floating panel, and the cursor it shows: thin along a border, a square at a corner. */
export const panelEdgeSx = (edge: PanelEdge): Record<string, unknown> => {
  const corner = edge.length === 2;
  const thick = corner ? 14 : 6;
  const vertical = edge.includes('n') ? 'top' : edge.includes('s') ? 'bottom' : undefined;
  const horizontal = edge.includes('w') ? 'left' : edge.includes('e') ? 'right' : undefined;
  return {
    position: 'absolute',
    ...(vertical ? { [vertical]: 0, height: `${thick}px` } : { top: 0, bottom: 0 }),
    ...(horizontal ? { [horizontal]: 0, width: `${thick}px` } : { left: 0, right: 0 }),
    cursor: PANEL_EDGE_CURSORS[edge],
    zIndex: corner ? 3 : 2,
    touchAction: 'none',
  };
};

/** A place that keeps the panel's header on screen. */
export const keptInView = (at: PanelPlace, width: number): PanelPlace => {
  const maxX = Math.max(0, (typeof window === 'undefined' ? width : window.innerWidth) - Math.min(width, 120));
  const maxY = Math.max(0, (typeof window === 'undefined' ? 48 : window.innerHeight) - 48);
  return { x: Math.min(Math.max(at.x, 0), maxX), y: Math.min(Math.max(at.y, 0), maxY) };
};

/**
 * One deck, with the little chrome that belongs to the page rather than to the
 * deck: its name and its buttons — Thumbnails, Notes, Export and Import,
 * Play, Video, Present, Draw, Appearance and Template, Add and Remove slide, and last
 * the current slide's Layout and Edit slide — each shown or not by `controls`.
 *
 * That chrome is Primer and primer-addons components and no CSS of its own,
 * so it is themed by the application exactly like every other view. The deck
 * is themed by whichever template its spec names — which, for the default
 * `datalayer` template, comes to the same thing: Primer tokens throughout.
 *
 * Template, Layout, Edit slide and the sidebar's slide tools change the spec,
 * so they are the deck owner's (`onSpecChange`); a reader is never offered a switcher over somebody else's
 * presentation.
 */
export const DeckView = ({
  spec: givenSpec,
  controls = DECK_CONTROLS,
  thumbnailsOpen: thumbnailsInitially = true,
  wide = false,
  onSpecChange: changeWholeSpec,
  deckKey,
  printPath,
  slide,
  onSlideChange,
  videoPublisher,
  editText = false,
  onCopy,
  status,
  componentOrder,
  wholeSpec,
  inspect = false,
}: DeckViewProps): JSX.Element => {
  const frame = useRef<HTMLDivElement>(null);
  const chrome = useChromeHeight(frame);
  const [full, toggleFullscreen] = useFullscreen(frame);
  // Everybody sees the slides their link is for (`showOn`), the deck's owner
  // too. A deck with slides left out is read only: its tools change slides by
  // their place in the deck, and saving the shorter deck would drop the rest.
  // The owner edits every slide from a link that says `showOn=*`.
  const spec = useMemo(() => specShownOn(givenSpec, showOnKeysOf()), [givenSpec]);
  const onSpecChange = spec === givenSpec ? changeWholeSpec : undefined;
  const owner = Boolean(onSpecChange);
  const [viewerChoice, chooseForViewer] = useViewerAppearance(deckKey);
  const appearance = owner ? ownerAppearance(spec) : viewerChoice;
  // The deck's appearance is the deck's alone: drawn in a scope around the
  // deck, the page keeping the host's theme and colour mode (the user, 30
  // November 2026). Follow the site asks nothing, and the deck wears the host's.
  const hosts = useDecksTheme();
  const asked = appearanceOverride(spec, appearance);
  const inForce: DecksTheme = {
    theme: asked.variant ?? hosts.theme,
    colorMode: asked.colorMode ?? hosts.colorMode,
  };
  const shows = (control: DeckControl): boolean => controls.includes(control);
  // Deck, Template, Layout and Edit slide change the deck: only for its owner.
  // A reader is shown the slide panel, changing nothing, where the host says so (`inspect`).
  const offers = (control: DeckControl): boolean =>
    shows(control) && (owner || !OWNER_DECK_CONTROLS.includes(control) || (control === 'edit' && inspect));
  const editLabel = owner ? 'Edit slide' : 'Inspect slide';

  // One side panel at a time, by name; the button that opened it gets the
  // focus back when it closes.
  const panelBase = useId();
  const [panel, setPanel] = useState<DeckPanel | undefined>();
  const opener = useRef<HTMLElement | null>(null);
  const togglePanel = (next: DeckPanel, button: HTMLElement | null) => {
    opener.current = button;
    setPanel(open => (open === next ? undefined : next));
  };
  // The panel floats over the page or keeps its column beside the deck: floating,
  // the slide takes the whole width and the panel is dragged by its header
  // (the user, 22 December 2026). The choice and the place are remembered.
  const [floating, setFloating] = useState<boolean>(() => readPanelFloat().floating);
  const [floatAt, setFloatAt] = useState<PanelPlace | undefined>(() => readPanelFloat().at);
  const floatFrame = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    writePanelFloat({ floating, at: floatAt });
  }, [floating, floatAt]);
  const startFloatDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const frame = floatFrame.current;
    if (!frame) {
      return;
    }
    event.preventDefault();
    const box = frame.getBoundingClientRect();
    const dx = event.clientX - box.left;
    const dy = event.clientY - box.top;
    const move = (e: PointerEvent) => setFloatAt(keptInView({ x: e.clientX - dx, y: e.clientY - dy }, box.width));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);
  // Floating, the panel is resized by its borders and corners; the size lasts while the view does.
  const [floatSize, setFloatSize] = useState<{ width: number; height: number } | undefined>();
  const startFloatResize = useCallback(
    (edge: PanelEdge) => (event: ReactPointerEvent<HTMLElement>) => {
      const frame = floatFrame.current;
      if (!frame || event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const box = frame.getBoundingClientRect();
      const start = { left: box.left, top: box.top, width: box.width, height: box.height };
      const fromX = event.clientX;
      const fromY = event.clientY;
      const move = (e: PointerEvent) => {
        const next = resizedPanel(start, edge, e.clientX - fromX, e.clientY - fromY, {
          width: window.innerWidth,
          height: window.innerHeight,
        });
        setFloatAt({ x: next.left, y: next.top });
        setFloatSize({ width: next.width, height: next.height });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
    [],
  );
  // A window made smaller keeps a floating panel in sight.
  useEffect(() => {
    if (!floating) {
      return;
    }
    const onResize = () => setFloatAt(at => (at ? keptInView(at, panelWidthOf(panel)) : at));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [floating, panel]);
  const panelFloat = useMemo<DeckPanelFloat>(
    () => ({ floating, onToggle: () => setFloating(was => !was), onDragStart: startFloatDrag }),
    [floating, startFloatDrag],
  );
  // The Thumbnails sidebar, on the left and apart from the side panels.
  const thumbnailsId = `${panelBase}-thumbnails`;
  const [pageThumbnailsOpen, setPageThumbnailsOpen] = useThumbnails(thumbnailsInitially);
  // Presenting, the deck takes the whole screen: the thumbnails start hidden, shown and hidden from the
  // right-click overlay alone, and the page's choice is left as it was (the user, 7 December 2026).
  const [presentThumbnailsOpen, setPresentThumbnailsOpen] = useState(false);
  useEffect(() => {
    if (full) {
      setPresentThumbnailsOpen(false);
    }
  }, [full]);
  const thumbnailsOpen = full ? presentThumbnailsOpen : pageThumbnailsOpen;
  const setThumbnailsOpen = full ? setPresentThumbnailsOpen : setPageThumbnailsOpen;
  const thumbnailsShown = shows('thumbnails') && thumbnailsOpen;
  // A layout tried on the current slide and not applied yet: drawn in place of the slide, the deck unchanged
  // (the user, 30 November 2026). Closing the panel or moving to another slide drops it.
  // `source` is the slide it was tried on: a spec that replaces it drops the preview.
  const [preview, setPreview] = useState<{ index: number; slide: SlideSpec; source: SlideSpec } | undefined>();
  const closePanel = useCallback(() => {
    setPanel(undefined);
    setPreview(undefined);
    opener.current?.focus();
  }, []);

  // The running deck and its element, once Reveal is ready: playing moves
  // it, and the captions and presenting notes are drawn inside it.
  const api = useRef<RevealApi | null>(null);
  const [deckElement, setDeckElement] = useState<HTMLElement | null>(null);
  const onDeck = useCallback((deck: RevealApi | null) => {
    api.current = deck;
    setDeckElement(deck ? ((deck.getRevealElement() as HTMLElement | undefined) ?? null) : null);
  }, []);

  // The slide on screen, 0-based: the speaker notes shown are its notes.
  const [index, setIndex] = useState(Math.max(0, (slide ?? 1) - 1));
  useEffect(() => {
    if (slide) {
      setIndex(Math.min(spec.slides.length - 1, Math.max(0, slide - 1)));
    }
  }, [slide, spec.slides.length]);
  // The layout tried holds only while Layout stays open on the slide it was
  // tried on, as that slide was: another slide, another panel (its toolbar
  // toggle or another panel's button, not only Close) or a spec that replaces
  // the slide drops it.
  const previewHolds = <T extends { index: number; source: SlideSpec }>(current: T | undefined): current is T =>
    current !== undefined &&
    current.index === index &&
    panel === 'layout' &&
    spec.slides[current.index] === current.source;
  const tried = previewHolds(preview) ? preview : undefined;
  useEffect(() => {
    setPreview(current => (current && !previewHolds(current) ? undefined : current));
    // previewHolds reads index, panel and spec, the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, panel, spec]);
  const shown: DeckSpec = tried
    ? { ...spec, slides: spec.slides.map((each, position) => (position === tried.index ? tried.slide : each)) }
    : spec;
  // A text edited in place: the deck with it, to the owner's `onSpecChange`.
  // Not while a layout is tried, the slide on screen not being the deck's.
  const editTextAt = useCallback(
    (path: SpecPath, text: string) => onSpecChange?.(setTextAt(spec, path, text)),
    [onSpecChange, spec],
  );
  const onEditText = editText && onSpecChange && !tried ? editTextAt : undefined;

  // Drawing on the slide: per slide, while the deck is open (the user, 30 November 2026).
  const drawing = useDeckDrawing();
  const drawingRef = useRef(drawing);
  drawingRef.current = drawing;
  const [overview, setOverview] = useState(false);
  const slidesElement = (deckElement?.querySelector(':scope > .slides') as HTMLElement | null) ?? null;
  const slideSize = (() => {
    const config = api.current?.getConfig?.();
    const width = Number(config?.width);
    const height = Number(config?.height);
    return width > 0 && height > 0 ? { width, height } : { width: 1280, height: 720 };
  })();
  const draws = shows('draw');
  useEffect(() => {
    const deck = api.current;
    if (!deck || !deckElement) {
      return undefined;
    }
    const shown = () => setOverview(true);
    const hidden = () => setOverview(false);
    setOverview(Boolean(deck.isOverview?.()));
    deck.on('overviewshown', shown);
    deck.on('overviewhidden', hidden);
    // d: the drawing on or off — listed in Reveal's ? help.
    if (draws) {
      deck.addKeyBinding({ keyCode: 68, key: 'D', description: 'Draw on the slide (on/off)' }, () =>
        drawingRef.current.setOn(on => !on),
      );
    }
    return () => {
      deck.off('overviewshown', shown);
      deck.off('overviewhidden', hidden);
      if (draws) {
        deck.removeKeyBinding(68);
      }
    };
  }, [deckElement, draws]);

  const [notesShown, setNotesShown] = useState(false);
  const narrator = useDecksNarrator();
  const { signIn, videoPublisher: hostPublisher } = useDecksHost();
  const publisher = videoPublisher ?? hostPublisher;
  const playback = useDeckPlayback(spec, narrator, api);
  const video = useDeckVideo(spec, narrator, api, publisher);
  const [explained, setExplained] = useState(false);
  const playing = playback.state.status === 'playing';
  const paused = playback.state.status === 'paused';
  const making = video.state.status === 'making';
  const onPlay = () => {
    if (narrator?.unavailable) {
      setExplained(true);
      return;
    }
    setExplained(false);
    playback.play(api.current?.getIndices().h ?? index);
  };
  // The same refusal as Play's: the reason, and the way to sign in.
  const onVideo = () => {
    if (narrator?.unavailable) {
      setExplained(true);
      return;
    }
    setExplained(false);
    video.start();
  };
  // The deck's width changed with the panel or the sidebar: Reveal scales to what it has
  // only on a window resize, so it is told.
  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => api.current?.layout());
    return () => window.cancelAnimationFrame(frameId);
  }, [panel, thumbnailsShown, floating]);

  const chooseAppearance = (choice: DeckAppearance) => {
    if (onSpecChange) {
      onSpecChange(applyAppearance(spec, choice));
    } else {
      chooseForViewer(choice);
    }
  };
  const chooseTemplate = (name: string) => onSpecChange?.(applyTemplate(spec, name));
  const chooseLayout = (slideSpec: SlideSpec) =>
    onSpecChange?.({
      ...spec,
      slides: spec.slides.map((each, position) => (position === index ? slideSpec : each)),
    });
  // The slides themselves changed (one added, copied, moved, deleted): the
  // deck is handed over, and shown at the slide the change is about once
  // Reveal has the new slides.
  const landOn = useRef<number | undefined>(undefined);
  // Why the last file picked for Import was refused, until dismissed or a file is imported.
  const [transferProblem, setTransferProblem] = useState<string | undefined>();
  const changeSlides = (change: SlidesChange) => {
    if (!onSpecChange || change.spec === spec) {
      return;
    }
    landOn.current = change.index;
    onSpecChange(change.spec);
  };
  useEffect(() => {
    const target = landOn.current;
    if (target === undefined) {
      return undefined;
    }
    landOn.current = undefined;
    setIndex(target);
    onSlideChange?.(target + 1);
    const frameId = window.requestAnimationFrame(() => {
      api.current?.sync?.();
      api.current?.slide(target);
    });
    return () => window.cancelAnimationFrame(frameId);
    // Runs when the spec the change made arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);
  const addSlide = (type: SlideType) => {
    changeSlides(addSlideAfter(spec, index, type));
    closePanel();
  };
  // The toolbar's Add slide (after the current one, in its layout or one
  // chosen from the menu) and Remove slide. A deck keeps one slide.
  const currentLayout = spec.slides[index] ? layoutAfter(spec, index) : undefined;
  const lastSlide = spec.slides.length <= 1;
  const removeCurrent = () => {
    if (!lastSlide && spec.slides[index]) {
      changeSlides(removeSlideAt(spec, index));
    }
  };
  const onPdf = () => {
    if (!printPath) {
      return;
    }
    stashDeckForPrint(printPath, spec);
    window.open(printAddressOf(printPath, inForce), '_blank', 'noopener');
  };

  // Presenting, a right-click on the deck opens its actions at the pointer
  // (the user, 30 November 2026): fullscreen shows the deck alone, and the
  // toolbar is out of sight. Reading in the page, the browser keeps its menu.
  const [menu, setMenu] = useState<PresentMenuPosition | undefined>();
  usePresentingPortalRoot(deckElement, full);
  // A panel open over the presented deck keeps Escape too (see useEscapeKept).
  useEscapeKept(full && Boolean(panel));
  useEffect(() => {
    if (!full) {
      setMenu(undefined);
    }
  }, [full]);
  useEffect(() => {
    if (!deckElement || !full) {
      return undefined;
    }
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      // A field keeps the browser's menu (copy, paste); the overlay and the
      // panels open nothing more (the overlay refuses the browser's itself).
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        return;
      }
      if (inDeckChrome(target)) {
        return;
      }
      event.preventDefault();
      // A long press of a finger or a pen while drawing is part of the line.
      const type = (event as Partial<PointerEvent>).pointerType;
      if (drawingRef.current.on && type && type !== 'mouse') {
        return;
      }
      const rect = deckElement.getBoundingClientRect();
      setMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    deckElement.addEventListener('contextmenu', onContextMenu);
    return () => deckElement.removeEventListener('contextmenu', onContextMenu);
  }, [deckElement, full]);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  // The overlay's actions: the toolbar's, as the host allows them, in its order.
  const openPanel = (name: DeckPanel) => {
    // Opened from the overlay: no button to give the focus back to.
    opener.current = null;
    setPanel(name);
  };
  const menuItems: PresentMenuItem[] = [
    ...(shows('thumbnails')
      ? [{ id: 'thumbnails', group: 'deck', label: thumbnailsOpen ? 'Hide thumbnails' : 'Thumbnails', icon: thumbnailsOpen ? SidebarCollapseIcon : SidebarExpandIcon, active: thumbnailsOpen, onSelect: () => setThumbnailsOpen(!thumbnailsOpen) }]
      : []),
    ...(shows('notes')
      ? [{ id: 'notes', group: 'deck', label: notesShown ? 'Hide notes' : 'Notes', icon: NoteIcon, active: notesShown, onSelect: () => setNotesShown(shown => !shown) }]
      : []),
    ...(shows('play') && narrator
      ? playing || paused
        ? [
            { id: 'play', group: 'deck', label: paused ? 'Resume' : 'Pause', icon: paused ? PlayIcon : PauseIcon, onSelect: paused ? playback.resume : playback.pause },
            { id: 'stop', group: 'deck', label: 'Stop', icon: SquareFillIcon, onSelect: playback.stop },
          ]
        : [{ id: 'play', group: 'deck', label: 'Play', icon: PlayIcon, disabled: making, onSelect: onPlay }]
      : []),
    ...(shows('video') && narrator?.synthesize
      ? [{ id: 'video', group: 'deck', label: publisher?.label ?? 'Video', icon: VideoIcon, disabled: making || playing || paused, onSelect: onVideo }]
      : []),
    ...(offers('appearance')
      ? [{ id: 'appearance', group: 'panels', label: 'Appearance', icon: PaintbrushIcon, active: panel === 'appearance', onSelect: () => openPanel('appearance') }]
      : []),
    ...(offers('deck')
      ? [{ id: 'deck', group: 'panels', label: 'Deck', icon: GearIcon, active: panel === 'deck', onSelect: () => openPanel('deck') }]
      : []),
    ...(offers('template')
      ? [{ id: 'template', group: 'panels', label: 'Template', icon: ProjectTemplateIcon, active: panel === 'template', onSelect: () => openPanel('template') }]
      : []),
    ...(offers('layout')
      ? [{ id: 'layout', group: 'panels', label: 'Layout', icon: ColumnsIcon, active: panel === 'layout', onSelect: () => openPanel('layout') }]
      : []),
    ...(offers('edit')
      ? [{ id: 'edit', group: 'panels', label: editLabel, icon: FileCodeIcon, active: panel === 'slide', onSelect: () => openPanel('slide') }]
      : []),
    { id: 'exit', group: 'exit', label: 'Exit fullscreen', icon: ScreenNormalIcon, onSelect: toggleFullscreen },
  ];

  const panelButton = (name: DeckPanel, label: string, icon: typeof NoteIcon) => (
    <Button
      title={label}
      leadingVisual={icon}
      aria-expanded={panel === name}
      aria-controls={panel === name ? deckPanelId(panelBase, name) : undefined}
      onClick={event => togglePanel(name, event.currentTarget)}
    >
      {label}
    </Button>
  );

  // The open panel: beside the deck in the page, over its right edge when
  // presenting — fullscreen shows the deck alone.
  const panelContent = panel ? (
    <>
      {panel === 'appearance' && (
        <AppearancePanel
          id={deckPanelId(panelBase, 'appearance')}
          spec={spec}
          choice={appearance}
          owner={owner}
          current={inForce}
          onChoose={chooseAppearance}
          onClose={closePanel}
        />
      )}
      {panel === 'deck' && owner && (
        <DeckSettingsPanel
          id={deckPanelId(panelBase, 'deck')}
          spec={spec}
          onChange={next => onSpecChange?.(next)}
          onClose={closePanel}
        />
      )}
      {panel === 'template' && owner && (
        <TemplatePanel
          id={deckPanelId(panelBase, 'template')}
          spec={spec}
          onChoose={chooseTemplate}
          onClose={closePanel}
        />
      )}
      {panel === 'layout' && owner && (
        <LayoutPanel
          id={deckPanelId(panelBase, 'layout')}
          slide={spec.slides[index]}
          number={index + 1}
          onChoose={chooseLayout}
          onPreview={next => setPreview(next ? { index, slide: next, source: spec.slides[index] } : undefined)}
          onClose={closePanel}
        />
      )}
      {panel === 'slide' && (owner || inspect) && (
        <SlidePanel
          id={deckPanelId(panelBase, 'slide')}
          spec={spec}
          slide={spec.slides[index]}
          number={index + 1}
          onChange={owner ? chooseLayout : undefined}
          // The deck's components and its whole specification: a change like any other.
          onSpecChange={onSpecChange}
          onShowSlide={at => {
            landOn.current = at;
          }}
          wholeSpec={wholeSpec}
          onClose={closePanel}
        />
      )}
      {panel === 'new-slide' && owner && (
        <NewSlidePanel
          id={deckPanelId(panelBase, 'new-slide')}
          after={index + 1}
          onChoose={addSlide}
          onClose={closePanel}
        />
      )}
    </>
  ) : null;

  // A vignette chosen: the deck moves there, and tells as it always does.
  const goTo = (position: number) => api.current?.slide(position);
  // The owner's sidebar is a slide sorter too; presenting, it only moves the deck.
  const slidesEdit: ThumbnailsEdit | undefined =
    owner && !full
      ? {
          onNew: button => togglePanel('new-slide', button),
          newOpen: panel === 'new-slide',
          newControls: deckPanelId(panelBase, 'new-slide'),
          onDuplicate: position => changeSlides(duplicateSlideAt(spec, position)),
          onDelete: position => changeSlides(removeSlideAt(spec, position)),
          onMove: (from, to) => changeSlides(moveSlide(spec, from, to)),
        }
      : undefined;
  const thumbnails = thumbnailsShown ? (
    <DeckThumbnails id={thumbnailsId} spec={spec} theme={inForce} current={index} onGo={goTo} edit={slidesEdit} componentOrder={componentOrder} />
  ) : null;

  const changed = useCallback(
    (next: number) => {
      setIndex(next - 1);
      playback.moved(next - 1);
      onSlideChange?.(next);
    },
    [onSlideChange, playback.moved],
  );

  // The controls keep to one line: where their words do not fit (a deck beside
  // a list of decks, a narrow window), each shows its mark alone, its word
  // kept for a screen reader and said on hover.
  const controlsRef = useRef<HTMLDivElement>(null);
  const controlsFull = useRef(0);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const row = controlsRef.current;
    if (!row || compact) {
      return;
    }
    controlsFull.current = row.scrollWidth;
    if (controlsFull.current > row.clientWidth + 1) {
      setCompact(true);
    }
  });
  useEffect(() => {
    const row = controlsRef.current;
    if (!row || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (compact) {
        if (controlsFull.current <= row.clientWidth + 1) {
          setCompact(false);
        }
      } else if (row.scrollWidth > row.clientWidth + 1) {
        controlsFull.current = row.scrollWidth;
        setCompact(true);
      }
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [compact]);

  return (
    // The same column the header and the home page keep to: 1280 wide,
    // centred, with the page gutter. The layout hands a view the full
    // width, and a deck that took it ran edge to edge under a header that
    // does not. `wide` is for a host whose page is the deck's.
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        maxWidth: wide ? 1440 : 1280,
        mx: 'auto',
        px: wide ? 0 : 4,
        py: wide ? 0 : 4,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 3,
        }}
      >
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', mb: 1 }}>
            <Heading
              as="h2"
              sx={{ fontSize: 4, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 2 }}
            >
              {/* The deck's emoji, its leading visual, before its title. */}
              {spec.deck.emoji ? <DeckIcon emoji={spec.deck.emoji} size={28} /> : null}
              <span>{spec.deck.title}</span>
            </Heading>
            {status}
          </Box>
          {spec.deck.subtitle && (
            <Text sx={{ color: 'fg.muted', fontSize: 1 }}>{spec.deck.subtitle}</Text>
          )}
        </Box>
        <Box
          ref={controlsRef}
          data-deck-controls={compact ? 'compact' : 'full'}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: wide ? 1 : 2,
            flexWrap: 'nowrap',
            flex: '1 1 100%',
            minWidth: 0,
            overflow: 'hidden',
            // Room for the focus ring, which the clipping would cut.
            p: '3px',
            m: '-3px',
            '& > *': { flexShrink: 0 },
            ...(compact
              ? {
                  '& [data-component="text"]': {
                    position: 'absolute',
                    width: '1px',
                    height: '1px',
                    overflow: 'hidden',
                    clipPath: 'inset(50%)',
                    whiteSpace: 'nowrap',
                  },
                  '& [data-component="leadingVisual"]': { mr: 0 },
                }
              : {}),
          }}
        >
          {shows('thumbnails') && (
            <Button
              title="Thumbnails"
              leadingVisual={thumbnailsOpen ? SidebarCollapseIcon : SidebarExpandIcon}
              aria-expanded={thumbnailsOpen}
              aria-controls={thumbnailsOpen ? thumbnailsId : undefined}
              onClick={() => setThumbnailsOpen(!thumbnailsOpen)}
            >
              Thumbnails
            </Button>
          )}
          {shows('notes') && (
            <Button
              title={notesShown ? 'Hide notes' : 'Notes'}
              leadingVisual={NoteIcon}
              aria-pressed={notesShown}
              onClick={() => setNotesShown(shown => !shown)}
            >
              {notesShown ? 'Hide notes' : 'Notes'}
            </Button>
          )}
          {/* Export and Import: the deck as a file (YAML, JSON, PDF, PowerPoint, PNG), and back. */}
          <DeckTransfer
            spec={spec}
            deckId={deckKey}
            index={index}
            exports={shows('export')}
            imports={shows('import')}
            onPdf={printPath ? onPdf : undefined}
            deck={() => api.current}
            onImport={onSpecChange ? (next, at) => changeSlides({ spec: next, index: at }) : undefined}
            onProblem={setTransferProblem}
            wholeSpec={wholeSpec}
          />
          {shows('play') &&
            narrator &&
            (playing || paused ? (
              <>
                <Button
                  title={paused ? 'Resume' : 'Pause'}
                  leadingVisual={paused ? PlayIcon : PauseIcon}
                  onClick={paused ? playback.resume : playback.pause}
                >
                  {paused ? 'Resume' : 'Pause'}
                </Button>
                <Button title="Stop" leadingVisual={SquareFillIcon} onClick={playback.stop}>
                  Stop
                </Button>
              </>
            ) : (
              <Button title="Play" leadingVisual={PlayIcon} onClick={onPlay} disabled={making}>
                Play
              </Button>
            ))}
          {shows('video') && narrator?.synthesize && (
            <Button
              title={publisher?.label ?? 'Video'}
              leadingVisual={VideoIcon}
              onClick={onVideo}
              disabled={making || playing || paused}
            >
              {publisher?.label ?? 'Video'}
            </Button>
          )}
          {(shows('present') || full) && (
            <Button
              title={full ? 'Exit' : 'Present'}
              leadingVisual={full ? ScreenNormalIcon : ScreenFullIcon}
              onClick={toggleFullscreen}
            >
              {full ? 'Exit' : 'Present'}
            </Button>
          )}
          {shows('draw') && <DrawControl drawing={drawing} index={index} />}
          {offers('appearance') && panelButton('appearance', 'Appearance', PaintbrushIcon)}
          {offers('deck') && panelButton('deck', 'Deck', GearIcon)}
          {offers('template') && panelButton('template', 'Template', ProjectTemplateIcon)}
          {offers('slides') && currentLayout && (
            <>
              {/* A split button: the plus adds a slide in the current one's
                  layout, the triangle lists the layouts to choose from. */}
              <ButtonGroup data-deck-add-slide="">
                <IconButton
                  icon={PlusIcon}
                  aria-label="Add slide"
                  description={`Add a ${SLIDE_LAYOUT_LABELS[currentLayout]} slide after slide ${index + 1}`}
                  onClick={() => changeSlides(addSlideAfter(spec, index))}
                  data-deck-add-slide-same=""
                />
                <ActionMenu>
                  <ActionMenu.Anchor>
                    <IconButton
                      icon={TriangleDownIcon}
                      aria-label="Add slide in a layout"
                      data-deck-add-slide-layouts=""
                    />
                  </ActionMenu.Anchor>
                  <ActionMenu.Overlay width="small">
                    <ActionList data-deck-add-slide-menu="">
                      <ActionList.Group>
                        <ActionList.GroupHeading>{`New slide after slide ${index + 1}`}</ActionList.GroupHeading>
                        {NEW_SLIDE_LAYOUTS.map(({ type, label }) => (
                          <ActionList.Item
                            key={type}
                            data-deck-add-slide-layout={type}
                            onSelect={() => changeSlides(addSlideAfter(spec, index, type))}
                          >
                            {label}
                          </ActionList.Item>
                        ))}
                      </ActionList.Group>
                    </ActionList>
                  </ActionMenu.Overlay>
                </ActionMenu>
              </ButtonGroup>
              <IconButton
                icon={DashIcon}
                aria-label="Remove slide"
                description={lastSlide ? 'A deck keeps at least one slide' : `Remove slide ${index + 1}`}
                aria-disabled={lastSlide || undefined}
                inactive={lastSlide}
                onClick={removeCurrent}
                data-deck-remove-slide=""
              />
            </>
          )}
          {/* A read-only deck the reader may start one from: the way to edit it, where its editing would be. */}
          {!owner && onCopy && (
            <Button
              title="Make a copy to edit"
              variant="primary"
              leadingVisual={CopyIcon}
              onClick={onCopy}
              data-deck-make-copy=""
            >
              Make a copy
            </Button>
          )}
          {/* The current slide's own panels, last of the controls. */}
          {offers('layout') && panelButton('layout', 'Layout', ColumnsIcon)}
          {offers('edit') && panelButton('slide', editLabel, FileCodeIcon)}
        </Box>
      </Box>
      {transferProblem && (
        <Flash variant="danger" data-deck-import-problem="" sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <Text sx={{ flex: 1 }}>{transferProblem}</Text>
          <Button size="small" onClick={() => setTransferProblem(undefined)}>
            Dismiss
          </Button>
        </Flash>
      )}

      {narrator && explained && narrator.unavailable && (
        <Flash variant="warning" sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <Text sx={{ flex: 1 }}>{narrator.unavailable}</Text>
          {narrator.needsSignIn && signIn && (
            <Button
              size="small"
              onClick={() => signIn(window.location.pathname + window.location.search)}
            >
              Sign in
            </Button>
          )}
        </Flash>
      )}
      <DeckVideoPanel control={video} />
      {playback.state.status === 'refused' && (
        <Flash variant="danger">
          Playing stopped: {playback.state.reason}
        </Flash>
      )}
      {playback.state.status === 'ended' && (
        <Text sx={{ color: 'fg.muted', fontSize: 1 }}>Played to the last slide.</Text>
      )}

      {/* The Thumbnails sidebar on the left, the deck, and the side panel open
          beside it — under one another on a narrow screen. */}
      <Box
        display="flex"
        gap={3}
        alignItems="flex-start"
        sx={{ flexDirection: ['column', 'column', 'row'] }}
      >
        {thumbnails && !full && (
          <Box
            flex={`0 0 ${VIGNETTE_WIDTH + 52}px`}
            width={['100%', '100%', VIGNETTE_WIDTH + 52]}
            maxWidth="100%"
            sx={{
              maxHeight: [240, 240, `calc(100vh - ${chrome}px)`],
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: 'border.default',
              borderRadius: 2,
              overflow: 'hidden',
              display: 'flex',
            }}
          >
            {thumbnails}
          </Box>
        )}
        <Box flex="1 1 auto" minWidth={0} width="100%">
          {/* Always scoped, the host's theme when nothing is asked: a scope that
              came and went would remount the deck and lose its slide. */}
          <DeckThemeScope theme={inForce}>
            <DeckRenderer
              spec={shown}
              deckRef={onDeck}
              frameRef={frame}
              chrome={chrome}
              // Held on the slide being tried while a layout is previewed.
              slide={tried ? tried.index + 1 : slide}
              onSlideChange={changed}
              onEditText={onEditText}
              componentOrder={componentOrder}
            />
            {/* Presenting: the open panel over the deck's right edge, in the
                deck's theme, its keys and swipes its own. */}
            {full &&
              deckElement &&
              panelContent &&
              createPortal(
                <Box
                  className="dla-deck-present-panel"
                  data-deck-chrome=""
                  data-prevent-swipe=""
                  sx={{
                    position: 'absolute',
                    top: 3,
                    right: 3,
                    width: 320,
                    maxWidth: 'calc(100% - 32px)',
                    maxHeight: 'calc(100% - 32px)',
                    overflowY: 'auto',
                    zIndex: 50,
                    textAlign: 'left',
                    bg: 'canvas.default',
                    borderRadius: 2,
                  }}
                >
                  {panelContent}
                </Box>,
                deckElement,
              )}
            {/* Presenting: the thumbnails over the deck's left edge, once the
                right-click overlay shows them; nothing in sight otherwise, so
                the deck takes the whole screen. */}
            {full &&
              deckElement &&
              thumbnails &&
              createPortal(
                <Box
                  className="dla-deck-present-thumbnails"
                  data-deck-chrome=""
                  data-prevent-swipe=""
                  sx={{
                    position: 'absolute',
                    top: 3,
                    left: 3,
                    width: VIGNETTE_WIDTH + 52,
                    maxHeight: 'calc(100% - 32px)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    zIndex: 50,
                    textAlign: 'left',
                  }}
                >
                  <Box sx={{ display: 'flex', flex: '1 1 auto', minHeight: 0, width: '100%', borderRadius: 2, overflow: 'hidden' }}>
                    {thumbnails}
                  </Box>
                </Box>,
                deckElement,
              )}
            {full && deckElement && menu && (
              <PresentMenu
                at={menu}
                container={deckElement}
                items={menuItems}
                drawAfter="deck"
                draw={draws ? <DrawControl drawing={drawing} index={index} onDone={closeMenu} /> : undefined}
                onClose={closeMenu}
              />
            )}
          </DeckThemeScope>
        </Box>
        {panel && !full && !floating && (
          <Box flex={`0 0 ${panelWidthOf(panel)}px`} width={['100%', '100%', panelWidthOf(panel)]} maxWidth="100%">
            <DeckPanelFloatContext.Provider value={panelFloat}>{panelContent}</DeckPanelFloatContext.Provider>
          </Box>
        )}
        {/* Floating: over the page where it was dragged, the deck alone in
            its row. Fixed in place in the tree (not portalled), so it keeps
            the theme the page's wrapper sets. */}
        {panel && !full && floating && (
            <Box
              ref={floatFrame}
              className="dla-deck-floating-panel"
              data-deck-chrome=""
              sx={{
                position: 'fixed',
                left: floatAt?.x ?? 'auto',
                top: floatAt?.y ?? 96,
                right: floatAt ? 'auto' : 24,
                width: floatSize?.width ?? panelWidthOf(panel),
                height: floatSize?.height,
                maxWidth: 'calc(100vw - 16px)',
                // It ends inside the window wherever it is: its bottom border stays in reach.
                maxHeight: `calc(100vh - ${(floatAt?.y ?? 96) + 8}px)`,
                display: 'flex',
                flexDirection: 'column',
                zIndex: 100,
                borderRadius: 2,
                // Opaque in every theme: what floats over the slide is read without the slide showing through.
                bg: 'canvas.overlay',
              }}
            >
              {/* The panel scrolls inside its frame, so the grips stay on the frame's borders. */}
              <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', borderRadius: 2 }}>
                <DeckPanelFloatContext.Provider value={panelFloat}>{panelContent}</DeckPanelFloatContext.Provider>
              </Box>
              {PANEL_EDGES.map(edge => (
                <Box key={edge} aria-hidden="true" data-deck-panel-resize={edge} onPointerDown={startFloatResize(edge)} sx={panelEdgeSx(edge)} />
              ))}
            </Box>
        )}
      </Box>
      {draws && (
        <DrawingOverlay
          // One overlay per slide: a line still being drawn when the slide
          // changes is dropped with its gesture, never saved on the next slide.
          key={index}
          target={slidesElement}
          size={slideSize}
          strokes={drawing.drawings[index] ?? []}
          // None while the overlay is open: the click that closes it draws nothing.
          tool={drawing.on && !menu ? drawing.tool : undefined}
          colour={drawing.colour}
          width={drawing.width}
          hidden={overview}
          onStrokes={strokes => drawing.setStrokes(index, strokes)}
        />
      )}
      <PlaybackCaptions state={playback.state} target={deckElement} />
      {video.following && <PlaybackCaptions state={video.following} target={deckElement} />}
      {notesShown && !(full && (playing || paused)) && (
        <SpeakerNotes
          notes={spec.slides[index]?.notes}
          presenting={full}
          target={deckElement}
        />
      )}

      {/* The keys in one short line (shortened 30 November 2026); ? lists the rest. */}
      <Text sx={{ color: 'fg.muted', fontSize: 0, textAlign: 'center' }}>
        Click, then ← → or space · <strong>f</strong> fullscreen ·{' '}
        <strong>o</strong> overview ·{' '}
        {draws ? (
          <>
            <strong>d</strong> draw ·{' '}
          </>
        ) : null}
        <strong>?</strong> help · right-click when presenting: the buttons · PDF: “Save as
        PDF” in the print dialog
        {narrator ? ' · Play reads the notes aloud (space pauses, Esc stops)' : null}
        {narrator?.synthesize ? ' · Video records it' : null}
      </Text>
    </Box>
  );
};

export default DeckView;
