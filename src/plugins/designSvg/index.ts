/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `@datalayer/decks/plugin/design-svg` — the Datalayer design illustrations
 * as components a deck's slides may name.
 *
 * A frontend plugin for a Reactor host that mounts `@datalayer/decks/plugin`,
 * an entry of the decks package a host lists or leaves out.
 * It contributes one component per SVG of `@datalayer/design` to the decks
 * plugin's `DeckComponents` point, under the SVG's own name
 * (`SvgDeckArtifact`, `SvgAgentsHero`…): each is then offered by the *Edit
 * slide* panel's component dropdowns under *Datalayer Design SVG*, listed on
 * its *Components* tab with a preview and props examples, and drawn by any
 * slide that names it.
 *
 * What is exported here is the plugin's manifest, and no drawing: the
 * module that imports `@datalayer/design` is fetched when the decks view
 * first reads the components point, so a host that lists the plugin and
 * never opens a deck never downloads an illustration.
 *
 * Optional: the decks work without it. A deck that names one of these
 * components is drawn where this plugin is on; elsewhere the slide says the
 * component is unknown, as for any component a deck names and does not
 * carry.
 *
 * @module
 */

import { defineLazyPlugin, onContributionPoint } from '@datalayer/reactor';
// The point alone: the decks plugin itself is the host's to list.
import { DeckComponents } from '../../plugin/points';

import {
  DECKS_DESIGN_SVG_DESCRIPTION,
  DECKS_DESIGN_SVG_PLUGIN_NAME,
  DECKS_DESIGN_SVG_PROVIDER,
} from './names';

export const DecksDesignSvgPlugin = defineLazyPlugin({
  name: DECKS_DESIGN_SVG_PLUGIN_NAME,
  version: '1.0.0',
  displayName: DECKS_DESIGN_SVG_PROVIDER,
  description: DECKS_DESIGN_SVG_DESCRIPTION,
  octicon: 'image',
  emoji: '\u{1F3A8}',
  package: '@datalayer/decks',
  tags: ['decks', 'design', 'svg'],
  declares: { contributesTo: [DeckComponents.id] },
  // Fetched when something reads the components a slide may name: an open deck.
  activationEvents: [onContributionPoint(DeckComponents)],
  load: () => import('./plugin'),
});

export { DECKS_DESIGN_SVG_PLUGIN_NAME, DECKS_DESIGN_SVG_PROVIDER } from './names';
// What a design SVG is given by a slide, for a host or a deck's author that types its props.
export type { DesignSvgProps } from './components';

export default DecksDesignSvgPlugin;
