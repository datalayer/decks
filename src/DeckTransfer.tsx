/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * *Export* and *Import*, two split buttons of the deck's toolbar.
 *
 * Export's main part downloads the whole deck's specification as YAML
 * (`<deck id>.deck.yaml`); its menu downloads the slide on screen alone
 * (`<deck id>-slide-<n>.slide.yaml`). Export is everybody's: a read-only deck
 * is exported as well.
 *
 * Import's main part asks for a file (YAML or JSON) and replaces the whole
 * deck with it; its menu adds the slides of a deck file after the last
 * slide, or adds the one slide of a slide file. A file that does not fit the
 * way chosen is refused with a sentence saying why, and nothing changes.
 * Import changes the deck: without `onSpecChange` (a read-only deck) it is
 * shown and disabled.
 *
 * @module DeckTransfer
 */

import type { JSX } from 'react';
import { useRef } from 'react';
import { DownloadIcon, UploadIcon } from '@primer/octicons-react';
import { SplitButton, type SplitButtonOption } from '@datalayer/primer-addons';
import {
  deckFileName,
  deckSpecText,
  importDeckFile,
  slideFileName,
  slideSpecText,
  type DeckImportWay,
} from './DeckPanels';
import type { DeckSpec } from './types';

/** Hand a text to the browser as a file to download. */
export const downloadText = (name: string, text: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

type ExportWay = 'deck' | 'slide';

const EXPORT_OPTIONS: SplitButtonOption<ExportWay>[] = [
  { value: 'deck', label: 'Export', icon: DownloadIcon, description: 'The whole deck, as YAML' },
  { value: 'slide', label: 'Current slide', icon: DownloadIcon, description: 'This slide alone, as YAML', action: true },
];

const IMPORT_OPTIONS: SplitButtonOption<DeckImportWay>[] = [
  { value: 'replace', label: 'Import', icon: UploadIcon, description: 'Replace the deck with a deck file' },
  { value: 'append', label: 'Add its slides', icon: UploadIcon, description: "A deck file's slides, after the last slide", action: true },
  { value: 'slide', label: 'Add a slide', icon: UploadIcon, description: 'A slide file, after the last slide', action: true },
];

export type DeckTransferProps = {
  spec: DeckSpec;
  /** The deck's id, its files are named by (its title made a slug when absent). */
  deckId?: string;
  /** The slide on screen, 0-based. */
  index: number;
  /** Whether Export and Import are each shown. */
  exports: boolean;
  imports: boolean;
  /** The deck after an import, and the slide to land on (0-based). Absent, Import is disabled. */
  onImport?: (spec: DeckSpec, index: number) => void;
  /** Why a file was refused; `undefined` when a file was imported. */
  onProblem: (problem: string | undefined) => void;
};

export const DeckTransfer = ({
  spec,
  deckId,
  index,
  exports,
  imports,
  onImport,
  onProblem,
}: DeckTransferProps): JSX.Element => {
  const input = useRef<HTMLInputElement>(null);
  const way = useRef<DeckImportWay>('replace');
  const exportAs = (choice: ExportWay) => {
    if (choice === 'deck') {
      downloadText(deckFileName(deckId, spec), deckSpecText(spec));
      return;
    }
    const slide = spec.slides[index];
    if (slide) {
      downloadText(slideFileName(deckId, spec, index + 1), slideSpecText(slide));
    }
  };
  const pick = (choice: DeckImportWay) => {
    way.current = choice;
    input.current?.click();
  };
  const read = async (file: File) => {
    if (!onImport) {
      return;
    }
    const result = importDeckFile(spec, await file.text(), way.current);
    if ('problem' in result) {
      onProblem(`${file.name} was not imported. ${result.problem}`);
      return;
    }
    onProblem(undefined);
    onImport(result.spec, result.index);
  };
  return (
    <>
      {exports && (
        <span data-deck-export="">
          <SplitButton
            aria-label="Export"
            menuLabel="Export options"
            options={EXPORT_OPTIONS}
            onRun={exportAs}
            onSelect={exportAs}
          />
        </span>
      )}
      {imports && (
        <span data-deck-import="" title={onImport ? undefined : 'This deck is read only'}>
          <SplitButton
            aria-label="Import"
            menuLabel="Import options"
            options={IMPORT_OPTIONS}
            disabled={!onImport}
            onRun={pick}
            onSelect={pick}
          />
          <input
            ref={input}
            type="file"
            accept=".yaml,.yml,.json,application/yaml,text/yaml,application/json"
            hidden
            data-deck-import-file=""
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              // The same file may be picked again: the next change is a change.
              event.currentTarget.value = '';
              if (file) {
                void read(file);
              }
            }}
          />
        </span>
      )}
    </>
  );
};

export default DeckTransfer;
