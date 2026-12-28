/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The binding of a deck to a Loro document: the deck in memory is a plain,
 * immutable `DeckSpec`; in the room it is a tree of slides whose texts merge.
 *
 * ## The schema (kind `deck`, schema 1)
 *
 * Three root containers:
 *
 * - `meta`, a LoroMap: `{ kind: 'deck', schema: 1 }`, written by whoever
 *   seeds the room.
 * - `deck`, a LoroTree with fractional indexes. It has one root node: the
 *   deck. Two people who seed one empty room in the same instant each make a
 *   root; the deck is then the root with the lowest id (lowest peer, then
 *   lowest counter), the same for everybody, and the others are ignored by
 *   every reader and deleted by whoever may write. Slides are never doubled.
 *   - The root node's data map has one key, `deck`: the deck's meta
 *     (`DeckSpec.deck`), encoded by the rule below.
 *   - The root's children are the slides, in the deck's order. A slide's data
 *     map is the slide (`SlideSpec`) encoded by the rule below, key by key:
 *     `type`, `title`, `items`… Its `id` is a plain string, mandatory and
 *     unique in the deck. Slides have no children.
 * - `components`, a LoroMap: one entry per component the deck carries, keyed
 *   by the component's name. Each entry is a LoroMap: the component
 *   (`DeckComponentSpec`: `name`, `code`, `description`, `props`) encoded by
 *   the rule below, and `order`, a number: components read in ascending
 *   `order`, then by name. `order` is not part of the component.
 *
 * The encoding rule, for a value held under a key (an element of an array is
 * held under the key of its array):
 *
 * | value                                             | stored as                          |
 * | ------------------------------------------------- | ---------------------------------- |
 * | anything under `props`, `visualProps` or `config` | a plain JSON value, whole          |
 * | a string under one of `TEXT_KEYS`                 | a LoroText (plain, no marks)       |
 * | an object                                         | a LoroMap, each property by this rule |
 * | an array                                          | a LoroMovableList, each element by this rule |
 * | any other string, a number, a boolean, `null`     | a plain value                      |
 * | `undefined`                                       | no key                             |
 *
 * Reading needs no key list: the deep JSON of a data map (`toJSON()`) is the
 * slide. Writing does: a text written as a plain string under a text key is
 * read correctly, and replaced by a LoroText the next time this binding
 * changes it, but two people typing in it do not merge until then.
 *
 * What merges: slides inserted, moved and removed concurrently (the tree);
 * different keys of one slide, and different elements of one of its arrays
 * (maps, and list elements addressed by their container); typing in one text
 * (LoroText). Two writes of one plain value: the last one wins.
 *
 * ## The binding
 *
 * - **Local to Loro.** `apply(prev, next)` turns a whole-deck change into the
 *   few operations that make it: slides are compared by identity first (an
 *   untouched slide costs one comparison), then by id (insert, delete, move),
 *   and a changed slide is walked only where its objects differ, down to a
 *   splice of the text that changed. One Loro commit per call, none for a
 *   deck that did not change.
 * - **Loro to local.** Any other change of the document (an update imported
 *   from a peer, an undo) is projected into a new `DeckSpec` that shares
 *   everything that did not change: an untouched slide keeps its identity.
 * - **History.** Undo and redo are Loro's `UndoManager`: each peer undoes its
 *   own changes only, whatever arrived from the others meanwhile.
 *
 * @module collab/binding
 */

import {
  LoroMap,
  LoroMovableList,
  LoroText,
  UndoManager,
  type LoroDoc,
  type LoroEventBatch,
  type LoroTree,
  type LoroTreeNode,
  type TreeID,
} from 'loro-crdt';
import { newSlideId } from '../slideId';
import { mergeText } from '../textEdit';
import type { DeckComponentSpec, DeckMeta, DeckSpec, SlideSpec } from '../types';

/** The kind of a deck's room, as its `meta` map says it. */
export const DECK_KIND = 'deck';
/** The version of the schema this binding reads and writes. */
export const DECK_SCHEMA = 1;
/** The root containers of a deck's document. */
export const DECK_META = 'meta';
export const DECK_TREE = 'deck';
export const DECK_COMPONENTS = 'components';

/** The origin of the binding's own commits: what it does not project back. */
export const DECK_LOCAL_ORIGIN = 'deck-local';
/** The origin of the commit that seeds an empty room: never undone. */
export const DECK_SEED_ORIGIN = 'deck-seed';

/** The keys whose value is a component's or Reveal's: stored whole, never merged inside. */
export const OPAQUE_KEYS: ReadonlySet<string> = new Set(['props', 'visualProps', 'config']);

/**
 * The keys whose strings are prose people type: stored as LoroText so that
 * two people typing in one merge. Every other string (a type, a layout, an
 * address, an icon's name) is a plain value: two writes of it must not be
 * interleaved letter by letter.
 */
export const TEXT_KEYS: ReadonlySet<string> = new Set([
  'title',
  'subtitle',
  'description',
  'notes',
  'meta',
  'statement',
  'attribution',
  'content',
  'heading',
  'items',
  'steps',
  'line',
  'detail',
  'label',
  'value',
  'caption',
  'quote',
  'author',
  'role',
  'text',
  'footnote',
  'coreTitle',
  'coreDetail',
  'channels',
  'kicker',
  'body',
  'tag',
  'status',
  'when',
  'marker',
  'cta',
  'contact',
  'code',
  'diagram',
  'columns',
  'values',
  'alt',
  'display',
  'note',
]);

type Json = unknown;
type Obj = Record<string, Json>;
type Container = LoroMap | LoroMovableList | LoroText;

const isObject = (value: Json): value is Obj =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

type Kind = 'opaque' | 'text' | 'list' | 'map' | 'value';

const kindOf = (key: string, value: Json): Kind => {
  if (OPAQUE_KEYS.has(key)) {
    return 'opaque';
  }
  if (typeof value === 'string') {
    return TEXT_KEYS.has(key) ? 'text' : 'value';
  }
  if (Array.isArray(value)) {
    return 'list';
  }
  return isObject(value) ? 'map' : 'value';
};

const deepEqual = (a: Json, b: Json): boolean => {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((each, at) => deepEqual(each, b[at]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a).filter(key => a[key] !== undefined);
    return (
      keys.length === Object.keys(b).filter(key => b[key] !== undefined).length &&
      keys.every(key => deepEqual(a[key], b[key]))
    );
  }
  return false;
};

/**
 * `next`, built from as much of `prev` as says the same: what did not change
 * keeps its identity, at every depth.
 */
export const shared = <T>(prev: T, next: T): T => {
  if (prev === next) {
    return prev;
  }
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length;
    let reused = false;
    const out = next.map((each, at) => {
      const kept = at < prev.length ? shared(prev[at], each) : each;
      same = same && kept === prev[at];
      reused = reused || kept !== each;
      return kept;
    });
    return same ? prev : reused ? (out as T) : next;
  }
  if (isObject(prev) && isObject(next)) {
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    let reused = false;
    const out: Obj = {};
    for (const key of keys) {
      out[key] = key in prev ? shared(prev[key], next[key]) : next[key];
      same = same && out[key] === prev[key];
      reused = reused || out[key] !== next[key];
    }
    return same ? prev : reused ? (out as T) : next;
  }
  return next;
};

/** `next`, or `prev` when it holds the very same elements in the same order. */
const sameElements = <T>(prev: readonly T[], next: T[]): T[] =>
  prev.length === next.length && next.every((each, at) => each === prev[at]) ? (prev as T[]) : next;

/** What changed since `base`, of mine and of theirs, in one value: objects key by key, texts part by part, mine where both changed anything else. */
const merged = (base: Json, mine: Json, theirs: Json): Json => {
  if (mine === base) {
    return theirs;
  }
  if (theirs === base) {
    return mine;
  }
  if (isObject(base) && isObject(mine) && isObject(theirs)) {
    const out: Obj = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = merged(base[key], mine[key], theirs[key]);
      if (value !== undefined) {
        out[key] = value;
      }
    }
    return out;
  }
  if (typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string') {
    return mergeText(base, mine, theirs);
  }
  return mine;
};

/** The positions of `sequence` that make its longest increasing run (those never moved). */
const longestIncreasing = (sequence: readonly number[]): Set<number> => {
  const tails: number[] = [];
  const before = new Array<number>(sequence.length).fill(-1);
  for (let at = 0; at < sequence.length; at += 1) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sequence[tails[middle]] < sequence[at]) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    before[at] = low > 0 ? tails[low - 1] : -1;
    tails[low] = at;
  }
  const kept = new Set<number>();
  for (let at = tails.length ? tails[tails.length - 1] : -1; at >= 0; at = before[at]) {
    kept.add(at);
  }
  return kept;
};

/** Whether the root `a` is the deck rather than `b`: the lowest peer, then the lowest counter (`counter@peer`). */
const rootBefore = (a: TreeID, b: TreeID): boolean => {
  const [counterA, peerA] = a.split('@');
  const [counterB, peerB] = b.split('@');
  const peers = BigInt(peerA) - BigInt(peerB);
  return peers < 0n || (peers === 0n && Number(counterA) < Number(counterB));
};

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** What a change of the document that is not this binding's own was. */
export type DeckRemoteChange = {
  /** `undo` for this peer's undo or redo, `remote` for what a peer sent. */
  origin: 'remote' | 'undo';
};

export type DeckBindingOptions = {
  /** Told each deck the document becomes through a change that `apply` did not make. */
  onRemote?: (spec: DeckSpec, change: DeckRemoteChange) => void;
  /** The room is read only: `seed`, `apply`, `undo` and `redo` throw. `binding.readOnly` may be set later, as the room says. */
  readOnly?: boolean;
  /** How long local changes made in a row are one step of undo, in milliseconds: 700 when absent. */
  undoMergeInterval?: number;
  /** The origins (by prefix) of commits that are not the person's own, beside the seed's: the room's `meta`. Never undone. */
  undoExcludeOriginPrefixes?: string[];
};

/** A deck bound to a Loro document. See the module's notes for the schema. */
export class DeckBinding {
  readonly doc: LoroDoc;
  /** The room is read only here. The room's word, which may change while it is open. */
  readOnly: boolean;
  /** How many Loro operations this binding has emitted: what a change cost. */
  ops = 0;
  /** How many commits this binding has made. */
  commits = 0;

  readonly #onRemote?: (spec: DeckSpec, change: DeckRemoteChange) => void;
  readonly #tree: LoroTree;
  readonly #components: LoroMap;
  readonly #undo: UndoManager;
  readonly #unsubscribe: () => void;
  #root?: LoroTreeNode;
  #disposed = false;
  #spec?: DeckSpec;
  /** The tree node of each slide, in the deck's order: `#order[i]` is `#spec.slides[i]`. */
  #order: TreeID[] = [];
  /** The slide each node was last read or written as. */
  readonly #slides = new Map<TreeID, SlideSpec>();
  /** The node of each slide, by the slide's id. */
  readonly #nodeOf = new Map<string, TreeID>();

  constructor(doc: LoroDoc, options: DeckBindingOptions = {}) {
    this.doc = doc;
    this.readOnly = options.readOnly ?? false;
    this.#onRemote = options.onRemote;
    this.#tree = doc.getTree(DECK_TREE);
    this.#tree.enableFractionalIndex(0);
    this.#components = doc.getMap(DECK_COMPONENTS);
    this.#projectAll();
    this.#undo = new UndoManager(doc, {
      mergeInterval: options.undoMergeInterval ?? 700,
      excludeOriginPrefixes: [DECK_SEED_ORIGIN, ...(options.undoExcludeOriginPrefixes ?? [])],
    });
    this.#unsubscribe = doc.subscribe(event => {
      if (event.origin !== DECK_LOCAL_ORIGIN && event.origin !== DECK_SEED_ORIGIN) {
        this.#remote(event);
      }
    });
  }

  /** Whether the document holds a deck: false for a room nobody seeded yet. */
  get seeded(): boolean {
    return this.#spec !== undefined;
  }

  /** The deck the document holds. The same object until the document changes. */
  read(): DeckSpec {
    if (!this.#spec) {
      throw new Error('The room holds no deck yet: seed it first.');
    }
    return this.#spec;
  }

  /** The id of the slide at the 0-based `index`, or `undefined` past the deck. */
  slideId(index: number): string | undefined {
    return this.#spec?.slides[index]?.id;
  }

  /** The 0-based position of the slide `id`, or -1 when the deck has none. */
  slideIndex(id: string): number {
    const node = this.#nodeOf.get(id);
    return node === undefined ? -1 : this.#order.indexOf(node);
  }

  /**
   * Write `spec` into an empty room, with the room's `meta`. Answers the deck
   * as bound: `spec` itself, or a copy where slides had no id. Refuses a room
   * that already holds a deck.
   */
  seed(spec: DeckSpec): DeckSpec {
    this.#assertWritable();
    if (this.#spec || this.#tree.roots().length > 0) {
      throw new Error('The room already holds a deck.');
    }
    if (this.#disposed) {
      throw new Error('This binding was disposed.');
    }
    const meta = this.doc.getMap(DECK_META);
    meta.set('kind', DECK_KIND);
    meta.set('schema', DECK_SCHEMA);
    const bound = this.#withIds(spec);
    const root = this.#tree.createNode();
    this.ops += 3;
    this.#fillMap(root.data.setContainer('deck', new LoroMap()), bound.deck as unknown as Obj);
    this.#root = root;
    bound.slides.forEach((slide, at) => this.#createSlide(slide, at));
    (bound.components ?? []).forEach((component, at) => this.#createComponent(component, at));
    this.#commit(DECK_SEED_ORIGIN);
    this.#order = bound.slides.map(slide => this.#nodeOf.get(slide.id as string) as TreeID);
    this.#spec = bound;
    return bound;
  }

  /**
   * The change from `prev` to `next`, as the few Loro operations that make
   * it, in one commit. `prev` is the deck `next` was made from: usually the
   * one `read()` answers, and when the document moved on meanwhile, what
   * changed in between is kept (a slide a peer added stays, a key a peer
   * changed and `next` did not stays). Answers the deck as bound: it says
   * what `next` says (with an id on every slide, and what the document
   * gained), and every part of it that says what the deck already said is
   * the object the deck already had, so a deck given whole in new objects
   * (a text parsed, an agent's write) redraws only what it changed.
   */
  apply(prev: DeckSpec, next: DeckSpec): DeckSpec {
    this.#assertWritable();
    const current = this.read();
    if (prev === next) {
      return current;
    }
    const target = prev === current ? next : this.#rebased(prev, next, current);
    if (target === current) {
      return current;
    }
    const before = this.ops;
    let deck = current.deck;
    if (target.deck !== current.deck) {
      this.#diffMap(
        (this.#root as LoroTreeNode).data.get('deck') as LoroMap,
        current.deck as unknown as Obj,
        target.deck as unknown as Obj,
      );
      deck = this.ops === before ? current.deck : shared(current.deck, target.deck);
    }
    const slides =
      target.slides === current.slides ? current.slides : this.#diffSlides(current.slides, target.slides);
    let components = current.components;
    if (target.components !== current.components) {
      const mark = this.ops;
      this.#diffComponents(current.components ?? [], target.components ?? []);
      components = this.ops === mark ? current.components : shared(current.components, target.components);
    }
    if (this.ops === before) {
      // Nothing to say to the room: the deck is the one it was.
      return current;
    }
    this.#commit(DECK_LOCAL_ORIGIN);
    const bound: DeckSpec =
      deck === target.deck && slides === target.slides && components === target.components
        ? target
        : { ...target, deck, slides };
    if (bound !== target) {
      if (components) {
        bound.components = components;
      } else {
        delete bound.components;
      }
    }
    this.#spec = bound;
    return bound;
  }

  canUndo(): boolean {
    return !this.readOnly && this.#undo.canUndo();
  }

  canRedo(): boolean {
    return !this.readOnly && this.#undo.canRedo();
  }

  /** Undo this peer's last change (and only its own). The deck it leaves is told to `onRemote`. */
  undo(): boolean {
    this.#assertWritable();
    return this.#undo.undo();
  }

  redo(): boolean {
    this.#assertWritable();
    return this.#undo.redo();
  }

  dispose(): void {
    this.#disposed = true;
    this.#unsubscribe();
  }

  // ------------------------------------------------------------ local to Loro

  #assertWritable(): void {
    if (this.readOnly) {
      throw new Error('This deck is read only here.');
    }
  }

  #commit(origin: string): void {
    this.doc.commit({ origin });
    this.commits += 1;
  }

  /** `spec` with an id on every slide, and no id twice: `spec` itself when it already is so. */
  #withIds(spec: DeckSpec): DeckSpec {
    const slides = this.#slidesWithIds(spec.slides);
    return slides === spec.slides ? spec : { ...spec, slides };
  }

  #slidesWithIds(slides: SlideSpec[]): SlideSpec[] {
    const taken = new Set<string>();
    let out: SlideSpec[] | undefined;
    slides.forEach((slide, at) => {
      let id = slide.id;
      if (!id) {
        id = newSlideId();
        out ??= [...slides];
        out[at] = { ...slide, id };
      }
      if (taken.has(id)) {
        throw new Error(`Two slides have the id ${id}.`);
      }
      taken.add(id);
    });
    return out ?? slides;
  }

  /** `next` with what the document became since `prev`: the deck to bring the document to. */
  #rebased(prev: DeckSpec, next: DeckSpec, current: DeckSpec): DeckSpec {
    const deck = merged(prev.deck, next.deck, current.deck) as DeckMeta;
    const components = next.components === prev.components ? current.components : next.components;
    let slides = current.slides;
    if (next.slides !== prev.slides) {
      const mine = this.#slidesWithIds(next.slides);
      const was = new Map(prev.slides.map(slide => [slide.id, slide]));
      const now = new Map(current.slides.map(slide => [slide.id, slide]));
      const wanted = new Set(mine.map(slide => slide.id));
      // Mine, without what a peer removed meanwhile, each merged with what a peer changed in it.
      slides = [];
      for (const slide of mine) {
        const base = was.get(slide.id);
        const theirs = now.get(slide.id);
        if (!base) {
          slides.push(slide);
        } else if (theirs) {
          slides.push(merged(base, slide, theirs) as SlideSpec);
        }
      }
      // What a peer added meanwhile, after the slide it follows there.
      current.slides.forEach((slide, at) => {
        if (was.has(slide.id) || wanted.has(slide.id)) {
          return;
        }
        const follows = at > 0 ? current.slides[at - 1].id : undefined;
        const after = follows === undefined ? -1 : slides.findIndex(each => each.id === follows);
        slides.splice(after + 1, 0, slide);
      });
    }
    const out = shared(current, { ...next, deck, slides, components });
    if (out.components === undefined) {
      delete out.components;
    }
    return out;
  }

  /**
   * The slides brought from `from` to `to`. Answers the slides as bound: `to`
   * when every slide of it is one the deck did not have or changed, else a
   * copy holding the deck's own slide wherever `to` says the same.
   */
  #diffSlides(from: SlideSpec[], to: SlideSpec[]): SlideSpec[] {
    // The usual change: the same slides in the same order, a few of them different.
    if (from.length === to.length) {
      let structural = false;
      const changed: number[] = [];
      for (let at = 0; at < to.length; at += 1) {
        if (from[at] === to[at]) {
          continue;
        }
        if (!to[at].id || to[at].id !== from[at].id) {
          structural = true;
          break;
        }
        changed.push(at);
      }
      if (!structural) {
        let out: SlideSpec[] | undefined;
        for (const at of changed) {
          const kept = this.#changeSlide(this.#order[at], from[at], to[at]);
          if (kept !== to[at]) {
            out ??= [...to];
            out[at] = kept;
          }
        }
        return out ? sameElements(from, out) : to;
      }
    }
    let target = this.#slidesWithIds(to);
    const wanted = new Set(target.map(slide => slide.id as string));
    // Slides that left.
    const work: string[] = [];
    for (const slide of from) {
      const id = slide.id as string;
      if (wanted.has(id)) {
        work.push(id);
        continue;
      }
      const node = this.#nodeOf.get(id) as TreeID;
      this.#tree.delete(node);
      this.ops += 1;
      this.#nodeOf.delete(id);
      this.#slides.delete(node);
    }
    // Slides that stay where they are, relative to each other: the longest run in order.
    const place = new Map(work.map((id, at) => [id, at]));
    const staying: number[] = [];
    const positions: number[] = [];
    target.forEach((slide, at) => {
      const was = place.get(slide.id as string);
      if (was !== undefined) {
        staying.push(at);
        positions.push(was);
      }
    });
    const run = longestIncreasing(positions);
    const still = new Set<string>();
    staying.forEach((at, nth) => {
      if (run.has(nth)) {
        still.add(target[at].id as string);
      }
    });
    // From the end: each new or moved slide goes before the one that follows it, already in place.
    const root = this.#root as LoroTreeNode;
    for (let at = target.length - 1; at >= 0; at -= 1) {
      const slide = target[at];
      const id = slide.id as string;
      const follower = at + 1 < target.length ? (target[at + 1].id as string) : undefined;
      const known = this.#nodeOf.get(id);
      if (known === undefined) {
        const index = follower === undefined ? work.length : work.indexOf(follower);
        this.#createSlide(slide, index);
        work.splice(index, 0, id);
        continue;
      }
      if (!still.has(id)) {
        work.splice(work.indexOf(id), 1);
        const index = follower === undefined ? work.length : work.indexOf(follower);
        (this.#tree.getNodeByID(known) as LoroTreeNode).move(root, index);
        this.ops += 1;
        work.splice(index, 0, id);
      }
      const was = this.#slides.get(known) as SlideSpec;
      if (was !== slide) {
        const kept = this.#changeSlide(known, was, slide);
        if (kept !== slide) {
          if (target === to) {
            target = [...to];
          }
          target[at] = kept;
        }
      }
    }
    this.#order = target.map(slide => this.#nodeOf.get(slide.id as string) as TreeID);
    return target;
  }

  #createSlide(slide: SlideSpec, index: number): void {
    const node = (this.#root as LoroTreeNode).createNode(index);
    this.ops += 1;
    this.#fillMap(node.data, slide as unknown as Obj);
    this.#nodeOf.set(slide.id as string, node.id);
    this.#slides.set(node.id, slide);
  }

  /** The slide of `node` brought from `from` to `to`; answers the slide as bound: `from` itself when `to` says the same. */
  #changeSlide(node: TreeID, from: SlideSpec, to: SlideSpec): SlideSpec {
    const before = this.ops;
    const data = (this.#tree.getNodeByID(node) as LoroTreeNode).data;
    this.#diffMap(data, from as unknown as Obj, to as unknown as Obj);
    const kept = this.ops === before ? from : shared(from, to);
    this.#slides.set(node, kept);
    return kept;
  }

  #diffComponents(from: DeckComponentSpec[], to: DeckComponentSpec[]): void {
    const was = new Map(from.map((component, at) => [component.name, { component, at }]));
    const wanted = new Set<string>();
    to.forEach((component, at) => {
      if (wanted.has(component.name)) {
        throw new Error(`Two components have the name ${component.name}.`);
      }
      wanted.add(component.name);
      const before = was.get(component.name);
      const entry = this.#components.get(component.name);
      if (!before || !(entry instanceof LoroMap)) {
        this.#createComponent(component, at);
        return;
      }
      if (before.component !== component) {
        this.#diffMap(entry, before.component as unknown as Obj, component as unknown as Obj);
      }
      if (before.at !== at) {
        entry.set('order', at);
        this.ops += 1;
      }
    });
    for (const name of was.keys()) {
      if (!wanted.has(name)) {
        this.#components.delete(name);
        this.ops += 1;
      }
    }
  }

  #createComponent(component: DeckComponentSpec, order: number): void {
    const entry = this.#components.setContainer(component.name, new LoroMap());
    entry.set('order', order);
    this.ops += 2;
    this.#fillMap(entry, component as unknown as Obj);
  }

  #fillMap(map: LoroMap, value: Obj): void {
    for (const key of Object.keys(value)) {
      if (value[key] !== undefined) {
        this.#writeKey(map, key, value[key]);
      }
    }
  }

  #fill(container: Container, key: string, value: Json): void {
    if (container instanceof LoroText) {
      if (value !== '') {
        container.insert(0, value as string);
        this.ops += 1;
      }
    } else if (container instanceof LoroMap) {
      this.#fillMap(container, value as Obj);
    } else {
      (value as Json[]).forEach((each, at) => this.#insertAt(container, at, key, each));
    }
  }

  /** A new, empty container for a value of `kind`, or `undefined` for a plain value. */
  #containerFor(kind: Kind): Container | undefined {
    return kind === 'text'
      ? new LoroText()
      : kind === 'map'
        ? new LoroMap()
        : kind === 'list'
          ? new LoroMovableList()
          : undefined;
  }

  #writeKey(map: LoroMap, key: string, value: Json): void {
    const container = this.#containerFor(kindOf(key, value));
    this.ops += 1;
    if (container) {
      this.#fill(map.setContainer(key, container) as Container, key, value);
    } else {
      map.set(key, value as never);
    }
  }

  #insertAt(list: LoroMovableList, at: number, key: string, value: Json): void {
    const container = this.#containerFor(kindOf(key, value));
    this.ops += 1;
    if (container) {
      this.#fill(list.insertContainer(at, container) as Container, key, value);
    } else {
      list.insert(at, value as never);
    }
  }

  #setAt(list: LoroMovableList, at: number, key: string, value: Json): void {
    const container = this.#containerFor(kindOf(key, value));
    this.ops += 1;
    if (container) {
      this.#fill(list.setContainer(at, container) as Container, key, value);
    } else {
      list.set(at, value as never);
    }
  }

  #diffMap(map: LoroMap, from: Obj, to: Obj): void {
    for (const key of Object.keys(to)) {
      const before = from[key];
      const after = to[key];
      if (before === after) {
        continue;
      }
      if (after === undefined) {
        map.delete(key);
        this.ops += 1;
      } else if (!this.#diffInto(map.get(key), key, before, after)) {
        this.#writeKey(map, key, after);
      }
    }
    for (const key of Object.keys(from)) {
      if (!(key in to) && from[key] !== undefined) {
        map.delete(key);
        this.ops += 1;
      }
    }
  }

  /**
   * The change from `before` to `after` made inside what holds it (`held`),
   * when both are of one kind and `held` is its container. Answers false
   * when the value is to be written anew instead.
   */
  #diffInto(held: unknown, key: string, before: Json, after: Json): boolean {
    const kind = kindOf(key, after);
    if (before === undefined || kindOf(key, before) !== kind) {
      return false;
    }
    if (kind === 'text') {
      if (!(held instanceof LoroText)) {
        return false;
      }
      this.#spliceText(held, after as string);
      return true;
    }
    if (kind === 'map') {
      if (!(held instanceof LoroMap)) {
        return false;
      }
      this.#diffMap(held, before as Obj, after as Obj);
      return true;
    }
    if (kind === 'list') {
      if (!(held instanceof LoroMovableList)) {
        return false;
      }
      this.#diffList(held, key, before as Json[], after as Json[]);
      return true;
    }
    // A plain or opaque value: written whole, when it says something else.
    return deepEqual(before, after);
  }

  /** The text brought to `to`: what is between its common start and end is replaced. */
  #spliceText(text: LoroText, to: string): void {
    const from = text.toString();
    if (from === to) {
      return;
    }
    const limit = Math.min(from.length, to.length);
    let start = 0;
    while (start < limit && from.charCodeAt(start) === to.charCodeAt(start)) {
      start += 1;
    }
    let end = 0;
    while (
      end < limit - start &&
      from.charCodeAt(from.length - 1 - end) === to.charCodeAt(to.length - 1 - end)
    ) {
      end += 1;
    }
    // Never between the two halves of one character.
    if (start > 0 && isLowSurrogate(from.charCodeAt(start))) {
      start -= 1;
    }
    while (end > 0 && isLowSurrogate(from.charCodeAt(from.length - end))) {
      end -= 1;
    }
    const removed = from.length - end - start;
    if (removed > 0) {
      text.delete(start, removed);
      this.ops += 1;
    }
    if (to.length - end > start) {
      text.insert(start, to.slice(start, to.length - end));
      this.ops += 1;
    }
  }

  #diffList(list: LoroMovableList, key: string, from: Json[], to: Json[]): void {
    // The list in the document is what `from` says, element for element; otherwise it is written anew.
    if (list.length !== from.length) {
      list.delete(0, list.length);
      this.ops += 1;
      to.forEach((each, at) => this.#insertAt(list, at, key, each));
      return;
    }
    let start = 0;
    const limit = Math.min(from.length, to.length);
    while (start < limit && from[start] === to[start]) {
      start += 1;
    }
    let endFrom = from.length;
    let endTo = to.length;
    while (endFrom > start && endTo > start && from[endFrom - 1] === to[endTo - 1]) {
      endFrom -= 1;
      endTo -= 1;
    }
    const removed = endFrom - start;
    const added = endTo - start;
    if (removed === 0 && added === 0) {
      return;
    }
    if (removed === 0) {
      for (let at = start; at < endTo; at += 1) {
        this.#insertAt(list, at, key, to[at]);
      }
      return;
    }
    if (added === 0) {
      list.delete(start, removed);
      this.ops += 1;
      return;
    }
    if (removed === added) {
      // One element moved: the rest slid by one.
      if (removed > 1) {
        const slid = (offsetFrom: number, offsetTo: number): boolean => {
          for (let at = 0; at < removed - 1; at += 1) {
            if (from[start + offsetFrom + at] !== to[start + offsetTo + at]) {
              return false;
            }
          }
          return true;
        };
        if (from[start] === to[endTo - 1] && slid(1, 0)) {
          list.move(start, endTo - 1);
          this.ops += 1;
          return;
        }
        if (from[endFrom - 1] === to[start] && slid(0, 1)) {
          list.move(endFrom - 1, start);
          this.ops += 1;
          return;
        }
      }
      for (let at = start; at < endTo; at += 1) {
        this.#changeAt(list, at, key, from[at], to[at]);
      }
      return;
    }
    this.#diffRun(list, key, from, to, start, endFrom, endTo);
  }

  #changeAt(list: LoroMovableList, at: number, key: string, before: Json, after: Json): void {
    if (before !== after && !this.#diffInto(list.get(at), key, before, after)) {
      this.#setAt(list, at, key, after);
    }
  }

  /**
   * A run of a list whose length changed: the elements both hold (by
   * identity) stay, and between them the first ones are changed in place,
   * the rest inserted or deleted. From the end, so positions before it hold.
   */
  #diffRun(
    list: LoroMovableList,
    key: string,
    from: Json[],
    to: Json[],
    start: number,
    endFrom: number,
    endTo: number,
  ): void {
    const rows = endFrom - start;
    const columns = endTo - start;
    // The longest common subsequence, by identity; a run too long for it is changed in place.
    const pairs: [number, number][] = [];
    if (rows * columns <= 250_000) {
      const table = new Uint16Array((rows + 1) * (columns + 1));
      const width = columns + 1;
      for (let row = rows - 1; row >= 0; row -= 1) {
        for (let column = columns - 1; column >= 0; column -= 1) {
          table[row * width + column] =
            from[start + row] === to[start + column]
              ? table[(row + 1) * width + column + 1] + 1
              : Math.max(table[(row + 1) * width + column], table[row * width + column + 1]);
        }
      }
      let row = 0;
      let column = 0;
      while (row < rows && column < columns) {
        if (from[start + row] === to[start + column]) {
          pairs.push([start + row, start + column]);
          row += 1;
          column += 1;
        } else if (table[(row + 1) * width + column] >= table[row * width + column + 1]) {
          row += 1;
        } else {
          column += 1;
        }
      }
    }
    let untilFrom = endFrom;
    let untilTo = endTo;
    for (let nth = pairs.length; nth >= 0; nth -= 1) {
      const [pairFrom, pairTo] = nth > 0 ? pairs[nth - 1] : [start - 1, start - 1];
      const firstFrom = pairFrom + 1;
      const firstTo = pairTo + 1;
      const gone = untilFrom - firstFrom;
      const come = untilTo - firstTo;
      const both = Math.min(gone, come);
      if (gone > come) {
        list.delete(firstFrom + both, gone - come);
        this.ops += 1;
      }
      for (let at = come - 1; at >= both; at -= 1) {
        this.#insertAt(list, firstFrom + both, key, to[firstTo + at]);
      }
      for (let at = 0; at < both; at += 1) {
        this.#changeAt(list, firstFrom + at, key, from[firstFrom + at], to[firstTo + at]);
      }
      untilFrom = pairFrom;
      untilTo = pairTo;
    }
  }

  // ------------------------------------------------------------ Loro to local

  /** The whole document read: at the start, and when its deck arrives. */
  #projectAll(): void {
    const roots = this.#tree.roots();
    if (roots.length === 0) {
      return;
    }
    const kind = this.doc.getMap(DECK_META).get('kind');
    if (kind !== undefined && kind !== DECK_KIND) {
      throw new Error(`The room holds a ${String(kind)}, not a deck.`);
    }
    // Seeded twice in the same instant: the deck is the root everybody picks.
    this.#root = roots.reduce((lowest, each) => (rootBefore(each.id, lowest.id) ? each : lowest));
    if (roots.length > 1) {
      this.#dropOtherRoots();
    }
    this.#slides.clear();
    this.#nodeOf.clear();
    const deck = (this.#root.data.get('deck') as LoroMap).toJSON() as DeckMeta;
    const slides = this.#readOrder(new Set());
    const components = this.#readComponents();
    this.#spec = components ? { deck, slides, components } : { deck, slides };
  }

  /**
   * The roots that are not the deck (a second seed made in the same instant)
   * leave the document, once this change is over: by whoever may write, and
   * the same ones whoever does it.
   */
  #dropOtherRoots(): void {
    if (this.readOnly) {
      return;
    }
    queueMicrotask(() => {
      if (this.#disposed || this.readOnly || !this.#root) {
        return;
      }
      const others = this.#tree.roots().filter(each => each.id !== (this.#root as LoroTreeNode).id);
      if (others.length === 0) {
        return;
      }
      for (const each of others) {
        this.#tree.delete(each.id);
        this.ops += 1;
      }
      this.#commit(DECK_SEED_ORIGIN);
    });
  }

  /** The slides in the tree's order: each as last read, unless `dirty` or new. */
  #readOrder(dirty: ReadonlySet<TreeID>): SlideSpec[] {
    const children = (this.#root as LoroTreeNode).children() ?? [];
    const alive = new Set<TreeID>();
    this.#order = [];
    const slides = children.map(node => {
      const id = node.id;
      alive.add(id);
      this.#order.push(id);
      const known = this.#slides.get(id);
      return known && !dirty.has(id) ? known : this.#readSlide(node, known);
    });
    for (const [id, slide] of this.#slides) {
      if (!alive.has(id)) {
        this.#slides.delete(id);
        if (this.#nodeOf.get(slide.id as string) === id) {
          this.#nodeOf.delete(slide.id as string);
        }
      }
    }
    return slides;
  }

  #readSlide(node: LoroTreeNode, known: SlideSpec | undefined): SlideSpec {
    const read = node.data.toJSON() as SlideSpec;
    const slide = known ? shared(known, read) : read;
    if (typeof slide.id !== 'string' || !slide.id) {
      throw new Error('A slide of the room has no id.');
    }
    this.#slides.set(node.id, slide);
    this.#nodeOf.set(slide.id, node.id);
    return slide;
  }

  #readComponents(): DeckComponentSpec[] | undefined {
    const entries = Object.values(this.#components.toJSON() as Record<string, DeckComponentSpec & { order?: number }>);
    if (entries.length === 0) {
      return undefined;
    }
    return entries
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map(({ order: _order, ...component }) => component);
  }

  /** A change that is not this binding's own: only what it touched is read again. */
  #remote(event: LoroEventBatch): void {
    const origin = event.by === 'local' ? 'undo' : 'remote';
    if (!this.#spec || !this.#root) {
      this.#projectAll();
      if (this.#spec) {
        this.#onRemote?.(this.#spec, { origin });
      }
      return;
    }
    const root = this.#root.id;
    const dirty = new Set<TreeID>();
    let order = false;
    let deck = false;
    let components = false;
    for (const each of event.events) {
      const [container, node] = each.path;
      if (container === DECK_COMPONENTS) {
        components = true;
      } else if (container !== DECK_TREE) {
        continue;
      } else if (each.path.length === 1) {
        order = true;
        if (each.diff.type === 'tree') {
          for (const change of each.diff.diff) {
            if (change.action === 'create') {
              if (change.parent === undefined) {
                // Another root: the room was seeded twice. The deck is read again, from the root everybody picks.
                const was = this.#spec;
                this.#projectAll();
                // What says the same keeps its identity, in the deck and in what each node was read as.
                const next = shared(was, this.read());
                this.#spec = next;
                this.#order.forEach((id, at) => this.#slides.set(id, next.slides[at]));
                if (next !== was) {
                  this.#onRemote?.(next, { origin });
                }
                return;
              }
              dirty.add(change.target);
            }
          }
        }
      } else if (node === root) {
        deck = true;
      } else {
        dirty.add(node as TreeID);
      }
    }
    const current = this.#spec;
    let slides = current.slides;
    if (order) {
      slides = sameElements(current.slides, this.#readOrder(dirty));
    } else if (dirty.size > 0) {
      const next = [...current.slides];
      let changed = false;
      for (const id of dirty) {
        const at = this.#order.indexOf(id);
        if (at < 0) {
          continue;
        }
        const slide = this.#readSlide(this.#tree.getNodeByID(id) as LoroTreeNode, next[at]);
        changed = changed || slide !== next[at];
        next[at] = slide;
      }
      slides = changed ? next : current.slides;
    }
    const meta = deck
      ? shared(current.deck, (this.#root.data.get('deck') as LoroMap).toJSON() as DeckMeta)
      : current.deck;
    const carried = components ? shared(current.components, this.#readComponents()) : current.components;
    if (slides === current.slides && meta === current.deck && carried === current.components) {
      return;
    }
    const next: DeckSpec = { ...current, deck: meta, slides };
    if (carried) {
      next.components = carried;
    } else {
      delete next.components;
    }
    this.#spec = next;
    this.#onRemote?.(next, { origin });
  }
}
