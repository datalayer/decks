/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Every deck the catalog knows, in two sections — the store's, then the
 * examples — and grouped by family within each. The page beside it names
 * the list and offers New deck, so the sidebar does not say them twice.
 *
 * Contributed to the host's sidebar slot. It reads the catalog live, so a deck
 * that arrives from the server, from a contribution or from the dialog is in
 * the list the moment it is registered.
 *
 * @module plugin/DeckList
 */

import type { JSX } from 'react';
import { useMemo } from 'react';
import { ActionList, ActionMenu, IconButton, Text } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import {
  KebabHorizontalIcon,
  PencilIcon,
  TrashIcon,
} from '@primer/octicons-react';
import { DEFAULT_DECK_ICON, DeckIcon } from '../DeckIcon';
import { deckId, type DeckEntry } from '../registry/catalog';
import {
  beginDelete,
  beginRename,
  openDeck,
  useDeckEntries,
  useDecksState,
} from './store';
import { deckSections, familyHeading, saysEmptyStore } from './sections';

/**
 * Rename and delete, behind a kebab beside the row.
 *
 * `ActionList.TrailingAction` rather than a button inside the item: the item
 * with an `onSelect` *is* a button, and a button nested in it is not one the
 * browser will run — the click went to the row and opened the deck. The
 * trailing action is a sibling of the row's button inside the `li`, and it
 * anchors a controlled menu.
 */
const RowActions = ({ id, title }: { id: string; title: string }): JSX.Element => {
  // Shown to everybody, pressable by whoever may manage decks: a reader who
  // may not sees what there would be to do, and that it is not theirs.
  const { canManage } = useDecksState();
  return (
    <ActionMenu>
      <ActionMenu.Anchor>
        <IconButton
          icon={KebabHorizontalIcon}
          aria-label={`Actions for ${title}`}
          size="small"
          variant="invisible"
        />
      </ActionMenu.Anchor>
      <ActionMenu.Overlay width="small">
        <ActionList>
          <ActionList.Item disabled={!canManage} onSelect={() => beginRename(id)}>
            <ActionList.LeadingVisual>
              <PencilIcon />
            </ActionList.LeadingVisual>
            Rename…
          </ActionList.Item>
          <ActionList.Item variant="danger" disabled={!canManage} onSelect={() => beginDelete(id)}>
            <ActionList.LeadingVisual>
              <TrashIcon />
            </ActionList.LeadingVisual>
            Delete…
          </ActionList.Item>
        </ActionList>
      </ActionMenu.Overlay>
    </ActionMenu>
  );
};

/**
 * One deck: a button that opens it, and the kebab beside it — siblings, so
 * neither click reaches the other. Drawn by hand rather than with
 * `ActionList.Item`: its content is itself a button, which is why the kebab
 * inside it used to open the deck, and its description layout put air above
 * and below the title that the icon did not share.
 */
const DeckRow = ({ entry, selected }: { entry: DeckEntry; selected: boolean }): JSX.Element => {
  const id = deckId(entry);
  const title = entry.spec.deck.title;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        pr: 1,
        borderRadius: 2,
        bg: selected ? 'actionListItem.default.selectedBg' : 'transparent',
        '&:hover': {
          bg: selected ? 'actionListItem.default.selectedBg' : 'actionListItem.default.hoverBg',
        },
      }}
    >
      <Box
        as="button"
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={() => openDeck(id)}
        sx={{
          flex: '1 1 auto',
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          px: 2,
          py: '6px',
          border: 0,
          bg: 'transparent',
          color: 'fg.default',
          font: 'inherit',
          textAlign: 'left',
          cursor: 'pointer',
          borderRadius: 2,
        }}
      >
        <Box sx={{ display: 'flex', color: 'fg.muted', flex: '0 0 auto' }}>
          {/* The deck's Octicon, as on its card: the roadmap when it names none. */}
          <DeckIcon icon={entry.spec.deck.icon ?? DEFAULT_DECK_ICON} />
        </Box>
        <Box
          sx={{
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            lineHeight: 'condensed',
          }}
        >
          <Text
            sx={{
              fontSize: 1,
              fontWeight: selected ? 'semibold' : 'normal',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </Text>
          <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
            {entry.spec.slides.length} slides
            {entry.source === 'session' ? ' · unsaved' : ''}
            {entry.space
              ? entry.space.room
                ? ` · in its room, kept by ${entry.space.name}`
                : entry.space.saves
                  ? ` · saved to ${entry.space.name}`
                  : ' · a copy from your space'
              : ''}
          </Text>
        </Box>
      </Box>
      <RowActions id={id} title={title} />
    </Box>
  );
};

export const DeckList = (): JSX.Element => {
  const entries = useDeckEntries();
  const { selected, error, editable, backendUrl } = useDecksState();

  // An empty store is said where there is one (a backend) to who can start a
  // deck in it (the host says: `editable`); anybody else is shown only the
  // sections that hold a deck.
  const sections = useMemo(
    () => deckSections(entries).filter((section) => saysEmptyStore(editable, backendUrl) || section.count > 0),
    [entries, editable, backendUrl],
  );

  return (
    <Box
      as="nav"
      aria-label="Decks"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        // The sidebar pads its slots; the rows' own padding is taken back, so
        // the titles line up with what else is in it.
        mx: -2,
      }}
    >
      {error ? <Text sx={{ color: 'attention.fg', fontSize: 0 }}>{error}</Text> : null}
      {entries.length === 0 ? (
        <Text sx={{ color: 'fg.muted', fontSize: 1 }}>
          No decks yet. Make one, or register some.
        </Text>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {sections.map((section) => (
            <Box
              key={section.key}
              as="section"
              aria-labelledby={`deck-list-${section.key}`}
              sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
            >
              <Text
                as="h2"
                id={`deck-list-${section.key}`}
                sx={{
                  m: 0,
                  px: 2,
                  fontSize: 1,
                  fontWeight: 'semibold',
                  color: 'fg.default',
                }}
              >
                {section.title}
              </Text>
              {section.count === 0 ? (
                <Text sx={{ px: 2, color: 'fg.muted', fontSize: 0 }}>No deck in the store yet.</Text>
              ) : null}
              {section.families.map(([family, decks]) => {
                const heading = familyHeading(section, family);
                return (
                  <Box
                    key={family || '(standalone)'}
                    sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}
                  >
                    {heading ? (
                      <Text
                        as="h3"
                        sx={{
                          m: 0,
                          px: 2,
                          pt: 2,
                          pb: 1,
                          fontSize: 0,
                          fontWeight: 'semibold',
                          color: 'fg.muted',
                        }}
                      >
                        {heading}
                      </Text>
                    ) : null}
                    {decks.map((entry) => (
                      <DeckRow
                        key={deckId(entry)}
                        entry={entry}
                        selected={deckId(entry) === selected}
                      />
                    ))}
                  </Box>
                );
              })}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};

export default DeckList;
