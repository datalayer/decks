/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The deck's toolbar as data: what one button is, and what the deck on
 * screen hands every button.
 *
 * A toolbar item is a record, not a piece of `DeckView`: the view draws the
 * items it is given, in their order, each with the same `DeckToolbarContext`.
 * The items the engine draws by default are `DECK_TOOLBAR_ITEMS`; in a
 * Reactor host they are what the toolbar plugin contributes to the
 * `datalayer.decks.toolbar` point, beside whatever another plugin adds.
 *
 * @module toolbar/types
 */

import type { ComponentType } from 'react';
import type { RevealApi } from 'reveal.js';
import type { DeckControl } from '../deckControls';
import type { DeckDrawingState } from '../DeckDrawing';
import type { DeckPanel } from '../DeckPanels';
import type { PresentMenuItem } from '../PresentMenu';
import type { DeckSpec, SlideType } from '../types';

/** The deck on screen and what its toolbar may do with it, handed to every item. */
export type DeckToolbarContext = {
  /** The deck as it is drawn. */
  spec: DeckSpec;
  /** The deck's identity in its host, when it has one (`DeckView`'s `deckKey`). */
  deckKey?: string;
  /** The slide on screen, 0-based. */
  index: number;
  /** Whether the deck is the reader's to change (`DeckView`'s `onSpecChange`). */
  owner: boolean;
  /** Whether the host named the control (`DeckView`'s `controls`). */
  shows: (control: DeckControl) => boolean;
  /** `shows`, and the reader may use it: a control that changes the deck is its owner's. */
  offers: (control: DeckControl) => boolean;
  /** The deck after a change, handed to the host. Absent on a deck that is read only. */
  changeSpec?: (spec: DeckSpec) => void;
  /** Whether the deck fills the screen. */
  presenting: boolean;
  /** Present, or leave presenting. */
  togglePresent: () => void;
  thumbnails: {
    /** The sidebar's element id, for `aria-controls`. */
    id: string;
    open: boolean;
    toggle: () => void;
  };
  notes: {
    shown: boolean;
    toggle: () => void;
  };
  playback: {
    /** Whether the host gave a narrator: without one there is nothing to play. */
    available: boolean;
    playing: boolean;
    paused: boolean;
    play: () => void;
    pause: () => void;
    resume: () => void;
    stop: () => void;
  };
  video: {
    /** Whether the narrator synthesizes: without that there is no video to make. */
    available: boolean;
    /** What the button says: the publisher's label, else *Video*. */
    label: string;
    making: boolean;
    start: () => void;
  };
  /** The drawing over the slides: its tool, colour and strokes. */
  drawing: DeckDrawingState;
  panel: {
    /** The side panel open, if one is. */
    open?: DeckPanel;
    /** A panel's element id, for `aria-controls`. */
    idOf: (panel: DeckPanel) => string;
    /** Open the panel, or close it when it is the one open; `button` gets the focus back. */
    toggle: (panel: DeckPanel, button: HTMLElement | null) => void;
    /** Open the panel, with no button to give the focus back to. */
    show: (panel: DeckPanel) => void;
  };
  /** *Edit slide*, or *Inspect slide* for a reader shown the panel. */
  editLabel: string;
  slides: {
    /** The layout a slide added after the current one takes; none when the deck has no slide there. */
    currentLayout?: SlideType;
    /** Whether the deck is down to one slide, which it keeps. */
    last: boolean;
    /** Add a slide after the current one, in its layout or the one given. */
    addAfter: (type?: SlideType) => void;
    removeCurrent: () => void;
  };
  transfer: {
    /** Print to PDF, when the host has a print view. */
    onPdf?: () => void;
    /** The running deck, drawn into pictures for PowerPoint and PNG. */
    deck: () => RevealApi | null;
    /** The deck after an import and the slide to land on (0-based). Absent on a deck that is read only. */
    onImport?: (spec: DeckSpec, index: number) => void;
    /** Why a file was refused or an export failed; `undefined` when it went well. */
    onProblem: (problem: string | undefined) => void;
    /** The deck with its components, when `spec` is drawn without them. */
    wholeSpec?: () => Promise<DeckSpec>;
  };
  /** Start a deck from this one, where a reader may (`DeckView`'s `onCopy`). */
  copy?: () => void;
};

/** What a toolbar item's component is given. */
export type DeckToolbarItemProps = {
  toolbar: DeckToolbarContext;
};

/**
 * One item of the deck's toolbar: a button, or a group of buttons that go
 * together (Play, Pause and Stop; Add and Remove slide).
 *
 * The view decides what is drawn: an item whose `shown` answers no is left
 * out, and the rest are drawn in the order they are given.
 */
export type DeckToolbarItem = {
  /** What the item is, once in a toolbar: `notes`, `present`, `my-plugin.share`. */
  id: string;
  /** Whether the item is offered for the deck on screen; always when absent. */
  shown?: (toolbar: DeckToolbarContext) => boolean;
  /** The item, drawn in the toolbar's row. A Primer `Button` keeps to the row's one line. */
  Component: ComponentType<DeckToolbarItemProps>;
  /**
   * Its entries in the overlay a right-click opens while presenting, where
   * the toolbar is out of sight. None when absent.
   */
  menu?: (toolbar: DeckToolbarContext) => PresentMenuItem[];
};
