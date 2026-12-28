/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What the container exposes as `./plugin`: the decks plugin, default export,
 * which is what a host's remote loader reads; and the toolbar of the open
 * deck, a plugin of its own, as the named export
 * `datalayer_decks/extension.py` declares for it.
 */

export {
  DecksPlugin,
  DecksToolbarPlugin,
  DECKS_COMMANDS,
  DECKS_PLUGIN_NAME,
  DECKS_TOOLBAR_PLUGIN_NAME,
} from '@datalayer/decks/plugin';
export { default } from '@datalayer/decks/plugin';
