/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The binding of a deck to a Loro document, between two documents in memory
 * that exchange their updates: what a room does, without its transport.
 */

import { describe, expect, it } from 'vitest';
import { LoroDoc, LoroMap, LoroMovableList, LoroText } from 'loro-crdt';
import { carriedComponents, everyLayout, quarterlyReview, reactorInFiveSlides } from '../../examples';
import { addSlideAfter, duplicateSlideAt, moveSlide, removeSlideAt } from '../../slideOps';
import { setTextAt } from '../../textEdit';
import type { DeckSpec, SlideSpec } from '../../types';
import { DeckBinding, DECK_COMPONENTS, DECK_META, DECK_TREE, type DeckBindingOptions } from '../binding';

/** A deck as JSON gives it: what a room is compared with, whatever `undefined` the fixture wrote. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const withoutIds = (spec: DeckSpec): DeckSpec => ({
  ...spec,
  slides: spec.slides.map(({ id: _id, ...slide }) => slide as SlideSpec),
});

const titled = (count: number): DeckSpec => ({
  deck: { title: 'A deck', template: 'datalayer' },
  slides: Array.from({ length: count }, (_, at) => ({
    id: `slide-${at + 1}`,
    type: 'bullets' as const,
    title: `Slide ${at + 1}`,
    items: ['First point', 'Second point', 'Third point'],
  })),
});

const titles = (spec: DeckSpec): string[] => spec.slides.map(slide => slide.title ?? '');

let nextPeer = 1n;
const peer = (options: DeckBindingOptions = {}): { doc: LoroDoc; binding: DeckBinding; remote: DeckSpec[] } => {
  const doc = new LoroDoc();
  doc.setPeerId(nextPeer);
  nextPeer += 1n;
  const remote: DeckSpec[] = [];
  const binding = new DeckBinding(doc, { undoMergeInterval: 0, ...options, onRemote: spec => remote.push(spec) });
  return { doc, binding, remote };
};

/** A second peer of the room `from` is in: its document so far, then a binding. */
const joined = (from: LoroDoc, options: DeckBindingOptions = {}) => {
  const doc = new LoroDoc();
  doc.setPeerId(nextPeer);
  nextPeer += 1n;
  doc.import(from.export({ mode: 'snapshot' }));
  const remote: DeckSpec[] = [];
  const binding = new DeckBinding(doc, { undoMergeInterval: 0, ...options, onRemote: spec => remote.push(spec) });
  return { doc, binding, remote };
};

/** Each document sends the other what it lacks. */
const sync = (a: LoroDoc, b: LoroDoc): void => {
  const fromA = a.export({ mode: 'update', from: b.version() });
  const fromB = b.export({ mode: 'update', from: a.version() });
  b.import(fromA);
  a.import(fromB);
};

const change = (binding: DeckBinding, edit: (spec: DeckSpec) => DeckSpec): DeckSpec => {
  const before = binding.read();
  return binding.apply(before, edit(before));
};

describe('a deck in a room', () => {
  it.each([
    ['everyLayout', everyLayout],
    ['quarterlyReview', quarterlyReview],
    ['reactorInFiveSlides', reactorInFiveSlides],
    ['carriedComponents', carriedComponents],
  ])('seeds %s and reads it back, here and from another peer', (_name, fixture) => {
    const a = peer();
    const seeded = a.binding.seed(fixture);
    // Every slide has an id; nothing else of the deck changed.
    expect(seeded.slides.every(slide => typeof slide.id === 'string' && slide.id.length > 0)).toBe(true);
    expect(new Set(seeded.slides.map(slide => slide.id)).size).toBe(seeded.slides.length);
    expect(plain(withoutIds(seeded))).toEqual(plain(withoutIds(fixture)));
    expect(a.binding.read()).toBe(seeded);
    const b = joined(a.doc);
    expect(b.binding.read()).toEqual(plain(seeded));
    expect(a.doc.getMap(DECK_META).toJSON()).toEqual({ kind: 'deck', schema: 1 });
  });

  it('stores slides as children of one root, texts as LoroText, arrays as lists, objects as maps', () => {
    const a = peer();
    a.binding.seed({
      deck: { title: 'Shapes', template: 'datalayer', config: { loop: true } },
      slides: [
        {
          id: 'one',
          type: 'points',
          title: 'Points',
          layout: 'centered',
          items: [{ title: 'A point', detail: 'Its detail', icon: 'rocket' }],
          summary: { text: 'In short', variant: 'accent' },
        },
        { id: 'two', type: 'component', component: 'Chart', props: { series: [1, 2, 3] } },
      ],
      components: [{ name: 'Chart', code: 'export default () => null;' }],
    });
    const tree = a.doc.getTree(DECK_TREE);
    const [root] = tree.roots();
    expect(tree.roots()).toHaveLength(1);
    const meta = root.data.get('deck') as LoroMap;
    expect(meta.get('title')).toBeInstanceOf(LoroText);
    expect(meta.get('template')).toBe('datalayer');
    expect(meta.get('config')).toEqual({ loop: true });
    const [one, two] = root.children() ?? [];
    expect(one.data.get('id')).toBe('one');
    expect(one.data.get('type')).toBe('points');
    expect(one.data.get('layout')).toBe('centered');
    expect(one.data.get('title')).toBeInstanceOf(LoroText);
    const items = one.data.get('items') as LoroMovableList;
    expect(items).toBeInstanceOf(LoroMovableList);
    const item = items.get(0) as LoroMap;
    expect(item).toBeInstanceOf(LoroMap);
    expect(item.get('detail')).toBeInstanceOf(LoroText);
    expect(item.get('icon')).toBe('rocket');
    expect(one.data.get('summary')).toBeInstanceOf(LoroMap);
    expect(two.data.get('props')).toEqual({ series: [1, 2, 3] });
    const chart = a.doc.getMap(DECK_COMPONENTS).get('Chart') as LoroMap;
    expect(chart.get('code')).toBeInstanceOf(LoroText);
    expect(chart.get('order')).toBe(0);
  });

  it('refuses to seed twice, and to read a room nobody seeded', () => {
    const a = peer();
    expect(a.binding.seeded).toBe(false);
    expect(() => a.binding.read()).toThrow('The room holds no deck yet');
    a.binding.seed(titled(2));
    expect(() => a.binding.seed(titled(2))).toThrow('The room already holds a deck.');
  });

  it('a room seeded by a peer after the binding was made is read when it arrives', () => {
    const a = peer();
    const b = peer();
    a.binding.seed(titled(3));
    sync(a.doc, b.doc);
    expect(b.binding.seeded).toBe(true);
    expect(b.remote).toHaveLength(1);
    expect(b.binding.read()).toEqual(a.binding.read());
  });

  it('emits no operation for a deck that did not change', () => {
    const a = peer();
    const seeded = a.binding.seed(everyLayout);
    const { ops, commits } = a.binding;
    const version = a.doc.version().toJSON();
    expect(a.binding.apply(seeded, seeded)).toBe(seeded);
    // A copy that shares every slide, and one that says the same in new objects.
    a.binding.apply(seeded, { ...seeded, slides: [...seeded.slides] });
    a.binding.apply(a.binding.read(), plain(a.binding.read()));
    expect(a.binding.ops).toBe(ops);
    expect(a.binding.commits).toBe(commits);
    expect(a.doc.version().toJSON()).toEqual(version);
  });

  it('a text edited is a splice of that text alone', () => {
    const a = peer();
    a.binding.seed(titled(5));
    const b = joined(a.doc);
    const before = a.binding.ops;
    change(a.binding, spec => setTextAt(spec, ['slides', 2, 'items', 1], 'Second point, longer'));
    expect(a.binding.ops - before).toBe(1);
    sync(a.doc, b.doc);
    expect(b.binding.read().slides[2]).toEqual(a.binding.read().slides[2]);
    expect((b.binding.read().slides[2] as { items: string[] }).items[1]).toBe('Second point, longer');
  });

  it('keeps characters whole when a text changes beside an emoji', () => {
    const a = peer();
    a.binding.seed(titled(1));
    const b = joined(a.doc);
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'Go 🚀 now'));
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'Go 🎉 now'));
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'Go 🎉🚀'));
    sync(a.doc, b.doc);
    expect(b.binding.read().slides[0].title).toBe('Go 🎉🚀');
  });

  it('concurrent inserts, moves and deletes of slides converge', () => {
    const a = peer();
    a.binding.seed(titled(6));
    const b = joined(a.doc);
    // A adds a slide after the second and moves the first to the end.
    change(a.binding, spec => addSlideAfter(spec, 1).spec);
    change(a.binding, spec => moveSlide(spec, 0, spec.slides.length - 1).spec);
    // B removes the fourth, duplicates the fifth and moves the last to the front.
    change(b.binding, spec => removeSlideAt(spec, 3).spec);
    change(b.binding, spec => duplicateSlideAt(spec, 3).spec);
    change(b.binding, spec => moveSlide(spec, spec.slides.length - 1, 0).spec);
    sync(a.doc, b.doc);
    const merged = a.binding.read();
    expect(b.binding.read()).toEqual(merged);
    const ids = merged.slides.map(slide => slide.id);
    expect(new Set(ids).size).toBe(ids.length);
    // 6 slides, one added, one removed, one duplicated.
    expect(merged.slides).toHaveLength(7);
    expect(titles(merged)).toContain('New slide');
    expect(titles(merged)).not.toContain('Slide 4');
    expect(titles(merged).filter(title => title === 'Slide 5')).toHaveLength(2);
    // Both moves happened: slide 6 leads, slide 1 closes.
    expect(merged.slides[0].id).toBe('slide-6');
    expect(merged.slides[merged.slides.length - 1].id).toBe('slide-1');
    // What a third peer reads from the document alone is the same deck.
    expect(joined(a.doc).binding.read()).toEqual(merged);
  });

  it('a slide moved is one move, whatever the size of the deck', () => {
    const a = peer();
    a.binding.seed(titled(50));
    for (const [from, to] of [[0, 49], [49, 0], [10, 30], [30, 10], [5, 6]]) {
      const before = a.binding.ops;
      const moved = change(a.binding, spec => moveSlide(spec, from, to).spec);
      expect(a.binding.ops - before, `${from} to ${to}`).toBe(1);
      expect(joined(a.doc).binding.read()).toEqual(moved);
    }
  });

  it('a slide deleted by one while another edits it is gone, and the rest converges', () => {
    const a = peer();
    a.binding.seed(titled(3));
    const b = joined(a.doc);
    change(a.binding, spec => removeSlideAt(spec, 1).spec);
    change(b.binding, spec => setTextAt(spec, ['slides', 1, 'title'], 'Edited meanwhile'));
    change(b.binding, spec => setTextAt(spec, ['slides', 2, 'title'], 'Third, edited'));
    sync(a.doc, b.doc);
    expect(b.binding.read()).toEqual(a.binding.read());
    expect(titles(a.binding.read())).toEqual(['Slide 1', 'Third, edited']);
  });

  it('two peers typing in the same text both survive', () => {
    const a = peer();
    a.binding.seed(titled(2));
    const b = joined(a.doc);
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'Our Slide 1'));
    change(b.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'Slide 1 of many'));
    sync(a.doc, b.doc);
    expect(a.binding.read().slides[0].title).toBe('Our Slide 1 of many');
    expect(b.binding.read()).toEqual(a.binding.read());
  });

  it('two peers editing different elements of one slide both survive', () => {
    const a = peer();
    a.binding.seed({
      deck: { title: 'A deck', template: 'datalayer' },
      slides: [
        {
          id: 'columns',
          type: 'two-columns',
          title: 'Two sides',
          columns: [
            { type: 'text', heading: 'Left', content: 'The left side' },
            { type: 'bullets', heading: 'Right', items: ['One', 'Two'] },
          ],
        },
      ],
    });
    const b = joined(a.doc);
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'columns', 0, 'content'], 'The left side, rewritten'));
    change(a.binding, spec => ({ ...spec, slides: [{ ...spec.slides[0], layout: 'wide-left' }] }));
    change(b.binding, spec => setTextAt(spec, ['slides', 0, 'columns', 1, 'items', 1], 'Two, rewritten'));
    change(b.binding, spec => {
      type Column = { type: string; heading?: string; items?: string[] };
      const slide = spec.slides[0] as unknown as { columns?: Column[] };
      const [left, right] = slide.columns ?? [];
      const more = { ...right, items: [...(right.items ?? []), 'Three'] };
      return { ...spec, slides: [{ ...slide, columns: [left, more] } as unknown as SlideSpec] };
    });
    sync(a.doc, b.doc);
    expect(b.binding.read()).toEqual(a.binding.read());
    expect(a.binding.read().slides[0]).toEqual({
      id: 'columns',
      type: 'two-columns',
      title: 'Two sides',
      layout: 'wide-left',
      columns: [
        { type: 'text', heading: 'Left', content: 'The left side, rewritten' },
        { type: 'bullets', heading: 'Right', items: ['One', 'Two, rewritten', 'Three'] },
      ],
    });
  });

  it('an element inserted before one a peer edits leaves the edit on its element', () => {
    const a = peer();
    a.binding.seed(titled(1));
    const b = joined(a.doc);
    const items = (spec: DeckSpec): string[] => (spec.slides[0] as { items: string[] }).items;
    change(a.binding, spec => ({ ...spec, slides: [{ ...spec.slides[0], items: ['Zeroth point', ...items(spec)] } as SlideSpec] }));
    change(b.binding, spec => setTextAt(spec, ['slides', 0, 'items', 2], 'Third point, edited'));
    change(b.binding, spec => ({ ...spec, slides: [{ ...spec.slides[0], items: items(spec).filter((_, at) => at !== 0) } as SlideSpec] }));
    sync(a.doc, b.doc);
    expect(items(a.binding.read())).toEqual(['Zeroth point', 'Second point', 'Third point, edited']);
    expect(b.binding.read()).toEqual(a.binding.read());
  });

  it('an element moved in a list is one move, and keeps what a peer types in it', () => {
    const a = peer();
    a.binding.seed(titled(1));
    const b = joined(a.doc);
    const before = a.binding.ops;
    change(a.binding, spec => ({
      ...spec,
      slides: [{ ...spec.slides[0], items: ['Second point', 'Third point', 'First point'] } as SlideSpec],
    }));
    expect(a.binding.ops - before).toBe(1);
    change(b.binding, spec => setTextAt(spec, ['slides', 0, 'items', 0], 'First point, edited'));
    sync(a.doc, b.doc);
    expect((a.binding.read().slides[0] as { items: string[] }).items).toEqual([
      'Second point',
      'Third point',
      'First point, edited',
    ]);
    expect(b.binding.read()).toEqual(a.binding.read());
  });

  it('unchanged slides keep their identity after a remote change', () => {
    const a = peer();
    a.binding.seed(everyLayout);
    const b = joined(a.doc);
    const before = b.binding.read();
    change(a.binding, spec => setTextAt(spec, ['slides', 3, 'title'], 'Changed by A'));
    sync(a.doc, b.doc);
    const after = b.binding.read();
    expect(b.remote).toEqual([after]);
    expect(after).not.toBe(before);
    expect(after.deck).toBe(before.deck);
    expect(after.components).toBe(before.components);
    after.slides.forEach((slide, at) => {
      if (at === 3) {
        expect(slide).not.toBe(before.slides[at]);
        expect(slide.title).toBe('Changed by A');
      } else {
        expect(slide, `slide ${at + 1}`).toBe(before.slides[at]);
      }
    });
    // Inside the slide that changed, what did not change is shared too.
    const points = before.slides.findIndex(slide => slide.type === 'points');
    change(a.binding, spec => setTextAt(spec, ['slides', points, 'items', 0, 'title'], 'A point, changed'));
    sync(a.doc, b.doc);
    const was = b.remote[0].slides[points] as { items: unknown[] };
    const now = b.binding.read().slides[points] as { items: unknown[] };
    expect(now.items[0]).not.toBe(was.items[0]);
    expect(now.items[1]).toBe(was.items[1]);
    // Slides moved by a peer keep their identity as well.
    change(a.binding, spec => moveSlide(spec, 0, 5).spec);
    const beforeMove = b.binding.read();
    sync(a.doc, b.doc);
    expect(b.binding.read().slides[5]).toBe(beforeMove.slides[0]);
    expect(new Set(b.binding.read().slides)).toEqual(new Set(beforeMove.slides));
  });

  it('a remote change that changes nothing here tells nobody', () => {
    const a = peer();
    a.binding.seed(titled(2));
    const b = joined(a.doc);
    sync(a.doc, b.doc);
    expect(b.remote).toEqual([]);
  });

  it('the deck itself and its components change key by key', () => {
    const a = peer();
    a.binding.seed(carriedComponents);
    const b = joined(a.doc);
    const [first, second] = a.binding.read().components ?? [];
    change(a.binding, spec => ({ ...spec, deck: { ...spec.deck, title: 'Renamed by A' } }));
    change(b.binding, spec => ({ ...spec, deck: { ...spec.deck, colorMode: 'dark' } }));
    change(b.binding, spec => ({
      ...spec,
      components: (spec.components ?? []).map(each => (each.name === second.name ? { ...each, description: 'Described by B' } : each)),
    }));
    const before = a.binding.ops;
    change(a.binding, spec => ({
      ...spec,
      components: (spec.components ?? []).map(each => (each.name === first.name ? { ...each, code: `${each.code}\n// by A` } : each)),
    }));
    expect(a.binding.ops - before).toBe(1);
    sync(a.doc, b.doc);
    const merged = a.binding.read();
    expect(b.binding.read()).toEqual(merged);
    expect(merged.deck.title).toBe('Renamed by A');
    expect(merged.deck.colorMode).toBe('dark');
    expect(merged.components?.map(each => each.name)).toEqual(carriedComponents.components?.map(each => each.name));
    expect(merged.components?.[0].code.endsWith('// by A')).toBe(true);
    expect(merged.components?.[1].description).toBe('Described by B');
    // A component removed, another put first.
    change(a.binding, spec => ({ ...spec, components: [...(spec.components ?? [])].slice(1).reverse() }));
    sync(a.doc, b.doc);
    expect(b.binding.read().components).toEqual(a.binding.read().components);
    expect(b.binding.read().components?.map(each => each.name)).toEqual(
      (carriedComponents.components ?? []).slice(1).reverse().map(each => each.name),
    );
  });

  it('undo affects only local edits', () => {
    const a = peer();
    a.binding.seed(titled(3));
    const b = joined(a.doc);
    expect(a.binding.canUndo()).toBe(false);
    change(a.binding, spec => setTextAt(spec, ['slides', 0, 'title'], 'By A'));
    sync(a.doc, b.doc);
    change(b.binding, spec => setTextAt(spec, ['slides', 1, 'title'], 'By B'));
    change(b.binding, spec => addSlideAfter(spec, 2).spec);
    sync(a.doc, b.doc);
    expect(titles(a.binding.read())).toEqual(['By A', 'By B', 'Slide 3', 'New slide']);
    expect(a.binding.canUndo()).toBe(true);
    const told = a.remote.length;
    a.binding.undo();
    // A's edit is undone; B's edits stay. The deck it leaves is told like a remote one.
    expect(titles(a.binding.read())).toEqual(['Slide 1', 'By B', 'Slide 3', 'New slide']);
    expect(a.remote).toHaveLength(told + 1);
    expect(a.binding.canUndo()).toBe(false);
    expect(a.binding.canRedo()).toBe(true);
    sync(a.doc, b.doc);
    expect(b.binding.read()).toEqual(a.binding.read());
    a.binding.redo();
    expect(titles(a.binding.read())).toEqual(['By A', 'By B', 'Slide 3', 'New slide']);
    // A slide A removed comes back whole on undo.
    change(a.binding, spec => removeSlideAt(spec, 1).spec);
    expect(titles(a.binding.read())).toEqual(['By A', 'Slide 3', 'New slide']);
    a.binding.undo();
    expect(titles(a.binding.read())).toEqual(['By A', 'By B', 'Slide 3', 'New slide']);
    sync(a.doc, b.doc);
    expect(b.binding.read()).toEqual(a.binding.read());
  });

  it('a change made from a deck the room has moved on from keeps what the room gained', () => {
    const a = peer();
    a.binding.seed(titled(3));
    const b = joined(a.doc);
    const stale = a.binding.read();
    change(b.binding, spec => setTextAt(spec, ['slides', 0, 'items', 0], 'First point, by B'));
    change(b.binding, spec => addSlideAfter(spec, 2).spec);
    sync(a.doc, b.doc);
    // A's edit was made from the deck before B's changes arrived.
    const bound = a.binding.apply(stale, setTextAt(stale, ['slides', 0, 'title'], 'Title by A'));
    expect(a.binding.read()).toBe(bound);
    expect(bound.slides).toHaveLength(4);
    expect(bound.slides[0]).toMatchObject({ title: 'Title by A', items: ['First point, by B', 'Second point', 'Third point'] });
    sync(a.doc, b.doc);
    expect(b.binding.read()).toEqual(bound);
  });

  it('a read-only binding reads and follows, and changes nothing', () => {
    const a = peer();
    a.binding.seed(titled(2));
    const b = joined(a.doc, { readOnly: true });
    const spec = b.binding.read();
    expect(() => b.binding.apply(spec, setTextAt(spec, ['slides', 0, 'title'], 'No'))).toThrow('read only');
    expect(() => b.binding.undo()).toThrow('read only');
    expect(b.binding.canUndo()).toBe(false);
    change(a.binding, each => setTextAt(each, ['slides', 0, 'title'], 'Yes'));
    sync(a.doc, b.doc);
    expect(b.binding.read().slides[0].title).toBe('Yes');
  });

  it('slides given without an id get one, and two slides never share one', () => {
    const a = peer();
    a.binding.seed(titled(2));
    const bound = change(a.binding, spec => ({
      ...spec,
      slides: [...spec.slides, { type: 'section', title: 'No id' } as SlideSpec],
    }));
    expect(bound.slides[2].id).toMatch(/^s-/);
    expect(a.binding.read()).toBe(bound);
    expect(() =>
      change(a.binding, spec => ({ ...spec, slides: [...spec.slides, { ...spec.slides[0] }] })),
    ).toThrow('Two slides have the id slide-1.');
  });

  it('one text edited in a deck of 200 slides costs one operation and a fraction of a millisecond', () => {
    const a = peer();
    a.binding.seed(titled(200));
    const b = joined(a.doc);
    const rounds = 200;
    const before = a.binding.ops;
    const version = b.doc.version();
    let applied = 0;
    for (let round = 0; round < rounds; round += 1) {
      const spec = a.binding.read();
      // One character typed at the end of a point of slide 100.
      const next = setTextAt(spec, ['slides', 99, 'items', 1], `Second point${'.'.repeat(round + 1)}`);
      const start = performance.now();
      a.binding.apply(spec, next);
      applied += performance.now() - start;
    }
    expect(a.binding.ops - before).toBe(rounds);
    const update = a.doc.export({ mode: 'update', from: version });
    const untouched = b.binding.read().slides;
    const start = performance.now();
    b.doc.import(update);
    const projected = performance.now() - start;
    expect(b.binding.read().slides.filter((slide, at) => slide !== untouched[at])).toHaveLength(1);
    const perEdit = applied / rounds;
    // eslint-disable-next-line no-console
    console.log(
      `200 slides: apply of one keystroke ${perEdit.toFixed(4)} ms, 1 Loro operation; ` +
        `${rounds} keystrokes are ${update.byteLength} bytes on the wire; ` +
        `their import and projection ${projected.toFixed(3)} ms (1 slide read again)`,
    );
    expect(perEdit).toBeLessThan(2);
  });
});
