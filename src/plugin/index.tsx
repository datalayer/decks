/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks/plugin` — decks in any Reactor shell.
 *
 * The plugin adds three things to a host built on `@datalayer/reactor`:
 *
 * - **a list** of every deck the catalog knows, in the sidebar slot, with a
 *   "New deck" button and, on each row, rename and delete;
 * - **a view** that shows the open deck — the same `DeckView` the landing page
 *   uses — in the main slot, and joins the shell's view selector as "Decks";
 * - **commands**: list, new, open, go to slide, next and previous slide,
 *   present and print — with keystrokes where a keystroke makes sense — so a
 *   palette, a keyboard or an agent drives a deck without a mouse; and the
 *   plugin's data as commands too — list, read, create, replace, edit a
 *   slide, delete — each answering with a value. What an agent may call,
 *   data and screen alike, is declared as one `AgentTools` bundle, by this
 *   plugin: no agent's own specification names a deck tool.
 *
 * And it opens the decks of the reader's spaces: it contributes an opener
 * for `deck` artifacts to the reactor's `ArtifactOpeners` point, which the
 * spaces plugin hands an artifact to. The deck joins the list under "From
 * your spaces". With `spaces` configured it is edited in its room on the
 * space's service, with whoever else has it open, and the space's file is
 * written from the room's deck; without, it is a copy whose every change is
 * saved back to its space.
 *
 * It opens three contribution points. `DeckCatalog` takes decks. `DeckToolbar`
 * takes the buttons above the open deck: the view draws what is contributed
 * there and nothing else, and the decks' own buttons are the contribution of
 * `DecksToolbarPlugin` (`./toolbar`), a plugin of its own that
 * `DecksExtension` delivers with this one. `DeckComponents` takes the
 * components a slide may name beside the ones its deck carries: a plugin
 * contributes a definition, and it draws in slides and is listed by the
 * *Edit slide* panel.
 *
 * Where decks come from is not the plugin's business, and it accepts them
 * three ways: a host registers them (`registerDecks`), another plugin
 * contributes them (`DeckCatalog`), or a backend lists them (`backendUrl`,
 * which is also where a new deck is saved). All three land in one catalog.
 *
 * @module plugin
 */

import type { JSX } from 'react';
import {
  AgentTools,
  ArtifactOpeners,
  contribution,
  defineExtension,
  definePlugin,
  type ArtifactOpener,
} from '@datalayer/reactor';
import type { ReactorReactOutput } from '@datalayer/reactor/react';
import { DeckList } from './DeckList';
import { DeckDialogs } from './DeckDialogs';
import { DecksView } from './DecksView';
import { DeckCatalog, DeckComponents, DeckToolbar, ShellView } from './points';
import { DecksToolbarPlugin } from './toolbar';
import { DECKS_COMMANDS, DECKS_DATA_COMMANDS } from './commands';
import { DECKS_AGENT_TOOLS } from './agentTools';
import { deckById, deckId, listDecks } from '../registry/catalog';
import type { DeckSpec, SlideSpec } from '../types';
import {
  deckDetails,
  deckOutline,
  deckSummary,
  describeWrite,
  existingDeck,
  idOf,
  slideOf,
  textOf,
  type DeckDetails,
  type DeckSummary,
  type DeckWritten,
  componentNameOf,
  listedComponents,
  readComponent,
  type DeckComponentRead,
  type DeckComponentsListed,
} from './answers';
import {
  addDeck,
  beginDelete,
  beginNewDeck,
  beginRename,
  closeDeck,
  configureDecksBackend,
  configureDeckCollaboration,
  configureSpaceDeckRooms,
  type DeckCollaborationResolver,
  deleteSlide,
  exampleById,
  getDecksState,
  goToSlide,
  insertSlide,
  loadDecksFromBackend,
  newDeckSpec,
  nextSlide,
  openDeck,
  openSpaceDeck,
  presentOpenDeck,
  previousSlide,
  printOpenDeck,
  removeDeck,
  replaceDeck,
  updateSlide,
  removeComponentOfDeck,
  renameComponentOfDeck,
  setDeckComponent,
} from './store';
import type { SpaceDeckRooms } from '../collab/spaceRooms';

/**
 * The deck an argument names, else the open one.
 *
 * The slide tools are what an agent sitting beside an open deck reaches for
 * — "add a closing slide", "what is on slide 3" — and asking it for an id it
 * would first have to look up is the wrong question. The other data tools
 * keep asking: a create or a delete should say which deck it means.
 */
const idOrOpen = (argument: { id?: unknown } | undefined): string => {
  const named = textOf(argument?.id);
  if (named) {
    return named;
  }
  const open = getDecksState().selected;
  if (!open) {
    throw new Error('Which deck? Open one, or pass its `id` as listed by decks_list_decks.');
  }
  return open;
};

/** A 1-based slide number the deck has, or a sentence saying it does not. */
const existingSlideNumber = (slide: number, count: number): number => {
  if (count === 0) {
    throw new Error('The deck has no slides yet.');
  }
  if (!Number.isInteger(slide) || slide < 1 || slide > count) {
    throw new Error(`The deck has slides 1 to ${count}; there is no slide ${slide}.`);
  }
  return slide;
};

/** What a screen command answers: it ran, or why it could not. */
type Outcome = {
  ok: boolean;
  slide?: number;
  error?: string;
  [key: string]: unknown;
};

export const DECKS_PLUGIN_NAME = '@datalayer/decks';

/** What the decks plugin opens of a space: its decks, in their room or saved back as they change. */
export const DECKS_ARTIFACT_OPENER: ArtifactOpener = {
  types: ['deck'],
  label: 'Open in Decks',
  octicon: 'file-media',
  open: async (request) => {
    await openSpaceDeck(request);
  },
};

export type DecksPluginConfig = {
  /** Where the list renders. */
  listSlot: string;
  /** Its place among that slot's components; lower first, 0 by default. */
  listOrder: number;
  /** Where the open deck renders. */
  slot: string;
  /** Where the dialog mounts; a slot the host renders once, at the root. */
  dialogSlot: string;
  /** The Reactor backend serving `/decks`, or none for a catalog-only host. */
  backendUrl?: string;
  /**
   * How an open deck is edited with others: for a deck, the room the host
   * joined, what it takes to join one (`deckRoomOptionsOf` makes it from a
   * door's answer), or nothing for a deck that stays the person's alone.
   * Asked once each time a deck is opened. Absent, every deck is alone.
   */
  collaboration?: DeckCollaborationResolver;
  /**
   * What makes the decks of a space rooms: the door of a deck on the space's
   * service and who is signed in (`datalayerDeckRooms` for the Datalayer
   * spaces). With it a deck of that source opens in its room, edited with
   * whoever else has it open, or not at all; without it, it is a copy saved
   * back to its space.
   */
  spaces?: SpaceDeckRooms;
  /** Whether to contribute a "Decks" view to the shell's selector. */
  shellView: boolean;
  /** Its place in the selector. */
  shellViewOrder: number;
  /** Keystrokes. Empty disables one. */
  keybindings: Record<keyof typeof DECKS_COMMANDS, string>;
};

export const DecksPlugin = definePlugin<DecksPluginConfig, unknown, ReactorReactOutput>({
  name: DECKS_PLUGIN_NAME,
  version: '1.0.0',
  displayName: 'Decks',
  description: 'Presentations described as data: list them, open one, make a new one.',
  octicon: 'file-media',
  emoji: '\u{1F4CA}',
  config: {
    listSlot: 'sidebar',
    listOrder: 0,
    slot: 'main',
    dialogSlot: 'root',
    backendUrl: undefined,
    shellView: true,
    shellViewOrder: 40,
    keybindings: {
      list: 'Mod+Shift+D',
      create: 'Mod+Alt+N',
      // Open and go-to take an argument, which a keystroke cannot carry;
      // they exist for the palette, a host, and an agent.
      open: '',
      goTo: '',
      rename: 'F2',
      remove: '',
      next: 'Alt+ArrowRight',
      previous: 'Alt+ArrowLeft',
      present: 'Mod+Shift+F',
      print: 'Mod+Shift+P',
    },
  },
  contributionPoints: [DeckCatalog, DeckToolbar, DeckComponents],
  // What an agent may do with this plugin, declared by the plugin: see
  // `agentTools.ts`. A host reads the reactor's `AgentTools` point; the agent's
  // own spec names no deck command.
  contributes: [
    contribution(AgentTools, DECKS_AGENT_TOOLS, { id: 'decks' }),
    // The decks of a space, opened here: see `openSpaceDeck`.
    contribution(ArtifactOpeners, DECKS_ARTIFACT_OPENER, { id: 'decks' }),
  ],
  register: ({ config, registerCommand }) => {
    const undo = [
      registerCommand<void, Outcome>({
        id: DECKS_COMMANDS.list,
        name: 'Show the decks',
        description: 'Close the open deck and show the list',
        category: 'Decks',
        emoji: '\u{1F4CA}',
        keybinding: config.keybindings.list || undefined,
        execute: () => {
          closeDeck();
          return { ok: true, decks: listDecks().map(deckSummary) };
        },
      }),
      registerCommand<{ example?: string } | undefined>({
        id: DECKS_COMMANDS.create,
        name: 'New deck',
        description: 'Start a deck from the starter tour, or from a copy of an example (`example`, its id)',
        category: 'Decks',
        emoji: '✨',
        keybinding: config.keybindings.create || undefined,
        // An `example` that names none throws, and the dialog stays closed.
        execute: (argument) => beginNewDeck(textOf(argument?.example)),
      }),
      registerCommand<{ id?: string } | undefined>({
        id: DECKS_COMMANDS.rename,
        name: 'Rename the deck',
        description: 'A new title or address for the open deck, or the one named',
        category: 'Decks',
        keybinding: config.keybindings.rename || undefined,
        execute: (argument) => beginRename(argument?.id),
      }),
      registerCommand<{ id?: string } | undefined>({
        id: DECKS_COMMANDS.remove,
        name: 'Delete the deck',
        description: 'Remove the open deck, or the one named, after asking',
        category: 'Decks',
        keybinding: config.keybindings.remove || undefined,
        execute: (argument) => beginDelete(argument?.id),
      }),
      registerCommand<{ id: string; slide?: number } | undefined, Outcome>({
        id: DECKS_COMMANDS.open,
        name: 'Open a deck',
        description: 'Open a deck by id — `collection/slug` or `slug` — optionally at a slide',
        category: 'Decks',
        keybinding: config.keybindings.open || undefined,
        execute: (argument) => {
          // Answers rather than throws: the palette and a host call this with
          // nothing, and an agent reads `error` as readily as a rejection.
          const id = textOf(argument?.id);
          if (!id) {
            return {
              ok: false,
              error: 'Which deck? Pass its `id`, as listed by decks_list_decks.',
            };
          }
          if (!deckById(id)) {
            return { ok: false, error: `There is no deck ${id}.` };
          }
          openDeck(id, argument?.slide ?? 1);
          return { ok: true, id, slide: getDecksState().slide };
        },
      }),
      registerCommand<{ slide: number } | undefined, Outcome>({
        id: DECKS_COMMANDS.goTo,
        name: 'Go to slide',
        description: 'Move the open deck to a slide number',
        category: 'Decks',
        keybinding: config.keybindings.goTo || undefined,
        execute: (argument) => {
          if (typeof argument?.slide !== 'number') {
            return {
              ok: false,
              error: "Pass the 1-based `slide` number, from the deck's outline.",
            };
          }
          goToSlide(argument.slide);
          return { ok: true, slide: getDecksState().slide };
        },
      }),
      registerCommand<void, Outcome>({
        id: DECKS_COMMANDS.next,
        name: 'Next slide',
        category: 'Decks',
        keybinding: config.keybindings.next || undefined,
        execute: () => {
          nextSlide();
          return { ok: true, slide: getDecksState().slide };
        },
      }),
      registerCommand<void, Outcome>({
        id: DECKS_COMMANDS.previous,
        name: 'Previous slide',
        category: 'Decks',
        keybinding: config.keybindings.previous || undefined,
        execute: () => {
          previousSlide();
          return { ok: true, slide: getDecksState().slide };
        },
      }),
      // The two the browser has a say in answer with what happened rather
      // than throwing: a keystroke with no deck open is not an error worth a
      // stack trace, and an agent reads `error` as readily as a rejection.
      registerCommand<void, Outcome>({
        id: DECKS_COMMANDS.present,
        name: 'Present',
        description: 'The open deck, fullscreen',
        category: 'Decks',
        keybinding: config.keybindings.present || undefined,
        execute: async () => {
          const state = await presentOpenDeck();
          if (state === 'none') {
            return {
              ok: false,
              state,
              error: 'No deck is on screen to present. Open one first.',
            };
          }
          if (state === 'blocked') {
            return {
              ok: false,
              state,
              error:
                'The browser allows fullscreen only from a click: ask the person to press F or the Present button.',
            };
          }
          return { ok: true, state };
        },
      }),
      registerCommand<void, Outcome>({
        id: DECKS_COMMANDS.print,
        name: 'Print to PDF',
        description: 'Open the print view of the open deck',
        category: 'Decks',
        keybinding: config.keybindings.print || undefined,
        execute: () => {
          const printed = printOpenDeck();
          if (!printed) {
            return { ok: false, error: 'No deck is open to print.' };
          }
          return printed.opened
            ? { ok: true, path: printed.path }
            : {
                ok: false,
                path: printed.path,
                error: 'The browser blocked the new tab: give the person the address to open.',
              };
        },
      }),
      /*
       * The data, as commands. Each answers with what the model needs next —
       * a list, a spec and an outline, the deck as it now is — and a missing
       * or wrong argument throws a sentence it can act on. Writes open the
       * deck where they landed, so a change is on screen and not only saved.
       * They are listed by a palette like any command, and ask for an
       * argument there.
       */
      registerCommand<void, DeckSummary[]>({
        id: DECKS_DATA_COMMANDS.listDecks,
        name: 'List the decks',
        description: 'Every deck in the catalog: id, title, slide count',
        category: 'Decks',
        execute: () => listDecks().map(deckSummary),
      }),
      registerCommand<{ id: string } | undefined, DeckDetails>({
        id: DECKS_DATA_COMMANDS.getDeck,
        name: 'Read a deck',
        description: "A deck's spec and outline, by id",
        category: 'Decks',
        execute: (argument) => deckDetails(existingDeck(idOf(argument))),
      }),
      registerCommand<
        | {
            slug?: string;
            collection?: string;
            spec?: DeckSpec;
            example?: string;
            title?: string;
            subtitle?: string;
          }
        | undefined,
        DeckWritten
      >({
        id: DECKS_DATA_COMMANDS.createDeck,
        name: 'Create a deck',
        description:
          'A deck from a complete spec, or a copy of an example (`example`, its id) under a `title`, under a slug, opened',
        category: 'Decks',
        execute: async (argument) => {
          const example = textOf(argument?.example);
          if (example !== undefined && argument?.spec !== undefined) {
            throw new Error('Pass a `spec` or an `example` to copy, not both.');
          }
          const spec =
            example === undefined
              ? (argument?.spec as DeckSpec)
              : await newDeckSpec({
                  title: textOf(argument?.title)?.trim() || exampleById(example).spec.deck.title,
                  subtitle: textOf(argument?.subtitle)?.trim() || undefined,
                  example,
                });
          return describeWrite(
            await addDeck({
              collection: textOf(argument?.collection),
              slug: textOf(argument?.slug) ?? '',
              spec,
            }),
          );
        },
      }),
      registerCommand<
        { id: string; slug?: string; collection?: string; spec: DeckSpec } | undefined,
        DeckWritten
      >({
        id: DECKS_DATA_COMMANDS.updateDeck,
        name: 'Replace a deck',
        description: "A deck's whole record — collection, slug, spec — by id",
        category: 'Decks',
        execute: async (argument) => {
          const id = idOf(argument);
          const result = await replaceDeck(id, {
            collection: textOf(argument?.collection),
            slug: textOf(argument?.slug),
            spec: argument?.spec as DeckSpec,
          });
          const next = deckId(result.entry);
          const state = getDecksState();
          openDeck(next, state.selected === next ? state.slide : 1);
          return describeWrite(result);
        },
      }),
      registerCommand<
        { id: string; slide: number; slide_spec: SlideSpec } | undefined,
        DeckWritten
      >({
        id: DECKS_DATA_COMMANDS.updateSlide,
        name: 'Replace a slide',
        description: 'One slide of a deck, by its 1-based number',
        category: 'Decks',
        execute: async (argument) =>
          describeWrite(
            await updateSlide(idOf(argument), slideOf(argument), argument?.slide_spec as SlideSpec),
          ),
      }),
      registerCommand<
        { id: string; slide: number; slide_spec: SlideSpec } | undefined,
        DeckWritten
      >({
        id: DECKS_DATA_COMMANDS.insertSlide,
        name: 'Insert a slide',
        description: 'A slide before the given 1-based position; past the end appends',
        category: 'Decks',
        execute: async (argument) =>
          describeWrite(
            await insertSlide(idOf(argument), slideOf(argument), argument?.slide_spec as SlideSpec),
          ),
      }),
      registerCommand<{ id: string; slide: number } | undefined, DeckWritten>({
        id: DECKS_DATA_COMMANDS.deleteSlide,
        name: 'Delete a slide',
        description: 'Remove one slide of a deck, by its 1-based number',
        category: 'Decks',
        execute: async (argument) =>
          describeWrite(await deleteSlide(idOf(argument), slideOf(argument))),
      }),
      /*
       * The slide tools: on the open deck unless told otherwise, answering
       * with the least that serves — an outline, one slide, the deck after
       * an append — so an agent beside a deck can work it without a lookup.
       */
      registerCommand<
        { id?: string } | undefined,
        { id: string; title: string; slides: ReturnType<typeof deckOutline> }
      >({
        id: DECKS_DATA_COMMANDS.listSlides,
        name: 'List the slides',
        description: 'The slides of the open deck (or the one named): number, type, title',
        category: 'Decks',
        execute: (argument) => {
          const entry = existingDeck(idOrOpen(argument));
          return { id: deckId(entry), title: entry.spec.deck.title, slides: deckOutline(entry.spec) };
        },
      }),
      registerCommand<
        { id?: string; slide: number } | undefined,
        { id: string; slide: number; slide_spec: SlideSpec }
      >({
        id: DECKS_DATA_COMMANDS.getSlide,
        name: 'Read a slide',
        description: 'One slide of the open deck (or the one named), by its 1-based number',
        category: 'Decks',
        execute: (argument) => {
          const entry = existingDeck(idOrOpen(argument));
          const slide = existingSlideNumber(slideOf(argument), entry.spec.slides.length);
          return { id: deckId(entry), slide, slide_spec: entry.spec.slides[slide - 1] };
        },
      }),
      registerCommand<
        { id?: string; slide_spec: SlideSpec } | undefined,
        DeckWritten & { slide: number }
      >({
        id: DECKS_DATA_COMMANDS.addSlide,
        name: 'Add a slide',
        description: 'Append a slide at the end of the open deck (or the one named), and show it',
        category: 'Decks',
        execute: async (argument) => {
          const id = idOrOpen(argument);
          // Past the end appends; `insertSlide` clamps the position.
          const result = await insertSlide(
            id,
            Number.MAX_SAFE_INTEGER,
            argument?.slide_spec as SlideSpec,
          );
          return { ...describeWrite(result), slide: result.entry.spec.slides.length };
        },
      }),
      /*
       * The components a deck carries as code: read, written, renamed and
       * removed by name, on the open deck unless told otherwise. A component
       * is drawn in a sandboxed frame wherever the deck is, so what an agent
       * writes here is in every export of the deck.
       */
      registerCommand<{ id?: string } | undefined, DeckComponentsListed>({
        id: DECKS_DATA_COMMANDS.listComponents,
        name: 'List the components',
        description: 'The React components the open deck (or the one named) carries as code, and what one may import',
        category: 'Decks',
        execute: (argument) => listedComponents(existingDeck(idOrOpen(argument))),
      }),
      registerCommand<{ id?: string; name: string } | undefined, DeckComponentRead>({
        id: DECKS_DATA_COMMANDS.getComponent,
        name: 'Read a component',
        description: 'One component of the open deck (or the one named): its code, and the slides that name it',
        category: 'Decks',
        execute: (argument) => readComponent(existingDeck(idOrOpen(argument)), componentNameOf(argument)),
      }),
      registerCommand<
        | {
            id?: string;
            name: string;
            code?: string;
            description?: string | null;
            props?: Record<string, unknown> | null;
          }
        | undefined,
        DeckWritten & { component: string }
      >({
        id: DECKS_DATA_COMMANDS.setComponent,
        name: 'Write a component',
        description: 'Add a component to the open deck (or the one named), or change the one of that name',
        category: 'Decks',
        execute: async (argument) => {
          const name = componentNameOf(argument);
          const result = await setDeckComponent(idOrOpen(argument), {
            name,
            code: textOf(argument?.code),
            description: argument?.description === null ? null : textOf(argument?.description),
            props: argument?.props,
          });
          return { ...describeWrite(result), component: name };
        },
      }),
      registerCommand<{ id?: string; name: string; to: string } | undefined, DeckWritten & { component: string }>({
        id: DECKS_DATA_COMMANDS.renameComponent,
        name: 'Rename a component',
        description: 'A component of the open deck (or the one named), in the slides that name it too',
        category: 'Decks',
        execute: async (argument) => {
          const to = textOf(argument?.to) ?? '';
          const result = await renameComponentOfDeck(idOrOpen(argument), componentNameOf(argument), to);
          return { ...describeWrite(result), component: to };
        },
      }),
      registerCommand<{ id?: string; name: string } | undefined, DeckWritten>({
        id: DECKS_DATA_COMMANDS.deleteComponent,
        name: 'Remove a component',
        description: 'A component of the open deck (or the one named); refused while a slide names it',
        category: 'Decks',
        execute: async (argument) =>
          describeWrite(await removeComponentOfDeck(idOrOpen(argument), componentNameOf(argument))),
      }),
      registerCommand<{ id: string } | undefined, { ok: true; id: string }>({
        id: DECKS_DATA_COMMANDS.deleteDeck,
        name: 'Delete a deck now',
        description: 'Remove a deck by id, without asking — the palette\'s "Delete the deck" asks',
        category: 'Decks',
        execute: async (argument) => {
          const id = idOf(argument);
          if (!(await removeDeck(id))) {
            throw new Error(`There is no deck ${id}.`);
          }
          return { ok: true, id };
        },
      }),
    ];
    return () => undo.forEach((fn) => fn());
  },
  build: ({ config, contribute }) => {
    if (config.shellView) {
      contribute(
        ShellView,
        { id: 'decks', title: 'Decks', order: config.shellViewOrder },
        { id: 'decks-view' },
      );
    }
    // The backend is configured here rather than in `register`: the platform
    // builds every startup plugin before it registers any, so this is the
    // first phase that runs — and the fetch below needs the address.
    configureDecksBackend(config.backendUrl);
    configureDeckCollaboration(config.collaboration);
    configureSpaceDeckRooms(config.spaces);
    // What the backend has, pulled once the platform is up. Async and
    // unawaited: the list renders empty and fills, rather than the whole
    // platform waiting on a server that may not be there.
    void loadDecksFromBackend();
    return {
      components: [
        {
          id: 'decks-list',
          slot: config.listSlot,
          order: config.listOrder,
          Component: DeckList as () => JSX.Element,
        },
        {
          id: 'decks-view',
          slot: config.slot,
          Component: DecksView as () => JSX.Element,
        },
        {
          id: 'decks-dialogs',
          slot: config.dialogSlot,
          Component: DeckDialogs as () => JSX.Element | null,
        },
      ],
    };
  },
});

export const DECKS_EXTENSION_NAME = '@datalayer/decks-extension';

/**
 * The decks as one thing to install: the decks plugin and the toolbar of
 * the open deck. Each is still switched off on its own.
 *
 * ```ts
 * buildReactorFromPlugins([DecksExtension, configurePlugin(DecksPlugin, { backendUrl })]);
 * ```
 */
export const DecksExtension = defineExtension({
  name: DECKS_EXTENSION_NAME,
  version: '1.0.0',
  displayName: 'Decks',
  description: 'Presentations described as data: the decks, and the toolbar of the open deck.',
  octicon: 'file-media',
  emoji: '\u{1F4CA}',
  plugins: [DecksPlugin, DecksToolbarPlugin],
});

export { DeckCatalog, DeckComponents, DeckToolbar, ShellView } from './points';
export * from './toolbar';
export * from './contributed';
export { DECKS_COMMANDS, DECKS_DATA_COMMANDS } from './commands';
export { DECKS_AGENT_TOOLS } from './agentTools';
export * from './answers';
export { DeckList } from './DeckList';
export * from './AppSidebar';
export { DecksView } from './DecksView';
export { NewDeckDialog } from './NewDeckDialog';
export { DeckDialogs, RenameDeckDialog, DeleteDeckDialog } from './DeckDialogs';
export * from './store';
export default DecksPlugin;
