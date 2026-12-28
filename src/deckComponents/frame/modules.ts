/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The modules a deck's component may import, as the frame holds them.
 *
 * The same list as `COMPONENT_IMPORT_SURFACE` (`../surface.ts`), written as
 * imports so the frame's bundle carries these and nothing else; a test keeps
 * the two equal. Named imports, not whole packages, where the surface is a
 * list: the bundle is sent to every frame. The two hooks that read the theme
 * (`useColorPalette`, `useColorMode`) are the frame's own (`./theme`): they
 * answer what the page said, not a store the frame does not have.
 *
 * @module deckComponents/frame/modules
 */

import * as React from 'react';
import * as Octicons from '@primer/octicons-react';
import { Box } from '@datalayer/primer-addons/lib/components/box/Box';
import { Card } from '@datalayer/primer-addons/lib/components/card/Card';
import { Notice } from '@datalayer/primer-addons/lib/components/card/Notice';
import {
  Button,
  CounterLabel,
  Heading,
  IconButton,
  Label,
  Link,
  ProgressBar,
  Spinner,
  StateLabel,
  Text,
  Truncate,
} from '@primer/react';
import { useColorMode, useColorPalette } from './theme';

export const FRAME_MODULES: Record<string, Record<string, unknown>> = {
  react: { ...React, default: React },
  '@primer/octicons-react': { ...Octicons },
  '@datalayer/primer-addons': { Box, Card, Notice, useColorPalette },
  '@primer/react': {
    Text,
    Heading,
    Label,
    Button,
    IconButton,
    CounterLabel,
    StateLabel,
    ProgressBar,
    Spinner,
    Truncate,
    Link,
  },
  '@datalayer/decks': { useColorMode },
};
