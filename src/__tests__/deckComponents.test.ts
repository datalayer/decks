/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The components a deck carries as code: the spec with one added, changed,
 * renamed or removed; validation; whose a name is (the deck's first, then
 * the host's); the YAML a deck is written as and read back from; the
 * compile step and its import surface.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { importDeckFile, readDeckFile, deckSpecText } from '../DeckPanels';
import {
  COMPONENT_IMPORT_SURFACE,
  addDeckComponent,
  compileDeckComponent,
  componentSlide,
  componentUses,
  componentsNamedBy,
  frameThemeOf,
  freeComponentName,
  mergeDeckComponents,
  newComponentCode,
  removeDeckComponent,
  renameDeckComponent,
  resolveDeckComponent,
  updateDeckComponent,
  useColorMode,
} from '../deckComponents';
import { FRAME_MODULES } from '../deckComponents/frame/modules';
import { carriedComponents } from '../examples/carriedComponents';
import { registerDeckComponents } from '../registry/components';
import { deckSpecToYaml } from '../specYaml';
import { validateDeck, validateDeckSpec } from '../validation';
import type { DeckComponentSpec, DeckSpec } from '../types';

const CODE = [
  "import { Box } from '@datalayer/primer-addons';",
  "import { RocketIcon } from '@primer/octicons-react';",
  '',
  'export default function Launch({ label = "Go" }: { label?: string }) {',
  '  return (',
  '    <Box p={3}>',
  '      <RocketIcon size={24} /> {label}',
  '    </Box>',
  '  );',
  '}',
  '',
].join('\n');

const launch: DeckComponentSpec = { name: 'Launch', code: CODE, description: 'A rocket and a word.', props: { label: 'Lift off' } };

const deck = (): DeckSpec => ({
  deck: { title: 'Deck', template: 'datalayer' },
  slides: [
    { type: 'title', title: 'One', visual: 'Launch', backdrop: 'Launch' },
    { type: 'component', component: 'Launch', props: { label: 'Now' } },
    {
      type: 'two-columns',
      title: 'Three',
      left: { type: 'component', component: 'Launch' },
      right: { type: 'stack', blocks: [{ type: 'text', content: 'Words' }, { type: 'component', component: 'Other' }] },
    },
    { type: 'artifact', title: 'Four', visual: { component: 'Launch' } },
    { type: 'bullets', title: 'Five', items: ['a'] },
  ],
  components: [launch],
});

describe('a deck’s own components, as data', () => {
  it('finds every place a slide names a component', () => {
    expect(componentUses(deck(), 'Launch').map(use => use.where)).toEqual([
      'slides[0].backdrop',
      'slides[0].visual',
      'slides[1]',
      'slides[2].left',
      'slides[3].visual',
    ]);
    expect(componentUses(deck()).filter(use => use.name === 'Other')).toEqual([
      { name: 'Other', slide: 2, where: 'slides[2].right.blocks[1]' },
    ]);
  });

  it('adds a component, and refuses a name taken, a name that is none, and no code', () => {
    const added = addDeckComponent(deck(), { name: 'Chart', code: 'export default () => null;' });
    expect(added.components?.map(component => component.name)).toEqual(['Launch', 'Chart']);
    expect(() => addDeckComponent(deck(), { name: 'Launch', code: 'x' })).toThrow(/already has a component Launch/);
    expect(() => addDeckComponent(deck(), { name: 'my-chart', code: 'x' })).toThrow(/named like a React component/);
    expect(() => addDeckComponent(deck(), { name: 'Chart', code: '  ' })).toThrow(/needs `code`/);
    expect(freeComponentName(deck(), 'Launch')).toBe('Launch2');
    expect(newComponentCode('Chart')).toContain('export default function Chart');
  });

  it('changes a component’s code, description and props, and takes them away with null', () => {
    const changed = updateDeckComponent(deck(), 'Launch', { code: 'export default () => null;', description: null, props: null });
    expect(changed.components?.[0]).toEqual({ name: 'Launch', code: 'export default () => null;' });
    expect(() => updateDeckComponent(deck(), 'Nope', { code: 'x' })).toThrow(/no component Nope/);
    expect(() => updateDeckComponent(deck(), 'Launch', { code: '' })).toThrow(/needs `code`/);
  });

  it('renames a component in every slide that names it, and leaves the deck given untouched', () => {
    const before = deck();
    const renamed = renameDeckComponent(before, 'Launch', 'LiftOff');
    expect(renamed.components?.[0].name).toBe('LiftOff');
    expect(componentUses(renamed, 'Launch')).toEqual([]);
    expect(componentUses(renamed, 'LiftOff')).toHaveLength(5);
    expect(componentUses(before, 'Launch')).toHaveLength(5);
    // A slide that names nothing of it is the same object: nothing to redraw.
    expect(renamed.slides[4]).toBe(before.slides[4]);
    expect(() => renameDeckComponent(before, 'Launch', 'launch')).toThrow(/named like a React component/);
    const two = addDeckComponent(before, { name: 'Chart', code: 'export default () => null;' });
    expect(() => renameDeckComponent(two, 'Launch', 'Chart')).toThrow(/already has a component Chart/);
  });

  it('refuses to remove a component a slide names, and says which slides', () => {
    expect(() => removeDeckComponent(deck(), 'Launch')).toThrow('Launch is named by slides 1, 2, 3, 4: change those slides first.');
    const unused = { ...deck(), slides: [deck().slides[4]] };
    const removed = removeDeckComponent(unused, 'Launch');
    expect('components' in removed).toBe(false);
  });

  it('makes a slide that draws a component, with its example props', () => {
    expect(componentSlide(launch)).toEqual({ type: 'component', title: 'Launch', component: 'Launch', props: { label: 'Lift off' } });
    expect(componentSlide({ name: 'RevenueChart', code: 'x' }).title).toBe('Revenue Chart');
  });

  it('takes in the components slides come with, one per name, and refuses two different ones', () => {
    const empty: DeckSpec = { deck: { title: 'Mine', template: 'datalayer' }, slides: [{ type: 'section', title: 'S' }] };
    expect(mergeDeckComponents(empty, [launch]).components).toEqual([launch]);
    expect(mergeDeckComponents(deck(), [launch]).components).toEqual([launch]);
    expect(() => mergeDeckComponents(deck(), [{ name: 'Launch', code: 'other' }])).toThrow(/different code/);
    expect(componentsNamedBy(deck(), [deck().slides[4]])).toEqual([]);
    expect(componentsNamedBy(deck(), [deck().slides[1]])).toEqual([launch]);
  });
});

describe('validation of a deck’s own components', () => {
  it('accepts a deck whose slides name its own components, and warns of a name nobody has', () => {
    const issues = validateDeck(deck());
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ where: 'slides[2].columns[1]', severity: 'warning' });
    expect(issues[0].message).toContain('Unknown component "Other"');
  });

  it('refuses a name used twice, a name that is none, no code, and components that are no list', () => {
    const broken = {
      ...deck(),
      components: [launch, { ...launch }, { name: 'bad name', code: 'x' }, { name: 'Empty', code: '' }, 'text'],
    } as unknown as DeckSpec;
    const result = validateDeckSpec(broken);
    expect(result.valid).toBe(false);
    const said = result.issues.filter(issue => issue.where.startsWith('components')).map(issue => `${issue.where}: ${issue.message}`);
    expect(said).toEqual([
      'components[1]: The deck has two components named Launch: a name is used once.',
      expect.stringContaining('components[2]: A component is named like a React component'),
      'components[3]: A component needs `code`: a TSX module whose default export is the component.',
      'components[4]: A component is an object with a `name` and its `code`.',
    ]);
    expect(validateDeckSpec({ ...deck(), components: {} }).issues[0].message).toContain('`components` is a list');
  });
});

describe('whose a name is', () => {
  it('is the deck’s own component first, then the host’s, then nobody’s', () => {
    const Hosts = (): null => null;
    const undo = registerDeckComponents({ Launch: Hosts, Registered: Hosts });
    expect(resolveDeckComponent('Launch', [launch])).toEqual({ kind: 'deck', component: launch });
    expect(resolveDeckComponent('Registered', [launch])).toEqual({ kind: 'host', Component: Hosts });
    expect(resolveDeckComponent('Launch', [])).toEqual({ kind: 'host', Component: Hosts });
    expect(resolveDeckComponent('Nobody', [launch])).toBeUndefined();
    undo();
    expect(resolveDeckComponent('Registered', [launch])).toBeUndefined();
  });
});

describe('a deck with components, written as YAML and read back', () => {
  it('writes the code as a literal block, the keys in one order, and reads the same deck back', () => {
    // Given out of order: components before the slides, code before the name.
    const scrambled = {
      components: [{ code: CODE, props: { label: 'Lift off' }, name: 'Launch', description: 'A rocket and a word.' }],
      slides: deck().slides,
      deck: deck().deck,
    } as DeckSpec;
    const text = deckSpecToYaml(scrambled);
    expect(text).toContain('    code: |\n      import { Box } from \'@datalayer/primer-addons\';\n');
    expect(text.indexOf('\ndeck:') < text.indexOf('\nslides:') || text.startsWith('deck:')).toBe(true);
    expect(text.indexOf('slides:')).toBeLessThan(text.indexOf('components:'));
    expect(text.indexOf('  - name: Launch')).toBeLessThan(text.indexOf('    description:'));
    expect(text.indexOf('    props:')).toBeLessThan(text.indexOf('    code: |'));
    expect(parseYaml(text)).toEqual(deck());
    // Twice the same text: an export of an import is the file imported.
    expect(deckSpecToYaml(parseYaml(text) as DeckSpec)).toBe(text);
    expect(deckSpecText(deck())).toBe(text);
  });

  it('keeps code that a literal block cannot hold as written', () => {
    const awkward = 'export default () => "tab\\there";   \n\n\n  // trailing spaces above\t\n';
    const spec = { ...deck(), components: [{ name: 'Awkward', code: awkward }] };
    const read = parseYaml(deckSpecToYaml(spec)) as DeckSpec;
    expect(read.components?.[0].code).toBe(awkward);
  });

  it('imports a deck file with its components, and brings them along with slides added', () => {
    const text = deckSpecToYaml(deck());
    const read = readDeckFile(text);
    expect('deck' in read && read.deck.components).toEqual([launch]);
    const mine: DeckSpec = { deck: { title: 'Mine', template: 'datalayer' }, slides: [{ type: 'section', title: 'S' }] };
    const replaced = importDeckFile(mine, text, 'replace');
    expect('spec' in replaced && replaced.spec.components).toEqual([launch]);
    const appended = importDeckFile(mine, text, 'append');
    expect('spec' in appended && appended.spec.components).toEqual([launch]);
    expect('spec' in appended && appended.spec.slides).toHaveLength(6);
    const clash = importDeckFile({ ...mine, components: [{ name: 'Launch', code: 'other' }] }, text, 'append');
    expect('problem' in clash && clash.problem).toMatch(/different code/);
  });
});

describe('compiling a component', () => {
  it('takes the types off, turns JSX into calls and imports into requires', async () => {
    const compiled = await compileDeckComponent(CODE);
    expect(compiled.error).toBeUndefined();
    expect(compiled.code).toContain("require('@datalayer/primer-addons')");
    expect(compiled.code).toContain('__deckReact.createElement');
    expect(compiled.code).toContain('exports.default = Launch');
    expect(compiled.code).not.toContain('label?: string');
  });

  it('refuses a module outside the surface, by name', async () => {
    const compiled = await compileDeckComponent("import { x } from 'lodash';\nexport default () => x;");
    expect(compiled.error).toContain('may not import "lodash"');
    expect(compiled.error).toContain('@primer/octicons-react');
    const dynamic = await compileDeckComponent("export default () => { void import('https://example.org/x.js'); return null; };");
    expect(dynamic.error).toContain('may not import "https://example.org/x.js"');
  });

  it('says where the syntax is wrong, and that a default export is missing', async () => {
    const broken = await compileDeckComponent('export default function A() {\n  return <div>;\n}');
    expect(broken.error).toMatch(/^Line \d+, column \d+: /);
    expect((await compileDeckComponent('export default () => null;')).error).toBeUndefined();
    expect((await compileDeckComponent('const A = () => null;\nexport { A as default };')).error).toBeUndefined();
    const none = await compileDeckComponent('export const A = () => null;');
    expect(none.error).toContain('no default export');
    expect((await compileDeckComponent('   ')).error).toBe('The component has no code.');
  });

  it('offers in the frame exactly what the surface lists', () => {
    expect(Object.keys(FRAME_MODULES).sort()).toEqual(Object.keys(COMPONENT_IMPORT_SURFACE).sort());
    for (const [name, exported] of Object.entries(COMPONENT_IMPORT_SURFACE)) {
      if (exported !== '*') {
        expect(Object.keys(FRAME_MODULES[name]).sort()).toEqual([...exported].sort());
        for (const each of exported) {
          expect(FRAME_MODULES[name][each], `${name}.${each}`).toBeDefined();
        }
      }
    }
    expect(FRAME_MODULES.react.useState).toBeDefined();
    expect(FRAME_MODULES['@primer/octicons-react'].RocketIcon).toBeDefined();
  });

  it('has a link, the palette and the colour mode on the surface', async () => {
    expect(COMPONENT_IMPORT_SURFACE['@primer/react']).toContain('Link');
    expect(COMPONENT_IMPORT_SURFACE['@datalayer/primer-addons']).toContain('useColorPalette');
    expect(COMPONENT_IMPORT_SURFACE['@datalayer/decks']).toEqual(['useColorMode']);
    const compiled = await compileDeckComponent(
      [
        "import { useColorMode } from '@datalayer/decks';",
        "import { useColorPalette } from '@datalayer/primer-addons';",
        "import { Link } from '@primer/react';",
        'export default () => <Link href="#">{useColorMode() + String(useColorPalette().isLight)}</Link>;',
      ].join('\n'),
    );
    expect(compiled.error).toBeUndefined();
    // The page's own hook of the same name, for the same code drawn in the page.
    expect(typeof useColorMode).toBe('function');
  });

  it('sends a frame the palette of the theme in force', () => {
    const dark = frameThemeOf({ theme: 'datalayer', colorMode: 'dark' }, { '--dla-deck-accent': 'red' });
    expect(dark.colorMode).toBe('dark');
    expect(dark.palette?.isLight).toBe(false);
    expect(typeof dark.palette?.glow).toBe('string');
    expect(typeof dark.palette?.blue).toBe('string');
    const light = frameThemeOf({ theme: 'datalayer', colorMode: 'light' }, {});
    expect(light.palette?.isLight).toBe(true);
    // Data, as it crosses: nothing but colours and the flag.
    expect(JSON.parse(JSON.stringify(dark.palette))).toEqual(dark.palette);
    expect(Object.values(dark.palette ?? {}).every(value => typeof value === 'string' || typeof value === 'boolean')).toBe(true);
  });
});

describe('the example deck that carries components', () => {
  const file = resolve(__dirname, '../../examples/components/components.yaml');

  it('is valid with nothing registered, and its components compile', async () => {
    expect(validateDeck(carriedComponents)).toEqual([]);
    for (const component of carriedComponents.components ?? []) {
      const compiled = await compileDeckComponent(component.code);
      expect({ [component.name]: compiled.error }).toEqual({ [component.name]: undefined });
    }
  });

  it('is the YAML file of the examples folder (`DECK_EXAMPLE_WRITE=1` rewrites it)', () => {
    const text = deckSpecToYaml(carriedComponents);
    if (process.env.DECK_EXAMPLE_WRITE === '1') {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(text);
    expect(parseYaml(text)).toEqual(carriedComponents);
  });
});
