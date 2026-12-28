/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The editor of a deck, as one component: the slides as they will be shown
 * (`DeckView`, the deck its owner's: Appearance, Template, Layout, Edit slide
 * and the slide sorter), the specification behind them as text, undo and
 * redo, validation before every save, and Save.
 *
 * It needs no backend. Three ways to give it a deck:
 *
 * - **controlled**: `value` and `onChange`, the host holding the deck (a
 *   store an agent also writes to, say);
 * - **uncontrolled**: `defaultValue`, the editor holding it;
 * - **a store**: `store`, an object that loads the deck and saves it
 *   (`memoryDeckStore`, `localStorageDeckStore`, or the host's own).
 *
 * Saving is the host's: `onSave` (or the store's `save`) is handed a deck
 * that passed validation. Without either there is no Save button, and
 * `onChange` is the whole story. Datalayer as the backend is the same
 * component under `@datalayer/decks/datalayer`.
 *
 * The *Components* tab holds the React components the deck carries as code
 * (`DeckComponentsPanel`): each as its code and as a live preview, added,
 * renamed, removed and put on a slide there.
 *
 * The *Specification* tab shows the deck as text (`specText`: JSON unless the
 * host gives a format) in a plain text area, or in the host's code editor
 * (`SpecEditor`). Its text is kept across tabs; leaving the tab applies it, so
 * the *Slides* tab draws what was written; a deck that changes under an
 * edited text is noted, never typed over.
 *
 * @module editor/DeckEditor
 */

import { DeckSaveFailure } from '../DeckSaveFailure';
import type { ComponentType, JSX, KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Button, Flash, IconButton, SegmentedControl, Spinner, Text } from '@primer/react';
import { Box } from '@datalayer/primer-addons';
import { ReplyIcon } from '@primer/octicons-react';
import { DeckView } from '../DeckView';
import { DECK_CONTROLS, READER_DECK_CONTROLS, type DeckControl } from '../deckControls';
import type { DeckVideoPublisher } from '../video/DeckVideoPanel';
import { validateDeckSpec, type DeckIssue } from '../validation';
import type { DeckSpec } from '../types';
import { JSON_SPEC_TEXT, validateDeckText, type DeckSpecText } from './specText';
import type { DeckStore } from './stores';
import type { DeckComponentOrder } from '../deckComponents/scope';
import type { DeckToolbarItem } from '../toolbar/types';
import { DeckComponentsPanel, PlainCodeEditor } from './DeckComponentsPanel';
import { useDeckCollaboration } from '../collab/react';
import { DeckCollaborators } from '../collab/DeckCollaborators';
import type { DeckCollaborationSource, DeckRoom } from '../collab/presence';

/** The tabs of the editor. */
export type DeckEditorPane = 'slides' | 'spec' | 'components';

/** What the editor tells its host as it changes, for a header that shows it. */
export type DeckEditorState = {
  /** The deck on screen, or the text of its specification, is not what was last saved. */
  dirty: boolean;
  /** A save is under way. */
  saving: boolean;
  pane: DeckEditorPane;
  /** How many slides the deck has. */
  slides: number;
  canUndo: boolean;
  canRedo: boolean;
};

/** Something to tell the person: a save done, a save refused. */
export type DeckEditorNotice = { message: string; variant: 'success' | 'error' };

/** What the host may ask of the editor (its `ref`). */
export type DeckEditorHandle = {
  /**
   * Validate and save. `fromText` (the default) takes the *Specification*
   * tab's text first when it holds edits: what a person pressing Save is
   * looking at. An agent that edited the deck saves the deck: `fromText:
   * false`. Answers whether the deck was saved; rejects when `onSave` does.
   */
  save: (options?: { fromText?: boolean }) => Promise<boolean>;
  /** The deck on screen. */
  spec: () => DeckSpec;
  undo: () => void;
  redo: () => void;
  showPane: (pane: DeckEditorPane) => void;
};

/** What a code editor is given: for the *Specification* tab's text, and for a component's code (`tsx`). */
export type DeckSpecEditorProps = {
  value: string;
  onChange: (text: string) => void;
  /** `json`, `yaml`: the format's name; `tsx` for a component's code. */
  language: string;
  ariaLabel: string;
  readOnly: boolean;
};

export type DeckEditorProps = {
  /** The deck, held by the host. With it, `onChange` is how the deck changes. */
  value?: DeckSpec;
  /** The deck to start from, held by the editor. */
  defaultValue?: DeckSpec;
  /** Where the deck is loaded from and saved to, in place of `value` or `defaultValue`. */
  store?: DeckStore;
  /** The deck changed: an edit, an undo, the text applied. */
  onChange?: (spec: DeckSpec) => void;
  /**
   * The deck as it was last saved, when the host knows (it loaded it): what
   * "unsaved changes" is measured against. Absent, the deck the editor
   * started from, then each deck it saved.
   */
  savedValue?: DeckSpec;
  /** Save a deck that passed validation. Absent (and no `store`), there is no Save button. */
  onSave?: (spec: DeckSpec) => Promise<void> | void;
  /**
   * Leave the Save button out of the editor's bar: the host shows its own, in
   * its header say, on `onStateChange` and the handle's `save`. Ctrl+S still saves.
   */
  hideSave?: boolean;
  /** Whether the thumbnails start open, until this browser chooses (`DeckView`'s `thumbnailsOpen`); they do when absent. */
  thumbnailsOpen?: boolean;
  /** The deck's buttons show their mark alone (`DeckView`'s `markControls`): for a host whose pane is narrow. */
  markControls?: boolean;
  /** Show the deck and its specification, and change neither. */
  readOnly?: boolean;
  /** The slide to show, 1-based, when the host holds it. */
  slide?: number;
  onSlideChange?: (slide: number) => void;
  /** The deck's buttons (`DeckView`'s `controls`): every one, or a reader's when `readOnly`. */
  controls?: readonly DeckControl[];
  /** The deck's identity in this browser (`DeckView`'s `deckKey`). */
  deckKey?: string;
  /** Where the deck prints itself (`DeckView`'s `printPath`). */
  printPath?: string;
  /**
   * Whose component draws a name both the deck and the host have, on the
   * *Slides* tab (`DeckView`'s `componentOrder`). The *Components* tab always
   * previews the deck's own code, in its frame.
   */
  componentOrder?: DeckComponentOrder;
  /** The toolbar's items on the *Slides* tab (`DeckView`'s `toolbar`): the engine's own when absent. */
  toolbar?: readonly DeckToolbarItem[];
  videoPublisher?: DeckVideoPublisher;
  /** The format of the *Specification* tab: JSON when absent. */
  specText?: DeckSpecText;
  /** A code editor for the *Specification* tab and for a component's code: a plain text area when absent. */
  SpecEditor?: ComponentType<DeckSpecEditorProps>;
  /** Drawn between the editor's bar and the deck, on the *Slides* tab. */
  aboveDeck?: ReactNode;
  /** More actions at the end of the editor's bar. */
  actions?: ReactNode;
  /** Told what to say to the person. Absent, the editor says it in its bar. */
  onNotice?: (notice: DeckEditorNotice) => void;
  onStateChange?: (state: DeckEditorState) => void;
  /**
   * The slides' texts are edited in place on the *Slides* tab (`DeckView`'s
   * `editText`): a double-click on a text, Enter or a click away to keep it.
   * Each edit is a change of the deck like any other: undone, marked
   * unsaved, saved by Save. Never when `readOnly`.
   */
  editText?: boolean;
  /**
   * The deck edited with others: a room of `@datalayer/loro-sync` the host
   * joined (`joinRoom({ kind: 'deck', … })`, which the host closes), or what
   * it takes to join one (`{ url, id, token, user }`: joined when the editor
   * mounts, one websocket, closed when it goes; `deckRoomOptionsOf` makes it
   * from a door's answer). Absent, the deck is the person's alone.
   *
   * The deck is then the room's: every change goes into it as the few
   * operations that make it, what the others change shows as it arrives,
   * undo and redo are the person's own changes only, and nothing is saved
   * from here (the room keeps the deck): `onSave`, `store` and `savedValue`
   * are left aside. `value` or `defaultValue` is the deck an empty room
   * starts from. The people on the deck are in the editor's header, a press
   * on one going to their slide; a room the server says may only be viewed
   * makes the editor read only.
   */
  collaboration?: DeckCollaborationSource;
};

/** A deck's history held elsewhere than in the editor: a room's. */
type DeckHistory = { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };

/** How long edits made in a row count as one step of undo: typing in a field is one step. */
const UNDO_COALESCE_MS = 700;
/** How many steps back the editor remembers. */
const UNDO_DEPTH = 100;
/** A grid of one column that takes the width it is given, whatever it holds. */
const ONE_COLUMN = 'minmax(0, 1fr)';

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * What a validation found, errors first: a refusal when there are errors (the
 * deck is not saved until they are fixed), a note when there are only
 * warnings (the deck names something this host has not registered, and it
 * saves). Nothing when there is nothing.
 */
export const DeckIssuesList = ({ issues }: { issues: DeckIssue[] }): JSX.Element | null => {
  if (issues.length === 0) {
    return null;
  }
  const errors = issues.filter(issue => issue.severity !== 'warning').length;
  const warnings = issues.length - errors;
  return (
    <Flash variant={errors > 0 ? 'danger' : 'warning'} data-deck-issues="">
      <Text as="p" sx={{ m: 0, mb: 1, fontWeight: 'semibold' }}>
        {errors > 0
          ? `${plural(errors, 'error')}${warnings ? ` and ${plural(warnings, 'warning')}` : ''}: fix the errors to save.`
          : `${plural(warnings, 'warning')}: the deck can still be saved.`}
      </Text>
      <Box as="ul" m={0} pl={3} fontSize={1}>
        {issues.map(issue => (
          <li key={`${issue.where}-${issue.message}`}>
            <Text sx={{ fontFamily: 'mono' }}>{issue.where}</Text>: {issue.message}
            {issue.severity === 'warning' ? ' (warning)' : ''}
          </li>
        ))}
      </Box>
    </Flash>
  );
};

/** Whether a key was pressed where text is typed: undo there is the field's own. */
const inTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);

type HeldDeckEditorProps = Omit<DeckEditorProps, 'store' | 'defaultValue' | 'collaboration'> & {
  initial: DeckSpec;
  /** The room the deck is in, joined. */
  collaboration?: DeckRoom;
  handle: Ref<DeckEditorHandle>;
  /** The history of a deck in a room, in place of the editor's own. */
  history?: DeckHistory;
};

/** The editor over a deck that is there: given, or loaded from the store. */
const HeldDeckEditor = ({
  value,
  initial,
  onChange,
  savedValue,
  onSave,
  hideSave = false,
  thumbnailsOpen,
  markControls,
  readOnly = false,
  slide,
  onSlideChange,
  controls,
  deckKey,
  printPath,
  componentOrder,
  toolbar,
  videoPublisher,
  specText = JSON_SPEC_TEXT,
  SpecEditor = PlainCodeEditor,
  aboveDeck,
  actions,
  onNotice,
  onStateChange,
  editText = false,
  handle,
  history,
  collaboration,
}: HeldDeckEditorProps): JSX.Element => {
  // The deck: the host's when it holds it, the editor's otherwise.
  const [held, setHeld] = useState<DeckSpec>(initial);
  const spec = value ?? held;
  const specRef = useRef(spec);

  /*
   * Undo and redo: the decks before and after the one on screen. Every change
   * of the deck is a step, whoever made it (a panel, the slide sorter, the
   * text applied, an agent writing to the host's store), except the ones undo
   * and redo make themselves. Changes in a row are one step, so a word typed
   * in a field is undone whole.
   */
  const past = useRef<DeckSpec[]>([]);
  const future = useRef<DeckSpec[]>([]);
  const travelling = useRef(false);
  const lastChange = useRef(0);
  const [, setHistoryTick] = useState(0);
  if (spec !== specRef.current) {
    if (history) {
      // A deck in a room: its history is the room's, each person's own changes.
    } else if (travelling.current) {
      travelling.current = false;
    } else {
      const now = Date.now();
      if (now - lastChange.current > UNDO_COALESCE_MS || past.current.length === 0) {
        past.current = [...past.current.slice(-(UNDO_DEPTH - 1)), specRef.current];
      }
      lastChange.current = now;
      future.current = [];
    }
    specRef.current = spec;
  }

  const change = useCallback(
    (next: DeckSpec) => {
      if (value === undefined) {
        setHeld(next);
      }
      onChange?.(next);
    },
    [value, onChange],
  );
  const travel = useCallback(
    (from: { current: DeckSpec[] }, to: { current: DeckSpec[] }) => {
      const target = from.current[from.current.length - 1];
      if (!target || readOnly) {
        return;
      }
      from.current = from.current.slice(0, -1);
      to.current = [...to.current, specRef.current];
      travelling.current = true;
      // The next edit after an undo is a step of its own.
      lastChange.current = 0;
      change(target);
      setHistoryTick(tick => tick + 1);
    },
    [change, readOnly],
  );
  const roomUndo = history?.undo;
  const roomRedo = history?.redo;
  const undo = useCallback(() => (roomUndo ? roomUndo() : travel(past, future)), [travel, roomUndo]);
  const redo = useCallback(() => (roomRedo ? roomRedo() : travel(future, past)), [travel, roomRedo]);

  // What "saved" means: the host's word for it, or what this editor last saved.
  const [savedHere, setSavedHere] = useState<DeckSpec>(initial);
  const saved = savedValue ?? savedHere;

  /*
   * The Specification tab's text, kept here rather than in the editor that
   * shows it, so it outlives the tab. `sourceBase` is the deck it was last
   * written from: the text is edited while the two differ.
   */
  const [source, setSource] = useState(() => specText.stringify(spec));
  const [sourceBase, setSourceBase] = useState(source);
  const sourceEdited = source !== sourceBase;
  /** The deck changed under the text while it was being edited. */
  const [sourceStale, setSourceStale] = useState(false);
  const [issues, setIssues] = useState<DeckIssue[]>([]);
  const [pane, setPane] = useState<DeckEditorPane>('slides');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<DeckEditorNotice | undefined>();
  const tell = useCallback(
    (next: DeckEditorNotice) => {
      if (onNotice) {
        onNotice(next);
      } else {
        setNotice(next);
      }
    },
    [onNotice],
  );

  // The slide on screen, kept across the tabs: the deck is mounted afresh on the way back.
  const [at, setAt] = useState(slide ?? 1);
  const shownSlide = slide ?? at;
  const moved = useCallback(
    (next: number) => {
      setAt(next);
      onSlideChange?.(next);
    },
    [onSlideChange],
  );

  /*
   * The text follows the deck, unless somebody is editing it. Then their text
   * stays and the change is noted: retyping it would lose what they wrote.
   * The one change that is theirs is the text they applied themselves, which
   * the deck now is, so it becomes the base as written.
   */
  const appliedText = useRef<string | undefined>(undefined);
  const sourceEditedRef = useRef(sourceEdited);
  sourceEditedRef.current = sourceEdited;
  const firstDeck = useRef(true);
  useEffect(() => {
    if (firstDeck.current) {
      firstDeck.current = false;
      return;
    }
    if (appliedText.current !== undefined) {
      setSourceBase(appliedText.current);
      appliedText.current = undefined;
      setSourceStale(false);
      return;
    }
    if (sourceEditedRef.current) {
      setSourceStale(true);
      return;
    }
    const text = specText.stringify(spec);
    setSource(text);
    setSourceBase(text);
    setSourceStale(false);
  }, [spec, specText]);

  /**
   * The text, into the deck. Applied whenever it is a deck at all, even one
   * with errors, so the Slides tab shows what was written, the renderer
   * listing what is wrong with it. Saving is what the errors stop.
   */
  const applySource = useCallback((): ReturnType<typeof validateDeckSpec> => {
    const result = validateDeckText(source, specText);
    if (result.spec && !readOnly) {
      appliedText.current = source;
      change(result.spec);
    }
    return result;
  }, [source, specText, readOnly, change]);

  /** Leaving the Specification tab applies its text, so the Slides tab draws it. */
  const showPane = useCallback(
    (next: DeckEditorPane) => {
      if (next === pane) {
        return;
      }
      if (pane === 'spec' && sourceEdited) {
        setIssues(applySource().issues);
      }
      setPane(next);
    },
    [pane, sourceEdited, applySource],
  );

  const revertSource = () => {
    const text = specText.stringify(spec);
    setSource(text);
    setSourceBase(text);
    setSourceStale(false);
    setIssues([]);
  };

  /** Validate, report, and only then save. Errors stop the save; warnings do not. */
  const save = useCallback(
    async ({ fromText = true }: { fromText?: boolean } = {}): Promise<boolean> => {
      if (!onSave || readOnly) {
        return false;
      }
      let candidate: unknown = specRef.current;
      if (fromText && sourceEditedRef.current) {
        const applied = applySource();
        if (!applied.spec) {
          setIssues(applied.issues);
          tell({ message: 'The deck was not saved: its specification is not a deck yet.', variant: 'error' });
          return false;
        }
        candidate = applied.spec;
      }
      const result = validateDeckSpec(candidate);
      setIssues(result.issues);
      if (!result.valid || !result.spec) {
        const errors = result.issues.filter(issue => issue.severity !== 'warning').length;
        tell({ message: `The deck was not saved: ${plural(errors, 'issue')} to fix first.`, variant: 'error' });
        return false;
      }
      setSaving(true);
      try {
        await onSave(result.spec);
        // What is on screen is what was saved: the text applied, or the deck as it was.
        setSavedHere(candidate as DeckSpec);
        tell({ message: 'Deck saved.', variant: 'success' });
        return true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        tell({ message: `Unable to save the deck: ${reason}`, variant: 'error' });
        throw error;
      } finally {
        setSaving(false);
      }
    },
    [onSave, readOnly, applySource, tell],
  );

  // What was saved is the deck the text was applied as, once it is the deck on screen.
  const dirty = !readOnly && (spec !== saved || sourceEdited);
  const canUndo = !readOnly && (history ? history.canUndo : past.current.length > 0);
  const canRedo = !readOnly && (history ? history.canRedo : future.current.length > 0);

  useImperativeHandle(handle, () => ({ save, spec: () => specRef.current, undo, redo, showPane }), [
    save,
    undo,
    redo,
    showPane,
  ]);

  const slides = spec.slides.length;
  useEffect(() => {
    onStateChange?.({ dirty, saving, pane, slides, canUndo, canRedo });
  }, [onStateChange, dirty, saving, pane, slides, canUndo, canRedo]);

  // Ctrl+S / Cmd+S saves, wherever the focus is: the page has one deck to save.
  useEffect(() => {
    if (!onSave || readOnly) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save().catch(() => undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSave, readOnly, save]);

  // Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) in the editor, outside a text field.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (readOnly || !(event.metaKey || event.ctrlKey) || event.altKey || inTextField(event.target)) {
      return;
    }
    const pressed = event.key.toLowerCase();
    if (pressed === 'z' || pressed === 'y') {
      event.preventDefault();
      if (pressed === 'y' || event.shiftKey) {
        redo();
      } else {
        undo();
      }
    }
  };

  const saveButton = onSave && !readOnly && !hideSave && (
    <Button
      size="small"
      variant={dirty ? 'primary' : 'default'}
      disabled={!dirty || saving}
      onClick={() => void save().catch(() => undefined)}
      data-deck-save=""
    >
      {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}
    </Button>
  );

  const shownControls = controls ?? (readOnly ? READER_DECK_CONTROLS : DECK_CONTROLS);
  const specLabel = useMemo(() => `Deck specification (${specText.language.toUpperCase()})`, [specText.language]);

  return (
    // One column no wider than the host gives: a grid's own column would grow
    // to the widest thing in the deck and scroll the host sideways.
    <Box display="grid" gap={2} data-deck-editor="" onKeyDown={onKeyDown} sx={{ gridTemplateColumns: ONE_COLUMN }}>
      <Box role="toolbar" aria-label="Deck editor" display="flex" alignItems="center" gap={2} sx={{ flexWrap: 'wrap' }}>
        <SegmentedControl aria-label="Deck pane" size="small">
          <SegmentedControl.Button selected={pane === 'slides'} onClick={() => showPane('slides')}>
            Slides
          </SegmentedControl.Button>
          <SegmentedControl.Button selected={pane === 'components'} onClick={() => showPane('components')}>
            Components
          </SegmentedControl.Button>
          <SegmentedControl.Button selected={pane === 'spec'} onClick={() => showPane('spec')}>
            Specification
          </SegmentedControl.Button>
        </SegmentedControl>
        {!readOnly && (
          <>
            <IconButton
              icon={ReplyIcon}
              aria-label="Undo"
              size="small"
              variant="invisible"
              disabled={!canUndo}
              onClick={undo}
              data-deck-undo=""
            />
            <IconButton
              // The same arrow, mirrored: octicons have no redo of their own.
              icon={ReplyIcon}
              aria-label="Redo"
              size="small"
              variant="invisible"
              disabled={!canRedo}
              onClick={redo}
              data-deck-redo=""
              sx={{ svg: { transform: 'scaleX(-1)' } }}
            />
          </>
        )}
        <Text sx={{ fontSize: 0, color: 'fg.muted' }} data-deck-count="">
          {plural(slides, 'slide')}
          {dirty ? ' · unsaved changes' : ''}
        </Text>
        <Box flex={1} />
        {/* Who else is on the deck: a press goes to their slide, on the Slides tab. */}
        {collaboration && (
          <DeckCollaborators
            room={collaboration}
            onGo={index => {
              moved(index + 1);
              setPane('slides');
            }}
          />
        )}
        {!onNotice && (
          <Text
            role="status"
            aria-live="polite"
            data-deck-notice={notice?.variant}
            sx={{ fontSize: 0, color: notice?.variant === 'error' ? 'danger.fg' : 'success.fg' }}
          >
            {notice?.message}
          </Text>
        )}
        {/* A save that failed, said in a panel too, with a way to try again. */}
        {!onNotice && (
          <DeckSaveFailure
            error={notice?.variant === 'error' ? notice.message : undefined}
            onRetry={() => void save().catch(() => undefined)}
          />
        )}
        {saveButton}
        {actions}
      </Box>
      {/* The deck is mounted only on its tab, so it opens at the slide that was
          showing, at its real size: a deck kept behind `display: none` measured
          itself at nothing and came back wherever Reveal left it. */}
      {pane === 'slides' ? (
        <Box display="grid" gap={2} sx={{ gridTemplateColumns: ONE_COLUMN }}>
          <DeckIssuesList issues={issues} />
          {aboveDeck}
          <DeckView
            spec={spec}
            controls={shownControls}
            onSpecChange={readOnly ? undefined : change}
            deckKey={deckKey}
            printPath={printPath}
            componentOrder={componentOrder}
            toolbar={toolbar}
            // An editor is often a narrow pane (a file's tab beside a side bar):
            // every button stays in reach, on a second line where it must.
            wrapControls
            markControls={markControls}
            thumbnailsOpen={thumbnailsOpen}
            slide={shownSlide}
            onSlideChange={moved}
            videoPublisher={videoPublisher}
            editText={editText && !readOnly}
            collaboration={collaboration}
            // In the editor's own header, above: on every tab.
            collaborators={false}
          />
        </Box>
      ) : pane === 'components' ? (
        <Box display="grid" gap={2}>
          <DeckIssuesList issues={issues.filter(issue => issue.where.startsWith('components'))} />
          <DeckComponentsPanel
            spec={spec}
            onChange={readOnly ? undefined : change}
            slide={shownSlide - 1}
            onInserted={index => {
              // The slide that draws the component, on the Slides tab.
              moved(index + 1);
              setPane('slides');
            }}
            CodeEditor={SpecEditor}
          />
        </Box>
      ) : (
        <Box display="grid" gap={2}>
          {!readOnly && (
            <Box display="flex" alignItems="center" gap={2}>
              <Button size="small" variant="invisible" disabled={!sourceEdited} onClick={revertSource} data-deck-revert="">
                Revert
              </Button>
              <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
                {sourceEdited
                  ? `Edited: the Slides tab shows it${onSave ? '; Save checks it first' : ''}.`
                  : 'The specification of the deck on the Slides tab.'}
              </Text>
            </Box>
          )}
          {sourceStale ? (
            <Flash variant="warning" data-deck-stale="">
              The deck changed while you were editing this text. Revert to see it, or keep writing: your text is what
              {onSave ? ' Save uses.' : ' the Slides tab shows.'}
            </Flash>
          ) : null}
          <DeckIssuesList issues={issues} />
          <SpecEditor
            value={source}
            onChange={setSource}
            language={specText.language}
            ariaLabel={specLabel}
            readOnly={readOnly}
          />
        </Box>
      )}
    </Box>
  );
};

/** The editor over a store: the deck loaded, then edited, and saved back through it. */
const StoredDeckEditor = ({
  store,
  handle,
  ...props
}: Omit<DeckEditorProps, 'defaultValue' | 'collaboration'> & { store: DeckStore; handle: Ref<DeckEditorHandle> }): JSX.Element => {
  const [loaded, setLoaded] = useState<{ store: DeckStore; spec: DeckSpec } | undefined>();
  const [failure, setFailure] = useState<string | undefined>();
  useEffect(() => {
    let current = true;
    setFailure(undefined);
    Promise.resolve()
      .then(() => store.load())
      .then(spec => {
        if (current) {
          setLoaded({ store, spec });
        }
      })
      .catch(error => {
        if (current) {
          setFailure(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      current = false;
    };
  }, [store]);
  const onSave = useCallback((spec: DeckSpec) => store.save(spec), [store]);
  if (failure) {
    return <Flash variant="danger">Unable to load the deck: {failure}</Flash>;
  }
  if (!loaded || loaded.store !== store) {
    return (
      <Box display="flex" justifyContent="center" py={6} aria-busy="true">
        <Spinner srText="Loading the deck" />
      </Box>
    );
  }
  return <HeldDeckEditor {...props} handle={handle} initial={loaded.spec} onSave={props.onSave ?? onSave} />;
};

/** The editor over a deck in a room: the deck is the room's, and so is its history. */
const RoomDeckEditor = ({
  room,
  seed,
  handle,
  onChange,
  readOnly,
  ...props
}: Omit<DeckEditorProps, 'store' | 'defaultValue' | 'value' | 'onSave' | 'savedValue' | 'collaboration'> & {
  room: DeckCollaborationSource;
  seed?: DeckSpec;
  handle: Ref<DeckEditorHandle>;
}): JSX.Element => {
  // The room joined here when the host gave what it takes rather than a room: one websocket for the deck.
  const deck = useDeckCollaboration(room, { seed });
  const { spec, change } = deck;
  const changed = useCallback((next: DeckSpec) => onChange?.(change(next)), [change, onChange]);
  if (deck.problem && !spec) {
    return (
      <Flash variant="danger" data-deck-room-problem="">
        This deck's room could not be joined: {deck.problem}
      </Flash>
    );
  }
  if (!spec) {
    return (
      <Box display="flex" justifyContent="center" py={6} aria-busy="true" data-deck-joining="">
        <Spinner srText="Joining the deck" />
      </Box>
    );
  }
  return (
    <HeldDeckEditor
      {...props}
      handle={handle}
      initial={spec}
      value={spec}
      // What is on screen is what the room holds: there is nothing to save.
      savedValue={spec}
      onChange={changed}
      // A room that closed for good keeps its deck on screen, to read: a change would go nowhere.
      readOnly={readOnly || deck.readOnly || Boolean(deck.problem)}
      history={deck}
      collaboration={deck.room}
    />
  );
};

/**
 * The editor of a deck. See the module's notes for the three ways to give it
 * one; `value`, `defaultValue` or `store`, and it refuses to draw without any.
 * With `collaboration` the deck is the room's.
 */
export const DeckEditor = forwardRef<DeckEditorHandle, DeckEditorProps>(
  ({ store, defaultValue, collaboration, ...props }, handle): JSX.Element => {
    if (collaboration) {
      const { value, onSave: _onSave, savedValue: _savedValue, ...rest } = props;
      return <RoomDeckEditor {...rest} room={collaboration} seed={value ?? defaultValue} handle={handle} />;
    }
    if (store) {
      return <StoredDeckEditor store={store} handle={handle} {...props} />;
    }
    const initial = props.value ?? defaultValue;
    if (!initial) {
      throw new Error('DeckEditor needs a deck: `value`, `defaultValue` or `store`.');
    }
    return <HeldDeckEditor {...props} handle={handle} initial={initial} />;
  },
);
DeckEditor.displayName = 'DeckEditor';

export default DeckEditor;
