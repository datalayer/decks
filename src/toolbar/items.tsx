/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The buttons of the deck's toolbar, each as a `DeckToolbarItem`:
 * Thumbnails, Notes, Export and Import, Play, Video, Present, Draw,
 * Appearance, Deck, Template, Add and Remove slide, Make a copy, Layout and
 * Edit slide, in that order.
 *
 * `DeckView` draws these when it is given no other toolbar. In a Reactor
 * host the toolbar plugin contributes each of them to the
 * `datalayer.decks.toolbar` point, in this order.
 *
 * @module toolbar/items
 */

import type { ElementType, JSX } from 'react';
import { ActionList, ActionMenu, Button, ButtonGroup, IconButton } from '@primer/react';
import {
  ColumnsIcon,
  CopyIcon,
  DashIcon,
  FileCodeIcon,
  GearIcon,
  NoteIcon,
  PaintbrushIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  ProjectTemplateIcon,
  ScreenFullIcon,
  ScreenNormalIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SquareFillIcon,
  TriangleDownIcon,
  VideoIcon,
} from '@primer/octicons-react';
import type { DeckControl } from '../deckControls';
import { DrawControl } from '../DeckDrawing';
import type { DeckPanel } from '../DeckPanels';
import { DeckTransfer } from '../DeckTransfer';
import { NEW_SLIDE_LAYOUTS } from '../slideOps';
import { SLIDE_LAYOUT_LABELS } from '../slideLayouts';
import type { DeckToolbarContext, DeckToolbarItem, DeckToolbarItemProps } from './types';

const ThumbnailsButton = ({ toolbar }: DeckToolbarItemProps): JSX.Element => {
  const { thumbnails } = toolbar;
  return (
    <Button
      title="Thumbnails"
      leadingVisual={thumbnails.open ? SidebarCollapseIcon : SidebarExpandIcon}
      aria-expanded={thumbnails.open}
      aria-controls={thumbnails.open ? thumbnails.id : undefined}
      onClick={thumbnails.toggle}
    >
      Thumbnails
    </Button>
  );
};

const NotesButton = ({ toolbar }: DeckToolbarItemProps): JSX.Element => {
  const { notes } = toolbar;
  return (
    <Button title={notes.shown ? 'Hide notes' : 'Notes'} leadingVisual={NoteIcon} aria-pressed={notes.shown} onClick={notes.toggle}>
      {notes.shown ? 'Hide notes' : 'Notes'}
    </Button>
  );
};

/** Export and Import: the deck as a file (YAML, JSON, PDF, PowerPoint, PNG), and back. */
const TransferButtons = ({ toolbar }: DeckToolbarItemProps): JSX.Element => (
  <DeckTransfer
    spec={toolbar.spec}
    deckId={toolbar.deckKey}
    index={toolbar.index}
    exports={toolbar.shows('export')}
    imports={toolbar.shows('import')}
    onPdf={toolbar.transfer.onPdf}
    deck={toolbar.transfer.deck}
    onImport={toolbar.transfer.onImport}
    onProblem={toolbar.transfer.onProblem}
    wholeSpec={toolbar.transfer.wholeSpec}
  />
);

const PlayButtons = ({ toolbar }: DeckToolbarItemProps): JSX.Element => {
  const { playback, video } = toolbar;
  return playback.playing || playback.paused ? (
    <>
      <Button
        title={playback.paused ? 'Resume' : 'Pause'}
        leadingVisual={playback.paused ? PlayIcon : PauseIcon}
        onClick={playback.paused ? playback.resume : playback.pause}
      >
        {playback.paused ? 'Resume' : 'Pause'}
      </Button>
      <Button title="Stop" leadingVisual={SquareFillIcon} onClick={playback.stop}>
        Stop
      </Button>
    </>
  ) : (
    <Button title="Play" leadingVisual={PlayIcon} onClick={playback.play} disabled={video.making}>
      Play
    </Button>
  );
};

const VideoButton = ({ toolbar }: DeckToolbarItemProps): JSX.Element => {
  const { playback, video } = toolbar;
  return (
    <Button
      title={video.label}
      leadingVisual={VideoIcon}
      onClick={video.start}
      disabled={video.making || playback.playing || playback.paused}
    >
      {video.label}
    </Button>
  );
};

const PresentButton = ({ toolbar }: DeckToolbarItemProps): JSX.Element => (
  <Button
    title={toolbar.presenting ? 'Exit' : 'Present'}
    leadingVisual={toolbar.presenting ? ScreenNormalIcon : ScreenFullIcon}
    onClick={toolbar.togglePresent}
  >
    {toolbar.presenting ? 'Exit' : 'Present'}
  </Button>
);

const DrawButtons = ({ toolbar }: DeckToolbarItemProps): JSX.Element => (
  <DrawControl drawing={toolbar.drawing} index={toolbar.index} />
);

/** A button that opens one of the deck's side panels, and closes it when it is the one open. */
export const DeckPanelButton = ({
  toolbar,
  panel,
  label,
  icon,
}: DeckToolbarItemProps & { panel: DeckPanel; label: string; icon: ElementType }): JSX.Element => {
  const open = toolbar.panel.open === panel;
  return (
    <Button
      title={label}
      leadingVisual={icon}
      aria-expanded={open}
      aria-controls={open ? toolbar.panel.idOf(panel) : undefined}
      onClick={event => toolbar.panel.toggle(panel, event.currentTarget)}
    >
      {label}
    </Button>
  );
};

/**
 * Add and Remove slide. A split button: the plus adds a slide in the current
 * one's layout, the triangle lists the layouts to choose from.
 */
const SlidesButtons = ({ toolbar }: DeckToolbarItemProps): JSX.Element | null => {
  const { slides, index } = toolbar;
  if (!slides.currentLayout) {
    return null;
  }
  return (
    <>
      <ButtonGroup data-deck-add-slide="">
        <IconButton
          icon={PlusIcon}
          aria-label="Add slide"
          description={`Add a ${SLIDE_LAYOUT_LABELS[slides.currentLayout]} slide after slide ${index + 1}`}
          onClick={() => slides.addAfter()}
          data-deck-add-slide-same=""
        />
        <ActionMenu>
          <ActionMenu.Anchor>
            <IconButton icon={TriangleDownIcon} aria-label="Add slide in a layout" data-deck-add-slide-layouts="" />
          </ActionMenu.Anchor>
          <ActionMenu.Overlay width="small">
            <ActionList data-deck-add-slide-menu="">
              <ActionList.Group>
                <ActionList.GroupHeading>{`New slide after slide ${index + 1}`}</ActionList.GroupHeading>
                {NEW_SLIDE_LAYOUTS.map(({ type, label }) => (
                  <ActionList.Item key={type} data-deck-add-slide-layout={type} onSelect={() => slides.addAfter(type)}>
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
        description={slides.last ? 'A deck keeps at least one slide' : `Remove slide ${index + 1}`}
        aria-disabled={slides.last || undefined}
        inactive={slides.last}
        onClick={slides.removeCurrent}
        data-deck-remove-slide=""
      />
    </>
  );
};

/** A read-only deck the reader may start one from: the way to edit it, where its editing would be. */
const CopyButton = ({ toolbar }: DeckToolbarItemProps): JSX.Element => (
  <Button title="Make a copy to edit" variant="primary" leadingVisual={CopyIcon} onClick={toolbar.copy} data-deck-make-copy="">
    Make a copy
  </Button>
);

/** A side panel's item: its button in the toolbar, its entry in the presenting overlay. */
const panelItem = (
  control: DeckControl,
  panel: DeckPanel,
  icon: ElementType,
  label: (toolbar: DeckToolbarContext) => string,
): DeckToolbarItem => ({
  id: control,
  shown: toolbar => toolbar.offers(control),
  Component: ({ toolbar }) => <DeckPanelButton toolbar={toolbar} panel={panel} label={label(toolbar)} icon={icon} />,
  menu: toolbar => [
    {
      id: control,
      group: 'panels',
      label: label(toolbar),
      icon,
      active: toolbar.panel.open === panel,
      onSelect: () => toolbar.panel.show(panel),
    },
  ],
});

/** Every item of the deck's toolbar, in the toolbar's order. */
export const DECK_TOOLBAR_ITEMS: readonly DeckToolbarItem[] = [
  {
    id: 'thumbnails',
    shown: toolbar => toolbar.shows('thumbnails'),
    Component: ThumbnailsButton,
    menu: ({ thumbnails }) => [
      {
        id: 'thumbnails',
        group: 'deck',
        label: thumbnails.open ? 'Hide thumbnails' : 'Thumbnails',
        icon: thumbnails.open ? SidebarCollapseIcon : SidebarExpandIcon,
        active: thumbnails.open,
        onSelect: thumbnails.toggle,
      },
    ],
  },
  {
    id: 'notes',
    shown: toolbar => toolbar.shows('notes'),
    Component: NotesButton,
    menu: ({ notes }) => [
      { id: 'notes', group: 'deck', label: notes.shown ? 'Hide notes' : 'Notes', icon: NoteIcon, active: notes.shown, onSelect: notes.toggle },
    ],
  },
  // Export and Import are one piece: which of the two it draws is said by `shows`.
  { id: 'transfer', Component: TransferButtons },
  {
    id: 'play',
    shown: toolbar => toolbar.shows('play') && toolbar.playback.available,
    Component: PlayButtons,
    menu: ({ playback, video }) =>
      playback.playing || playback.paused
        ? [
            {
              id: 'play',
              group: 'deck',
              label: playback.paused ? 'Resume' : 'Pause',
              icon: playback.paused ? PlayIcon : PauseIcon,
              onSelect: playback.paused ? playback.resume : playback.pause,
            },
            { id: 'stop', group: 'deck', label: 'Stop', icon: SquareFillIcon, onSelect: playback.stop },
          ]
        : [{ id: 'play', group: 'deck', label: 'Play', icon: PlayIcon, disabled: video.making, onSelect: playback.play }],
  },
  {
    id: 'video',
    shown: toolbar => toolbar.shows('video') && toolbar.video.available,
    Component: VideoButton,
    menu: ({ playback, video }) => [
      {
        id: 'video',
        group: 'deck',
        label: video.label,
        icon: VideoIcon,
        disabled: video.making || playback.playing || playback.paused,
        onSelect: video.start,
      },
    ],
  },
  // Still drawn while presenting where the host left it out: the way back out.
  { id: 'present', shown: toolbar => toolbar.shows('present') || toolbar.presenting, Component: PresentButton },
  { id: 'draw', shown: toolbar => toolbar.shows('draw'), Component: DrawButtons },
  panelItem('appearance', 'appearance', PaintbrushIcon, () => 'Appearance'),
  panelItem('deck', 'deck', GearIcon, () => 'Deck'),
  panelItem('template', 'template', ProjectTemplateIcon, () => 'Template'),
  { id: 'slides', shown: toolbar => toolbar.offers('slides') && Boolean(toolbar.slides.currentLayout), Component: SlidesButtons },
  { id: 'copy', shown: toolbar => !toolbar.owner && Boolean(toolbar.copy), Component: CopyButton },
  // The current slide's own panels, last of the controls.
  panelItem('layout', 'layout', ColumnsIcon, () => 'Layout'),
  panelItem('edit', 'slide', FileCodeIcon, toolbar => toolbar.editLabel),
];
