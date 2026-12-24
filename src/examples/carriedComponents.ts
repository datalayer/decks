/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck that carries its own React components, as code.
 *
 * The five components below are part of the deck (`components`): exported to
 * YAML, stored, shared or imported elsewhere, the deck draws them where it
 * is opened, with nothing registered by the host. Each is drawn in a
 * sandboxed frame with no network, and imports only what
 * `COMPONENT_IMPORT_SURFACE` lists.
 *
 * Between them they show what a component of a deck can be: a mark under a
 * title (`LayersMark`, a title's `visual`), a drawing from a slide's props
 * (`QuarterBars`, a `component` slide), a chart in SVG (`TrendLine`, a
 * column), and two that hold state (`ClickCounter`, a column; `PlanSwitch`,
 * a block of a stack).
 *
 * @module examples/carriedComponents
 */

import type { DeckSpec } from '../types';

/** The mark under the title: what the deck is made of, the last one filled. */
const LAYERS_MARK = `import { CodeIcon } from '@primer/octicons-react';

export default function LayersMark({ layers = ['Slides', 'Components'] }: { layers?: string[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      {layers.map((layer, index) => {
        const last = index === layers.length - 1;
        return (
          <span
            key={layer}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 18px',
              borderRadius: 999,
              border: '2px solid var(--dla-deck-accent)',
              background: last ? 'var(--dla-deck-accent)' : 'transparent',
              color: last ? 'var(--dla-deck-background)' : 'inherit',
              fontSize: 20,
              fontWeight: 600,
            }}
          >
            {last ? <CodeIcon size={20} /> : null}
            {layer}
          </span>
        );
      })}
    </div>
  );
}
`;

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

/** A line through the points a slide gives, drawn in SVG: no library, the deck's colours. */
const TREND_LINE = `type Point = { label: string; value: number };

const WIDTH = 560;
const HEIGHT = 300;
const PAD = 40;

export default function TrendLine({ points = [], unit = '' }: { points?: Point[]; unit?: string }) {
  const most = Math.max(1, ...points.map(point => point.value));
  const step = points.length > 1 ? (WIDTH - 2 * PAD) / (points.length - 1) : 0;
  const floor = HEIGHT - PAD;
  const placed = points.map((point, index) => ({
    ...point,
    x: PAD + index * step,
    y: floor - (point.value / most) * (HEIGHT - 2 * PAD),
  }));
  const line = placed.map(point => point.x + ',' + point.y).join(' ');
  const under = placed.length > 1 ? PAD + ',' + floor + ' ' + line + ' ' + placed[placed.length - 1].x + ',' + floor : '';
  return (
    <svg
      viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT}
      role="img"
      aria-label={'A line through ' + points.length + ' points'}
      style={{ display: 'block', width: '100%', height: 'auto' }}
    >
      <line x1={PAD} y1={floor} x2={WIDTH - PAD} y2={floor} style={{ stroke: 'var(--dla-deck-muted)', strokeWidth: 1 }} />
      {under ? (
        <polygon points={under} style={{ fill: 'color-mix(in srgb, var(--dla-deck-accent) 18%, transparent)' }} />
      ) : null}
      <polyline
        points={line}
        style={{ fill: 'none', stroke: 'var(--dla-deck-accent)', strokeWidth: 4, strokeLinejoin: 'round', strokeLinecap: 'round' }}
      />
      {placed.map(point => (
        <g key={point.label}>
          <circle cx={point.x} cy={point.y} r={6} style={{ fill: 'var(--dla-deck-accent)' }} />
          <text x={point.x} y={point.y - 14} textAnchor="middle" style={{ fill: 'currentColor', fontSize: 16, fontWeight: 600 }}>
            {point.value}
            {unit}
          </text>
          <text x={point.x} y={floor + 24} textAnchor="middle" style={{ fill: 'var(--dla-deck-muted)', fontSize: 14 }}>
            {point.label}
          </text>
        </g>
      ))}
    </svg>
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
      <div style={{ display: 'flex', gap: 8 }}>
        <Button variant="primary" leadingVisual={PlusIcon} onClick={() => setCount(count + 1)}>
          One more
        </Button>
        <Button disabled={count === 0} onClick={() => setCount(0)}>
          Start over
        </Button>
      </div>
    </Card>
  );
}
`;

/** A switch between two prices a slide gives: state the component keeps, and what it works out from it. */
const PLAN_SWITCH = `import { useState } from 'react';
import { Card } from '@datalayer/primer-addons';
import { Button, Label, Text } from '@primer/react';
import { SyncIcon } from '@primer/octicons-react';

type Props = { monthly?: number; yearly?: number; currency?: string };

export default function PlanSwitch({ monthly = 20, yearly = 200, currency = '€' }: Props) {
  const [byYear, setByYear] = useState(false);
  const saved = monthly * 12 - yearly;
  return (
    <Card border p={4} gap={3}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Text sx={{ fontSize: 20, color: 'var(--dla-deck-muted)' }}>{byYear ? 'Paid by the year' : 'Paid by the month'}</Text>
        {byYear && saved > 0 ? (
          <Label variant="success">
            {currency}
            {saved} less
          </Label>
        ) : null}
      </div>
      <Text sx={{ fontSize: 56, fontWeight: 700, color: 'var(--dla-deck-accent)' }}>
        {currency}
        {byYear ? yearly : monthly}
      </Text>
      <Button leadingVisual={SyncIcon} aria-pressed={byYear} onClick={() => setByYear(!byYear)}>
        {byYear ? 'Show by the month' : 'Show by the year'}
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
      visual: 'LayersMark',
      visualProps: { layers: ['Slides', 'Theme', 'Components'] },
      notes:
        'Even the three marks under the title are a component of the deck: a title names one as its `visual`, and ' +
        'gives it `visualProps`.',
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
      id: 'trend',
      type: 'two-columns',
      title: 'A chart in SVG, beside the words',
      subtitle: 'A column of a slide is a component as readily as a whole slide.',
      left: {
        type: 'bullets',
        items: [
          'Plain SVG: a line, the area under it, a dot and a label per point',
          'No charting library: a component imports React and the design system',
          'The deck’s colours, from the theme in force: `var(--dla-deck-accent)`',
          'Change `points` in the slide’s specification and the line follows',
        ],
      },
      right: {
        type: 'component',
        component: 'TrendLine',
        props: {
          unit: '%',
          points: [
            { label: 'Mon', value: 42 },
            { label: 'Tue', value: 48 },
            { label: 'Wed', value: 45 },
            { label: 'Thu', value: 61 },
            { label: 'Fri', value: 74 },
          ],
        },
      },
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
      id: 'blocks',
      type: 'two-columns',
      title: 'A block among blocks',
      subtitle: 'In a stack, a component sits above or under words, a list, a picture.',
      left: {
        type: 'stack',
        blocks: [
          { type: 'component', component: 'PlanSwitch', props: { monthly: 20, yearly: 200, currency: '€' } },
          { type: 'text', content: 'It holds its own state: the switch, and what the year saves.' },
        ],
      },
      right: {
        type: 'stack',
        blocks: [
          {
            type: 'component',
            component: 'TrendLine',
            props: {
              points: [
                { label: 'Jan', value: 3 },
                { label: 'Feb', value: 5 },
                { label: 'Mar', value: 9 },
              ],
            },
          },
          { type: 'text', content: 'The same component as two slides ago, given other points.' },
        ],
      },
    },
    {
      id: 'closing',
      type: 'closing',
      title: 'Open the slide panel',
      subtitle: 'Components: each one as its code and as a live preview. Specification: the slide and the deck, as YAML.',
    },
  ],
  components: [
    {
      name: 'LayersMark',
      description: 'A row of marks from `layers: [text]`, the last one filled: a title’s visual.',
      props: { layers: ['Slides', 'Components'] },
      code: LAYERS_MARK,
    },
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
      name: 'TrendLine',
      description: 'A line in SVG through `points: [{label, value}]`, each with its value.',
      props: {
        unit: '%',
        points: [
          { label: 'Mon', value: 42 },
          { label: 'Tue', value: 48 },
          { label: 'Wed', value: 61 },
        ],
      },
      code: TREND_LINE,
    },
    {
      name: 'ClickCounter',
      description: 'A number, a button that adds one and one that starts over.',
      props: { label: 'Clicks' },
      code: CLICK_COUNTER,
    },
    {
      name: 'PlanSwitch',
      description: 'A price by the month or by the year, from `monthly` and `yearly`, and what the year saves.',
      props: { monthly: 20, yearly: 200, currency: '€' },
      code: PLAN_SWITCH,
    },
  ],
};
