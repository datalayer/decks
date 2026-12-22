<!--
  ~ Copyright (c) 2022-2026 Datalayer, Inc.
  ~
  ~ Datalayer License
-->

# Changelog

## 1.0.15

### Changed

- Scrollbars are styled by the page's scrollbar plugin alone (`ScrollbarPlugin`, in `decks serve`): the deck's own parts (thumbnails, speaker notes, the present menu, the slide menu) no longer carry primer-addons' scrollbar styles themselves, so switching the plugin off gives the browser's scrollbars back everywhere. A host that embeds `@datalayer/decks` styles scrollbars itself.

### Added

- The deck's toolbar adds and removes slides for its owner (`slides` control, in `OWNER_DECK_CONTROLS`): a split button whose plus adds a slide after the current one in its layout, whose menu lists every layout to add one in, and a minus that removes the current slide (refused on the last one). `addSlideAfter` and `layoutAfter` join the slide operations.
- The agent's chat in `decks serve` chooses how it is shown from its header, signed in or not: full-height, floating, draggable, assistant, or docked as a sidebar panel beside the page, which makes room for it (`@datalayer/agent-runtimes` 1.13.58).
- **New deck** starts from the starter deck or from a copy of an example: the dialog's *Start from* lists the page's examples, and a copy takes your title (and subtitle) and keeps the example's template. `decks.new` takes `{ example }` to open the dialog on one, and `decks.createDeck` (the agent's `decks_create_deck`) takes `example`, `title` and `subtitle` in place of a `spec`; an unknown example is refused.

## 1.0.14

### Added

- `decks serve` gives its agent a code sandbox: a Jupyter kernel in the folder
  it serves from, so the agent can read local files and compute
  (`execute_code`). It needs `datalayer_reactor[sandbox]` 1.5.5.
- Signed in to Datalayer, the page lists your spaces as a tree or a list, and
  opens a deck of a space in the viewer.
- A deck beside the list takes more of the width, and its toolbar holds on one
  line.
- The page wears primer-addons' discreet scrollbar on everything that
  scrolls; the **Plugins** list switches it off.
- The reference deck (`everyLayout`) shows every `layout`: `1-column`,
  `3-columns`, `wide-right` and `centered` beside the three it had.
  `SLIDE_LAYOUTS` lists them.

### Changed

- Needs `@datalayer/reactor` 1.5.5 and `@datalayer/primer-addons` 1.0.63.
- Needs Python 3.11: the code sandbox does.

## 1.0.13

### Added

- The example decks carry corner ribbons (`cornerRibbon`) on some slides;
  `everyLayout` shows every tone.
- `decks serve` opens a deck with the thumbnails closed, and wide enough for
  its toolbar to hold on one line. For any host, `DeckView`'s `thumbnailsOpen`
  and `wide`, or the same options of `configureDeckControls`. The browser
  remembers the reader's choice, open or closed.
- The Decks agent is in the interface: a chat beside the decks, on their own
  commands, once you sign in to Datalayer. The **Plugins** list switches it
  off and on. `decks serve --reactor-plugins`, which only named it, is gone.
- The list and the page show the decks in two sections: **Store**, what
  `decks ls` lists and any deck made in the browser and not saved yet, then
  **Examples**, the decks the host or a plugin ships in its code.
- `DeckEditor`: the editor of a deck as one component, usable with no
  backend. The deck is held by the host (`value`, `onChange`), by the editor
  (`defaultValue`) or by a store (`store`: `memoryDeckStore`,
  `localStorageDeckStore`, or `{ load, save }` of your own). Two tabs, Slides
  and Specification (JSON, or the host's format through `specText`, in the
  host's code editor through `SpecEditor`); undo and redo of every change;
  validation before a save, the issues listed; Ctrl/⌘+S; a handle
  (`save`, `spec`, `undo`, `redo`, `showPane`).
- `@datalayer/decks/datalayer`: the editor with Datalayer as the backend, on
  `@datalayer/core` (an optional peer dependency): `DatalayerDecks` (sign in
  with a token, the spaces, their decks, a new deck, over core's
  `SpaceArtifacts`), `DatalayerDeckEditor`, `useDatalayerDeck`,
  `DatalayerDeckStatus`, `looksLikeADeck`. Mounted under core's
  `DatalayerSession`.
- Slide management on the owner's deck: the Thumbnails sidebar adds a slide
  in a layout picked from a gallery, copies, moves (buttons, drag and drop,
  Alt+↑ / Alt+↓) and deletes slides, and says what happened in a live region.
  As functions: `insertSlideAt`, `duplicateSlideAt`, `removeSlideAt`,
  `moveSlide`, `newSlide`, `NEW_SLIDE_LAYOUTS`.
- **Edit slide** (`edit`, a new deck control for the owner): the words of the
  current slide as fields, shown on the slide as they are typed.
  `OWNER_DECK_CONTROLS` names the controls that change the deck.
- `validateDeckText(text, format)`, `JSON_SPEC_TEXT`, `DeckIssuesList`.
- Two runnable examples, `src/examples/editor/`, in the example app at
  `?example=editor` and `?example=datalayer`.

### Changed

- `DECK_CONTROLS` has an eleventh control, `edit`; `READER_DECK_CONTROLS` is
  unchanged for readers (it leaves `edit` out with `template` and `layout`).
- `DeckPanel` gains `'new-slide'` and `'slide'`.
