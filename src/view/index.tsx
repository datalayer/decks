/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The drawing of a deck's page (`ui://datalayer-decks/view.html`): what
 * `scripts/view.mjs` bundles into `datalayer_decks/view/view.js`, the one
 * script the page runs beside the frame's own.
 *
 * @module view
 */

import { createRoot, type Root } from 'react-dom/client';
import { DeckShown, noticeDeckComponents, type DeckShownData } from './DeckShown';
import type { DatalayerView } from './host';

let mounted: Root | undefined;

const view: DatalayerView<DeckShownData> = {
  render(root, data, host) {
    mounted ??= createRoot(root);
    noticeDeckComponents(data.components);
    // `host` is the same object at every call: its state is read here, so a change of it is drawn.
    mounted.render(<DeckShown data={data} host={{ ...host, theme: host.theme, busy: host.busy, calls: host.calls }} />);
  },
};

window.datalayerView = view as DatalayerView<never>;
