/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck that carries its own React components, as code.
 *
 * The two components below are part of the deck (`components`): exported to
 * YAML, stored, shared or imported elsewhere, the deck draws them where it
 * is opened, with nothing registered by the host. Each is drawn in a
 * sandboxed frame with no network, and imports only what
 * `COMPONENT_IMPORT_SURFACE` lists.
 *
 * @module examples/carriedComponents
 */

import type { DeckSpec } from '../types';

/** Bars, from the props a slide gives: the deck's colours, no library. */
const QUARTER_BARS = `import { Box } from '@datalayer/primer-addons';

type Bar = { label: string; value: number };

export default function QuarterBars({ bars = [], unit = '' }: { bars?: Bar[]; unit?: string }) {
  const most = Math.max(1, ...bars.map(bar => bar.value));
  return (
    <Box display="flex" alignItems="flex-end" gap={4} style={{ height: 360, padding: '0 8px' }}>
      {bars.map((bar, index) => (
        <div key={bar.label} style={{ flex: 1, display: 'grid', gap: 8, justifyItems: 'center' }}>
          <span style={{ fontSize: 22, fontWeight: 600 }}>
            {bar.value}
            {unit}
          </span>
          <div
            style={{
              width: '100%',
              height: Math.round((bar.value / most) * 260),
              borderRadius: 10,
              background:
                index === bars.length - 1
                  ? 'var(--dla-deck-accent)'
                  : 'color-mix(in srgb, var(--dla-deck-accent) 35%, transparent)',
            }}
          />
          <span style={{ fontSize: 18, color: 'var(--dla-deck-muted)' }}>{bar.label}</span>
        </div>
      ))}
    </Box>
  );
}
`;

/** A counter: a component of a deck is live, not a picture. */
const CLICK_COUNTER = `import { useState } from 'react';
import { Card } from '@datalayer/primer-addons';
import { Button, Text } from '@primer/react';
import { PlusIcon } from '@primer/octicons-react';

export default function ClickCounter({ label = 'Clicks' }: { label?: string }) {
  const [count, setCount] = useState(0);
  return (
    <Card border p={4} gap={3}>
      <Text sx={{ fontSize: 20, color: 'var(--dla-deck-muted)' }}>{label}</Text>
      <Text sx={{ fontSize: 64, fontWeight: 700, color: 'var(--dla-deck-accent)' }}>{count}</Text>
      <Button leadingVisual={PlusIcon} onClick={() => setCount(count + 1)}>
        One more
      </Button>
    </Card>
  );
}
`;

export const carriedComponents: DeckSpec = {
  deck: {
    title: 'Components in a deck',
    subtitle: 'React components the deck carries as code',
    description: 'A deck whose slides draw React components written in the deck itself.',
    template: 'datalayer',
    icon: 'stack',
  },
  slides: [
    {
      id: 'title',
      type: 'title',
      title: 'Components in a deck',
      subtitle: 'React components the deck carries as code',
    },
    {
      id: 'bars',
      type: 'component',
      title: 'A component of the deck, drawn from a slide’s props',
      subtitle: 'The slide names it and gives it data; the code is in the deck’s `components`.',
      cornerRibbon: { text: 'Carried', tone: 'accent' },
      component: 'QuarterBars',
      props: {
        unit: 'k',
        bars: [
          { label: 'Q1', value: 12 },
          { label: 'Q2', value: 19 },
          { label: 'Q3', value: 27 },
          { label: 'Q4', value: 41 },
        ],
      },
      notes:
        'This chart is not a picture and not something the application registered: it is forty lines of TSX in the ' +
        'deck’s own specification. Export the deck and the code travels in the YAML; import it anywhere and it is drawn.',
    },
    {
      id: 'live',
      type: 'two-columns',
      title: 'Live, and kept apart',
      cornerRibbon: { text: 'Sandboxed', tone: 'success' },
      left: {
        type: 'bullets',
        items: [
          'Drawn in a sandboxed frame: the code cannot read the page, its cookies or its storage',
          'No network: no fetch, no remote script, image or font',
          'It imports React and the design system, and nothing else',
          'What goes wrong is said on the slide, never a blank',
        ],
      },
      right: { type: 'component', component: 'ClickCounter', props: { label: 'Clicks on this slide' } },
    },
    {
      id: 'closing',
      type: 'closing',
      title: 'Open the Components tab',
      subtitle: 'Each component as its code and as a live preview.',
    },
  ],
  components: [
    {
      name: 'QuarterBars',
      description: 'Bars from `bars: [{label, value}]`, the last one in the accent.',
      props: {
        unit: 'k',
        bars: [
          { label: 'Q1', value: 12 },
          { label: 'Q2', value: 19 },
        ],
      },
      code: QUARTER_BARS,
    },
    {
      name: 'ClickCounter',
      description: 'A number and a button that adds one.',
      props: { label: 'Clicks' },
      code: CLICK_COUNTER,
    },
  ],
};
