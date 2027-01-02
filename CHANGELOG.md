<!--
  ~ Copyright (c) 2022-2026 Datalayer, Inc.
  ~
  ~ Datalayer License
-->

# Changelog

## 1.0.54

- `make build` also builds the page that draws a deck in a conversation (`datalayer_decks/view/`), and `make build-view` builds it alone. In a checkout without it, `decks server` started with an error and without its deck tools. The published wheel already carried the page.

## 1.0.53

- The lock of a folder of decks is no longer a file of the folder (`.decks.lock`): it is `~/.datalayer/locks/decks/<a name made from the folder's real path>.lock` (or under `DATALAYER_LOCKS_DIR`). Every process on a folder meets the same lock, whatever state directory it was given: 1.0.52 kept the lock in the state directory, so a server given one and a command given none wrote the same folder with no lock between them. The state directory keeps the backups and the rooms. A `.decks.lock` left in a folder by an earlier version is not used and can be deleted.

## 1.0.52

- A state directory: `decks server --state-dir <dir>`, or `DATALAYER_DECKS_STATE_DIR` for every command, names where the store keeps its lock (`.decks.lock`), its backups (`.backups/`) and the rooms of open decks (`.rooms/`). They stay in the folder of decks when none is named, as before. With one, a folder of decks holds its `.deck` files only. `DeckStore(directory, state_directory)` and `create_app(state_dir=...)` take it too, and `repair` reads the lock and the backups there.

## 1.0.51

- `deck_show`: the deck drawn in a conversation, on a host of MCP Apps (Claude, VS Code, the Datalayer chat). The tool names the page `ui://datalayer-decks/view.html` and answers a sentence and a run of slides; the page draws them with the deck's own slide layouts, one at a time, and asks the host for the next run or a fresh one. It is one document (`datalayer_decks/view/`, built by `npm run build:view`, carried by the wheel) that holds no token, fetches nothing and runs no script but its own. A deck's own components are not drawn there and their code is not sent; Mermaid diagrams and pictures kept at an address are left out. `decks server` serves the page with the `decks` toolset. Needs loro-sync 2.5.1 or later.
- `deck_set_slide_field`, `deck_edit_slide_text`, `deck_set_meta_field` and `deck_set_component` are writes, not destructive: only `deck_delete_slide`, `deck_delete_slide_field` and `deck_delete_component` remove something, and a host classes a tool by its hints.

## 1.0.50

- The `decks` MCP toolset ships with this package (`datalayer_decks.toolset`, entry point `datalayer-decks` in `reactor.mcp.extensions`; it was loro-sync's): the `deck_` tools join a deck's room as a peer, and an edit is one small change in the room. `decks server` serves it on its own rooms at `/mcp?decks`, with `deck_list`, for an agent outside the page; the Datalayer MCP server serves the same tools for a deck of a space. Needs loro-sync 2.5.0 or later.
- Print and PDF: a slide is one page. A tall diagram in a column no longer grows the column past the slide and onto a second page: the column is stretched as one that holds a picture, the drawing scales into what the heading leaves, and a printed slide is never more than one page.
- Print: a reader the deck's gate already let through takes the deck's password to the print tab.

## 1.0.49

- React 18 and 19: the `react` and `react-dom` peers accept `^18` again beside `^19`, as JupyterLab 4 runs React 18.

## 1.0.47

- Decks sync on loro-sync rooms: one `collaboration` prop (a room, room options or none), with the collaborators of the room; `useDeckRoom`, `useHeldDeckRoom`, `deckRoomOf` and `deckRoomStanding` from `@datalayer/decks/plugin`.
- A host may open every deck with no password asked (`configureDeckControls`' `unlocked`).
- Local app: a space artifact opens in its space room, and a Split view toggle edits it on two sides of the same room.

## 1.0.46

- A deck in a theme of its own paints nothing around the slide: the theme's page background (a gradient, a texture) showed on each side of the slide where the page is wider than the 16:9 frame.

## 1.0.45

- *Present* works where the page may not take the screen (an editor's panel such as VS Code's, a frame with no `allow="fullscreen"`): the deck fills the window with the presenting chrome, and Escape or *Exit* leaves. Nothing the host forbids is asked for.

## 1.0.44

- The *Appearance* panel's first choice is *Follow the host*: the theme and colour mode of where the deck is shown, the site or the editor it is opened in (it was *Follow the site*). A host gives its theme with `DecksHostProvider`'s `useTheme`.

## 1.0.43

- The deck editor (`DeckEditor`) takes `thumbnailsOpen` (false: the thumbnails start closed, until the reader opens them) and `markControls` (every button of the deck's toolbar shows its mark alone, its word kept as its name and tooltip), both handed to `DeckView`, which takes `markControls` too. Without them nothing changes.

## 1.0.42

- The deck editor (`DeckEditor`) no longer grows wider than its host: its toolbar goes on to a second line where it does not fit, every button keeping its word, and the slide takes the width left. Before, a narrow host (a VS Code editor beside its side bars) scrolled sideways and the last buttons were out of reach. `DeckView` takes `wrapControls` for this; without it nothing changes (one line, icons alone where the words do not fit).

## 1.0.41

- The releases of 1.0.39 and 1.0.40 did not publish (a Reveal timer fired after a test's window was gone, which fails the run); 1.0.41 is their content.

## 1.0.40

### Added

- The deck's toolbar is a plugin. Every button above an open deck is a `DeckToolbarItem` (`DECK_TOOLBAR_ITEMS`: an id, a component handed the deck on screen as a `DeckToolbarContext`, `shown`, and its entries in the presenting overlay), and `DeckView` draws the `toolbar` it is given, the engine's own when absent. In a Reactor host the buttons are the contributions of `DecksToolbarPlugin` (`@datalayer/decks-toolbar`) to the decks plugin's new `DeckToolbar` point (`datalayer.decks.toolbar`), ten apart in order (`DECK_TOOLBAR_ORDER`), so another plugin places a button of its own among them; the decks view draws what is contributed. The toolbar looks and works as it did.
- `DecksExtension` delivers the decks plugin and the toolbar plugin together; each is still switched off on its own.
- The toolbar's buttons as commands, registered by the toolbar plugin (`DECKS_TOOLBAR_COMMANDS`): `decks.toolbar.thumbnails`, `.notes`, `.play`, `.stop`, `.draw`, `.panel`, `.addSlide`, `.removeSlide`, each on the deck on screen (`deckToolbarOnScreen`) and answering `{ ok, error? }`.
- A component registry other plugins contribute to: the `DeckComponents` point (`datalayer.decks.components`) takes a `DeckComponentDefinition` (name, the React component, a description, example props, more `examples`, a `propsSchema`, a `provider`, and the `code` a deck may carry). The engine's registry holds the same (`registerDeckComponentDefinitions`, `deckComponentDefinition`, `deckComponentDefinitions`); `registerDeckComponents` is unchanged.
- *Edit slide* lists registered components: the component dropdowns group the deck's own (*This deck*) and the registered ones under who provides them, and the *Components* tab has *Registered components*, each with who provides it, a preview, its props examples, *Insert on a slide* and, for one that gives code, *Carry in the deck*, which makes it a component of the deck. A registered component a deck names is otherwise drawn where its provider is, and an export names it without carrying it: the tab says so, by the provider's name.
- `@datalayer/decks/plugin/design-svg`, a new entry of this package: `DecksDesignSvgPlugin` (`@datalayer/decks-design-svg`), the Datalayer design illustrations as deck components, one per SVG of `@datalayer/design` under its own name (`SvgDeckArtifact`, `SvgAgentsHero`…), with `width`, `height`, `maxWidth` and `colors` props. A lazy plugin: the entry imports no illustration, and the module that does is fetched when a deck first opens (`@datalayer/decks/plugin/design-svg/eager` has the plugin that loads at startup). The decks interface lists it, and the decks work without it.
- A registered component that throws in the *Components* tab's preview is replaced by a notice naming it and who provides it; the panel stays.
- `useDeckToolbarItems` and `useContributedDeckComponents`, for a host that draws `DeckView` or `DeckEditor` itself inside a Reactor platform; `DeckEditor` takes `toolbar`.

### Changed

- A deck is kept in a `.deck` file, its content still YAML: the store writes and reads `<collection>/<slug>.deck` (and its backups, `.backups/…/<UTC time>.deck`), and nothing else. A `.yaml` file in the store is no longer read or listed; `server` says how many there are.
- `datalayer decks repair` renames every `.yaml` and `.yml` deck of a folder `.deck`, its backups too, without changing a byte; a `.deck` file already there is never overwritten (the same bytes: the `.yaml` is removed; anything else: the repair stops there). A JSON deck is converted to a `.deck` file. Running it again changes nothing.
- *Export* downloads `<deck id>.deck` (was `<deck id>.deck.yaml`), and `from-pptx` writes `<name>.deck`. *Import* offers `.deck` files and still reads a file by what it holds, YAML or JSON, whatever its name.
- `datalayer decks new` writes a file when the name ends in `.deck`, and refuses a name ending in `.yaml`, `.yml` or `.json`.
- A Reactor host lists `DecksToolbarPlugin` beside `DecksPlugin`, or `DecksExtension` in place of it: the decks view draws the toolbar contributed to `DeckToolbar` and no longer one of its own, so a host that lists the decks plugin alone shows an open deck with no button. `DeckView` and `DeckEditor` used on their own are unchanged.
- A registered component's name is checked when it is registered: a capital letter, then letters, digits and underscores.

## 1.0.39

### Added

- The Components tab has a third pane, Props: examples of the props a component is given (its own example, then what each slide gives it), each written as a slide writes it, with *Show the slide* and *Preview with these*.
- A slide's component, and a title's visual, are chosen in a dropdown of the deck's components, as a block's component is.

## 1.0.38

### Added

- A floating panel is resized by its borders and corners (least 280 by 220, inside the window); it is still moved by its header, and scrolls inside its frame.

### Fixed

- A floating panel ends inside the window wherever it is, so its bottom border stays in reach.

## 1.0.37

### Added

- The slide's panel, on its Slide tab, edits what a column and a stack hold: each block's kind, its words, its points, the component it draws (chosen among the deck's own) and the props the slide gives it, written as YAML. A component slide's props and a title's visual props are edited the same way.

### Fixed

- A floating panel is opaque in every theme: the slide no longer shows through it in Metal.

## 1.0.36

### Added

- *Edit slide* is three tabs, each with its icon, the one open kept from slide to slide. **Slide** holds the fields and lists the panel had. **Components** holds the deck's React components as code and live preview: the editor's `DeckComponentsPanel`, in one column (`narrow`), with add, rename, insert on a slide and remove. **Specification** has a Slide / Deck switch: the slide's YAML as before, or the whole deck's, read and validated as the editor's *Specification* tab does (`validateDeckText` with `YAML_SPEC_TEXT`); a text that is not a valid deck says why and changes nothing. Every change leaves through `onSpecChange`.
- `DeckView` takes `inspect`: a reader who cannot change the deck is offered the panel as *Inspect slide*, where `controls` names `edit`, with nothing to type in. Its *Components* tab and the deck's specification await `wholeSpec` when first opened. The plugin's view sets it on an example, for who may make a copy of it.
- `YAML_SPEC_TEXT`, YAML as a `DeckSpecText` (for `DeckEditor`'s `specText` too), and `PlainCodeEditor`, the text area for code when a host gives no editor.
- The `components-in-a-deck` example carries five components in place of two: `LayersMark` (a title's `visual`), `QuarterBars` (a `component` slide, from the slide's props), `TrendLine` (a chart in SVG, in a column and in a stack), `ClickCounter` and `PlanSwitch` (state; a column, and a block of a stack). `examples/components/components.yaml` is the same deck.

### Changed

- `SlidePanel` takes the deck (`spec`, required) beside the slide, and `onSpecChange`, `onShowSlide`, `wholeSpec` and `CodeEditor`; `onChange` is optional (absent, the slide is shown and not changed). The slide's specification field is on the *Specification* tab, no longer under the fields.
- `DeckComponentsPanel`'s `CodeEditor` is optional.

## 1.0.35

### Added

- A catalog entry may keep its deck's components out of `spec` until they are needed: `DeckEntry.loadComponents`, a loader a host gives as a dynamic `import()` (one chunk per deck), and `wholeDeckSpec(entry)`, which answers the deck with its components (one load per loader, a failed load said and tried again at the next ask). The plugin's view draws a host-first deck without loading anything, and loads the components first when the deck is drawn from its own code or names a component the host has not registered; `DeckPrintView` does the same. `DeckView` takes `wholeSpec`, awaited by Export (YAML, JSON, a slide) and Import; a load that fails is said and nothing is written. *Make a copy*, the commands that change a deck and the agents' reads of a deck and of its components read the whole deck. `useDeckSpecToDraw`, `DeckComponentsLoading`, `deckNeedsComponentsToDraw` and `deckComponentsPending` are exported for a host that draws an entry itself.

### Changed

- `newDeckSpec` answers a promise (a copy of an example waits for the example's components), and so do `deckDetails`, `listedComponents` and `readComponent`.

## 1.0.34

### Added

- The host that renders a deck may say whose component draws a name both the deck and the host have: `componentOrder="host-first"` on `DeckView`, `DeckRenderer`, `DeckThumbnails`, `DeckPrintView` and `DeckEditor` (its *Slides* tab), and `componentOrder` on a `DeckEntry` for the plugin's view, which honours it for a deck the host ships in its code only. Host first, the host's registered component draws, in the page, and the deck's copy only for a name the host has not. It is for the decks a host ships itself, whose carried code is a copy of its own components. The default is unchanged: a deck is drawn from its own code, in its frame (`deck-first`), and the editor's *Components* tab always previews that code.

### Fixed

- A deck's component drawn in its frame no longer ends taller than the same component drawn in the page: the frame was told the line height of the slide's text in pixels (a computed style's answer), which every smaller text of the component then kept; it is now told as a share of each text's size, as the slide's text inherits it.

## 1.0.33

### Added

- A deck's component may import three more things: `Link` of `@primer/react` (it looks like a link and opens nothing: a click on any link in a component's frame is stopped), `useColorPalette()` of `@datalayer/primer-addons` (the palette of the page's theme, its roles and hues as colours, sent to the frame with the theme) and `useColorMode()` of `@datalayer/decks` (`light` or `dark`, as the page is drawn). `@datalayer/decks` exports `useColorMode` for the page too.

## 1.0.32

### Added

- A deck carries React components as code: a top-level `components` list (`name`, `code`, optional `description` and example `props`). Slides name a component as before (`type: component`, a column or block, a title's `visual`, an artifact's `visual.component`, a `backdrop`); the name is the deck's own component first, then one the host registered. An exported deck (YAML, JSON) carries the code, and an imported one draws it.
- A deck's component is drawn in a sandboxed frame (`sandbox="allow-scripts"`, an origin of its own) with no network (`default-src 'none'`), fed the theme and its props by messages. Its code may import `react`, `@primer/octicons-react`, `Box`, `Card` and `Notice` of `@datalayer/primer-addons`, and a few of `@primer/react`; anything else, and any error, is said on the slide in its place.
- The editor has a *Components* tab: the deck's components, each as its code and as a live preview, added, renamed (in the slides that name it too), removed (refused while a slide names it) and put on a slide.
- Agents read and write a deck's components: `decks_list_components`, `decks_get_component`, `decks_set_component`, `decks_rename_component`, `decks_delete_component`, in the browser and on the decks server.
- `deckSpecToYaml` writes a deck as its file is written (keys in one order, a component's code as a literal block); the decks server writes text of several lines as a literal block too.
- The print view, PowerPoint, PNG and video exports wait for the deck's components and draw them.
- The `components-in-a-deck` example, and `examples/components/components.yaml`.

### Changed

- The message for a name nobody has says so (`the deck carries no component of that name and this host registered none`) in place of naming a file of the landing.
- `datalayer decks repair` and the decks server check a deck's `components` (a name each, once, and code).

## 1.0.16

### Added

- The deck's toolbar adds and removes slides for its owner (`slides` control, in `OWNER_DECK_CONTROLS`): a split button whose plus adds a slide after the current one in its layout, whose menu lists every layout to add one in, and a minus that removes the current slide (refused on the last one). `addSlideAfter` and `layoutAfter` join the slide operations.
- The deck's emoji is drawn before its title, its leading visual (`DeckIcon`); a deck carries an emoji and an Octicon (`DeckMeta` `emoji`, `icon`), validated.
- Edit slide: every text field of the slide's layout, its lists one item per line, and the whole slide as its specification (JSON), the slide redrawn on each keystroke; it has an icon of its own (file-code).
- A deck's texts are edited in place: hover marks each, a double-click edits it as plain text (a host turns it on with `configureDeckControls`).
- A slide may be for some audiences only (`showOn`), and a link opens a deck presenting (`?deckPresent=true`).
- Slides take an icon over a timeline step, a flow stage or a point (an Octicon from a closed set, or an emoji); a newline in a statement starts a line of its own.
- `decks server` says when it starts Jupyter for the agent's code sandbox: `Starting Jupyter in <folder>…`, an animated character beside it on a terminal until Jupyter answers (one plain line in a pipe or CI); Jupyter that does not answer within 60 seconds stops the command with the reason.

### Changed

- `decks serve` is renamed `decks server` (`datalayer decks server [DECK]`, same options); `serve` is no longer a command, with no alias. The Makefile target is `make server`.

### Fixed

- Mermaid gets solid hex colours, a theme's `color-mix()` resolved over the deck's background.
- Presenting is opaque (the host theme's overlay colour) and a presenting link stays steady on the first click.
- The decks list offers New deck, and shows an empty Store, only to who may edit.

## 1.0.15

### Changed

- Scrollbars are styled by the page's scrollbar plugin alone (`ScrollbarPlugin`, in `decks serve`): the deck's own parts (thumbnails, speaker notes, the present menu, the slide menu) no longer carry primer-addons' scrollbar styles themselves, so switching the plugin off gives the browser's scrollbars back everywhere. A host that embeds `@datalayer/decks` styles scrollbars itself.

### Added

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
