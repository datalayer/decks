/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The plugin itself, behind the manifest of `./index`: every SVG of
 * `@datalayer/design` contributed to the decks' components point.
 *
 * Declarative: nothing about a contribution depends on what the plugin
 * built. A host that wants the illustrations at startup rather than when a
 * deck first opens lists this plugin in place of the lazy one, from
 * `@datalayer/decks/plugin/design-svg/eager`.
 *
 * @module plugin
 */

import { contribution, definePlugin } from '@datalayer/reactor';
import { DeckComponents } from '../../plugin/points';
import { designSvgComponents } from './components';
import {
  DECKS_DESIGN_SVG_DESCRIPTION,
  DECKS_DESIGN_SVG_PLUGIN_NAME,
  DECKS_DESIGN_SVG_PROVIDER,
} from './names';

export const DecksDesignSvgEagerPlugin = definePlugin({
  name: DECKS_DESIGN_SVG_PLUGIN_NAME,
  version: '1.0.0',
  displayName: DECKS_DESIGN_SVG_PROVIDER,
  description: DECKS_DESIGN_SVG_DESCRIPTION,
  octicon: 'image',
  emoji: '\u{1F3A8}',
  contributes: designSvgComponents().map(definition =>
    contribution(DeckComponents, definition, { id: definition.name }),
  ),
});

export default DecksDesignSvgEagerPlugin;
