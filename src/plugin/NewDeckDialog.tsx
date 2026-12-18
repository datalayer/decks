/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The "new deck" dialog: a title, a subtitle, a family, and what to start
 * from — the starter tour in a template, or a copy of one of the examples
 * the catalog holds (its Examples section).
 *
 * Mounted in the host's `root` slot and shown when the store says so, which is
 * how a command or a keystroke opens it from outside React.
 *
 * @module plugin/NewDeckDialog
 */

import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Dialog, FormControl, Select, TextInput } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import { deckId } from '../registry/catalog';
import { deckTemplates } from '../templates';
import { isExample } from './sections';
import { cancelNewDeck, createDeck, useDeckEntries, useDecksState } from './store';

/** The value of the first choice: the starter tour, as before there were examples. */
const STARTER = '';

export const NewDeckDialog = (): JSX.Element | null => {
  const { creating, startFrom: named } = useDecksState();
  const examples = useDeckEntries().filter(isExample);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [collection, setCollection] = useState('');
  const [template, setTemplate] = useState('datalayer');
  const [startFrom, setStartFrom] = useState(STARTER);

  // Each opening starts from what the command named, else the starter tour.
  useEffect(() => {
    if (creating) {
      setStartFrom(named ?? STARTER);
    }
  }, [creating, named]);

  if (!creating) {
    return null;
  }

  const example = examples.find((entry) => deckId(entry) === startFrom);

  const submit = (): void => {
    if (!title.trim()) {
      return;
    }
    void createDeck({
      title: title.trim(),
      subtitle: subtitle.trim() || undefined,
      collection: collection.trim() || undefined,
      ...(example ? { example: deckId(example) } : { template }),
    });
    setTitle('');
    setSubtitle('');
  };

  return (
    <Dialog
      title="New deck"
      subtitle="Start from a short tour of the slides, or from a copy of an example."
      onClose={cancelNewDeck}
      footerButtons={[
        { buttonType: 'default', content: 'Cancel', onClick: cancelNewDeck },
        {
          buttonType: 'primary',
          content: 'Create',
          onClick: submit,
          disabled: !title.trim(),
        },
      ]}
    >
      <Box
        as="form"
        onSubmit={(event: React.FormEvent) => {
          event.preventDefault();
          submit();
        }}
        sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}
      >
        <FormControl required>
          <FormControl.Label>Title</FormControl.Label>
          <TextInput
            block
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Quarterly review"
          />
        </FormControl>
        <FormControl>
          <FormControl.Label>Subtitle</FormControl.Label>
          <TextInput
            block
            value={subtitle}
            onChange={(event) => setSubtitle(event.target.value)}
            placeholder="What this deck is for"
          />
        </FormControl>
        <FormControl>
          <FormControl.Label>Family</FormControl.Label>
          <TextInput
            block
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
            placeholder="Optional — groups decks in the list and the address"
          />
        </FormControl>
        <FormControl>
          <FormControl.Label>Start from</FormControl.Label>
          <Select block value={startFrom} onChange={(event) => setStartFrom(event.target.value)}>
            <Select.Option value={STARTER}>Starter deck — a short tour of the slides</Select.Option>
            {examples.map((entry) => (
              <Select.Option key={deckId(entry)} value={deckId(entry)}>
                {entry.spec.deck.subtitle
                  ? `${entry.spec.deck.title} — ${entry.spec.deck.subtitle}`
                  : entry.spec.deck.title}
              </Select.Option>
            ))}
          </Select>
          <FormControl.Caption>
            {example
              ? 'A copy of this example under your title, in its own template; the example stays as it is.'
              : 'A title slide and one slide of each kind worth starting from, with speaker notes.'}
          </FormControl.Caption>
        </FormControl>
        {example ? null : (
          <FormControl>
            <FormControl.Label>Template</FormControl.Label>
            <Select block value={template} onChange={(event) => setTemplate(event.target.value)}>
              {Object.values(deckTemplates).map((candidate) => (
                <Select.Option key={candidate.name} value={candidate.name}>
                  {candidate.label}
                </Select.Option>
              ))}
            </Select>
          </FormControl>
        )}
      </Box>
    </Dialog>
  );
};

export default NewDeckDialog;
