/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The toolbar of the open deck, as a plugin.
 *
 * Every button above a deck — Thumbnails, Notes, Export and Import, Play,
 * Video, Present, Draw, Appearance, Deck, Template, Add and Remove slide,
 * Make a copy, Layout and Edit slide — is a contribution of this plugin to
 * the decks plugin's `DeckToolbar` point, and the decks view draws what is
 * contributed there. Switched off, the open deck has no button but the ones
 * another plugin contributes.
 *
 * And its buttons as commands, for what drives a deck without a click (the
 * palette, a keystroke a host binds, an agent): each acts on the deck on
 * screen and answers with what happened.
 *
 * It depends on nothing: the point is keyed by its id, and a host with no
 * decks view simply has nobody reading it.
 *
 * @module plugin/toolbar
 */

import { contribution, definePlugin, type ReactorCommand } from '@datalayer/reactor';
import type { DeckControl } from '../deckControls';
import type { DeckPanel } from '../DeckPanels';
import { DECK_TOOLBAR_ITEMS } from '../toolbar/items';
import { deckToolbarOnScreen } from '../toolbar/live';
import type { DeckToolbarContext } from '../toolbar/types';
import { DeckToolbar } from './points';

export const DECKS_TOOLBAR_PLUGIN_NAME = '@datalayer/decks-toolbar';

/**
 * Where each of the decks' own buttons sits on the `DeckToolbar` point: 10,
 * 20, 30… in the toolbar's order, by item id. A plugin's own button goes
 * between two of them (`order: 65` sits after Present, before Draw).
 */
export const DECK_TOOLBAR_ORDER: Readonly<Record<string, number>> = Object.fromEntries(
  DECK_TOOLBAR_ITEMS.map((item, index) => [item.id, (index + 1) * 10]),
);

/** The ids of the toolbar's commands, for a host that binds or lists them itself. */
export const DECKS_TOOLBAR_COMMANDS = {
  thumbnails: 'decks.toolbar.thumbnails',
  notes: 'decks.toolbar.notes',
  play: 'decks.toolbar.play',
  stop: 'decks.toolbar.stop',
  draw: 'decks.toolbar.draw',
  panel: 'decks.toolbar.panel',
  addSlide: 'decks.toolbar.addSlide',
  removeSlide: 'decks.toolbar.removeSlide',
} as const;

/** What a toolbar command answers: it ran, or why it could not. */
export type DeckToolbarOutcome = { ok: boolean; error?: string; [key: string]: unknown };

/** The panels a command opens, by the control that offers each. */
const PANEL_OF: Partial<Record<DeckControl, DeckPanel>> = {
  appearance: 'appearance',
  deck: 'deck',
  template: 'template',
  layout: 'layout',
  edit: 'slide',
};

const NO_DECK: DeckToolbarOutcome = { ok: false, error: 'No deck is on screen. Open one first.' };

const notOffered = (control: string): DeckToolbarOutcome => ({
  ok: false,
  error: `The deck on screen does not offer ${control}: its host left the control out, or it changes a deck that is read only.`,
});

/** Run on the deck on screen, when one is and it offers the control. */
const onScreen = (
  control: DeckControl,
  offered: 'shows' | 'offers',
  run: (toolbar: DeckToolbarContext) => DeckToolbarOutcome,
): (() => DeckToolbarOutcome) => () => {
  const toolbar = deckToolbarOnScreen();
  if (!toolbar) {
    return NO_DECK;
  }
  return toolbar[offered](control) ? run(toolbar) : notOffered(control);
};

const commands: ReactorCommand<any, DeckToolbarOutcome>[] = [
  {
    id: DECKS_TOOLBAR_COMMANDS.thumbnails,
    name: 'Thumbnails',
    description: 'Show or hide the thumbnails of the deck on screen',
    category: 'Decks',
    octicon: 'sidebar-expand',
    execute: onScreen('thumbnails', 'shows', toolbar => {
      toolbar.thumbnails.toggle();
      return { ok: true, open: !toolbar.thumbnails.open };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.notes,
    name: 'Speaker notes',
    description: 'Show or hide the notes of the slide on screen',
    category: 'Decks',
    octicon: 'note',
    execute: onScreen('notes', 'shows', toolbar => {
      toolbar.notes.toggle();
      return { ok: true, shown: !toolbar.notes.shown };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.play,
    name: 'Play or pause',
    description: 'Read the deck on screen aloud from the slide it is on; pause it, or resume it',
    category: 'Decks',
    octicon: 'play',
    execute: onScreen('play', 'shows', toolbar => {
      const { playback } = toolbar;
      if (!playback.available) {
        return { ok: false, error: 'This host has no narrator: there is nothing to play the deck with.' };
      }
      if (playback.playing) {
        playback.pause();
        return { ok: true, state: 'paused' };
      }
      if (playback.paused) {
        playback.resume();
        return { ok: true, state: 'playing' };
      }
      playback.play();
      return { ok: true, state: 'playing' };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.stop,
    name: 'Stop playing',
    description: 'Stop reading the deck on screen aloud',
    category: 'Decks',
    octicon: 'square-fill',
    execute: onScreen('play', 'shows', toolbar => {
      toolbar.playback.stop();
      return { ok: true, state: 'stopped' };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.draw,
    name: 'Draw on the slide',
    description: 'Switch drawing on the slide on screen on or off',
    category: 'Decks',
    octicon: 'pencil',
    execute: onScreen('draw', 'shows', toolbar => {
      toolbar.drawing.setOn(on => !on);
      return { ok: true, on: !toolbar.drawing.on };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.panel,
    name: 'Open a deck panel',
    description: 'Open or close a panel of the deck on screen: `panel` is appearance, deck, template, layout or edit',
    category: 'Decks',
    octicon: 'sidebar-collapse',
    execute: (argument: { panel?: unknown } | undefined) => {
      const control = argument?.panel as DeckControl;
      const panel = typeof control === 'string' ? PANEL_OF[control] : undefined;
      if (!panel) {
        return { ok: false, error: `Which panel? Pass \`panel\`: one of ${Object.keys(PANEL_OF).join(', ')}.` };
      }
      return onScreen(control, 'offers', toolbar => {
        toolbar.panel.toggle(panel, null);
        return { ok: true, panel: control, open: toolbar.panel.open !== panel };
      })();
    },
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.addSlide,
    name: 'Add a slide here',
    description: 'A new slide after the one on screen, in its layout',
    category: 'Decks',
    octicon: 'plus',
    execute: onScreen('slides', 'offers', toolbar => {
      if (!toolbar.slides.currentLayout) {
        return { ok: false, error: 'The deck on screen has no slide to add one after.' };
      }
      toolbar.slides.addAfter();
      return { ok: true, slide: toolbar.index + 2 };
    }),
  },
  {
    id: DECKS_TOOLBAR_COMMANDS.removeSlide,
    name: 'Remove this slide',
    description: 'Remove the slide on screen; a deck keeps at least one',
    category: 'Decks',
    octicon: 'dash',
    execute: onScreen('slides', 'offers', toolbar => {
      if (toolbar.slides.last) {
        return { ok: false, error: 'A deck keeps at least one slide.' };
      }
      toolbar.slides.removeCurrent();
      return { ok: true, removed: toolbar.index + 1 };
    }),
  },
];

export const DecksToolbarPlugin = definePlugin({
  name: DECKS_TOOLBAR_PLUGIN_NAME,
  version: '1.0.0',
  displayName: 'Decks toolbar',
  description:
    'The buttons above an open deck: Thumbnails, Notes, Export and Import, Play, Video, Present, Draw, the Appearance, Deck, Template, Layout and Edit slide panels, Add and Remove slide.',
  octicon: 'tools',
  emoji: '\u{1F9F0}',
  contributes: DECK_TOOLBAR_ITEMS.map(item =>
    contribution(DeckToolbar, item, { id: item.id, order: DECK_TOOLBAR_ORDER[item.id] }),
  ),
  commands,
});

export default DecksToolbarPlugin;
