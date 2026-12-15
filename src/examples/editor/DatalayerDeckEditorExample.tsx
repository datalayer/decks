/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * `DeckEditor` with Datalayer as the backend: sign in with a token, pick a
 * space, open one of its decks or start a new one, and Save writes it to the
 * space. Everything goes through `@datalayer/core`: its configuration says
 * where the services are (pass `configuration` for a deployment of your own),
 * its session holds the token.
 *
 * In the example app: `?example=datalayer`.
 *
 * @module examples/editor/DatalayerDeckEditorExample
 */

import type { JSX } from 'react';
import { DatalayerDecks } from '../../datalayer/DatalayerDecks';
import { DatalayerSession, type DatalayerSessionProps } from '@datalayer/core/lib/components/session';

export type DatalayerDeckEditorExampleProps = Pick<DatalayerSessionProps, 'configuration' | 'token'>;

export const DatalayerDeckEditorExample = ({ configuration, token }: DatalayerDeckEditorExampleProps): JSX.Element => (
  <DatalayerSession configuration={configuration} token={token}>
    <DatalayerDecks />
  </DatalayerSession>
);

export default DatalayerDeckEditorExample;
