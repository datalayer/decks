/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The Datalayer design SVG plugin (`@datalayer/decks/plugin/design-svg`): the SVGs of
 * `@datalayer/design` contributed to the decks' components point, fetched
 * when the point is first read, each drawn in a box its props size and
 * recolour.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as design from '@datalayer/design';
import { buildReactorFromPlugins } from '@datalayer/reactor';
import DecksDesignSvgPlugin, {
  DECKS_DESIGN_SVG_PLUGIN_NAME,
  DECKS_DESIGN_SVG_PROVIDER,
} from '../plugins/designSvg/index';
import {
  DESIGN_SVG_LEFT_OUT,
  designSvgComponents,
  designSvgNames,
  designSvgTitle,
} from '../plugins/designSvg/components';
import { DecksDesignSvgEagerPlugin } from '../plugins/designSvg/plugin';
import { componentChoices, carryComponent, insertComponentSlide, propsExamples } from '../editor/componentList';
import { DeckComponents, DecksToolbarPlugin } from '../plugin';
import { DecksView } from '../plugin/DecksView';
import { openDeck, resetDecksState } from '../plugin/store';
import { clearDecks, registerDecks } from '../registry/catalog';
import { deckComponentDefinitions } from '../registry/components';
import type { DeckSpec } from '../types';
import { resetTestPlugins, useTestPlugins } from './support/reactorReact';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@datalayer/reactor/react', async () => (await import('./support/reactorReact')).reactorReact);

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const roots: Root[] = [];
const mount = (element: ReturnType<typeof createElement>): HTMLElement => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
};
const ready = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
};

beforeEach(() => {
  window.localStorage.clear();
  resetDecksState();
  clearDecks();
  resetTestPlugins();
});
afterEach(() => {
  roots.splice(0).forEach(root => act(() => root.unmount()));
  document.body.innerHTML = '';
});

describe('the design SVGs as deck components', () => {
  it('are the drawings the design package exports, under their own names', () => {
    const names = designSvgNames();
    expect(names.length).toBeGreaterThan(60);
    expect(names).toContain('SvgDeckArtifact');
    expect(names).toContain('SvgAgentsHero');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    // Every one is an export of the package, and the ones left out are too.
    for (const name of [...names, ...Object.keys(DESIGN_SVG_LEFT_OUT)]) {
      expect((design as Record<string, unknown>)[name], name).toBeDefined();
    }
    for (const name of Object.keys(DESIGN_SVG_LEFT_OUT)) {
      expect(names).not.toContain(name);
    }
    // Nothing but drawings: no constant, no hook.
    expect(names.every(name => /^Svg[A-Z0-9]/.test(name))).toBe(true);
  });

  it('say what each is, who provides it and the props it takes', () => {
    const definitions = designSvgComponents();
    expect(definitions.map(definition => definition.name)).toEqual(designSvgNames());
    const deckArtifact = definitions.find(definition => definition.name === 'SvgDeckArtifact');
    expect(deckArtifact).toMatchObject({
      description: 'The “Deck Artifact” illustration of the Datalayer design system.',
      provider: DECKS_DESIGN_SVG_PROVIDER,
    });
    expect(deckArtifact?.code).toBeUndefined();
    expect(Object.keys((deckArtifact?.propsSchema as { properties: object }).properties)).toEqual(['width', 'height', 'maxWidth', 'colors']);
    expect(deckArtifact?.examples?.map(example => example.label)).toEqual(['Narrower, centred', 'A box of its own', 'Recoloured']);
    expect(designSvgTitle('SvgJupyterMcp2')).toBe('Jupyter Mcp 2');
    expect(designSvgTitle('SvgOSAContributions')).toBe('OSA Contributions');
  });

  it('draw, every one of them, with no props at all', () => {
    for (const definition of designSvgComponents()) {
      const host = mount(createElement(definition.Component));
      const box = host.querySelector(`[data-design-svg="${definition.name}"]`) as HTMLElement | null;
      expect(box, definition.name).not.toBeNull();
      // Something drawn beside the box's own style: an SVG, or the element the few
      // drawings the package keeps as files fill once their file is read.
      expect(box?.children.length, definition.name).toBeGreaterThan(1);
      act(() => roots.pop()?.unmount());
      host.remove();
    }
  });

  it('are sized by their props, and recoloured by the colours a slide names', () => {
    const { Component } = designSvgComponents().find(definition => definition.name === 'SvgDeckArtifact')!;
    const plain = mount(createElement(Component));
    const box = plain.querySelector('[data-design-svg]') as HTMLElement;
    expect(box.style.width).toBe('100%');
    expect(box.style.height).toBe('100%');
    const themed = plain.querySelector('svg')!.outerHTML;

    const sized = mount(createElement(Component, { width: 640, height: '50%', maxWidth: 480, colors: { pop: '#123456', primary: '#654321' } }));
    const sizedBox = sized.querySelector('[data-design-svg]') as HTMLElement;
    expect(sizedBox.style.width).toBe('640px');
    expect(sizedBox.style.height).toBe('50%');
    expect(sizedBox.style.maxWidth).toBe('480px');
    const recoloured = sized.querySelector('svg')!.outerHTML;
    expect(recoloured).toContain('#123456');
    expect(recoloured).toContain('#654321');
    expect(themed).not.toContain('#123456');
  });
});

describe('the design SVG plugin', () => {
  it('is listed before its module is fetched, and fetched when the components point is read', async () => {
    const reactor = buildReactorFromPlugins([DecksDesignSvgPlugin]);
    reactor.start();
    await reactor.whenReady();
    expect(reactor.getManifest(DECKS_DESIGN_SVG_PLUGIN_NAME)).toMatchObject({
      displayName: DECKS_DESIGN_SVG_PROVIDER,
      lazy: true,
      loaded: false,
      contributesTo: [DeckComponents.id],
    });
    // The first read answers with what is there, and is what fetches the plugin.
    expect(reactor.getContributions(DeckComponents)).toEqual([]);
    await vi.waitFor(() => expect(reactor.getManifest(DECKS_DESIGN_SVG_PLUGIN_NAME)?.loaded).toBe(true));
    await vi.waitFor(() => expect(reactor.getContributions(DeckComponents).length).toBeGreaterThan(0));
    const contributed = reactor.getContributions(DeckComponents);
    expect(contributed.map(each => each.id)).toEqual(designSvgNames());
    expect(contributed.every(each => each.plugin === DECKS_DESIGN_SVG_PLUGIN_NAME)).toBe(true);
  });

  it('contributes one component per SVG when listed eagerly', async () => {
    const reactor = buildReactorFromPlugins([DecksDesignSvgEagerPlugin]);
    reactor.start();
    await reactor.whenReady();
    expect(reactor.getContributions(DeckComponents).map(each => each.value.name)).toEqual(designSvgNames());
  });

  it('makes its SVGs nameable in an open deck, offered under its name, and takes them away when switched off', async () => {
    const spec: DeckSpec = {
      deck: { title: 'Deck', template: 'datalayer' },
      slides: [{ type: 'component', title: 'A drawing', component: 'SvgDeckArtifact', props: { maxWidth: 480 } }],
    };
    registerDecks([{ collection: 'tests', slug: 'svg', spec, source: 'server' }]);
    const reactor = useTestPlugins([DecksToolbarPlugin, DecksDesignSvgPlugin]);
    act(() => openDeck('tests/svg'));
    const host = mount(createElement(DecksView));
    // The view reads the point, which fetches the plugin; its components follow.
    await act(async () => {
      await vi.waitFor(() => expect(deckComponentDefinitions().length).toBeGreaterThan(0));
    });
    await ready();
    expect(deckComponentDefinitions().every(definition => definition.provider === DECKS_DESIGN_SVG_PROVIDER)).toBe(true);
    const drawn = host.querySelector('.dla-deck-frame [data-design-svg="SvgDeckArtifact"]') as HTMLElement;
    expect(drawn.querySelector('svg[aria-label="Deck illustration"]')).not.toBeNull();
    expect(drawn.style.maxWidth).toBe('480px');

    // What the editor makes of it: a group of the dropdown, its examples, a slide, and no code to carry.
    expect(componentChoices([]).map(group => group.label)).toEqual([DECKS_DESIGN_SVG_PROVIDER]);
    expect(propsExamples(spec, 'SvgDeckArtifact', value => JSON.stringify(value)).map(example => example.label)).toEqual([
      'Narrower, centred',
      'A box of its own',
      'Recoloured',
      'Slide 1',
    ]);
    expect(insertComponentSlide(spec, 'SvgAgentsHero', 0).spec?.slides[1]).toEqual({
      type: 'component',
      title: 'Svg Agents Hero',
      component: 'SvgAgentsHero',
    });
    expect(carryComponent(spec, 'SvgDeckArtifact').problem).toBe(
      'SvgDeckArtifact is drawn by Datalayer Design SVG and gives no code a deck can carry: a deck that names it is drawn where Datalayer Design SVG is.',
    );

    await act(async () => {
      await reactor.disable(DECKS_DESIGN_SVG_PLUGIN_NAME);
    });
    expect(deckComponentDefinitions()).toEqual([]);
    expect(host.querySelector('[data-design-svg]')).toBeNull();
  });
});
