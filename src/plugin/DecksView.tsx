/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The main area: the open deck, or the catalog — every deck as a card, and
 * a button for a new one — so "show the decks" shows decks wherever the
 * list is not otherwise on screen.
 *
 * The open deck's toolbar is what plugins contributed to the `DeckToolbar`
 * point (the toolbar plugin's buttons, and any other plugin's), and the
 * components contributed to `DeckComponents` are nameable by its slides.
 *
 * @module plugin/DecksView
 */

import type { JSX, KeyboardEvent } from 'react';
import { useEffect } from 'react';
import { Button, Heading, Label, Text } from '@primer/react';
import { Box, Card } from '@datalayer/primer-addons';
import { DeckSaveFailure } from '../DeckSaveFailure';
import { CheckIcon, PlusIcon } from '@primer/octicons-react';
import { useContributions } from '@datalayer/reactor/react';
import { DeckAccess } from '../DeckAccess';
import { DeckView } from '../DeckView';
import { DeckComponentsLoading, useDeckSpecToDraw } from '../DeckSpecToDraw';
import {
  deckAccessKey,
  deckId,
  deckPrintPath,
  registerDecks,
  wholeDeckSpec,
  type DeckEntry,
} from '../registry/catalog';
import { useContributedDeckComponents, useDeckToolbarItems } from './contributed';
import { DeckCatalog } from './points';
import { deckSections, isExample, offersNewDeck, saysEmptyStore } from './sections';
import {
  beginNewDeck,
  deckRoomOf,
  useHeldDeckRoom,
  goToSlide,
  openDeck,
  replaceDeck,
  saveOpenDeck,
  useDeckEntries,
  useDecksState,
  useOpenDeck,
} from './store';

/** Decks other plugins contributed, folded into the catalog while they are. */
const useContributedDecks = (): void => {
  const contributed = useContributions(DeckCatalog);
  useEffect(() => {
    const entries = contributed.map((entry) => entry.value as DeckEntry);
    return registerDecks(entries);
  }, [contributed]);
};

/** One deck as a card: its category as a label, emoji and title, subtitle, description and size; a press opens it. */
const DeckCard = ({ entry }: { entry: DeckEntry }): JSX.Element => {
  const id = deckId(entry);
  return (
    // The theme's card: its radius, surface and hover (the user, 3 November 2026).
    <Card
      role="button"
      tabIndex={0}
      aria-label={entry.spec.deck.title}
      onClick={() => openDeck(id)}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDeck(id);
        }
      }}
      interactive
      border
      shadow="none"
      display="flex"
      flexDirection="column"
      gap={1}
      p={3}
      minWidth={0}
      overflow="hidden"
    >
      {/* Its category (its collection, "funding") as a label; its emoji before its title. */}
      {entry.collection ? (
        <Box display="flex">
          <Label variant="secondary" size="small" data-deck-card-category="">
            {entry.collection}
          </Label>
        </Box>
      ) : null}
      <Text sx={{ fontSize: 2, fontWeight: 'semibold' }}>
        {entry.spec.deck.emoji ? (
          <Text as="span" aria-hidden="true" data-deck-card-emoji="" sx={{ mr: 1 }}>
            {entry.spec.deck.emoji}
          </Text>
        ) : null}
        {entry.spec.deck.title}
      </Text>
      {entry.spec.deck.subtitle ? (
        <Text sx={{ fontSize: 1, color: 'fg.muted' }}>{entry.spec.deck.subtitle}</Text>
      ) : null}
      {entry.spec.deck.description ? (
        <Text data-deck-card-description="" sx={{ fontSize: 1, color: 'fg.default' }}>
          {entry.spec.deck.description}
        </Text>
      ) : null}
      <Text sx={{ fontSize: 0, color: 'fg.muted', mt: 1 }}>
        {entry.spec.slides.length} slides
        {entry.source === 'session' ? ' · unsaved' : ''}
        {entry.space ? (entry.space.saves ? ` · saved to ${entry.space.name}` : ' · a copy from your space') : ''}
      </Text>
    </Card>
  );
};

/**
 * Save, beside the open deck's title: every change is written as it is made,
 * and this says so — Saved, or Saving… while a write is on its way. A refused
 * write turns it into a Save that tries again, with why it was refused.
 * Ctrl/⌘+S does the same while the deck is open.
 */
export const DeckSave = ({ saving, error }: { saving?: 'saving' | 'saved' | 'failed'; error?: string }): JSX.Element => {
  const failed = saving === 'failed';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }} data-deck-save={saving ?? 'saved'}>
      <Button
        size="small"
        variant={failed ? 'primary' : 'default'}
        leadingVisual={failed || saving === 'saving' ? undefined : CheckIcon}
        disabled={!failed}
        onClick={() => void saveOpenDeck()}
        aria-live="polite"
      >
        {saving === 'saving' ? 'Saving…' : failed ? 'Save' : 'Saved'}
      </Button>
      <DeckSaveFailure error={failed ? error : undefined} onRetry={() => void saveOpenDeck()} />
    </Box>
  );
};

export const DecksView = (): JSX.Element => {
  useContributedDecks();
  // The components plugins contributed, nameable by every deck while they are.
  useContributedDeckComponents();
  // The open deck's toolbar: what plugins contributed to it, and nothing else.
  const toolbar = useDeckToolbarItems();
  const entries = useDeckEntries();
  const open = useOpenDeck();
  // The host's own components first only for a deck the host ships in its code and marked so.
  const componentOrder = open && isExample(open) ? open.componentOrder : undefined;
  // The open deck as it has to be to draw it: whole, when its frames need the
  // components its entry keeps aside (`DeckEntry.loadComponents`).
  const toDraw = useDeckSpecToDraw(open, componentOrder);
  // The open deck in its room, when the host says it has one (`configureDeckCollaboration`):
  // joined when the deck opens, left when it closes, one websocket.
  const standing = useHeldDeckRoom(open ? deckId(open) : undefined);
  const { slide, controls, editable, editText, wide, thumbnailsOpen, unlocked, saving, error, backendUrl } = useDecksState();
  // Where the open deck's changes go: the decks server, or the space it came
  // from. A deck only on this page (no server) is the host's to save; an
  // example is read only.
  const saved = Boolean(
    open &&
      editable &&
      !isExample(open) &&
      ((open.source === 'server' && backendUrl) || (open.source === 'space' && open.space?.saves)),
  );
  // Ctrl/⌘+S saves the open deck rather than the browser's page.
  useEffect(() => {
    if (!saved) {
      return undefined;
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveOpenDeck();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saved]);

  if (!open) {
    return (
      <Box
        // The host's page frames it: no margins of its own, the title as a
        // page's title, the action on its line, what it is said below
        // (as the platform's other pages, 3 November 2026).
        sx={{ display: 'flex', flexDirection: 'column' }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 3,
            mb: 1,
          }}
        >
          <Heading sx={{ fontSize: 4, fontWeight: 'bold', mb: 1 }}>Decks</Heading>
          {/* Starting a deck is for who may edit them, where there is a store to keep it (`offersNewDeck`). */}
          {offersNewDeck(editable, backendUrl) && (
            <Button variant="primary" leadingVisual={PlusIcon} onClick={() => beginNewDeck()}>
              New deck
            </Button>
          )}
        </Box>
        <Text sx={{ color: 'fg.muted', display: 'block', mb: 3 }}>
          Presentations described as data.{' '}
          {entries.length > 0
            ? offersNewDeck(editable, backendUrl)
              ? 'Open one, or start a new one.'
              : 'Open one.'
            : offersNewDeck(editable, backendUrl)
              ? 'There is nothing to open yet; start a new one.'
              : 'There is nothing to open yet.'}
        </Text>
        {entries.length > 0
          ? deckSections(entries)
              // An empty store is said only where there is one, to who may start a deck in it.
              .filter((section) => saysEmptyStore(editable, backendUrl) || section.count > 0)
              .map((section) => (
              <Box
                key={section.key}
                as="section"
                aria-labelledby={`decks-section-${section.key}`}
                sx={{ display: 'flex', flexDirection: 'column', gap: 2, mb: 4 }}
              >
                <Heading
                  as="h2"
                  id={`decks-section-${section.key}`}
                  sx={{ fontSize: 2, fontWeight: 'semibold' }}
                >
                  {section.title}
                </Heading>
                {section.count === 0 ? (
                  <Text sx={{ color: 'fg.muted' }}>
                    No deck in the store yet: start a new one.
                  </Text>
                ) : (
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                      gap: 3,
                    }}
                  >
                    {section.families.flatMap(([, decks]) => decks).map((entry) => (
                      <DeckCard key={deckId(entry)} entry={entry} />
                    ))}
                  </Box>
                )}
              </Box>
            ))
          : null}
      </Box>
    );
  }

  const id = deckId(open);
  // An example is read only (the user, 22 December 2026): no change to it, no
  // drawing on it; who may start decks makes a copy of it to edit, and
  // everybody may export it.
  const example = isExample(open);
  // In a room, the deck is changed once it is there, and by who the server lets:
  // read only while it joins, when the server said `view`, and when the room refused.
  const changes = editable && !example && (standing === 'alone' || standing === 'joined');
  return (
    <DeckAccess
      // One view per deck: what it keeps for the deck on screen (its unlocking,
      // the drawings per slide, a layout tried, the open panel) never carries
      // over to the next deck opened.
      key={id}
      deckId={deckAccessKey(open)}
      title={open.spec.deck.title}
      access={open.spec.deck.access}
      // A reader who may open every deck is given its password: none asked.
      given={unlocked ? open.spec.deck.access?.password : undefined}
    >
      {toDraw.spec ? (
      <DeckView
        spec={toDraw.spec}
        componentOrder={componentOrder}
        // Components kept aside until needed: what leaves the page is the whole deck.
        wholeSpec={open.loadComponents ? () => wholeDeckSpec(open) : undefined}
        controls={example ? controls.filter((control) => control !== 'draw') : controls}
        toolbar={toolbar}
        wide={wide}
        thumbnailsOpen={thumbnailsOpen}
        deckKey={id}
        // The reader's to change (`configureDeckControls`): the change replaces
        // the catalog's copy — saved by the backend when there is one, by the
        // host otherwise (Decker's Save).
        onSpecChange={changes ? spec => void replaceDeck(id, { spec }) : undefined}
        // Its texts edited in place on a double-click, when the deck is the
        // reader's to change and the host asks for it (`configureDeckControls`).
        editText={changes && editText === true}
        // An example's one way to edit: a new deck started from it, where one can be started.
        onCopy={example && offersNewDeck(editable, backendUrl) ? () => beginNewDeck(id) : undefined}
        // And its one way to be read: the slide panel, changing nothing, for who may copy it.
        inspect={example && editable}
        status={saved ? <DeckSave saving={saving} error={error} /> : undefined}
        printPath={deckPrintPath(open, undefined, unlocked ? open.spec.deck.access?.password : undefined)}
        slide={slide}
        onSlideChange={goToSlide}
        // The deck in a room: who else is on it, and where.
        collaboration={deckRoomOf(id)}
      />
      ) : (
        <DeckComponentsLoading problem={toDraw.problem} retry={toDraw.retry} />
      )}
    </DeckAccess>
  );
};

export default DecksView;
