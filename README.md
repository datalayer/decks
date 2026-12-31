[![Datalayer](https://images.datalayer.io/legacy/datalayer-25.svg)](https://datalayer.ai)

# ☰ 🃏 Datalayer Decks

![The Datalayer Decks editor: moving between slides through the thumbnails, adding a slide from a layout, typing its text in the Edit slide panel, and changing the template of the whole deck](https://images.datalayer.io/products/decks/decks-editor.gif)

_`DeckEditor`: a slide added from a layout, its text typed and drawn at once, and the whole deck in another template._

Slide decks, described as data — and the [Reactor](https://reactor.datalayer.tech)
plugin that puts them in any Reactor shell.

```
spec (.ts, YAML-shaped)
   ↓  validation
template            branding, palette, type scale, layout overrides
   ↓
slide library       reusable semantic slide types
   ↓
@revealjs/react → Reveal.js
```

A spec says `type: metrics`; how a metrics slide looks is the template's
business. That is what lets one deck be an application deck, a conference talk
and a dark projection deck by changing one word.

## Installation

```bash
pip install datalayer_decks
datalayer decks server          # http://127.0.0.1:8797, opens the browser
datalayer decks server my-deck.deck  # load a deck file (YAML) and open this deck directly
datalayer decks new my-deck.deck   # the starter deck New deck makes in the interface (or `new talks/q3` in the store)
datalayer decks ls
datalayer decks about          # what Decks is, its first commands and its version
datalayer decks pdf my-deck.deck   # the print view saved as my-deck.pdf
datalayer decks collage my-deck.deck  # every slide on one page: my-deck-collage.png and .pdf
datalayer decks pptx my-deck.deck  # one picture a slide, with its notes: my-deck.pptx
datalayer decks from-pptx talk.pptx  # a PowerPoint file read into talk.deck
datalayer decks repair             # .yaml and JSON decks made .deck files, every deck checked
```

`pdf` serves the deck on a free local port, opens its print view in headless
Chromium and saves it, one slide a page, in the deck's `theme` and `colorMode`
(or `--theme` and `--mode`); `--max-pages N` fails when a slide overflows onto a
second page. It needs the `pdf` extra: `pip install 'datalayer_decks[pdf]'`
then `playwright install chromium`. `collage` captures each slide of the same print view
and lays them out in a grid (`--columns`, else the smallest square; `--gap`;
`--scale 2` for a sharper picture), saved as a PNG and a one-page PDF.
`pptx` captures each slide of the same print view (`--scale 2` by default) and
writes one picture a PowerPoint slide, 16:9, with the slide's speaker notes;
`from-pptx` reads a .pptx into a YAML deck (`-o` to name it): a slide with a
centred title becomes a title slide, one with text a bullets slide, one with only
a picture an image slide, any other a section, each with its notes. Both need the
`pptx` extra: `pip install 'datalayer_decks[pptx]'` (then `playwright install
chromium` for `pptx`).

Installing the package adds a `decks` group to the Datalayer CLI — `server`,
`list`, `show`, `delete` — through the reactor's `datalayer.cli` entry-point
group; `decks` is the same group on its own. `server` runs the decks
API (`/decks`, YAML specs on disk) and the interface built from
[`app/`](app/) from one origin. The interface is a Reactor shell: the decks
plugin in the sidebar and main slots, the plugins manager, the command
palette, and — at the header's right edge — the appearance menu of
`@datalayer/primer-addons`, the color mode and theme chooser the Datalayer
header wears. The button at the header's left edge hides the sidebar, so an
open deck takes the whole width; the browser remembers the choice. Set `DATALAYER_DECKS_DIR` (or `--decks-dir`) to choose where
decks are stored (`~/.datalayer/decks` otherwise).

### The decks API

A deck travels as YAML, the way it is kept:

| Route | Body | Answer |
| --- | --- | --- |
| `GET /decks` | — | the decks, as JSON records (`id`, `collection`, `slug`, `spec`) |
| `GET /decks/{id}` | — | one record, as JSON; 404 when there is none |
| `POST /decks?collection=…&slug=…` | the spec, as YAML | 201, the record |
| `PUT /decks/{id}[?collection=…&slug=…]` | the spec, as YAML | the record; a `collection` or `slug` other than the deck's own moves it |
| `DELETE /decks/{id}` | — | 204 |

A write is sent with `Content-Type: application/yaml` (`application/x-yaml`
and `text/yaml` are taken too); any other type — JSON included — is refused
with 415, and YAML that is not a deck (a `deck` mapping and a list of
`slides`) with 400 saying why. What the slides say is the interface's to
judge: a deck being written may be unfinished.

```bash
curl -X POST 'http://127.0.0.1:8797/decks?collection=talks&slug=q2' \
  -H 'Content-Type: application/yaml' --data-binary @q2.deck
```

### How decks are kept

Each deck is one `.deck` file, its content YAML: `<collection>/<slug>.deck`,
or `<slug>.deck`. Only `.deck` files are decks: a `.yaml` or JSON file in the
folder is not read (`repair`, below, makes it a `.deck` file). A
save is written beside the deck and renamed over it, so a reader never sees
half a deck and a crash leaves the old one whole.

- **One write at a time.** Every save, rename and delete takes the folder's
  lock, an OS file lock, so two processes on one folder wait for each other
  (a server, a command, an agent). The lock file is not in the folder: it is
  in `~/.datalayer/locks/decks` (or under `DATALAYER_LOCKS_DIR`), named from
  the folder's real path, so every process meets the same one. A write waits at most 10 seconds for it, and so can never
  hang: past that the save fails, and the interface says so (the server
  answers 503 with *try again*).
- **Backups.** Before a deck is replaced, the version being replaced is
  copied to `.backups/<collection or ->/<slug>/<UTC time>.deck`, at most once
  a minute per deck; before a deck is deleted it is always copied there. The
  newest 200 backups of a deck are kept. To bring one back, copy it over the
  deck's file.
- **A save that fails** slides a panel in, with the reason and *Try again*;
  the change stays on screen.
- **A deck open in the interface** is edited in a room, and written to its
  file by the server (*Editing a deck together*, below): its `.deck` file
  stays the deck, and `.rooms/` beside it holds the room's history.
- **Only deck files in the folder.** The backups and the rooms are the
  store's state. They are kept in the folder of decks unless a state
  directory is named: `decks server --state-dir <dir>`, or
  `DATALAYER_DECKS_STATE_DIR` for every command. With one, the folder holds
  its `.deck` files and nothing else, which suits a folder under version
  control. The lock does not depend on it: two processes given different
  state directories still wait for each other.

### `datalayer decks repair`

Decks saved by an earlier version are `.yaml` files, or JSON before that, and
are not listed until they are repaired (`server` says how many there are).
`repair [FOLDER]` (the store's folder by default: `--decks-dir`, else
`$DATALAYER_DECKS_DIR`, else `~/.datalayer/decks`) does three passes:

1. Each JSON deck is converted to a `.deck` file beside it, read back to prove
   it is the same deck, and only then is the JSON removed. A JSON file that
   cannot be read stops the repair at once with the file, the line, the column
   and the error; what was converted before it stays converted, nothing after
   it is touched. A JSON deck whose `.deck` twin already holds another deck
   stops it too.
2. Each `.yaml` or `.yml` deck is renamed `.deck`: the same file under its new
   name, not a byte changed. The backups in `.backups` are renamed with it. A
   `.deck` file already there is never overwritten: when it holds the same
   bytes the `.yaml` is removed, and when it holds anything else the repair
   stops there. Running `repair` again renames nothing.
3. Every `.deck` file is parsed (a malformed one is reported with its line and
   column) and checked the way the interface checks a deck: its slide types,
   template, icon, emoji, required fields and limits. Every issue of every
   file is printed.

It exits 0 when every deck is sound, 1 otherwise.

A YAML file passed to `server` is loaded into a temporary store and opened at
its deck URL, so trying a file does not alter the user's normal deck catalog.
Pass `--decks-dir` as well when the imported copy should persist. A diagram is
ordinary spec content, either as a full slide or inside a column:

```yaml
- type: mermaid
  title: From specification to screen
  diagram: |
    flowchart LR
      YAML[Deck YAML] --> Validate
      Validate --> Reveal[Reveal.js]
```

Installed beside any other Reactor host, the same wheel publishes itself as an
extension: the routes join that host, and the Decks plugin — built by
[`extension/`](extension/) as a Module Federation container into
`share/datalayer/reactor/extensions/decks` — is loaded into that host's shell
through [federation](https://reactor.datalayer.tech/federation), no import
needed. See [python-packaged extensions](https://reactor.datalayer.tech/python-packaged-extensions).

## Usage

```ts
import { registerDecks, DeckView, DecksHostProvider } from '@datalayer/decks';
import { DecksExtension, DecksPlugin } from '@datalayer/decks/plugin';
```

- **`@datalayer/decks`** — the engine: types, `validateDeck`, the slide
  library, the templates (`datalayer`, `datalayer-brand`, `datalayer-ink`,
  `blank`),
  `DeckRenderer`, `DeckView`, `DeckPrintView`, `DeckAccess`, and two
  registries the host fills — the deck catalog (`registerDecks`) and the
  application's own components a spec may name (`registerDeckComponents`).
  A deck also carries components of its own, as code: see
  [Components a deck carries](#components-a-deck-carries).
- **`@datalayer/decks/plugin`** — `DecksPlugin`: a list in the `sidebar` slot,
  the open deck in `main`, a "Decks" entry in the shell's view selector, and
  commands with keystrokes. `DecksToolbarPlugin` is the toolbar of the open
  deck, a plugin of its own, and `DecksExtension` delivers the two together:
  list the extension, and configure the decks plugin beside it. Other plugins
  add buttons and components through its contribution points: see
  [Plugins of the decks](#plugins-of-the-decks).

```ts
buildReactorFromPlugins([DecksExtension, configurePlugin(DecksPlugin, { backendUrl })]);
```

| Command | Keystroke | Does |
| --- | --- | --- |
| `decks.list` | Mod+Shift+D | close the open deck, show the list |
| `decks.new` | Mod+Alt+N | the "new deck" dialog (`{ example? }` opens it on that example) |
| `decks.open` | — | open a deck by id (`{ id, slide? }`) |
| `decks.rename` | F2 | rename the open deck (or `{ id }`): title, address, family |
| `decks.delete` | — | delete the open deck (or `{ id }`), after asking |
| `decks.goToSlide` | — | move the open deck to a slide (`{ slide }`) |
| `decks.nextSlide` / `decks.previousSlide` | Alt+→ / Alt+← | move through the open deck |
| `decks.present` | Mod+Shift+F | the open deck, fullscreen |
| `decks.print` | Mod+Shift+P | the print view, for Save as PDF |

**New deck** asks for a title, a subtitle and a family, and what to start
from: the starter deck (a short tour of the slides, in the template you pick),
or a copy of one of the examples the page lists under _Examples_. A copy takes
your title, on the deck and its title slide, and your subtitle where the
example has one; it keeps the example's template, and the example stays as it
is. An agent does the same with `decks_create_deck` and an `example` id in
place of a spec; an id that names no example is refused.

The plugin also opens the decks of the reader's Datalayer spaces: it
contributes an opener for `deck` artifacts to the reactor's `ArtifactOpeners`
(see the [Datalayer Spaces plugin](https://datalayer.ai/agentspecs/ui/spaces) of `@datalayer/agent-runtimes`).
`decks server` mounts the spaces plugin in its sidebar: once signed in to
Datalayer, browse your spaces as a tree or a list and open a deck; it shows
under _From your spaces_. Deleting it there takes it off the list only: the
space keeps it.

A deck of a space is edited **in its room on Datalayer**, with whoever else
has it open, here or in the Datalayer editor. The host says so with the
plugin's `spaces` option (`datalayerDeckRooms`, from `@datalayer/decks/collab`,
given where Spacer is, the token of who is signed in and who they are):

```ts
DecksPlugin.configure({
  spaces: datalayerDeckRooms({
    spacerUrl: () => coreStore.getState().configuration?.spacerUrl,
    token: () => iamStore.getState().token,
    user: () => whoIsSignedIn(),
  }),
});
```

- **Opening** asks the room's door (`GET <spacer>/api/spacer/v1/sync/deck/<deck uid>`)
  beside the read of the deck, once, and joins the room with what it answered.
  Nothing is asked for a local deck, or while nobody is signed in.
- **The room is the deck.** A change goes into the room and never to the
  space as a copy: a deck that has not joined its room, or whose room could
  not be joined, refuses the change and says why.
- **The space's file** (what the deck's page, its exports and a reader with
  no room open read) is written from the room's deck after each change made
  through the toolbar, the agent's tools or Save, as the Datalayer editor's
  Save writes it, and only while this page is in step with the room: a page
  that lost its connection writes nothing until it is back. Text typed in
  place on a slide is in the room at once and reaches the file with the next
  such change, or Save (Ctrl/⌘+S).
- **Shared to view**, the deck is read-only, on both sides of a split view,
  and nothing is written to the space.
- **Refused** (the deck is not shared with you, the session has ended, the
  deck is gone, Spacer cannot be reached): the deck does not open, and the
  message says which. No copy is opened in its place.

Without `spaces`, a deck of a space opens as a copy and each edit is saved
back to its space (`content.write`), alone.

What the engine needs from the application around it — the theme, a footer
logo, whether the reader is signed in — arrives through `DecksHostProvider`,
with defaults that make a bare mount work.

## Components a deck carries

A slide may draw a React component by naming it: a slide of `type: component`,
a column or block of `type: component`, a title's `visual`, an artifact's
`visual.component`, any slide's `backdrop`. The name is looked up in two
places, in this order:

1. **the deck's own `components`**: React components written in the deck, as
   code. They are part of the specification, so they are in every export,
   every stored copy and every shared link of the deck, and are drawn
   wherever the deck is opened;
2. **the host's registry** (`registerDeckComponents`,
   `registerDeckComponentDefinitions`): components of the application that
   shows the deck, and of its plugins (the `datalayer.decks.components`
   contribution point: see [Plugins of the decks](#plugins-of-the-decks)).
   They are drawn there only: an exported deck names them and does not carry
   them.

```yaml
deck:
  title: Q4 review
  template: datalayer
slides:
  - type: component
    title: Revenue per quarter
    component: QuarterBars
    props:
      unit: k
      bars:
        - { label: Q3, value: 27 }
        - { label: Q4, value: 41 }
components:
  - name: QuarterBars
    description: Bars from `bars`, the last one in the accent.
    props:
      bars:
        - { label: Q1, value: 12 }
    code: |
      import { Box } from '@datalayer/primer-addons';

      export default function QuarterBars({ bars = [], unit = '' }) {
        const most = Math.max(1, ...bars.map(bar => bar.value));
        return (
          <Box display="flex" alignItems="flex-end" gap={4} style={{ height: 360 }}>
            {bars.map(bar => (
              <div key={bar.label} style={{ flex: 1, textAlign: 'center' }}>
                {bar.value}{unit}
                <div style={{ height: (bar.value / most) * 260, background: 'var(--dla-deck-accent)' }} />
                {bar.label}
              </div>
            ))}
          </Box>
        );
      }
```

A component is:

| Key | What |
| --- | --- |
| `name` | What slides name it by: a React component's name (`QuarterBars`), used once in the deck |
| `code` | Its source, TSX: one module whose **default export** is the component |
| `description` | Optional. What it draws, in a sentence (the editor's list, an agent reading the deck) |
| `props` | Optional. Example props (JSON data), drawn by the editor's preview. A slide gives its own `props` |

`examples/components/components.yaml` (the `components-in-a-deck` example) is
a whole deck written this way.

### What a component's code may do

A deck is data that travels: shared, published, imported from a file, written
by an agent. Its code therefore **never runs in the page that shows the
deck**. Each component is compiled as text (types off, JSX to calls) and drawn
inside a frame of its own:

- the frame is `sandbox="allow-scripts"` and nothing more, so its document
  has an origin of its own: it reads no cookie, no storage and nothing of the
  page, and cannot navigate the page, open a window or submit a form;
- the frame's content security policy is `default-src 'none'`: **no
  network**. No `fetch`, no remote script, stylesheet, font, frame or image.
  Pictures are inline SVG or `data:` URLs;
- the page and the frame speak by messages alone: the theme and the props go
  in (props are JSON data: a function does not cross), the content's size and
  what went wrong come out.

The code may import these modules, and no other:

| Module | What of it |
| --- | --- |
| `react` | everything (hooks, `Fragment`…); JSX needs no import |
| `@primer/octicons-react` | every Octicon |
| `@datalayer/primer-addons` | `Box`, `Card`, `Notice`, and `useColorPalette()`: the palette of the theme in force (its roles and hues as colours, and `isLight`) |
| `@primer/react` | `Text`, `Heading`, `Label`, `Button`, `IconButton`, `CounterLabel`, `StateLabel`, `ProgressBar`, `Spinner`, `Truncate`, `Link` |
| `@datalayer/decks` | `useColorMode()`: `light` or `dark`, as the page is drawn |

Anything else (a drawing, an icon of another set, a table of figures, a
helper) is written in the component's own code. An import of another module,
a syntax error, a missing default export or an error thrown while drawing is
shown on the slide, in the component's place, as a sentence.

The frame wears the theme of the page: the colour mode, the design system's
CSS variables (`--fgColor-default`, `--bgColor-muted`…) and the deck's own
(`--dla-deck-accent`, `--dla-deck-foreground`, `--dla-deck-muted`,
`--dla-deck-surface`, `--dla-deck-border`, `--dla-deck-success`,
`--dla-deck-danger`, `--dla-deck-warning`, the fonts and sizes), sent again
whenever the theme changes. A drawing that needs a colour as a value reads
`useColorPalette()`, and one that differs between light and dark reads
`useColorMode()`: both answer what the page said, and the component is drawn
again when the theme changes. The frame's background is the slide, seen through.
A slide is 1280 by 720: the frame is laid out in those coordinates, as wide as
its place and as tall as its content; a slide of `type: component` and a
`backdrop` give the component the whole box (`height: 100%` fills it).

What this does not do: the page's web fonts are not in the frame (text falls
back to the next font of the stack); a link in a component opens nothing; and
each frame carries its own copy of React and the design system (about 1.1 MB
of script), made when its slide first shows.

### In exports

| Export | The deck's components |
| --- | --- |
| YAML, JSON (the whole deck) | carried, as code |
| YAML (one slide) | the slide, with the components it names (`slide:` and `components:`) |
| PDF (the print view) | drawn: frames print |
| PowerPoint, PNG, video | drawn: each frame gives a picture of what it drew, which stands in its place while the slide is drawn |
| Import (replace the deck) | the file's components come with it |
| Import (add slides, add a slide) | the components those slides name come with them; a name both decks have with different code is refused, by name |

A **registered** component (the application's, or a plugin's) is not the
deck's: every export of the specification names it and does not carry it,
and the deck is drawn where that application or plugin is. The picture
exports (PDF, PowerPoint, PNG, video) hold what was on screen. A registered
component that gives its `code` can be made the deck's own (*Carry in the
deck*, on the *Components* tab): it is then a component of the deck like any
other, in every export.

### In the editor

`DeckEditor` has a **Components** tab beside *Slides* and *Specification*. On
the left, the deck's components, each with the slides that name it, and *Add
a component*. The one selected shows its name (renaming it renames it in the
slides that name it), what it draws, and two tabs: **Code** (its source, in
the code editor the host gave for the specification, asked for `tsx`) and
**Preview** (the component drawn as a slide draws it, in the same sandboxed
frame, with its example props, edited as JSON under it). *Insert on a slide*
adds a slide that draws it after the slide on screen; *Remove* is refused
while a slide names it, and says which. Under the list, **Registered
components**: a dropdown of what the application and its plugins registered,
grouped by who provides each. The one chosen shows who provides it, what it
draws, a preview (in the page, with its example props) and its props
examples; *Insert on a slide* adds a slide that names it, and *Carry in the
deck* copies its code into the deck when it gives some. Then the names slides
use that the deck does not carry: a registered one (drawn here only, with
who provides it), and the ones nobody has, which *Write it* makes the deck's.

Where a slide names a component (a component slide, a title's visual, a
block of a column), the *Slide* tab offers the same choice in a dropdown:
the deck's own components under *This deck*, then the registered ones under
who provides them.

The same piece is the **Components** tab of the deck view's *Edit slide*
panel (`DeckComponentsPanel` with `narrow`: one column, whatever the window's
width), so a deck's components are written beside the slide that draws them.
`PlainCodeEditor` is the text area both use when the host gives no code
editor.

### For a host

Nothing to do for the deck's own components. To register the application's
own, as before: `registerDeckComponents({ Name: Component })`, or
`registerDeckComponentDefinitions([{ name, Component, description, props,
examples, propsSchema, provider, code }])` for a component that says what it
draws and the props it takes (what the editor lists). The frame's
document is a `srcdoc` and takes the page's content security policy too: a
page whose policy forbids inline scripts must allow `'unsafe-inline'` or the
frame's nonce for the frame to start (when it does not, the slide says so).

#### A host's own decks: `host-first`

A name a slide gives is the deck's own component first, then the host's
(`deck-first`). That is the default everywhere and what makes a deck draw the
same wherever it is opened.

A host that ships decks in its own code may carry, in those decks, copies of
the very components it registers, so that their exports are whole. At home,
drawing those copies in frames buys nothing: the host has the same code, in
the page, with everything a frame takes away (its live behaviours, its exact
layout, one document fewer per component). For those decks, and those only,
the host says `host-first` where it renders them:

```tsx
<DeckView spec={ownDeck} componentOrder="host-first" />
```

Host first, a name is the host's registered component when it has one, else
the deck's carried copy (in its frame, as ever), else nobody's. The prop is
on every place a deck is drawn: `DeckView` (the deck and its thumbnails),
`DeckRenderer`, `DeckThumbnails`, `DeckPrintView` and `DeckEditor` (its
*Slides* tab). The editor's *Components* tab always previews the deck's own
code in its frame, whatever the order. With the plugin, the host marks the
entries it registers (`registerDecks([{ …, source: 'bundled', componentOrder:
'host-first' }])`); the catalog's view honours the mark for a deck shipped in
code only, never for a deck of a store or of a space.

**Never set `host-first` for a deck the host did not write**: a deck opened
from a file, a store, a space, a link, an import. This is the line between
the two kinds of code. A stranger's deck is drawn by its own code, in the
frame, where it can reach nothing; `host-first` would instead hand the names
that deck carries, with the props that deck chose, to the application's own
components running in the page, and draw something its author never wrote.
The deck's code never runs in the page in either order; what `host-first`
gives up is the guarantee that a deck which carries its components is drawn
by them and by nothing of the host's. Decide it from where the deck came
from, in code, never from anything the deck says.

#### Components loaded when needed: `loadComponents`

The code a host's own decks carry adds up, and drawn host first none of it
is read: it counts only when a deck leaves the page or is read as a whole (an
export, a copy, an agent reading it). A host keeps it out of its first
bundle by leaving `components` out of the entry's `spec` and giving the
entry a loader, a dynamic `import()` of the module that holds them, one
chunk per deck:

```ts
registerDecks([
  {
    collection: 'visitors',
    slug: 'product',
    spec: productDeck, // no `components`
    source: 'bundled',
    componentOrder: 'host-first',
    loadComponents: () => import('./product.components').then(module => module.components),
  },
]);
```

`wholeDeckSpec(entry)` answers the deck with its components: `spec` as it is
for an entry without a loader, else `spec` with what the loader gives. The
loader is called once, whoever asks; a load that fails rejects with a
sentence saying why, and the next ask tries again. Nothing is written
without the components: the action that needed them fails, and says so.

With the plugin there is nothing else to do. The catalog's view draws a
host-first deck at once, loading nothing, and loads the components first
(a spinner, then the deck) when the deck is drawn from its own code, or
when a slide names a component the host has not registered. Export (YAML,
JSON, a slide), Import, *Make a copy*, the commands that change a deck and
the agents' reads (`decks_get_deck`, `decks_list_components`,
`decks_get_component`) all read the whole deck.

A host that draws an entry itself does the same with two pieces:

```tsx
const { spec, problem, retry } = useDeckSpecToDraw(entry, 'host-first');
return spec ? (
  <DeckView spec={spec} componentOrder="host-first" wholeSpec={() => wholeDeckSpec(entry)} />
) : (
  <DeckComponentsLoading problem={problem} retry={retry} />
);
```

`useDeckSpecToDraw` answers `entry.spec` when nothing has to be loaded to
draw it in that order, and the whole deck once loaded otherwise;
`DeckView`'s `wholeSpec` is what Export and Import await before they write
or read the specification. `DeckPrintView` takes the entry and loads what
its order needs by itself. Read `wholeDeckSpec(entry)`, never `entry.spec`,
wherever else the components count. A deck the reader may change is given
whole to `DeckView` and the editor: load it first.

The pieces are exported for a host that draws a component itself:
`DeckComponentFrame`, `compileDeckComponent`, `COMPONENT_IMPORT_SURFACE`,
`frameDocument`, `DeckFrameHost`, and the deck operations
(`addDeckComponent`, `updateDeckComponent`, `renameDeckComponent`,
`removeDeckComponent`, `componentUses`). `deckSpecToYaml` writes a deck as its
file is written: the keys in one order, a component's code as a literal block.

## The editor

`DeckEditor` is the whole editor of a deck as one component: the slides as
they will be shown, with their owner's tools (Appearance, Template, Layout,
Edit slide and a slide sorter), the specification as text on a second tab,
undo and redo, and a Save that validates first. It needs no backend.

```tsx
import { DeckEditor, localStorageDeckStore, quarterlyReview } from '@datalayer/decks';

// The editor holds the deck; you are told of every change.
<DeckEditor defaultValue={spec} onChange={spec => console.log(spec)} />

// You hold the deck (a store an agent also writes to, say), and save it.
<DeckEditor value={spec} onChange={setSpec} onSave={spec => api.put(spec)} />

// A store loads and saves it: here, this browser.
<DeckEditor store={localStorageDeckStore('my-deck', starter)} />
```

| Prop | What |
| --- | --- |
| `value`, `onChange` | the deck held by the host (controlled) |
| `defaultValue` | the deck to start from, held by the editor |
| `store` | `{ load, save }` in place of either: `memoryDeckStore`, `localStorageDeckStore`, or your own |
| `onSave` | save a deck that passed validation; without it (and without a store) there is no Save button |
| `savedValue` | the deck as last saved, when the host knows: what "unsaved changes" is measured against |
| `hideSave` | leave Save out of the editor's bar; the host shows its own on `onStateChange` and the handle |
| `readOnly` | show the deck and its specification, change neither |
| `slide`, `onSlideChange` | the slide shown, 1-based, when the host holds it |
| `controls`, `deckKey`, `printPath`, `videoPublisher` | as `DeckView` takes them |
| `specText` | the format of the Specification tab: `{ language, stringify, parse }`; JSON when absent |
| `SpecEditor` | a code editor for that tab (`{ value, onChange, language, ariaLabel, readOnly }`); a text area when absent |
| `aboveDeck`, `actions` | content above the deck, and more actions at the end of the editor's bar |
| `onNotice` | told what to say (a save done, a save refused); the editor says it in its bar when absent |
| `onStateChange` | `{ dirty, saving, pane, slides, canUndo, canRedo }`, for a header that shows it |
| `editText` | the slides' texts are edited in place on the Slides tab (see below); never when `readOnly` |
| `ref` | `{ save({ fromText? }), spec(), undo(), redo(), showPane(pane) }` |

Keys: Ctrl/⌘+S saves; Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) undo and redo
outside a text field; in the Thumbnails sidebar, Alt+↑ and Alt+↓ move the
slide, Ctrl/⌘+D copies it and Delete removes it.

The slide operations are functions too (`insertSlideAt`, `duplicateSlideAt`,
`removeSlideAt`, `moveSlide`, `newSlide(type)`), each answering the deck as
it becomes and the slide to show.

### Editing the texts in place

With `editText` (on `DeckEditor`, or on `DeckView` beside `onSpecChange`),
every text the spec gives as a plain string is edited on the slide itself:
titles, subtitles and meta lines, statements and attributions, quotes,
bullets, the titles, details, labels and statuses of points, rows, flows,
timelines and grids, column headings and text blocks, metrics, captions,
summaries and footnotes. A hover marks the text (a dashed outline in the
deck's accent, "Double-click to edit"); a double-click edits it as plain text,
its marks (`**bold**`, `++key++`…) written out. Enter, or a click away, keeps
the edit; Escape drops it; a text emptied stays as it was. Nothing moves and
no box changes size, and the deck's keys (arrows, shortcuts) are the text's
while it is edited. What a registered `component` draws is the component's
and is not edited.

Each edit is one change of the deck: `setTextAt(spec, path, text)`, with the
text's path in the spec (`['slides', 1, 'items', 0]`,
`['slides', 2, 'left', 'heading']`), handed to `onChange` (`onSpecChange`):
undone like any other, the deck marked unsaved until Save. A reader's deck,
or one bundled with the host, is never edited: `editText` is off by default.

### With Datalayer as the backend

`@datalayer/decks/datalayer` is the same editor on
[`@datalayer/core`](https://github.com/datalayer/core) (an optional peer
dependency): core's configuration says where the services are, core's session
holds the token, and core's hooks list the spaces, list and create the decks,
and read and save a deck.

```tsx
import { DatalayerSession } from '@datalayer/core/lib/components/session';
import { DatalayerDecks, DatalayerDeckEditor } from '@datalayer/decks/datalayer';

// Sign in with a token, pick a space, open or create a deck, edit, Save.
<DatalayerSession>
  <DatalayerDecks />
</DatalayerSession>

// Or one deck, by id, for a reader you already signed in.
<DatalayerSession token={token} configuration={{ iamUrl, spacerUrl }}>
  <DatalayerDeckEditor deckId={deckId} />
</DatalayerSession>
```

- `DatalayerSession` (core's) — `configuration` (merged into core's; core's
  defaults when absent), `token`, `queryClient`. An application that already
  mounts core's query client and sign-in does not need it.
- `DatalayerDecks` — `spaceId`, `deckId`, `onOpen`, `editor` (props passed to
  the editor).
- `DatalayerDeckEditor` — `deckId`, and `DeckEditor`'s props but the ones
  that say where the deck comes from.
- `useDatalayerDeck(deckId)` — `{ deck, spec, pending, error, accessDenied,
  save, saving, rename, renaming }`, for a host that composes its own page
  around `DeckEditor`.

Both modes run in the example app: `make dev-app`, then `?example=editor`
(no backend, the deck kept in the browser) and `?example=datalayer`
(`src/examples/editor/`).

### Editing a deck together

Give the editor one thing, `collaboration`, and the deck is edited by several people at once, in a room of [`@datalayer/loro-sync`](https://github.com/datalayer/loro-sync) over [Loro](https://loro.dev): slides added, moved and removed by different people all land, two people changing different elements of one slide both keep their change, and two people writing in one text have both their words. Undo and redo are each person's own changes. Nothing is saved from the editor: the room keeps the deck.

`collaboration` is a room the host joined, what it takes to join one, or nothing (the deck is then the person's alone):

```tsx
import { DeckEditor } from '@datalayer/decks';
import { deckRoomOptionsOf } from '@datalayer/decks/collab';
import { joinRoom } from '@datalayer/loro-sync';

// What it takes to join: the editor joins when it mounts and leaves when it goes.
// The room is at <url>/deck/<id>?token=.
<DeckEditor collaboration={{ url, id, token, user: { id, name, color } }} defaultValue={deck} editText />

// The same from a door's answer ({ endpoint, kind, token, access }), in the cloud and locally.
// `endpoint` is a ws(s) address, or a path on the host the door was asked at (`door`).
<DeckEditor collaboration={deckRoomOptionsOf(answer, { id, user, door })} defaultValue={deck} editText />

// Or a room the host joined, and closes.
const room = joinRoom({ url, kind: 'deck', id, token, user });
<DeckEditor collaboration={room} defaultValue={deck} editText />
```

- **One websocket per open deck**, whatever is edited in it. The door is asked when the deck opens, and by a `token` function when the room reconnects; never for an edit.
- **Seeding.** The server does not seed a deck's room. `defaultValue` (or `value`) is the deck an empty room starts from: it is written by the first person whose room is synced, finds no deck and may write, never before the sync. A room that already holds a deck shows its own. Two people who arrive at an empty room in the same instant may both seed it: the room then keeps one of the two decks, the same for everybody, and no slide is doubled. A change typed in that instant into the deck that is not kept is lost with it.
- **Who is there.** The people on the deck are in the editor's header (`Collaborators` of `@datalayer/primer-addons`), each saying the slide they are on; a press on one goes to their slide. The slide rail shows a dot in each person's colour beside the slide they are on, and a text somebody is editing is outlined in their colour under their name. Somebody moving redraws those marks and nothing else.
- **Read only.** A room the server says may only be viewed (`access: 'view'`) shows the deck, what the others change and where they are, changes nothing, and says *Read only* in the header.
- **A typed letter is a letter.** A change of a text goes into the room as the splice of that text, a moved slide as one move: never the slide or the deck again.
- `DeckView` takes the room as `collaboration`, with `spec` and `onSpecChange` from `useDeckCollaboration(source)`, which joins the room when it is given what it takes and answers `{ room, spec, change, undo, redo, readOnly, synced }`. `DeckCollaborators` draws the people for a host's own header.
- **In the decks plugin**, the host says how an open deck is edited with others, once: `configurePlugin(DecksPlugin, { collaboration: deck => … })` answers, for a deck, a room, what it takes to join one, or nothing. The deck joins its room when it opens and leaves when it closes; every write through the plugin's store (an agent's too) goes into the room and not to the backend. `bindDeckRoom(deckId, room)` does the same for a room the host holds.
- Every slide has an `id` in a room: one is given to a slide that has none, and new slides and copies get their own.

How the deck is laid out in the Loro document (for a server, or a tool in another language, that reads or writes it) is written at the top of `src/collab/binding.ts`. `loro-crdt` must be one copy in the page: the room's document and the deck's binding share it.

#### With `decks server`

A deck open in two browsers on one `decks server` is edited in both at once, with no setup: the server keeps a room for each open deck, at the addresses the cloud uses.

| | |
| --- | --- |
| `GET /api/spacer/v1/sync/deck/{id}` | The door: `{endpoint, kind, token, access}`, `endpoint` being the path `/api/spacer/v1/sync/ws` on this server. 404 for a deck that is not there. |
| `WS /api/spacer/v1/sync/ws/deck/{id}?token=` | The room. Closed with 4003 for another token, or a deck that is not there. |
| `GET /config` | `collaboration: {door, identity: {id, name, color}}`. |

- **Split view.** Signed in to Datalayer (the agent's sign-in), the header of `decks server` offers **Split view** while a deck in a room is open (a deck of the server, in the server's room; a deck of one of your Datalayer spaces, in its room on Datalayer): the deck beside itself, the second side on a connection of its own to that room, asked of the room's door for itself. Each side lists two people, both you, and shows where the other side is (its slide, the text it edits); a change on one side reaches the other through the server.
- **Who you are.** Your operating system's user name, or `decks server --name Ada` (or `$DATALAYER_DECKS_USER`); `?as=Ada` in the address changes it for one browser, which remembers it. Each browser is one person, with a colour made from the name and the browser, so it stays the same; two tabs of one browser are the same person.
- **What local sharing is.** Whoever can reach the server can open, read and change every deck, as with the rest of its API: the door asks nobody who they are and hands out the server's token, which only tells this server's rooms from another's. `decks server` listens on `127.0.0.1`, so by default the people on a deck are the browsers of your machine. With `--host 0.0.0.0` they are everybody on your network: do that on a network you trust. Nobody is read only locally.
- **The deck file stays the deck.** A room adds two files under `.rooms/deck/` in the decks folder: `<slug>.loro`, the room's Loro snapshot (the history that lets somebody who was offline merge), and `<slug>.json`, what the deck file was when the room last wrote it. While a deck is open, the server alone writes its `.deck` file, from the room: a moment after each pause in the editing (at most every 2 seconds) and when the last person leaves. So `decks ls`, the API, the exports, the MCP tools and a text editor always read a whole, current deck. The interface writes nothing while a deck is in its room.
- **A file changed by something else.** When nobody has the deck open, the file wins: a room opened later starts from its snapshot only if the file still is what the room last wrote; otherwise the snapshot is left aside and the first person in seeds the room from the file. While the deck is open, the room wins: a file changed by something else is replaced at the room's next change, and what was replaced is kept in `.backups`. A deck deleted while it is open is not brought back: its room closes and the interface says so.

### The buttons above a deck

Each button is an item of the deck's toolbar (`DECK_TOOLBAR_ITEMS`), and in a
Reactor host a contribution of the toolbar plugin to the `DeckToolbar` point:
see [Plugins of the decks](#plugins-of-the-decks) for a button of your own.

`DeckView` draws the deck's title and up to fourteen controls, in this order:
**Thumbnails**, **Notes**, **Export**, **Import**, **Play**, **Video**, **Present**, **Draw**, five that
open a side panel, **Appearance**, **Deck**, **Template**, **Layout** and
**Edit slide**, and **Add slide** and **Remove slide** (`slides`). The panel floats over the
page by default, dragged by its header, so the slide keeps the whole width; its pin
docks it beside the deck (under it on a narrow screen), and this browser keeps the
choice (`localStorage`, key `dla-decks-panel-floating`). One prop says which controls show:

```tsx
<DeckView spec={spec} controls={['thumbnails', 'notes', 'export', 'present', 'appearance']} />
```

- **Thumbnails** shows and hides the slide sorter on the left of the deck: every
  slide numbered, drawn small in the deck's theme, the one on screen outlined
  in the accent colour. A click, or the arrow keys and Enter, moves the deck
  there. It is open on every deck until a reader closes it; this browser then
  keeps it closed (`localStorage`, key `dla-deck-thumbnails`). Presenting,
  the deck takes the whole screen: the sidebar starts hidden, and the
  right-click overlay shows it over the deck's left edge. On the owner's deck
  (`onSpecChange`) it manages the slides as well: a toolbar adds a slide in a
  layout picked from a gallery (**New slide**), copies the current one, moves
  it up or down and deletes it; a thumbnail is dragged onto the slide whose
  place it takes; Alt+↑ and Alt+↓ move, Ctrl/⌘+D copies, Delete removes; and
  what happened is said in a live region.
- **Deck** (`deck`) opens the deck's own fields: its name, subtitle,
  description, emoji, and the footer (shown or not, the logo, slide numbers,
  the copyright holder and first year, a note, the logo's link). Below them,
  the `deck:` part of the spec as YAML, for the fields the form leaves out.
  A change shows on the deck at once; an emptied optional field is dropped.
- **Edit slide** (`edit`) opens a panel of three tabs, the one open kept from
  slide to slide:
  - **Slide**: the words of the current slide as fields: its layout, its
    title and subtitle, the lines its layout has (a statement, a quote, a
    caption, a call to action), its lists, and its speaker notes. What is
    typed shows on the slide at once.
  - **Components**: the React components the deck carries, as in the
    editor's *Components* tab, in one column: the list, then the one
    selected as its **Code** and as a live **Preview**, with *Add a
    component*, rename, *Insert on a slide* and *Remove*.
  - **Specification**: a **Slide** / **Deck** switch, then the YAML of the
    current slide or of the whole deck (as *Export* writes it). A text that
    reads as a valid slide or deck is applied as it is typed; one that does
    not is kept in the field with what is wrong, and changes nothing.

  Every change leaves through `onSpecChange`, like any other. With `inspect`,
  a reader who cannot change the deck is offered the same panel as **Inspect
  slide**: the three tabs, nothing to type in. Its *Components* tab and the
  deck's specification await `wholeSpec` when they are first opened, for a
  deck drawn without its components.
- **Add slide** and **Remove slide** (`slides`): a split button whose plus
  adds a slide right after the current one in the current slide's layout (a
  bullets slide after a component slide), and whose triangle lists every
  layout to add one in; and a minus that removes the current slide. The deck
  then shows the new slide, or the one that took the removed one's place (the
  previous one when the last was removed). A deck keeps one slide: on the last
  one the minus is greyed and says why.
- `controls` — the buttons to show, in any order (they keep the toolbar's);
  all fourteen when absent (`DECK_CONTROLS`). `READER_DECK_CONTROLS` is every
  one but Deck, Template, Layout, Edit slide and Add/Remove slide (`OWNER_DECK_CONTROLS`). `parseDeckControls("thumbnails,notes,export")` reads a
  comma-separated list (a docs attribute), refusing an unknown name.
- A button named still needs what it works with: Export's **PDF** a
  `printPath`, **Play** a narrator, **Video** a narrator that synthesizes, and
  **Template**, **Layout**, **Edit slide** and **Add/Remove slide** an `onSpecChange` — they change
  the deck, so they are offered to its owner only.
- `onSpecChange(spec)` — the deck is the reader's to change: the panels and
  the sidebar's slide tools hand the changed spec to the host, which shows it
  and saves it.
- `deckKey` — the deck's identity, under which a reader's own Appearance
  choice is kept in their browser.

In the plugin, the host says it once for the open deck:
`configureDeckControls(controls, { editable })`. `editable` routes the
panels' changes through `replaceDeck` (saved by the backend when there is
one, left in the catalog for the host to save otherwise).

**Draw** (`draw`) — drawing on the slide while the deck is open, for
everybody who sees the button: it changes nothing saved. A split button
(primer-addons' `SplitButton`): its main part switches the tool on and off,
its caret picks **Pencil** (freehand, with the mouse, a pen or a finger) or
**Eraser** (removes each line it touches, whole), a colour, the pencil's
size — **S**, **M** (at first), **L** or **XL**, for the lines drawn next:
each line keeps the size it was drawn with — or **Clear slide**. The `d` key switches it on and off too (listed in the deck's `?`
help). The lines are an SVG over the slide, in the slide's coordinates, so
they scale with it and are there when presenting; each slide keeps its own
while the deck is open — leave a slide and come back, its drawing is back —
and none of it goes into the spec, the PDF or the video. With the tool off
the drawing stays on screen and every click goes through to the slide; the
overview hides it.

**Presenting: right-click for the buttons** — fullscreen shows the deck
alone, so a right-click on it opens the toolbar's actions in an overlay at the
pointer: Notes, Play (Pause, Resume, Stop), Video, the Draw
split button, Appearance, Template, Layout and Edit slide — the ones `controls` names,
Template, Layout and Edit slide for the owner only — and **Exit fullscreen**. It is drawn
inside the fullscreen deck and in the deck's theme; Primer's overlays (the
Draw menu among them) open there too while presenting, and a panel opened
from it shows over the deck's right edge. The keyboard: the focus goes into
it, the arrows, Home, End and Tab move between its items, Enter runs one,
Escape closes it and gives the focus back (Chromium keeps Escape from also
leaving fullscreen while it is open; other browsers leave). A click outside
closes it, and so does running an action. In the page, a right-click is the
browser's own menu. With the pencil on, a right-click opens the overlay and
draws nothing (nor does Control-click, the Mac's right-click). The keys
pressed in what is drawn over the deck (`data-deck-chrome`: the overlay, a
panel) are left alone by Reveal.

**Appearance** — the theme and colour mode of the whole deck: *Follow the
host* (the theme and mode of where the deck is shown: the site, or the editor
it is opened in), *As the deck was
made* (the spec's `deck.theme` and `deck.colorMode`; what shows when nobody
chose), or a theme and mode picked in the panel. The deck's owner saves the
choice into the spec (`deck.theme`, `deck.colorMode`); a reader keeps it in
this browser's local storage, per deck, and the deck is not changed. It
applies to the deck alone: the deck is drawn in a `DeckThemeScope` (a
primer-addons theme provider around it, its CSS variables and colour scheme
on the deck's own element), and the page around keeps the host's theme and
colour mode. Presenting keeps it (the fullscreen deck is inside the scope),
and the PDF is printed in it. `useDeckTheme` (through `deckThemeOverride`)
remains for a host whose whole page is the deck.

**Template** — the template of the whole deck (`deck.template`), from the
registered ones: Datalayer, Datalayer Brand, Datalayer Ink and **Blank**,
plain slides in the theme in force with no footer, logo or slide numbers.
Choosing Blank also takes the spec's own `deck.footer` settings out.

**Layout** — the current slide's layout, among every slide type of the
library, drawn as small picture tiles. What the slide says moves to the new
layout, or the panel says in a sentence why it cannot:

- always kept: the slide's `title`, `subtitle` and `notes`, and how it is
  drawn (`background`, `backdrop`, `transition`, `footer`, `fragments`, `cornerRibbon`, `watermark`, `trail`, `accentTone`…);
- lists (bullets, columns, grid, metrics, timeline, flow, points, rows) become one another
  item for item: a column is a heading and its text, a metric a value and a
  label (so metrics need both), a timeline's date, a flow step's label and a
  grid cell's kicker are the same thing (a list without one puts it before
  the title), and going to bullets an item becomes one line,
  `title — body`. Only a grid keeps links; icons, `current` and
  `highlight` are dropped. Two columns take exactly two items, three
  columns three, a grid at most twelve;
- a statement and a quote become each other, or a one-item list;
- a title, section or closing slide is a title and a line under it;
- a slide whose content only its own layout draws (an image, a screenshot,
  an artifact, a table, a chart, logos, code, a diagram, the feature
  showcase, a component) is refused, and so is going to one of those.

Each panel is a primer-addons `Card` beside the deck, framed like the
speaker notes; it takes the focus when it opens, Escape closes it and gives
the focus back to its button.

**Export** downloads the deck as a deck file (`<deck id>.deck`, its content
YAML); its menu has
the other ways out: the whole deck as **JSON**, as a **PDF**, or as
**PowerPoint** (`<deck id>.pptx`: each slide the picture the video draws of
it, 16:9, with its speaker notes, so PowerPoint shows any kind of slide as it
is, its text not editable there); the current slide alone as YAML, as
PowerPoint or as a **PNG**. **Import** replaces the deck with a YAML or JSON
deck file; its menu adds a deck file's slides or a slide file, or reads a
**PowerPoint** file to replace the deck or add its slides: a centered title
makes a title slide, a title with text a bullets slide (a paragraph a
bullet), a picture alone an image slide, anything else a section; the notes
are kept. `datalayer decks pptx` and `datalayer decks from-pptx` do the same
from the command line.

Export's **PDF** opens the print view in a tab of its own with the theme in
force on its address, and leaves the deck as it is on screen in local storage
for that tab (`stashDeckForPrint`; a print page reads it with
`stashedDeckForPrint` when its catalog has no deck at the address — a deck
from a store, or one with unsaved edits).

### Grid highlight

A grid slide can pick some of its cells out: `highlight: true` on a cell.
As soon as one cell is highlighted, the others are drawn faded and greyed,
and the highlighted ones in full with an accent frame — on screen and in the
PDF, in light and dark, in the template's tokens.

```yaml
- type: grid
  title: Of these, these two
  items:
    - { title: Spec }
    - { title: Template, highlight: true }
    - { title: Render, highlight: true }
    - { title: PDF }
```

### Slide summary

A columns slide (`columns`, `two-columns`, `three-columns`) or a grid slide
may end on a `summary`: one box under its columns or cells, spanning them
(above a grid's footnote), the sentence the slide leaves behind. `text` is
what it says; `variant` colours it from the deck's theme — `default` (the
muted tone, when unsaid), `accent`, `success`, `warning` or `danger`.

```yaml
- type: grid
  title: Three ways in
  items:
    - { title: Channels }
    - { title: Agentic UI }
    - { title: Artifacts }
  summary:
    text: One agent, every surface your team already uses.
    variant: accent
```

### Emoji and icon

A deck may name one emoji and one Octicon. The list of decks draws the icon
beside each deck's name, and its card draws the icon over its family and the
emoji before its title. `DeckIcon` draws the same mark in a host's own pages.

```yaml
deck:
  title: Seed round
  template: datalayer
  emoji: 🚀                        # one emoji, no words
  icon: rocket                     # an Octicon name from STEP_ICONS: stack, shield-check, telescope…
```

A deck that names no icon is drawn with `project-roadmap`. `validateDeck`
refuses an icon that is not in `STEP_ICONS` and an emoji that holds words.

### Watermark

A deck or a slide may carry a diagonal watermark in its background, behind what
the slide says: a word or two such as `DRAFT`, `CONFIDENTIAL` or `READY`.

```yaml
deck:
  title: Quarterly review
  template: datalayer
  watermark: Draft                 # on every slide: an outline, leaning 24 degrees
slides:
  - type: bullets
    title: Results
    items: [Revenue up, Churn down]
    watermark:                     # this slide's own, over the deck's, field by field
      text: Ready
      look: tiled
      tone: success
  - type: title
    title: Thank you
    watermark: false               # none on this slide
```

| Field | Values | When unsaid |
| --- | --- | --- |
| `text` | A word or two | The deck's text |
| `look` | `outline` (the letters' contour), `solid` (filled, faint), `stamp` (a rubber stamp in a double frame), `tiled` (the text repeated small all over the slide), `band` (a wash from edge to edge, the text on it) | `outline` |
| `tone` | `accent`, `success`, `danger`, `warning`, `done`, `severe`, `sponsors`, `neutral` | `neutral` |
| `angle` | Degrees counter-clockwise, from -90 to 90 | `24` |
| `opacity` | From 0 to 1 | Its look's own |
| `position` | `center`, `top-left`, `top-right`, `bottom-left`, `bottom-right`; `tiled` and `band` cover the slide wherever they are put | `center` |

A string is the text alone. What a slide says replaces what the deck says, one
field at a time, so a slide may change only the text or only the look. The
watermark is decoration: it is hidden from screen readers, takes no click, and
cards and pictures on the slide are drawn over it.

### Notes, Play and Video

Every slide may carry `notes`. Above a deck, **Notes** shows them to the
presenter (never in the PDF). When the host gives a voice
(`DecksHost.useNarrator`, a `DeckNarrator`), two more buttons follow
**Download PDF**:

- **Play** reads the notes aloud, slide after slide, as captions at the bottom
  of the slide; a slide without notes stays four seconds.
- **Video** makes the same into a video file, in the browser: each slide drawn
  at 1920×1080 (fragments shown, fonts, pictures and Mermaid diagrams waited
  for), each sentence voiced by the narrator's `synthesize(sentence)` — the
  whole audio of one sentence, in a format `AudioContext.decodeAudioData`
  reads — and the deck recorded with the sentence being said as a caption,
  with `MediaRecorder`: MP4 where the browser records it, WebM otherwise. It
  records in real time, with its progress, **Sound on/off** and **Cancel**
  above the deck, and keeps going in a background tab. You see and hear it as
  it records — the deck on screen follows the slide being recorded, with its
  caption, as **Play** does, and goes back where you were at the end;
  **Sound off** silences the speakers only, the video keeps its sound. Then it offers the video and a WebVTT
  captions file with the same sentences and timings, named after the deck.

A host that keeps the video passes `DeckView` a `videoPublisher`
(`DeckVideoPublisher`: a `label`, `publish(made, spec)`, and what to say once
`published`) — or gives it once, for every deck under it, as
`DecksHost.videoPublisher` (how a host keeps the video of a deck the plugin
draws; `DeckView`'s own prop wins). **Video** then reads as the label, and the
video — with its captions and `poster`, the first slide as a 1920×1080 PNG —
is handed to `publish` as soon as it is made, with `spec`, the deck as it was
when **Video** was pressed, so the host can tell later whether the video is
still the deck's; a refusal shows its reason with **Upload again**.

The landing does this twice. On a deck's page in its space, the video is
saved with the deck (Spacer, `PUT /api/spacer/v1/decks/{id}/video`, in the
private bucket): the next time the page opens it plays above the slides with
**Download**, without being made again, and **Video** reads **Make again** —
the page says so when the deck was edited after it was made. Publishing that
deck to the Library offers **Publish as a video**, which copies the saved
video into the Library's public one. On a published deck's Library page, its
owner's **Make the video** uploads straight to the Library.

A narrator without `synthesize` gives no **Video** button. A narrator that
cannot speak for this reader (`unavailable`, with `needsSignIn` when signing
in is the way out) has both buttons say why rather than play or record.

## Plugins of the decks

The decks interface is a [Reactor](https://reactor.datalayer.tech) application
made of plugins, and its **Plugins** list (the sidebar) switches each off and
on, live:

| Plugin | What it is |
| --- | --- |
| **Decks** (`@datalayer/decks`) | The list of decks, the open deck, the dialogs, the commands and the agent's tools |
| **Decks toolbar** (`@datalayer/decks-toolbar`) | Every button above the open deck. Off, the deck is shown with no button but the ones another plugin adds |
| **Datalayer Design SVG** (`@datalayer/decks-design-svg`, [in this package](#the-datalayer-design-svgs)) | The Datalayer design illustrations as components a slide may name: in *Edit slide*, the component dropdowns offer them under *Datalayer Design SVG*, and the *Components* tab previews each. Optional |
| **AI Agent** (`@datalayer/decks-plugin-ai-agents`, [`plugins/ai-agents`](./plugins/ai-agents)) | The Decks agent beside the decks |

The first two are delivered together by `DecksExtension`.

### Writing a plugin

The decks plugin opens three
[contribution points](https://reactor.datalayer.tech/typescript-plugins/contribution-points),
exported by `@datalayer/decks/plugin`. A plugin contributes records to them;
the decks view reads what is contributed and draws it, and switching the
plugin off withdraws what it contributed.

| Point | Id | A contribution is | What the decks do with it |
| --- | --- | --- | --- |
| `DeckCatalog` | `datalayer.decks.catalog` | a `DeckEntry` | the deck joins the catalog |
| `DeckToolbar` | `datalayer.decks.toolbar` | a `DeckToolbarItem` | the item is drawn in the open deck's toolbar |
| `DeckComponents` | `datalayer.decks.components` | a `DeckComponentDefinition` | slides may name the component; the editor lists it |

#### A button in the toolbar

A `DeckToolbarItem` is an `id`, a React `Component`, and optionally `shown`
(whether it is offered for the deck on screen) and `menu` (its entries in the
overlay a right-click opens while presenting). The component is handed
`toolbar`, a `DeckToolbarContext`: the deck (`spec`, `deckKey`, `index` of
the slide on screen), who is reading (`owner`, `shows(control)`,
`offers(control)`), `changeSpec` on a deck its reader may change, and what
the decks' own buttons do (`togglePresent`, `thumbnails`, `notes`,
`playback`, `video`, `drawing`, `panel`, `slides`, `transfer`).

```tsx
import { contribution, definePlugin } from '@datalayer/reactor';
import { Button } from '@primer/react';
import { ShareIcon } from '@primer/octicons-react';
import { DECK_TOOLBAR_ORDER, DeckToolbar } from '@datalayer/decks/plugin';
import type { DeckToolbarItemProps } from '@datalayer/decks';

const ShareButton = ({ toolbar }: DeckToolbarItemProps) => (
  <Button title="Share" leadingVisual={ShareIcon} onClick={() => share(toolbar.deckKey, toolbar.index + 1)}>
    Share
  </Button>
);

export const SharePlugin = definePlugin({
  name: '@acme/decks-share',
  displayName: 'Share a deck',
  contributes: [
    contribution(
      DeckToolbar,
      { id: 'acme.share', Component: ShareButton, shown: toolbar => Boolean(toolbar.deckKey) },
      // After Present, before Draw.
      { id: 'acme.share', order: DECK_TOOLBAR_ORDER.present + 5 },
    ),
  ],
});
```

Items are drawn in contribution order. The decks' own sit ten apart
(`DECK_TOOLBAR_ORDER`): `thumbnails` 10, `notes` 20, `transfer` (Export and
Import) 30, `play` 40, `video` 50, `present` 60, `draw` 70, `appearance` 80,
`deck` 90, `template` 100, `slides` 110, `copy` 120, `layout` 130, `edit` 140.
A Primer `Button` with a `leadingVisual` keeps to the toolbar's one line: on
a narrow toolbar its word is hidden and its icon stays. A host still says
which of the decks' own buttons a reader gets with `controls`
(`configureDeckControls`); `controls` does not name a plugin's item, whose
`shown` decides.

The decks' own buttons are commands too, registered by the toolbar plugin
(`DECKS_TOOLBAR_COMMANDS`): `decks.toolbar.thumbnails`, `.notes`, `.play`
(play, pause or resume), `.stop`, `.draw`, `.panel` (`{ panel }`: appearance,
deck, template, layout or edit), `.addSlide` and `.removeSlide`. Each acts on
the deck on screen and answers `{ ok, error? }`: no deck on screen, or a
control the deck does not offer, is an answer and not an exception. Present
and Print are the decks plugin's (`decks.present`, `decks.print`).

#### A component slides may name

A `DeckComponentDefinition` is what a component says of itself:

| Key | What |
| --- | --- |
| `name` | What slides name it by: a React component's name, registered once |
| `Component` | What draws it, in the page, given the props the slide wrote |
| `description` | Optional. What it draws, in a sentence |
| `props` | Optional. Example props: what the *Components* tab previews it with, and what *Insert on a slide* writes |
| `examples` | Optional. More examples, each `{ label, props }`: the *Props* pane lists them as a slide writes them |
| `propsSchema` | Optional. The props it takes, as a JSON Schema, for an editor or an agent |
| `provider` | Optional. Who provides it; the contributing plugin's display name when absent |
| `code` | Optional. Its source as a deck carries one (TSX, one default export, [the imports a deck's component may make](#what-a-components-code-may-do)) |

```tsx
import { contribution, definePlugin } from '@datalayer/reactor';
import { DeckComponents } from '@datalayer/decks/plugin';

export const ChartsPlugin = definePlugin({
  name: '@acme/decks-charts',
  displayName: 'Acme charts',
  contributes: [
    contribution(
      DeckComponents,
      {
        name: 'AcmeBars',
        Component: AcmeBars,
        description: 'Bars from `bars`, the last one in the accent.',
        props: { bars: [{ label: 'Q1', value: 12 }] },
        examples: [{ label: 'In thousands', props: { unit: 'k', bars: [{ label: 'Q4', value: 41 }] } }],
      },
      { id: 'AcmeBars' },
    ),
  ],
});
```

While the plugin is on, `AcmeBars` is drawn by any slide that names it, is
offered by the *Edit slide* panel's component dropdowns under *Acme charts*,
and is listed on its *Components* tab under *Registered components*, with a
preview and its props examples. A plugin whose components are heavy declares
itself lazy, activated when the point is first read
(`defineLazyPlugin({ activationEvents: [onContributionPoint(DeckComponents)], load })`):
its module is then fetched when a deck opens, as
[the design SVG plugin](#the-datalayer-design-svgs) does.

**How a contributed component travels.** As any component of the host's
registry: it is drawn in the page, by the plugin, and an exported deck names
it and does not carry it. The deck is drawn where the plugin is on, and shows
the "unknown component" notice elsewhere; the editor says so, with the name
of who provides the component. A definition that gives `code` adds one thing:
*Carry in the deck* copies that code (with the description and the example
props) into the deck's own `components`. From then on the existing rules
apply: the deck carries the component in every export, and draws it from its
own code, in its frame, wherever it is opened (`deck-first`). Give `code`
when the component can be written within what a deck's component may import;
leave it out when it cannot, as the design SVGs do.

A name both the deck and a plugin have is the deck's (`deck-first`), except
for a deck the host ships itself and marks `host-first`.

#### The Datalayer design SVGs

`@datalayer/decks/plugin/design-svg` is a plugin this package ships and a
host lists or leaves out: the illustrations of
[`@datalayer/design`](https://datalayer.design) as components a slide may
name, one per SVG under the SVG's own name (`SvgDeckArtifact`,
`SvgAgentsHero`, `SvgNotebookArtifact`…). `datalayer decks server` has it;
the decks work without it.

```ts
import { buildReactorFromPlugins, configurePlugin } from '@datalayer/reactor';
import { DecksExtension, DecksPlugin } from '@datalayer/decks/plugin';
import { DecksDesignSvgPlugin } from '@datalayer/decks/plugin/design-svg';

buildReactorFromPlugins([
  DecksExtension,
  configurePlugin(DecksPlugin, { backendUrl }),
  DecksDesignSvgPlugin,
]);
```

```yaml
slides:
  - type: component
    title: A deck is data
    component: SvgDeckArtifact
    props:
      maxWidth: 480
  - type: title
    title: Agents
    visual: SvgAgentsHero
    visualProps:
      colors: { primary: '#8250df', pop: '#bf3989' }
```

| Prop | What |
| --- | --- |
| `width` | The box's width: pixels of the slide (1280 wide) or a CSS width. The whole place it is given when absent |
| `height` | The box's height: pixels of the slide (720 high) or a CSS height. The whole place when absent |
| `maxWidth` | The most the box is wide, the drawing centred in its place |
| `colors` | Colours of the palette to draw with in place of the theme's, by role or hue (`primary`, `accent`, `pop`, `glow`, `surge`, `flame`, `gold`, `bgPanel`…). The rest stay the theme's |
| anything else | Handed to the SVG as it is (`labels` of `SvgAgentsHomeHero`, `size` of `SvgAI`…) |

Without `colors` a drawing wears the theme and the colour mode in force.

`DecksDesignSvgPlugin` is a manifest and nothing more (a lazy plugin): that
entry imports no illustration, and the module that does is fetched when the
decks view first reads the components point, which is when a deck opens. A
host that wants the illustrations at startup lists
`DecksDesignSvgEagerPlugin` from `@datalayer/decks/plugin/design-svg/eager`
in its place. The plugins manager switches the plugin off and on: off, its
components leave the dropdowns and a slide that names one says the component
is unknown.

The SVGs offered are every drawing `@datalayer/design` exports as a React
component whose name starts with `Svg` and that draws with no props
(`DESIGN_SVG_LEFT_OUT` lists the ones left out, each with why). A few
(`SvgBlackSnake`, `SvgKingKong`, `SvgSpitfire`…) read their artwork from a
file the design package ships: they need a bundler that serves `.svg` imports
as files. These components give no code, so an exported deck names them and
does not carry them (see above); PDF, PowerPoint, PNG and video exports are
pictures of what is on screen, and hold the drawing.

#### Without Reactor, and in a host's own view

The points are the Reactor face of two things the engine takes as data:

- `DeckView`'s `toolbar` prop, an array of `DeckToolbarItem`
  (`DECK_TOOLBAR_ITEMS`, the decks' own, when absent);
- the component registry: `registerDeckComponentDefinitions(definitions)`
  returns an undo.

The decks plugin's view gives `DeckView` what was contributed. A host that
draws `DeckView` or `DeckEditor` itself inside a Reactor platform does the
same with two hooks of `@datalayer/decks/plugin`:

```tsx
useContributedDeckComponents();          // folded into the registry while mounted
const toolbar = useDeckToolbarItems();   // what plugins contributed, in order
return <DeckView spec={spec} toolbar={toolbar} />;
```

`DeckEditor` takes the same `toolbar`, for its *Slides* tab.

## Agents

Everything an agent may do with decks is declared by this plugin, as one
[`AgentTools`](https://reactor.datalayer.tech/agent-tools) bundle
(`src/plugin/agentTools.json`): the data — `decks_list_decks`,
`decks_get_deck`, `decks_create_deck`, `decks_update_deck`, the per-slide
edits, the deck's own components (`decks_list_components`,
`decks_get_component`, `decks_set_component`, `decks_rename_component`,
`decks_delete_component`: an agent reads, writes, renames and removes a React
component the deck carries as code), `decks_delete_deck` — and the screen — `decks_open`, `decks_go_to_slide`,
`decks_next_slide`, `decks_previous_slide`, `decks_present`, `decks_print`,
`decks_list`. Each is a command the plugin registers (`DECKS_DATA_COMMANDS`,
`DECKS_COMMANDS`), run on the page against the catalog and the store — saved
to this server when the plugin was given one — and answering with what the
model needs next. No [agentspec](https://github.com/datalayer/agentspecs)
names a deck tool: an agent gets them all from the plugin it is mounted beside.

The Python half serves the same file from `GET /plugins/agent-tools`, and
registers the data half of the suite under the same ids
(`datalayer_decks/commands.py`, through `provide_slash_commands`) — so on a
host with no browser the commands the bundle names are commands the reactor
actually has, reachable from `reactor commands list` and `reactor commands run
decks.getDeck '{"id": "talks/hello"}'` as much as from an agent. The seven
that move a deck on screen stay with the browser plugin: a store has no
screen.

The `datalayer decks` interface has the Decks agent beside the decks: a
floating chat that asks you to sign in to Datalayer, then answers through
Datalayer AI inference, on your account's credits. Its loop is in the page,
and its tools are the bundle above, read from the reactor. It is the plugin [`plugins/ai-agents`](./plugins/ai-agents); the
**Plugins** list in the sidebar switches it off and on, as any other.

`decks server` also gives its agent a code sandbox: a Jupyter kernel on your
machine, started before the server listens and stopped with it, whose working
directory is the folder you ran the command in. The agent's spec declares it
(`sandboxVariant: 'jupyter-server'`) and the server says where it is in
`GET /config`; the agent then has the `execute_code` tool, so it reads the
files of that folder (notes, CSV, a draft) and computes there what it puts in
a deck. The kernel runs code as you, so the sandbox is served on a loopback
interface only (`--host 127.0.0.1`, the default; another interface is refused)
and answers this server's own page only. It needs `jupyter_server`,
`ipykernel` and `code_sandboxes`, which the package brings
(`datalayer_reactor[sandbox]`); when they are missing, `server` stops and says
what to install.

While Jupyter starts, the terminal says so: `Starting Jupyter in <folder>…`,
an animated character running beside it, cleared once Jupyter answers (in a
pipe, a log or CI the line is printed once, plain). A Jupyter server that does
not answer within 60 seconds stops the command with the reason.

`decks server` also serves its agent an **MCP server**, at `/mcp` of the same
address: a [reactor MCP server](https://github.com/datalayer/reactor/tree/main/apps/mcp-server)
whose tools work on the files of the folder you ran the command in, the same
folder as the code sandbox. The agent has three of them: `list_files` (a
folder's files and folders), `read_file` (a UTF-8 text file, up to 1 MB) and
`write_file` (creates a file, with its folders, or replaces it whole). A new
file is written at once; replacing a file that already exists asks you first,
in the chat (*Replace notes.md, a file that already exists*), and nothing is
written until you approve — decline, and the agent is told so. There is
no delete. Every path is read from that folder, and one that leads out of it —
`..`, an absolute path elsewhere, a symbolic link pointing away — is refused
with the reason. Decks are not files of the folder: the agent makes and
changes them with its `decks_` tools, and uses the file tools for your
other files. The terminal prints where the MCP server is and its tools
(`The agent's MCP server: http://127.0.0.1:<port>/mcp (tools: …)`), and the
page reads it from `GET /config` (`mcp_server`). The tools write as you, so,
as the sandbox, the MCP server answers this machine's own page only: a
request from another site, or to a name that is not a loopback one, is
refused.

The same MCP server has the **`decks` toolset**, for an agent outside the
page (one in a terminal or an editor, connected to
`http://127.0.0.1:<port>/mcp?decks`): `deck_list`, `deck_read`,
`deck_read_slide`, `deck_insert_slide`, `deck_duplicate_slide`,
`deck_move_slide`, `deck_delete_slide`, `deck_set_slide_field`,
`deck_delete_slide_field`, `deck_edit_slide_text`, `deck_set_meta_field`,
`deck_read_component`, `deck_set_component`, `deck_delete_component` and
`deck_get_presence`. A tool joins the deck's room as a peer and stays in it:
you see the agent on the slide it edits, each edit is one small change in
the room (a field, a slide moved, a few characters), never the deck written
again, and the server writes the `.deck` file from the room as it does for
your own edits. A deck nobody has open is read from its file by the first
call. These are the tools the Datalayer MCP server serves for a deck kept in
a space (`https://mcp.datalayer.run/mcp?decks`): the toolset ships with this
package (`datalayer_decks.toolset`, the `datalayer-decks` entry point of
`reactor.mcp.extensions`) and any reactor MCP server that has the package
installed can serve it.

**`deck_show`** draws the deck in the conversation, where the conversation
is drawn by a host of [MCP Apps](https://github.com/modelcontextprotocol/ext-apps)
(Claude, VS Code, the Datalayer chat): its slides one at a time, in the
deck's template and the conversation's colour scheme, with Previous, Next
and Refresh. Elsewhere it answers one sentence. The page
(`ui://datalayer-decks/view.html`) is one document of about 500 kB (140 kB
compressed) that holds no token and fetches nothing: it draws the run of
slides the tool answered (20 by default) and asks the host for the next run
or a fresh one, as a call of `deck_show` checked like any other. It does not
follow the deck while people edit it: Refresh draws it again. What it leaves
out is said where it would show: a deck's own components (their code is
never sent to the page, so none of it runs there), Mermaid diagrams, and
pictures kept at an address (only a picture written in the deck is drawn).
Code is shown plain, and every step of a slide at once.

The chat's footer has a **model menu**: the models Datalayer AI inference
routes (Claude on Bedrock, Qwen on Alibaba), opening on the agent's own. The
model picked answers the next message, on your account's credits.

In an Agent (`@datalayer/agent-runtimes`), `@datalayer/agent-plugin-decks`
mounts this plugin beside the chat — the list in the sidebar, a **Deck**
editor view, a menu on the composer — and the chat hands the agent the
bundle's commands as tools, so an agent writes and drives a deck with no
server behind it. The `DecksAgent` example shows it.

## Development

```bash
make install          # pip install -e ".[test]"
make build-lib        # tsc → lib/
make build-app        # the interface → share/datalayer/reactor/apps/decks
make build-extension  # the container → share/datalayer/reactor/extensions/decks
make wheel            # both, then the wheel (hatch_build.py builds what is missing)
make test
make dev-app          # Rsbuild on :5190, against `datalayer decks server` on :8797
make example          # serve examples/welcome/welcome.yaml directly
```

The container build needs `@module-federation/rsbuild-plugin` (a
devDependency): `npm install` once in this package.

The deck *definitions* of a product stay with that product: the Datalayer
landing keeps its specs, its registry entries and its design-system
illustrations, and mounts this package around them.
