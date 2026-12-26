/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * *Export* and *Import*, two split buttons of the deck's toolbar.
 *
 * Export's main part downloads the whole deck's specification as YAML,
 * in a deck file (`<deck id>.deck`). Its menu has the other ways out:
 *
 * - the whole deck as JSON, as a PDF (the print view, when the host has
 *   one), or as PowerPoint (`<deck id>.pptx`: each slide the picture the
 *   video draws of it, with its speaker notes — see `pptx`);
 * - the slide on screen alone as YAML (`<deck id>-slide-<n>.slide.yaml`), as
 *   PowerPoint, or as a PNG picture.
 *
 * The YAML carries the deck's own components as code (`components`), the
 * whole deck's or, for one slide, the ones that slide names: what is
 * exported draws the same wherever it is imported. A PowerPoint or a PNG is
 * a picture of each slide, its components drawn in it.
 *
 * A host may keep a deck's components out of the spec it draws (`wholeSpec`):
 * what writes the specification (the deck as YAML or JSON, a slide as YAML)
 * and what reads a file into the deck asks for the whole deck first, and
 * says why when it cannot be had. Nothing is written without its components.
 *
 * Export is everybody's: a read-only deck is exported as well.
 *
 * Import's main part asks for a file (YAML or JSON) and replaces the whole
 * deck with it; its menu adds the slides of a deck file after the last
 * slide, adds the one slide of a slide file, or reads a PowerPoint file
 * (`.pptx`) as a deck, to replace the deck or add its slides. A file that
 * does not fit the way chosen is refused with a sentence saying why, and
 * nothing changes. Import changes the deck: without `onImport` (a read-only
 * deck) it is shown and disabled.
 *
 * @module DeckTransfer
 */

import type { JSX } from 'react';
import { useRef, useState } from 'react';
import { Text } from '@primer/react';
import {
  DownloadIcon,
  FileCodeIcon,
  FileIcon,
  FileMediaIcon,
  ImageIcon,
  UploadIcon,
} from '@primer/octicons-react';
import { SplitButton, type SplitButtonOption } from '@datalayer/primer-addons';
import type { RevealApi } from 'reveal.js';
import {
  deckFileName,
  deckFileStem,
  deckSpecText,
  importDeckContent,
  importDeckFile,
  slideFileName,
  slideFileText,
  type DeckImportWay,
} from './DeckPanels';
import { deckOfPptx, pptxOfPictures } from './pptx';
import { drawSlides, pngOf, renderSlideImage, VideoCancelled } from './video/record';
import type { DeckSpec } from './types';

/** Hand a file to the browser to download. */
export const downloadBlob = (name: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

/** Hand a text to the browser as a file to download. */
export const downloadText = (name: string, text: string, type = 'application/yaml'): void =>
  downloadBlob(name, new Blob([text], { type }));

export type DeckExportWay = 'deck' | 'json' | 'pdf' | 'pptx' | 'slide' | 'slide-pptx' | 'slide-png';

/** What Export offers: the deck as YAML first (the main part), then the rest by what they export. */
export const exportOptions = (pdf: boolean, pictures: boolean): SplitButtonOption<DeckExportWay>[] => [
  { value: 'deck', label: 'Export', icon: DownloadIcon, description: 'The whole deck, as YAML' },
  { value: 'json', label: 'JSON', icon: FileCodeIcon, description: 'The whole deck, as JSON', action: true, group: 'deck' },
  ...(pdf
    ? [{ value: 'pdf' as const, label: 'PDF', icon: FileIcon, description: 'The whole deck, printed as a PDF', action: true, group: 'deck' }]
    : []),
  ...(pictures
    ? [{ value: 'pptx' as const, label: 'PowerPoint', icon: FileMediaIcon, description: 'The whole deck as a .pptx, a picture a slide, with its notes', action: true, group: 'deck' }]
    : []),
  { value: 'slide', label: 'Current slide', icon: FileCodeIcon, description: 'This slide alone, as YAML', action: true, group: 'slide' },
  ...(pictures
    ? [
        { value: 'slide-pptx' as const, label: 'Current slide, PowerPoint', icon: FileMediaIcon, description: 'This slide alone, as a .pptx', action: true, group: 'slide' },
        { value: 'slide-png' as const, label: 'Current slide, PNG', icon: ImageIcon, description: 'This slide as a picture', action: true, group: 'slide' },
      ]
    : []),
];

export type DeckImportChoice = DeckImportWay | 'pptx-replace' | 'pptx-append';

export const IMPORT_OPTIONS: SplitButtonOption<DeckImportChoice>[] = [
  { value: 'replace', label: 'Import', icon: UploadIcon, description: 'Replace the deck with a deck file' },
  { value: 'append', label: 'Add its slides', icon: UploadIcon, description: "A deck file's slides, after the last slide", action: true, group: 'yaml' },
  { value: 'slide', label: 'Add a slide', icon: UploadIcon, description: 'A slide file, after the last slide', action: true, group: 'yaml' },
  { value: 'pptx-replace', label: 'PowerPoint', icon: FileMediaIcon, description: 'Replace the deck with a .pptx', action: true, group: 'pptx' },
  { value: 'pptx-append', label: "Add a PowerPoint's slides", icon: FileMediaIcon, description: "A .pptx's slides, after the last slide", action: true, group: 'pptx' },
];

// What the file chooser offers; a file is read by its content (YAML or JSON), whatever its name.
const SPEC_FILES = '.deck,.yaml,.yml,.json,application/yaml,text/yaml,application/json';
const PPTX_FILES = '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';

export type DeckTransferProps = {
  spec: DeckSpec;
  /** The deck's id, its files are named by (its title made a slug when absent). */
  deckId?: string;
  /** The slide on screen, 0-based. */
  index: number;
  /** Whether Export and Import are each shown. */
  exports: boolean;
  imports: boolean;
  /** Prints the deck to PDF (the host's print view). Absent, Export offers no PDF. */
  onPdf?: () => void;
  /** The deck on screen, drawn into pictures for PowerPoint and PNG. Absent, Export offers neither. */
  deck?: () => RevealApi | null;
  /** The deck after an import, and the slide to land on (0-based). Absent, Import is disabled. */
  onImport?: (spec: DeckSpec, index: number) => void;
  /** Why a file was refused, or an export failed; `undefined` when it went well. */
  onProblem: (problem: string | undefined) => void;
  /**
   * The deck with its components, when `spec` is drawn without them (see
   * `DeckEntry.loadComponents`). Awaited before the specification is written
   * to a file or a file is read into the deck: `spec` as it is on screen,
   * with the components this answers.
   */
  wholeSpec?: () => Promise<DeckSpec>;
};

export const DeckTransfer = ({
  spec,
  deckId,
  index,
  exports,
  imports,
  onPdf,
  deck,
  onImport,
  onProblem,
  wholeSpec,
}: DeckTransferProps): JSX.Element => {
  const input = useRef<HTMLInputElement>(null);
  const way = useRef<DeckImportChoice>('replace');
  // While slides are drawn for a PowerPoint or a PNG: what is being done.
  const [busy, setBusy] = useState<string>();
  const stem = deckFileStem(deckId, spec);
  const drawn = async (work: (reveal: RevealApi) => Promise<void>) => {
    const reveal = deck?.();
    if (!reveal) {
      onProblem('The deck is not on screen yet: try again once it shows.');
      return;
    }
    onProblem(undefined);
    try {
      await work(reveal);
    } catch (error) {
      if (!(error instanceof VideoCancelled)) {
        onProblem(`The export failed: ${(error as Error).message}`);
      }
    } finally {
      setBusy(undefined);
    }
  };
  // The deck on screen with its components: as it is, or with the ones the host kept aside.
  const withComponents = async (): Promise<DeckSpec> => {
    if (!wholeSpec || spec.components?.length) {
      return spec;
    }
    const { components } = await wholeSpec();
    return components?.length ? { ...spec, components } : spec;
  };
  // Write the specification to a file, once it is whole; a deck that cannot be had whole is not written.
  const written = (write: (whole: DeckSpec) => void) => {
    if (!wholeSpec || spec.components?.length) {
      write(spec);
      return;
    }
    onProblem(undefined);
    setBusy('Loading the deck’s components…');
    void withComponents()
      .then(write, (error: Error) => onProblem(`The export failed: ${error.message}`))
      .finally(() => setBusy(undefined));
  };
  const exportAs = (choice: DeckExportWay) => {
    const slide = spec.slides[index];
    switch (choice) {
      case 'deck':
        written(whole => downloadText(deckFileName(deckId, whole), deckSpecText(whole)));
        return;
      case 'json':
        written(whole => downloadText(`${stem}.deck.json`, `${JSON.stringify(whole, null, 2)}\n`, 'application/json'));
        return;
      case 'pdf':
        onPdf?.();
        return;
      case 'slide':
        if (slide) {
          written(whole => downloadText(slideFileName(deckId, whole, index + 1), slideFileText(whole, slide)));
        }
        return;
      case 'pptx':
        void drawn(async reveal => {
          const count = spec.slides.length;
          setBusy(`Drawing slide 1 of ${count}…`);
          const pictures = await drawSlides(reveal, count, new AbortController().signal, progress => {
            if (progress.phase === 'slides') {
              setBusy(`Drawing slide ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`);
            }
          });
          setBusy('Writing the PowerPoint…');
          const blob = await pptxOfPictures({
            pictures: pictures.map(picture => picture.toDataURL('image/png')),
            notes: spec.slides.map(each => each.notes),
            title: spec.deck.title,
          });
          downloadBlob(`${stem}.pptx`, blob);
        });
        return;
      case 'slide-pptx':
      case 'slide-png':
        void drawn(async reveal => {
          setBusy(`Drawing slide ${index + 1}…`);
          const picture = await renderSlideImage(reveal, index);
          if (choice === 'slide-png') {
            downloadBlob(`${stem}-slide-${index + 1}.png`, await pngOf(picture));
            return;
          }
          const blob = await pptxOfPictures({
            pictures: [picture.toDataURL('image/png')],
            notes: [slide?.notes],
            title: spec.deck.title,
          });
          downloadBlob(`${stem}-slide-${index + 1}.pptx`, blob);
        });
        return;
    }
  };
  const pick = (choice: DeckImportChoice) => {
    way.current = choice;
    if (input.current) {
      input.current.accept = choice.startsWith('pptx') ? PPTX_FILES : SPEC_FILES;
      input.current.click();
    }
  };
  const read = async (file: File) => {
    if (!onImport) {
      return;
    }
    const choice = way.current;
    // What is added is added to the whole deck: its components stay with it.
    let whole: DeckSpec;
    try {
      whole = await withComponents();
    } catch (error) {
      onProblem(`${file.name} was not imported. ${(error as Error).message}`);
      return;
    }
    let result: ReturnType<typeof importDeckFile>;
    if (choice === 'pptx-replace' || choice === 'pptx-append') {
      setBusy(`Reading ${file.name}…`);
      try {
        const content = await deckOfPptx(await file.arrayBuffer(), file.name);
        result = importDeckContent(whole, content, choice === 'pptx-replace' ? 'replace' : 'append');
      } finally {
        setBusy(undefined);
      }
    } else {
      result = importDeckFile(whole, await file.text(), choice);
    }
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
            options={exportOptions(Boolean(onPdf), Boolean(deck))}
            disabled={Boolean(busy)}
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
            disabled={!onImport || Boolean(busy)}
            onRun={pick}
            onSelect={pick}
          />
          <input
            ref={input}
            type="file"
            accept={SPEC_FILES}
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
      {busy && (
        <Text role="status" data-deck-transfer-busy="" sx={{ fontSize: 0, color: 'fg.muted', alignSelf: 'center' }}>
          {busy}
        </Text>
      )}
    </>
  );
};

export default DeckTransfer;
