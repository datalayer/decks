/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The Decks shell: the reactor shell plugin, the decks extension (the decks
 * plugin and the toolbar of the open deck, a plugin of its own), and the two
 * plugins every Reactor host is better with — the manager and the palette.
 * The design SVG plugin adds the Datalayer illustrations to the components a
 * slide may name.
 *
 * The layout is three slots: `header` for the shell's view selector and, at
 * its right edge, the appearance menu — color mode, theme, description and
 * preview, the control the public Datalayer header wears — `sidebar` for the
 * list of decks, `main` for the open deck.
 * `root` is rendered once for plugins that position themselves — the palette
 * and the "new deck" dialog.
 *
 * The example decks are registered here so a fresh `decks server` has
 * something to show before anyone has made a deck; what the backend holds is
 * pulled in by the plugin and shown beside them. Their components are
 * registered in the same breath, since a spec may only name what the host
 * has offered.
 *
 * The Decks agent is one of the plugins, as in the Docs and Cells shells: a
 * chat that works on the decks through their own commands, once the person
 * signs in to Datalayer. Signed in, the spaces plugin lists their spaces in
 * the sidebar, and a deck of one opens here, in its room on Datalayer
 * (`DATALAYER_DECK_ROOMS`): edited with whoever else has it open, there or
 * in the Datalayer editor. The agent lists and opens them
 * too, through the spaces plugin's tools. The plugins manager, in the sidebar, switches it and
 * every other plugin off and on.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  buildReactorFromPlugins,
  configurePlugin,
} from '@datalayer/reactor';
import { ReactorSlot, useReactor } from '@datalayer/reactor/react';
import { Button } from '@primer/react';
import { HomeIcon } from '@primer/octicons-react';
import { Box } from '@datalayer/primer-addons';
import { AppearancePlugin, ScrollbarPlugin, ThemePlugin } from '@datalayer/primer-addons/lib/reactor';
import { ShellPlugin } from '@datalayer/reactor-shell';
import { PluginsManagerPlugin } from '@datalayer/reactor-manager';
import { CommandsPlugin } from '@datalayer/reactor-commands';
import { SpacesPlugin, datalayerSpaces } from '@datalayer/agent-runtimes/lib/agents/plugins/spaces';
import {
  DecksAiAgentsPlugin,
  LOCAL_DECKS_AGENT,
  type PageAgentMcpServer,
  type PageAgentSandbox,
} from '@datalayer/decks-plugin-ai-agents';
import {
  DECK_CONTROLS,
  DECKS_ROUTE,
  DeckPrintView,
  DecksHostProvider,
  deckId,
  deckPath,
  printThemeFromAddress,
  registerDeckComponents,
  registerDecks,
  resolveDeckRoute,
  resolvePrintEntry,
  resolveSlide,
} from '@datalayer/decks';
import { DecksDesignSvgPlugin } from '@datalayer/decks/plugin/design-svg';
import {
  AppSidebarToggle,
  DecksExtension,
  DecksPlugin,
  closeDeck,
  configureDeckControls,
  configureDecksBackend,
  isSpaceRoomDeck,
  loadDecksFromBackend,
  openDeck,
  spaceDeckRoomUser,
  useDeckEntries,
  useDecksState,
  useAppSidebar,
  useDeckRoom,
  useOpenDeck,
} from '@datalayer/decks/plugin';
import { SplitView, SplitViewToggle, isSplitView, splitViewOffer, splitViewUser } from '@datalayer/decks/collab';
import { exampleDecks } from '../../examples';
import { Band, DecksHero, Eyebrow } from './FrontPage';
import { localDeckCollaboration, localDeckUser, type DecksCollaborationConfig } from './collaboration';
import { DATALAYER_DECK_ROOMS } from './datalayerRooms';
import { SecondPane } from './SecondPane';
import { appDeckComponents } from './deckComponents';
import { browserNarrator } from './browserNarrator';

// Once, at module load: the list is complete on the first frame.
registerDecks(exampleDecks);
// And the components those decks name — the reference deck's `component`
// slide, artifact visual and backdrop, plus this host's own live Jupyter
// cell. The engine ships the registry empty on purpose; this is the host
// filling it, which is the one line a host copies to make its own components
// nameable from a spec.
registerDeckComponents(appDeckComponents);

const BACKEND_URL: string = __DECKS_BACKEND_URL__ || window.location.origin;

/** Whether somebody is signed in to Datalayer: the session of the spaces and of the agent. */
const signedInNow = (): boolean => datalayerSpaces.session().signedIn;

/** What the server was started with, as `main.tsx` read it from `/config`. */
export type DecksHostConfig = {
  /** The inference service the AI plugin reaches the model at. */
  aiInferenceUrl?: string;
  /** The code sandbox `decks server` runs for the agent: a Jupyter kernel in the folder it started in. */
  sandbox?: PageAgentSandbox;
  /** The MCP server `decks server` serves the agent at `/mcp`: the file tools of its folder. */
  mcpServer?: PageAgentMcpServer;
  /** The rooms `decks server` keeps for its decks: an open deck is edited with whoever else has it open. */
  collaboration?: DecksCollaborationConfig;
};

/**
 * What the address asks for.
 *
 * `/decks/<id>/print` is the print view on its own; `/decks/<id>[/<slide>]`
 * is the shell with that deck open. The server hands a browser this page for
 * both — the API owns the same prefix for JSON — and the page reads the rest.
 */
function readAddress(): { print?: boolean; segments: string[] } {
  const path = window.location.pathname.replace(/\/+$/, '');
  if (!path.startsWith(`${DECKS_ROUTE}/`)) {
    return { segments: [] };
  }
  const segments = path
    .slice(DECKS_ROUTE.length + 1)
    .split('/')
    .filter(Boolean);
  if (segments.at(-1) === 'print') {
    return { print: true, segments: segments.slice(0, -1) };
  }
  return { segments };
}

/**
 * The print view, bare: no shell, no reactor — the page *is* the deck, which
 * is what Reveal's print mode needs. The catalog is the bundled decks plus
 * whatever the server holds, loaded before the address is resolved.
 */
function PrintPage({ segments }: { segments: string[] }) {
  const entries = useDeckEntries();
  const loaded = useRef(false);
  useEffect(() => {
    configureDecksBackend(BACKEND_URL);
    void loadDecksFromBackend().finally(() => {
      loaded.current = true;
    });
  }, []);
  const [first, second] = segments;
  // The catalog's deck, or the one the opening page left for this address:
  // a deck that exists only in that page (a session deck, unsaved edits).
  const entry = resolvePrintEntry(first, second, window.location.pathname);
  const { theme, colorMode } = printThemeFromAddress();
  // `entries` is read so the page re-renders when the server's decks land.
  void entries;
  return (
    <DecksHostProvider host={{}}>
      <DeckPrintView entry={entry} theme={theme} colorMode={colorMode} />
    </DecksHostProvider>
  );
}

/** Put a path in the bar without navigating, and only when it changed. */
function replacePath(path: string): void {
  const current = window.location.pathname + window.location.search;
  const next = path + window.location.search;
  if (current !== next) {
    window.history.replaceState(window.history.state, '', next);
  }
}

/**
 * The address bar and the open deck, kept in step, both ways.
 *
 * Reading, `/decks/<id>[/<slide>]` opens that deck there — at load, once the
 * catalog has the deck (the server's arrive after the first paint), and again
 * on `popstate`, for a reader who goes back or edits the address by hand.
 *
 * Writing, every move through the deck puts the slide it landed on in the
 * bar, so what is in the address is always a link to what is on screen —
 * which is the whole point: a slide worth pointing at is worth being able to
 * copy the URL of. Reveal's own `hash` and `history` are off for this reason
 * (`DeckRenderer`): the address is the host's to write, and this is the host.
 *
 * Replaced rather than pushed. Arrowing through a twenty-slide deck should
 * not bury the page the reader came from under twenty history entries; Back
 * leaves the deck, as it did before there was a slide in the address.
 *
 * The writer stays quiet until something has been opened from here, because
 * at first paint `selected` is empty while a deep link is still waiting for
 * its deck to load — and a writer that spoke then would replace the very
 * address it is waiting on with a bare `/decks`.
 */
function useAddressBar(): void {
  const entries = useDeckEntries();
  const open = useOpenDeck();
  const { slide } = useDecksState();
  const resolved = useRef(false);
  const wrote = useRef(false);

  const apply = useCallback((): void => {
    const { segments } = readAddress();
    const [first, second, third] = segments;
    const { entry, slideSegment } = resolveDeckRoute(first, second, third);
    if (entry) {
      resolved.current = true;
      openDeck(deckId(entry), resolveSlide(slideSegment, entry.spec.slides.length));
    } else if (segments.length === 0 && wrote.current) {
      // Back, to a `/decks` this hook wrote when the deck was closed.
      resolved.current = true;
      closeDeck();
    }
  }, []);

  // Read: at load, retried as decks arrive, until the address resolves.
  useEffect(() => {
    if (!resolved.current) {
      apply();
    }
  }, [apply, entries]);

  // Read: and whenever the reader moves through their own history.
  useEffect(() => {
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
  }, [apply]);

  // Write: the open deck and slide, as the address for them.
  useEffect(() => {
    if (open) {
      wrote.current = true;
      replacePath(deckPath(open, slide));
    } else if (wrote.current) {
      // The root, and not `/decks`: that address belongs to the API on this
      // host — it answers the deck list as JSON, whatever the browser asked
      // for (`datalayer_decks/api.py`) — so a reader who closed a deck and
      // reloaded would get a page of JSON. `/` is where the interface is
      // mounted, and it opens on the list.
      replacePath('/');
    }
  }, [open, slide]);
}

function createReactor(config: DecksHostConfig) {
  return buildReactorFromPlugins([
    // The decks *are* this application, so "none" is not a view of it: the
    // selector stays out of the header until an extension contributes a
    // second view, and the cycle command wraps among the views there are.
    configurePlugin(ShellPlugin, { defaultView: 'decks', allowNone: false }),
    // The decks and the toolbar of the open deck: two plugins, delivered as
    // one extension, each switched off on its own in the plugins manager.
    DecksExtension,
    configurePlugin(DecksPlugin, {
      backendUrl: BACKEND_URL,
      // A deck of the server joins its room when it opens: the path a cloud
      // host takes, with this server's door in place of the cloud's.
      collaboration: config.collaboration ? localDeckCollaboration(BACKEND_URL, config.collaboration) : undefined,
      // A deck of the reader's Datalayer spaces joins its own room, on Datalayer.
      spaces: DATALAYER_DECK_ROOMS,
    }),
    // The Datalayer design illustrations as components a slide may name:
    // an entry of the decks package, fetched when a deck first opens, offered
    // by the Edit slide panel.
    DecksDesignSvgPlugin,
    // The service, in order: what the server was started with, what the app
    // was built with, else core's own address for it.
    configurePlugin(DecksAiAgentsPlugin, {
      inferenceUrl: config.aiInferenceUrl || __DECKS_AI_INFERENCE_URL__ || undefined,
      // The Decks agent with the code sandbox its spec declares, which the
      // server runs: it reads the files of the folder `decks server` ran in.
      agent: LOCAL_DECKS_AGENT,
      sandbox: config.sandbox,
      mcpServer: config.mcpServer,
    }),
    // The reader's Datalayer spaces, under the list of decks: a tree or a
    // list of what each holds, and a deck of a space opened here, in its
    // room, once they sign in (the same session as the agent's).
    SpacesPlugin,
    PluginsManagerPlugin,
    CommandsPlugin,
    ThemePlugin,
    // primer-addons' discreet scrollbar on everything that scrolls; the
    // plugins manager switches it off for the browser's own.
    ScrollbarPlugin,
    // The appearance menu, in the header slot after the view selector: the
    // theme plugin above is its dependency, listed anyway so the portals
    // follow the mode even in a host that drops the menu.
    AppearancePlugin,
  ]);
}

export default function App({ config = {} }: { config?: DecksHostConfig }) {
  const address = useMemo(readAddress, []);
  if (address.print) {
    return <PrintPage segments={address.segments} />;
  }
  return <Shell config={config} />;
}

function Shell({ config }: { config: DecksHostConfig }) {
  // Built once: the configuration is what the page was started with.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reactor = useMemo(() => createReactor(config), []);
  useReactor(reactor);
  useAddressBar();
  const open = useOpenDeck();
  // The server's decks are the reader's own: every control, Template and
  // Layout among them, saved back to the store; Play with the browser's voice.
  // The slide first: wide enough for the toolbar on one line, the thumbnails a click away.
  useEffect(
    () => configureDeckControls(DECK_CONTROLS, { editable: true, editText: true, wide: true, thumbnailsOpen: false }),
    [],
  );
  const narrator = useMemo(browserNarrator, []);
  // The left sidebar, hidden from the header so a deck takes the whole width.
  const [sidebarOpen, setSidebarOpen] = useAppSidebar();
  const host = useMemo(() => ({ useNarrator: () => narrator }), [narrator]);
  // The split view: asked for with the header's toggle, and offered to who
  // is signed in to Datalayer (the session of the agent and the spaces)
  // while the open deck is in its room (the server's, or its space's on
  // Datalayer): the deck beside itself, on a second connection to that room
  // (`SecondPane`). Off, nothing of it is mounted.
  const [splitWanted, setSplitWanted] = useState(false);
  const signedIn = useSyncExternalStore(datalayerSpaces.subscribe, signedInNow);
  const room = useDeckRoom(open ? deckId(open) : undefined);
  const rooms = config.collaboration;
  // A deck of a space is in its own room, whatever rooms the server keeps.
  const spaceRoom = open ? isSpaceRoomDeck(open) : false;
  const offer = splitViewOffer({ signedIn, open: Boolean(open), room: Boolean(room) && (spaceRoom || Boolean(rooms)) });
  const split = isSplitView(splitWanted, offer);
  // Who the person is on each side of a split view: who is signed in to
  // Datalayer in the room of a space's deck, the server's reader in the
  // server's rooms. Made once per deck opened.
  const openId = open ? deckId(open) : undefined;
  const people = useMemo(() => {
    const first = spaceRoom && openId ? spaceDeckRoomUser(openId) : rooms ? localDeckUser(rooms.identity) : undefined;
    return first ? { first, second: splitViewUser(first) } : undefined;
    // `signedIn`: who is signed in is read again when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, spaceRoom, openId, signedIn]);
  return (
    <DecksHostProvider host={host}>
      <ReactorSlot slot="root" />
      <Box
        as="header"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          px: 3,
          py: 2,
          borderBottom: '1px solid',
          borderColor: 'border.default',
          bg: 'canvas.subtle',
        }}
      >
        <AppSidebarToggle open={sidebarOpen} onToggle={setSidebarOpen} controls="decks-sidebar" />
        <Box sx={{ fontWeight: 'bold' }}>Datalayer Decks</Box>
        <Box sx={{ flex: 1 }} />
        <SplitViewToggle
          offer={offer}
          checked={split}
          onChange={setSplitWanted}
          unavailable="This deck is in no room: a deck the server keeps, or one of your Datalayer spaces, is edited with others."
        />
        <HomeButton />
        <ReactorSlot slot="header" />
      </Box>
      <Box
        sx={{
          display: 'flex',
          // On a phone the sidebar goes above the page rather than beside it:
          // beside, its 280 px left the page a sliver.
          flexDirection: ['column', 'column', 'row'],
          alignItems: 'stretch',
          minHeight: ['auto', 'auto', 'calc(100dvh - 49px)'],
        }}
      >
        <Box
          as="aside"
          id="decks-sidebar"
          hidden={!sidebarOpen}
          sx={{
            display: sidebarOpen ? undefined : 'none',
            flex: ['0 0 auto', '0 0 auto', '0 0 280px'],
            // A flex item's minimum is its content's width unless told
            // otherwise, and the plugins list truncates against *this* width:
            // without the zero the column grows to the longest description.
            minWidth: 0,
            borderRight: ['none', 'none', '1px solid'],
            borderBottom: ['1px solid', '1px solid', 'none'],
            borderColor: 'border.default',
            // Beside the page, the sidebar stays in view and scrolls on its own.
            position: ['static', 'static', 'sticky'],
            top: 0,
            alignSelf: ['stretch', 'stretch', 'flex-start'],
            height: ['auto', 'auto', '100dvh'],
            overflowY: ['visible', 'visible', 'auto'],
            overscrollBehavior: 'contain',
          }}
        >
          {/* The sidebar's plugins (the decks, the plugins manager) keep a margin from its edges. */}
          <Box sx={{ px: 3, py: 2 }}>
            <ReactorSlot slot="sidebar" />
          </Box>
        </Box>
        {/* The page frames what the decks plugin draws (it keeps no margins of its own):
            one margin on every side, narrower beside an open deck, whose toolbar needs the width. */}
        <Box as="main" sx={{ flex: '1 1 auto', minWidth: 0, px: open ? 3 : [3, 3, 4], py: [3, 3, 4] }}>
          <SplitView
            split={split}
            people={people}
            // The viewport, less the header and the page's margins.
            height="calc(100dvh - 113px)"
            second={() =>
              open && (spaceRoom || rooms) ? (
                <SecondPane key={deckId(open)} deck={open} backendUrl={BACKEND_URL} collaboration={rooms} />
              ) : null
            }
          >
            <MainSlot />
          </SplitView>
        </Box>
        {/* Where the agent's chat docks when "Sidebar panel" is picked in its
            header (agent-runtimes' PAGE_AGENT_SIDEBAR_ATTRIBUTE): empty, and
            so of no width, until then; the page makes room for it. */}
        <Box
          as="aside"
          data-page-agent-sidebar=""
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            position: ['static', 'static', 'sticky'],
            top: 0,
            alignSelf: ['stretch', 'stretch', 'flex-start'],
            height: ['auto', 'auto', '100dvh'],
          }}
        />
      </Box>
    </DecksHostProvider>
  );
}

/**
 * The main slot, and on the front page — no deck open — the hero above it,
 * the list of decks in a band of its own. An open deck is the slot alone.
 */
/** Back to the list of decks, at the right of the header, while a deck is open. */
function HomeButton() {
  const open = useOpenDeck();
  if (!open) {
    return null;
  }
  return (
    <Button size="small" leadingVisual={HomeIcon} onClick={() => closeDeck()}>
      Home
    </Button>
  );
}

function MainSlot() {
  const open = useOpenDeck();
  if (open) {
    return <ReactorSlot slot="main" />;
  }
  return (
    <>
      <DecksHero />
      <Band>
        <Eyebrow>Your decks</Eyebrow>
        <ReactorSlot slot="main" />
      </Band>
    </>
  );
}
