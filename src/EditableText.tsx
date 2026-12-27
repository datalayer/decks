/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Inline editing of a deck's texts, on the slides themselves.
 *
 * A slide layout draws each text the spec gives as a plain string through
 * `EditableText`, with the text's path in the spec relative to where it is
 * drawn (`at`). Outside an edit scope (a reader's deck, a vignette, a print)
 * it draws exactly what `inline` would: no element of its own. Inside one
 * (`TextEditScope`, opened by `DeckView` with `editText` for the deck's owner)
 * the text is marked on hover and a double-click edits it in place: plain
 * text only, the marks (`**bold**`, `++key++`…) written out, its box where it
 * was. Enter (on a one-line text) or leaving it keeps the edit, Escape drops
 * it. A text emptied is left as it was.
 *
 * What a registered component draws is the component's: its props are not
 * texts the deck knows, and stay as they are.
 *
 * @module EditableText
 */

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type {
  CSSProperties,
  ClipboardEvent as ReactClipboardEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from 'react';
import { CollaboratorCursorLabel } from '@datalayer/primer-addons';
import { DECK_CHROME_ATTRIBUTE } from './deckChrome';
import { inline } from './inline';
import { mergeText, type SpecPath } from './textEdit';

type TextEditContext = {
  /** Where the texts drawn under this scope sit in the spec. */
  base: SpecPath;
  /** A text edited: its whole path from the deck's root, and what it says now. */
  commit: (path: SpecPath, text: string) => void;
};

const TextEdit = createContext<TextEditContext | null>(null);

/**
 * The texts of a deck edited with others: told when the person here starts
 * and stops editing one, and who else is editing which. Provided by
 * `DeckView` for a deck in a room; absent, a text is the person's alone.
 */
export type TextPresence = {
  /** The person here edits the text at `path` (from the deck's root), or none (`undefined`). */
  edit: (path: SpecPath | undefined) => void;
  /** Told when who edits what changed. */
  subscribe: (listener: () => void) => () => void;
  /** Who else is editing the text at this path (from the deck's root, joined with dots). The same object until it changes. */
  editorOf: (path: string) => { name: string; color: string } | undefined;
};

const noSubscription = (): (() => void) => () => undefined;
const noOne = (): undefined => undefined;

/** Where the name of who is editing a text sits: above its start, outside the text's flow. */
const EDITOR_LABEL: CSSProperties = {
  position: 'absolute',
  left: -2,
  bottom: '100%',
  marginBottom: 2,
  zIndex: 2,
  // A slide's own type is large and may be centred, spaced or capitalised: the name is none of it.
  fontFamily: 'var(--fontStack-system, system-ui, sans-serif)',
  fontSize: 14,
  lineHeight: '20px',
  letterSpacing: 'normal',
  textTransform: 'none',
  textAlign: 'left',
  fontStyle: 'normal',
};

export const TextPresenceContext = createContext<TextPresence | null>(null);

/**
 * The texts drawn under it are editable: `commit` is handed each edit with
 * the text's whole path (`base` and the text's own). Nested, it reaches
 * further into the spec (`at`); with no scope above it, it does nothing.
 */
export const TextEditScope = ({
  at,
  commit,
  children,
}: {
  /** The path the texts under it are relative to, from the scope above (or the root). */
  at: SpecPath;
  /** Opens editing: the edit handler. Absent, the scope above's, if any. */
  commit?: (path: SpecPath, text: string) => void;
  children?: ReactNode;
}): JSX.Element => {
  const above = useContext(TextEdit);
  const handler = commit ?? above?.commit;
  const base = above && !commit ? above.base : undefined;
  // The path's parts, not the array: a caller writes it inline.
  const where = JSON.stringify(at);
  const value = useMemo<TextEditContext | null>(
    () => (handler ? { base: [...(base ?? []), ...(JSON.parse(where) as SpecPath)], commit: handler } : null),
    [handler, base, where],
  );
  return <TextEdit.Provider value={value}>{children}</TextEdit.Provider>;
};

/** Whether the texts drawn here are editable. */
export const useTextEditable = (): boolean => useContext(TextEdit) !== null;

/** What a text edited in place answers: a one-line text has its line breaks made spaces. */
export const editedText = (raw: string, multiline: boolean): string => {
  const unified = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  return (multiline ? unified : unified.replace(/\n+/g, ' ')).trim();
};

type EditableTextProps = {
  /** The text's path from the scope it is drawn in: `'title'`, `['items', 2, 'detail']`. */
  at: string | SpecPath;
  /** The text, as the spec holds it. */
  text: string;
  /** Line breaks are part of it (a statement, a paragraph): Enter writes one. */
  multiline?: boolean;
  /** A block of its own (`div`) when what it draws is paragraphs; a `span` by default. */
  block?: boolean;
  /** What is drawn while not editing; `inline(text)` when absent. */
  children?: ReactNode;
};

/** Put the caret at the end of `element`'s text, all of it selected. */
const selectAll = (element: HTMLElement): void => {
  const selection = element.ownerDocument.defaultView?.getSelection?.();
  if (!selection || typeof element.ownerDocument.createRange !== 'function') {
    return;
  }
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
};

/** A text of the spec, drawn as it reads, and editable in place inside an edit scope. */
export const EditableText = ({ at, text, multiline = false, block = false, children }: EditableTextProps): JSX.Element => {
  const scope = useContext(TextEdit);
  const [editing, setEditing] = useState(false);
  const element = useRef<HTMLElement | null>(null);
  // Escape, then the blur that follows it, must not keep the edit.
  const cancelled = useRef(false);
  // The text as it was when the edit started: what the edit is a change of.
  const started = useRef(text);
  const shown = children ?? inline(text);
  const presence = useContext(TextPresenceContext);
  // The text's whole path, read when an edit starts: a caller writes `at` inline.
  const whole = useRef<SpecPath | undefined>(undefined);
  whole.current = scope ? [...scope.base, ...(typeof at === 'string' ? [at] : at)] : undefined;
  const tell = presence?.edit;
  useEffect(() => {
    if (!editing || !tell || !whole.current) {
      return undefined;
    }
    tell(whole.current);
    return () => tell(undefined);
  }, [editing, tell]);

  useLayoutEffect(() => {
    const node = element.current;
    if (!editing || !node) {
      return;
    }
    // Written by hand, not by React: the browser changes this text as the
    // person types, and React must not reconcile what it no longer owns.
    node.textContent = text;
    started.current = text;
    cancelled.current = false;
    node.focus();
    selectAll(node);
    // Only when editing starts: the text is the person's until they finish.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // Somebody else is editing this text: outlined in their colour, under their name.
  // Followed here, by the text itself: nothing else is redrawn when they start or stop.
  const key = whole.current?.join('.');
  const other = useSyncExternalStore<{ name: string; color: string } | undefined>(
    presence ? presence.subscribe : noSubscription,
    presence && key !== undefined ? () => presence.editorOf(key) : noOne,
    noOne,
  );

  if (!scope) {
    return <>{shown}</>;
  }
  const Tag = block ? 'div' : 'span';
  const path = [...scope.base, ...(typeof at === 'string' ? [at] : at)];

  if (!editing) {
    return (
      <Tag
        key="shown"
        className="dla-editable"
        data-deck-editable=""
        data-deck-path={path.join('.')}
        data-deck-editing-by={other?.name}
        style={
          other
            ? { outline: `2px solid ${other.color}`, outlineOffset: 2, borderRadius: 2, position: 'relative' }
            : undefined
        }
        title={other ? `${other.name} is editing this text` : 'Double-click to edit'}
        onClick={event => {
          // A text in a link (a grid cell, a feature card) is edited, not followed.
          if (event.target instanceof Element && event.target.closest('a')) {
            event.preventDefault();
          }
        }}
        onDoubleClick={event => {
          event.preventDefault();
          event.stopPropagation();
          setEditing(true);
        }}
      >
        {shown}
        {other && (
          <span aria-hidden="true" data-deck-editing-label="">
            <CollaboratorCursorLabel name={other.name} color={other.color} style={EDITOR_LABEL} />
          </span>
        )}
      </Tag>
    );
  }

  const finish = () => {
    const node = element.current;
    setEditing(false);
    if (!node || cancelled.current) {
      return;
    }
    const raw = (node as HTMLElement & { innerText?: string }).innerText ?? node.textContent ?? '';
    const written = editedText(typeof raw === 'string' ? raw : node.textContent ?? '', multiline);
    // What somebody else wrote in this text meanwhile is kept, where it is not what was rewritten here.
    const next = written ? mergeText(started.current, written, text) : written;
    if (next && next !== text) {
      scope.commit(path, next);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    // The deck's keys (the arrows, Space, the shortcuts) are not the text's.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelled.current = true;
      element.current?.blur();
      setEditing(false);
    } else if (event.key === 'Enter' && !multiline) {
      event.preventDefault();
      element.current?.blur();
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      // Save keeps the edit first: the deck it saves is the next one, on the next Save.
      event.preventDefault();
      element.current?.blur();
    }
  };
  const onPaste = (event: ReactClipboardEvent<HTMLElement>) => {
    // Text only, whatever the browser's support for `plaintext-only`.
    event.preventDefault();
    const pasted = event.clipboardData.getData('text/plain');
    const clean = multiline ? pasted : pasted.replace(/\s*\n\s*/g, ' ');
    const doc = event.currentTarget.ownerDocument;
    if (typeof doc.execCommand === 'function') {
      doc.execCommand('insertText', false, clean);
    }
  };
  return (
    <Tag
      key="editing"
      ref={(node: HTMLElement | null) => {
        element.current = node;
      }}
      className={`dla-editable dla-editable--editing${multiline ? ' dla-editable--multiline' : ''}`}
      data-deck-editable=""
      data-deck-path={path.join('.')}
      // The keys pressed here are not the deck's (`inDeckChrome`).
      {...{ [DECK_CHROME_ATTRIBUTE]: '' }}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={multiline}
      aria-label="Edit the text"
      spellCheck
      onKeyDown={onKeyDown}
      onKeyUp={event => event.stopPropagation()}
      onPaste={onPaste}
      onBlur={finish}
      onDoubleClick={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onMouseDown={event => event.stopPropagation()}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
};
