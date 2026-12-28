/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * *Deck*: the deck's own attributes, beside the deck — what `deck:` holds in
 * its specification.
 *
 * Its name (`title`), the line under it (`subtitle`), a `description` of what
 * it is for, its `emoji`, and its footer: drawn or not, the logo, the slide
 * numbers, the copyright holder and its first year, a note, where the logo
 * links to. Every change shows on the deck at once. Below the fields, the
 * whole of `deck:` as YAML, for what they leave out (the transition, Reveal's
 * config…); a draft that does not read as a valid deck is kept here, with
 * why, and the deck is left as it was. The template is chosen in *Template*.
 *
 * @module DeckSettingsPanel
 */

import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Checkbox, FormControl, Text, TextInput, Textarea } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { DeckSidePanel } from './DeckPanels';
import { validateDeckSpec } from './validation';
import type { DeckFooterSpec, DeckMeta, DeckSpec } from './types';

/** The deck with `deck:` changed, an emptied optional field taken out. */
export const withDeckMeta = (spec: DeckSpec, meta: DeckMeta): DeckSpec => {
  const kept = Object.fromEntries(
    Object.entries(meta).filter(([key, value]) => key === 'title' || (value !== '' && value !== undefined)),
  ) as DeckMeta;
  return { ...spec, deck: kept };
};

/** The footer with one field changed; an emptied text taken out, and an emptied footer with it. */
export const withFooter = (meta: DeckMeta, key: keyof DeckFooterSpec, value: string | number | boolean | undefined): DeckMeta => {
  const footer = { ...(meta.footer ?? {}) } as Record<string, unknown>;
  if (value === '' || value === undefined) {
    delete footer[key];
  } else {
    footer[key] = value;
  }
  const { footer: _dropped, ...rest } = meta;
  return Object.keys(footer).length ? { ...rest, footer: footer as Partial<DeckFooterSpec> } : rest;
};

/** `deck:` as YAML, read back: the deck it makes, or why not. */
export const deckMetaFromText = (spec: DeckSpec, text: string): { spec: DeckSpec } | { problem: string } => {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    return { problem: `Not YAML yet: ${(error as Error).message.split('\n')[0]}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { problem: 'The deck’s attributes are a mapping: title: …, template: …' };
  }
  const next = { ...spec, deck: parsed as DeckMeta };
  const result = validateDeckSpec(next);
  if (!result.valid) {
    const first = result.issues.find(issue => issue.severity !== 'warning');
    return { problem: first ? `${first.where}: ${first.message}` : 'This is not a valid deck.' };
  }
  return { spec: next };
};

type DeckSettingsPanelProps = {
  id: string;
  spec: DeckSpec;
  /** The deck as changed, on every keystroke that makes a valid deck. */
  onChange: (spec: DeckSpec) => void;
  onClose: () => void;
};

export const DeckSettingsPanel = ({ id, spec, onChange, onClose }: DeckSettingsPanelProps): JSX.Element => {
  const meta = spec.deck;
  const footer = meta.footer ?? {};
  const set = (key: keyof DeckMeta, value: string) => onChange(withDeckMeta(spec, { ...meta, [key]: value }));
  const setFooter = (key: keyof DeckFooterSpec, value: string | number | boolean | undefined) =>
    onChange({ ...spec, deck: withFooter(meta, key, value) });

  // The YAML of `deck:`, following the fields unless it is mid-edit.
  const written = stringifyYaml(meta);
  const [draft, setDraft] = useState(written);
  const [problem, setProblem] = useState<string>();
  const last = useRef(written);
  useEffect(() => {
    if (written !== last.current) {
      last.current = written;
      setDraft(written);
      setProblem(undefined);
    }
  }, [written]);

  const text = (key: 'title' | 'subtitle' | 'emoji', label: string, caption?: string) => (
    <FormControl required={key === 'title'}>
      <FormControl.Label>{label}</FormControl.Label>
      <TextInput block value={meta[key] ?? ''} onChange={event => set(key, event.target.value)} data-deck-field={key} />
      {caption ? <FormControl.Caption>{caption}</FormControl.Caption> : null}
    </FormControl>
  );
  const footerText = (key: 'holder' | 'note' | 'href', label: string) => (
    <FormControl>
      <FormControl.Label>{label}</FormControl.Label>
      <TextInput
        block
        value={(footer[key] as string | undefined) ?? ''}
        onChange={event => setFooter(key, event.target.value)}
        data-deck-field={`footer.${key}`}
      />
    </FormControl>
  );
  const footerSwitch = (key: 'enabled' | 'logo' | 'slideNumbers', label: string) => (
    <FormControl>
      <Checkbox
        // Unset, the template's own choice: drawn.
        checked={footer[key] ?? true}
        onChange={event => setFooter(key, event.target.checked)}
        data-deck-field={`footer.${key}`}
      />
      <FormControl.Label>{label}</FormControl.Label>
    </FormControl>
  );

  return (
    <DeckSidePanel id={id} title="Deck" onClose={onClose}>
      <Text sx={{ color: 'fg.muted', fontSize: 1 }}>The deck’s own attributes · live editing</Text>
      {text('title', 'Name')}
      {text('subtitle', 'Subtitle')}
      <FormControl>
        <FormControl.Label>Description</FormControl.Label>
        <Textarea
          block
          rows={3}
          resize="vertical"
          value={meta.description ?? ''}
          onChange={event => set('description', event.target.value)}
          data-deck-field="description"
        />
        <FormControl.Caption>What the deck is for, where decks are listed.</FormControl.Caption>
      </FormControl>
      {text('emoji', 'Emoji', 'One emoji, beside its name where decks are listed.')}
      <Box as="fieldset" sx={{ border: 0, p: 0, m: 0, display: 'flex', flexDirection: 'column', gap: 2 }} data-deck-field="footer">
        <Text as="legend" sx={{ fontWeight: 'bold', fontSize: 1, mb: 1 }}>
          Footer
        </Text>
        {footerSwitch('enabled', 'Show the footer')}
        {footer.enabled === false ? null : (
          <>
            {footerSwitch('logo', 'Logo')}
            {footerSwitch('slideNumbers', 'Slide numbers')}
            {footerText('holder', 'Copyright holder')}
            <FormControl>
              <FormControl.Label>Since (year)</FormControl.Label>
              <TextInput
                block
                inputMode="numeric"
                value={footer.since === undefined ? '' : String(footer.since)}
                onChange={event => {
                  const value = event.target.value.trim();
                  setFooter('since', value && /^\d{4}$/.test(value) ? Number(value) : value === '' ? undefined : footer.since);
                }}
                data-deck-field="footer.since"
              />
            </FormControl>
            {footerText('note', 'Note')}
            {footerText('href', 'Logo links to')}
          </>
        )}
      </Box>
      <FormControl>
        <FormControl.Label>Specification</FormControl.Label>
        <Textarea
          block
          rows={Math.min(20, Math.max(6, draft.split('\n').length))}
          resize="vertical"
          value={draft}
          onChange={event => {
            const next = event.target.value;
            setDraft(next);
            const read = deckMetaFromText(spec, next);
            if ('problem' in read) {
              setProblem(read.problem);
              return;
            }
            setProblem(undefined);
            last.current = stringifyYaml(read.spec.deck);
            onChange(read.spec);
          }}
          data-deck-field="spec"
          spellCheck={false}
          sx={{ fontFamily: 'mono', fontSize: 0 }}
        />
        {problem ? (
          <FormControl.Validation variant="error">{problem}</FormControl.Validation>
        ) : (
          <FormControl.Caption>The deck’s attributes as YAML (`deck:`): what the fields above leave out is edited here.</FormControl.Caption>
        )}
      </FormControl>
    </DeckSidePanel>
  );
};

export default DeckSettingsPanel;
