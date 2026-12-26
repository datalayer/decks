/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The side panels of `DeckView`: *Appearance* (the whole deck's theme and
 * colour mode), *Template* (the whole deck's template), *Layout* (the
 * current slide's layout, as picture tiles), *New slide* (the layout a slide
 * is added in) and *Edit slide* (on three tabs: what the current slide says,
 * as fields; the deck's React components, as code and preview; the
 * specification of the slide or of the whole deck, as YAML).
 *
 * One panel at a time, beside the deck — under it on a narrow screen —
 * framed like the speaker notes: a primer-addons `Card` with its name and a
 * close button. It takes the focus when it opens, Escape closes it, and the
 * focus goes back to the button that opened it.
 *
 * @module DeckPanels
 */

import type { ComponentType, JSX, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Flash, FormControl, IconButton, Radio, RadioGroup, SegmentedControl, Select, Text, TextInput, Textarea } from '@primer/react';
import { Box, Card, ViewTabs, type ViewTab } from '@datalayer/primer-addons';
import { CodeIcon, FileCodeIcon, GrabberIcon, PinIcon, PinSlashIcon, PlusIcon, TrashIcon, TypographyIcon, XIcon } from '@primer/octicons-react';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { YAML_SPEC_TEXT, deckSpecToYaml, slideToYaml } from './specYaml';
import { validateDeckText } from './editor/specText';
import { DeckComponentsPanel, type ComponentCodeEditorProps } from './editor/DeckComponentsPanel';
import { DECK_CHOICES, NAMED_CHOICE, componentChoices, type ComponentChoiceGroup } from './editor/componentList';
import { deckComponentDefinitions, subscribeDeckComponents, type DeckComponentDefinition } from './registry/components';
import { DeckComponentsLoading } from './DeckSpecToDraw';
import { componentsNamedBy, mergeDeckComponents } from './deckComponents/spec';
import {
  DECK_COLOR_MODES,
  deckThemeOptions,
  type DeckAppearance,
  type DeckAppearanceSource,
} from './appearance';
import { deckTemplates } from './templates';
import { SLIDE_LAYOUT_LABELS, slideLayoutChoices, slideLayouts, switchSlide } from './slideLayouts';
import { NEW_SLIDE_LAYOUTS } from './slideOps';
import { validateDeckComponents, validateDeckSpec } from './validation';
import type { ColorMode, ThemeVariant } from '@datalayer/primer-addons';
import type { BlockSpec, DeckComponentSpec, DeckSpec, SlideSpec, SlideType } from './types';

/** A panel `DeckView` opens beside the deck. */
export type DeckPanel = 'appearance' | 'deck' | 'template' | 'layout' | 'new-slide' | 'slide';

/** The id of a panel's region, for its button's `aria-controls`. */
export const deckPanelId = (base: string, panel: DeckPanel): string => `${base}-${panel}`;

/**
 * Whether the open panel floats over the page, and how it is moved: given by
 * `DeckView` while it holds the panel beside the deck. Floating, the slide
 * takes the whole width and the panel is dragged by its header; docked, it
 * keeps its column. Absent (presenting, the panel already over the deck), the
 * panel has no such control.
 */
export type DeckPanelFloat = {
  floating: boolean;
  onToggle: () => void;
  /** A press on the header of a floating panel: the drag starts there. */
  onDragStart: (event: PointerEvent<HTMLElement>) => void;
};

export const DeckPanelFloatContext = createContext<DeckPanelFloat | undefined>(undefined);

type SidePanelProps = {
  id: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/** The frame every panel shares. */
export const DeckSidePanel = ({ id, title, onClose, children }: SidePanelProps): JSX.Element => {
  const headingId = useId();
  const frame = useRef<HTMLElement | null>(null);
  const float = useContext(DeckPanelFloatContext);
  const floating = Boolean(float?.floating);
  // The header moves a floating panel, but not from its buttons.
  const onHeaderPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (!floating || event.button !== 0 || (event.target as HTMLElement).closest('button')) {
      return;
    }
    float?.onDragStart(event);
  };
  useEffect(() => {
    // Into the panel on open, so a keyboard user is where they asked to be.
    frame.current?.focus();
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  };
  return (
    <Card
      ref={frame}
      id={id}
      as="section"
      role="region"
      aria-labelledby={headingId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-deck-panel=""
      // Its keys are its own, not the deck's (see deckChrome).
      data-deck-chrome=""
      data-deck-panel-floating={floating ? '' : undefined}
      border
      shadow={floating ? 'large' : 'none'}
      p={3}
      gap={3}
      minWidth={0}
      sx={{ outline: 'none' }}
    >
      <Box
        display="flex"
        alignItems="center"
        justifyContent="space-between"
        gap={2}
        onPointerDown={onHeaderPointerDown}
        data-deck-panel-handle={floating ? '' : undefined}
        sx={floating ? { cursor: 'move', userSelect: 'none', touchAction: 'none' } : undefined}
      >
        <Box display="flex" alignItems="center" gap={1} minWidth={0}>
          {floating ? (
            <Box as="span" color="fg.muted" display="inline-flex" aria-hidden="true">
              <GrabberIcon size={16} />
            </Box>
          ) : null}
          <Text as="h3" id={headingId} sx={{ fontSize: 2, fontWeight: 'bold', m: 0 }}>
            {title}
          </Text>
        </Box>
        <Box display="flex" alignItems="center" gap={1}>
          {float ? (
            <IconButton
              icon={floating ? PinIcon : PinSlashIcon}
              aria-label={floating ? `Dock ${title} beside the slide` : `Float ${title} over the slide`}
              aria-pressed={floating}
              data-deck-panel-float=""
              variant="invisible"
              size="small"
              onClick={float.onToggle}
            />
          ) : null}
          <IconButton icon={XIcon} aria-label={`Close ${title}`} variant="invisible" size="small" onClick={onClose} />
        </Box>
      </Box>
      {children}
    </Card>
  );
};

// --- Appearance -------------------------------------------------------------

type AppearancePanelProps = {
  id: string;
  spec: DeckSpec;
  /** The choice in force. */
  choice: DeckAppearance;
  /** Whether it is saved into the deck (its owner) or kept for this reader. */
  owner: boolean;
  /** The theme in force, for the pickers' starting point. */
  current: { theme: ThemeVariant; colorMode: ColorMode };
  onChoose: (choice: DeckAppearance) => void;
  onClose: () => void;
};

const MODE_LABELS: Record<ColorMode, string> = { light: 'Light', dark: 'Dark', auto: 'Auto' };

export const AppearancePanel = ({
  id,
  spec,
  choice,
  owner,
  current,
  onChoose,
  onClose,
}: AppearancePanelProps): JSX.Element => {
  const themes = deckThemeOptions();
  const labelOf = (variant?: string) => themes.find(option => option.variant === variant)?.label ?? variant;
  const asked = [labelOf(spec.deck.theme), spec.deck.colorMode && MODE_LABELS[spec.deck.colorMode]]
    .filter(Boolean)
    .join(', ');
  const variant = choice.variant ?? current.theme;
  const colorMode = choice.colorMode ?? current.colorMode;
  const custom = (patch: Partial<DeckAppearance>) =>
    onChoose({ source: 'custom', variant, colorMode, ...patch });
  const pick = (source: DeckAppearanceSource) =>
    source === 'custom' ? custom({}) : onChoose({ source });
  return (
    <DeckSidePanel id={id} title="Appearance" onClose={onClose}>
      <Text sx={{ color: 'fg.muted', fontSize: 1 }}>
        {owner
          ? 'The theme and colour mode of the whole deck, saved with it: everyone who reads it sees it so.'
          : 'How you see this deck, kept in this browser. The deck itself is not changed.'}
      </Text>
      <RadioGroup name={`${id}-source`} onChange={value => value && pick(value as DeckAppearanceSource)}>
        <RadioGroup.Label visuallyHidden>Theme source</RadioGroup.Label>
        <FormControl>
          <Radio value="site" checked={choice.source === 'site' || (choice.source === 'deck' && !asked)} />
          <FormControl.Label>Follow the host</FormControl.Label>
          <FormControl.Caption>The theme and colour mode of where the deck is shown: the site, or the editor it is opened in.</FormControl.Caption>
        </FormControl>
        {!owner && asked && (
          <FormControl>
            <Radio value="deck" checked={choice.source === 'deck'} />
            <FormControl.Label>As the deck was made</FormControl.Label>
            <FormControl.Caption>{asked}</FormControl.Caption>
          </FormControl>
        )}
        <FormControl>
          <Radio value="custom" checked={choice.source === 'custom'} />
          <FormControl.Label>{owner ? 'The deck’s own' : 'Choose'}</FormControl.Label>
          <FormControl.Caption>A theme and colour mode picked below.</FormControl.Caption>
        </FormControl>
      </RadioGroup>
      {choice.source === 'custom' && (
        <Box display="flex" flexDirection="column" gap={3}>
          <FormControl>
            <FormControl.Label>Theme</FormControl.Label>
            <Select
              block
              value={variant}
              onChange={event => custom({ variant: event.target.value as ThemeVariant })}
            >
              {themes.map(option => (
                <Select.Option key={option.variant} value={option.variant}>
                  {option.label}
                </Select.Option>
              ))}
            </Select>
          </FormControl>
          <Box display="flex" flexDirection="column" gap={1}>
            <Text id={`${id}-mode`} sx={{ fontSize: 1, fontWeight: 'semibold' }}>
              Colour mode
            </Text>
            <SegmentedControl aria-labelledby={`${id}-mode`} size="small" fullWidth>
              {DECK_COLOR_MODES.map(mode => (
                <SegmentedControl.Button
                  key={mode}
                  selected={colorMode === mode}
                  onClick={() => custom({ colorMode: mode })}
                >
                  {MODE_LABELS[mode]}
                </SegmentedControl.Button>
              ))}
            </SegmentedControl>
          </Box>
        </Box>
      )}
    </DeckSidePanel>
  );
};

// --- Template ---------------------------------------------------------------

type TemplatePanelProps = {
  id: string;
  spec: DeckSpec;
  onChoose: (name: string) => void;
  onClose: () => void;
};

/** A swatch of a template: its background, a heading bar and a body bar. */
const TemplateSwatch = ({ name }: { name: string }): JSX.Element => {
  const fixed = name === 'datalayer-ink';
  const blank = name === 'blank';
  return (
    <svg viewBox="0 0 64 36" width={64} height={36} aria-hidden="true" style={{ flex: '0 0 auto', borderRadius: 4 }}>
      <rect width="64" height="36" fill={fixed ? '#0b0f14' : 'var(--bgColor-muted, #f6f8fa)'} />
      <rect x="6" y="7" width="30" height="4" rx="1" fill={fixed ? '#f0f6fc' : 'var(--fgColor-default, #1f2328)'} />
      <rect x="6" y="15" width="44" height="2.5" rx="1" fill={fixed ? '#9bb0c0' : 'var(--fgColor-muted, #59636e)'} />
      <rect x="6" y="20" width="38" height="2.5" rx="1" fill={fixed ? '#9bb0c0' : 'var(--fgColor-muted, #59636e)'} />
      {!blank && (
        <>
          <rect x="6" y="29" width="8" height="2.5" rx="1" fill={fixed ? '#2ecc71' : 'var(--fgColor-accent, #0969da)'} />
          <rect x="48" y="29" width="10" height="2" rx="1" fill={fixed ? '#9bb0c0' : 'var(--fgColor-muted, #59636e)'} />
        </>
      )}
    </svg>
  );
};

/** Arrow keys move between the options of a radio group, as a native one does. */
const roveRadios = (event: KeyboardEvent<HTMLElement>): void => {
  const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'];
  if (!keys.includes(event.key)) {
    return;
  }
  const group = event.currentTarget;
  const radios = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
  const at = radios.indexOf(document.activeElement as HTMLElement);
  if (at < 0) {
    return;
  }
  event.preventDefault();
  const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
  radios[(at + step + radios.length) % radios.length].focus();
};

export const TemplatePanel = ({ id, spec, onChoose, onClose }: TemplatePanelProps): JSX.Element => {
  const templates = Object.values(deckTemplates);
  const chosen = spec.deck.template;
  return (
    <DeckSidePanel id={id} title="Template" onClose={onClose}>
      <Text sx={{ color: 'fg.muted', fontSize: 1 }}>The look of every slide of the deck.</Text>
      <Box
        role="radiogroup"
        aria-label="Template"
        display="flex"
        flexDirection="column"
        gap={2}
        onKeyDown={roveRadios}
      >
        {templates.map(template => {
          const selected = template.name === chosen;
          return (
            <Card
              key={template.name}
              as="button"
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected || (!templates.some(t => t.name === chosen) && template === templates[0]) ? 0 : -1}
              onClick={() => onChoose(template.name)}
              data-template={template.name}
              border
              shadow="none"
              selected={selected}
              interactive
              flexDirection="row"
              alignItems="center"
              gap={3}
              p={2}
              sx={{ textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit' }}
            >
              <TemplateSwatch name={template.name} />
              <Box display="flex" flexDirection="column" minWidth={0}>
                <Text sx={{ fontWeight: 'semibold', fontSize: 1 }}>{template.label}</Text>
                <Text sx={{ color: 'fg.muted', fontSize: 0 }}>{template.description}</Text>
              </Box>
            </Card>
          );
        })}
      </Box>
    </DeckSidePanel>
  );
};

// --- Layout -----------------------------------------------------------------

/** The bars and boxes a layout's tile is drawn with, in a 64×36 box. */
const TILE_SHAPES: Record<SlideType, JSX.Element> = (() => {
  const bar = (x: number, y: number, w: number, h = 2.5, strong = false) => (
    <rect key={`${x}-${y}-${w}`} x={x} y={y} width={w} height={h} rx={1} opacity={strong ? 1 : 0.45} />
  );
  const box = (x: number, y: number, w: number, h: number) => (
    <rect key={`b${x}-${y}`} x={x} y={y} width={w} height={h} rx={1.5} fill="none" stroke="currentColor" strokeWidth={1} opacity={0.6} />
  );
  const heading = bar(6, 5, 26, 3.5, true);
  return {
    title: <>{bar(10, 13, 44, 5, true)}{bar(16, 22, 32)}</>,
    section: <>{bar(6, 15, 36, 5, true)}{bar(6, 23, 4, 2, true)}</>,
    statement: <>{bar(10, 12, 44, 3.5, true)}{bar(14, 18, 36, 3.5, true)}{bar(22, 26, 20)}</>,
    bullets: <>{heading}{[13, 19, 25].map(y => <g key={y}>{bar(8, y, 2.5, 2.5, true)}{bar(13, y, 36)}</g>)}</>,
    // The same points spread down to the bottom: the space between them is what changes.
    'bullets-auto': <>{heading}{[12, 21, 30].map(y => <g key={y}>{bar(8, y, 2.5, 2.5, true)}{bar(13, y, 36)}</g>)}</>,
    // A number is a wider, taller mark than a dot.
    numbered: <>{heading}{[13, 19, 25].map(y => <g key={y}>{bar(7, y - 0.5, 3.5, 3.5, true)}{bar(13, y, 36)}</g>)}</>,
    'numbered-auto': <>{heading}{[12, 21, 30].map(y => <g key={y}>{bar(7, y - 0.5, 3.5, 3.5, true)}{bar(13, y, 36)}</g>)}</>,
    columns: <>{heading}{box(6, 12, 25, 19)}{box(33, 12, 25, 19)}</>,
    'two-columns': <>{heading}{box(6, 12, 25, 19)}{box(33, 12, 25, 19)}</>,
    'three-columns': <>{heading}{box(6, 12, 16, 19)}{box(24, 12, 16, 19)}{box(42, 12, 16, 19)}</>,
    metrics: <>{heading}{[6, 24, 42].map(x => <g key={x}>{bar(x, 15, 14, 6, true)}{bar(x, 24, 12)}</g>)}</>,
    artifact: <>{heading}{bar(6, 14, 22)}{bar(6, 20, 18)}{box(34, 11, 24, 21)}</>,
    image: <>{box(10, 6, 44, 24)}<path d="M14 26 L24 16 L32 23 L38 18 L50 26 Z" opacity={0.45} /></>,
    screenshot: <>{box(10, 6, 44, 24)}{bar(10, 6, 44, 3, true)}</>,
    quote: <><text x={8} y={18} fontSize={14} opacity={0.6}>“</text>{bar(16, 12, 38, 3, true)}{bar(16, 18, 30, 3, true)}{bar(16, 26, 16)}</>,
    comparison: <>{heading}{[12, 19, 26].map(y => <g key={y}>{bar(6, y, 16)}{bar(26, y, 14)}{bar(44, y, 14)}</g>)}</>,
    points: <>{heading}{[6, 25, 44].map(x => <g key={x}>{bar(x, 13, 14, 1, true)}{bar(x, 17, 5, 5, true)}{bar(x, 25, 12)}</g>)}</>,
    rows: <>{heading}{[13, 20, 27].map(y => <g key={y}>{bar(6, y, 52, 0.6)}{bar(6, y + 2.5, 10, 2.5, true)}{bar(20, y + 2.5, 24)}{bar(50, y + 2.5, 8)}</g>)}</>,
    flow: <>{heading}{[6, 25, 44].map(x => <g key={x}>{box(x, 15, 14, 10)}</g>)}{bar(21, 19.5, 3, 1)}{bar(40, 19.5, 3, 1)}</>,
    'feature-showcase': <>{heading}{box(25, 14, 14, 10)}{[[8, 12], [48, 12], [8, 25], [48, 25], [28, 28]].map(([x, y]) => <g key={`${x}${y}`}>{bar(x, y, 9, 3)}</g>)}</>,
    grid: <>{heading}{[6, 24, 42].flatMap(x => [12, 22].map(y => <g key={`${x}${y}`}>{box(x, y, 16, 8)}</g>))}</>,
    timeline: <>{heading}{bar(6, 21, 52, 1)}{[10, 26, 42].map(x => <g key={x}><circle cx={x + 2} cy={21.5} r={2} />{bar(x - 2, 26, 10)}</g>)}</>,
    chart: <>{heading}{[[10, 14], [22, 9], [34, 18], [46, 12]].map(([x, h]) => <g key={x}>{bar(x, 31 - h, 7, h, true)}</g>)}</>,
    logos: <>{heading}{[6, 24, 42].flatMap(x => [13, 23].map(y => <g key={`${x}${y}`}>{bar(x + 2, y, 12, 5)}</g>))}</>,
    code: <>{heading}{box(6, 11, 52, 21)}{bar(10, 15, 20)}{bar(14, 20, 26)}{bar(10, 25, 16)}</>,
    mermaid: <>{heading}{box(8, 16, 12, 8)}{box(44, 12, 12, 7)}{box(44, 23, 12, 7)}{bar(20, 19.5, 24, 1)}</>,
    component: <>{heading}{box(6, 11, 52, 21)}<path d="M28 17 L24 21.5 L28 26 M36 17 L40 21.5 L36 26" fill="none" stroke="currentColor" strokeWidth={1.2} /></>,
    closing: <>{bar(12, 12, 40, 5, true)}{bar(20, 21, 24)}{bar(26, 27, 12, 3, true)}</>,
  };
})();

const LayoutPicture = ({ type }: { type: SlideType }): JSX.Element => (
  <svg viewBox="0 0 64 36" width="100%" aria-hidden="true" style={{ display: 'block', fill: 'currentColor' }}>
    {TILE_SHAPES[type]}
  </svg>
);

type LayoutPanelProps = {
  id: string;
  slide: SlideSpec | undefined;
  /** The current slide, 1-based, for the panel to say which. */
  number: number;
  onChoose: (slide: SlideSpec) => void;
  /** The slide a chosen layout makes, shown in place until Apply or Cancel; `undefined` to show the slide again. */
  onPreview?: (slide: SlideSpec | undefined) => void;
  onClose: () => void;
};

export const LayoutPanel = ({ id, slide, number, onChoose, onPreview, onClose }: LayoutPanelProps): JSX.Element => {
  // The layout chosen and not applied yet: the slide it makes and what it loses (the user, 30 November 2026: any
  // layout may be chosen, what is lost said at the top, nothing changed until Apply).
  const [pending, setPending] = useState<{ type: SlideType; label: string; slide: SlideSpec; lost?: string } | undefined>();
  // The slide as it was before the last Apply: Revert puts it back.
  const [before, setBefore] = useState<{ slide: SlideSpec; applied: SlideSpec } | undefined>();
  // Another slide, not the one just applied: what was pending or applied was about the last one.
  useEffect(() => {
    setPending(undefined);
    setBefore(previous => (previous && previous.applied === slide ? previous : undefined));
  }, [slide]);
  if (!slide) {
    return (
      <DeckSidePanel id={id} title="Layout" onClose={onClose}>
        <Text sx={{ color: 'fg.muted', fontSize: 1 }}>There is no slide to lay out.</Text>
      </DeckSidePanel>
    );
  }
  const choices = slideLayoutChoices(slide);
  const choose = (type: SlideType, label: string) => {
    if (type === slide.type) {
      setPending(undefined);
      onPreview?.(undefined);
      return;
    }
    const switched = switchSlide(slide, type);
    setPending({ type, label, ...switched });
    // Shown at once, to see before applying (the user, 30 November 2026).
    onPreview?.(switched.slide);
  };
  const apply = () => {
    if (!pending) {
      return;
    }
    setBefore({ slide, applied: pending.slide });
    setPending(undefined);
    onPreview?.(undefined);
    onChoose(pending.slide);
  };
  const revert = () => {
    if (pending) {
      // Cancel: the slide as it was, on screen again.
      setPending(undefined);
      onPreview?.(undefined);
      return;
    }
    if (before) {
      onChoose(before.slide);
      setBefore(undefined);
    }
  };
  return (
    <DeckSidePanel id={id} title="Layout" onClose={onClose}>
      <Box role="status" aria-live="polite">
        {pending ? (
          <Flash variant={pending.lost ? 'warning' : 'default'} sx={{ fontSize: 1 }} data-layout-pending={pending.type}>
            <Text as="p" sx={{ m: 0, fontWeight: 'semibold' }}>
              Slide {number} as {pending.label}
            </Text>
            <Text as="p" sx={{ m: 0, mt: 1 }}>
              {pending.lost ? `Some of it will be lost: ${pending.lost}` : 'Everything the slide says comes along.'}
            </Text>
            <Box display="flex" gap={2} mt={2}>
              <Button size="small" variant="primary" onClick={apply} data-layout-apply="">
                Apply
              </Button>
              <Button size="small" onClick={revert} data-layout-cancel="">
                Cancel
              </Button>
            </Box>
          </Flash>
        ) : before ? (
          <Flash variant="success" sx={{ fontSize: 1 }} data-layout-applied="">
            <Text as="p" sx={{ m: 0 }}>Applied. Revert puts the slide back as it was.</Text>
            <Box display="flex" gap={2} mt={2}>
              <Button size="small" onClick={revert} data-layout-revert="">
                Revert
              </Button>
            </Box>
          </Flash>
        ) : null}
      </Box>
      <Text sx={{ color: 'fg.muted', fontSize: 1 }}>
        Slide {number}: pick a layout to see it on the slide, then Apply or Cancel. What a layout cannot hold is said before you apply it.
      </Text>
      <Box
        role="list"
        display="grid"
        gap={2}
        sx={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))' }}
      >
        {choices.map(({ type, label, refused }) => {
          const current = type === slide.type;
          const chosen = pending?.type === type;
          return (
            <Box role="listitem" key={type} minWidth={0}>
              <Card
                as="button"
                type="button"
                aria-pressed={chosen || (current && !pending)}
                aria-label={refused ? `${label} (loses some of this slide)` : label}
                title={refused}
                onClick={() => choose(type, label)}
                data-layout={type}
                data-layout-loses={refused ? '' : undefined}
                border
                shadow="none"
                selected={chosen || (current && !pending)}
                interactive
                gap={1}
                p={2}
                width="100%"
                sx={{ font: 'inherit', color: 'fg.default', cursor: 'pointer' }}
              >
                <LayoutPicture type={type} />
                <Text sx={{ fontSize: 0, textAlign: 'center' }}>{label}</Text>
              </Card>
            </Box>
          );
        })}
      </Box>
    </DeckSidePanel>
  );
};

// --- New slide --------------------------------------------------------------

type NewSlidePanelProps = {
  id: string;
  /** The slide the new one goes after, 1-based. */
  after: number;
  /** A layout chosen: the host adds the slide and shows it. */
  onChoose: (type: SlideType) => void;
  onClose: () => void;
};

/**
 * The layouts a new slide is offered in, as the same picture tiles *Layout*
 * shows: one press adds the slide after the current one and shows it.
 */
export const NewSlidePanel = ({ id, after, onChoose, onClose }: NewSlidePanelProps): JSX.Element => (
  <DeckSidePanel id={id} title="New slide" onClose={onClose}>
    <Text sx={{ color: 'fg.muted', fontSize: 1 }}>
      Pick a layout: the slide is added after slide {after}, with text to write over.
    </Text>
    <Box role="list" display="grid" gap={2} sx={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))' }}>
      {NEW_SLIDE_LAYOUTS.map(({ type, label }) => (
        <Box role="listitem" key={type} minWidth={0}>
          <Card
            as="button"
            type="button"
            aria-label={`New ${label} slide`}
            onClick={() => onChoose(type)}
            data-new-slide={type}
            border
            shadow="none"
            interactive
            gap={1}
            p={2}
            width="100%"
            sx={{ font: 'inherit', color: 'fg.default', cursor: 'pointer' }}
          >
            <LayoutPicture type={type} />
            <Text sx={{ fontSize: 0, textAlign: 'center' }}>{label}</Text>
          </Card>
        </Box>
      ))}
    </Box>
  </DeckSidePanel>
);

// --- Edit slide -------------------------------------------------------------

/** What each text field of a slide is called in the panel. */
const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  meta: 'Line under the title',
  visual: 'Visual',
  statement: 'Statement',
  attribution: 'Attribution',
  src: 'Picture address',
  alt: 'Picture description',
  caption: 'Caption',
  quote: 'Quote',
  author: 'Who said it',
  role: 'Their role',
  footnote: 'Footnote',
  coreTitle: 'Core title',
  coreDetail: 'Core detail',
  code: 'Code',
  language: 'Language',
  diagram: 'Diagram',
  component: 'Component',
  cta: 'Call to action',
  ctaHref: 'Call to action link',
  contact: 'Contact',
  href: 'Link',
};

/** The fields of several lines. */
const MULTILINE = new Set(['statement', 'quote', 'code', 'diagram']);

/**
 * The text fields each layout has beyond a title and a subtitle, shown
 * whether the slide says them yet or not (a closing slide's contact, a
 * quote's author), so every one is there to fill in.
 */
const LAYOUT_FIELDS: Partial<Record<SlideType, string[]>> = {
  title: ['meta', 'visual'],
  statement: ['statement', 'attribution'],
  image: ['src', 'alt', 'caption'],
  screenshot: ['src', 'alt', 'caption'],
  quote: ['quote', 'author', 'role'],
  comparison: ['footnote'],
  points: ['footnote'],
  rows: ['footnote'],
  grid: ['footnote'],
  'feature-showcase': ['coreTitle', 'coreDetail'],
  chart: ['caption'],
  code: ['language', 'code', 'caption'],
  mermaid: ['diagram', 'caption'],
  component: ['component'],
  closing: ['cta', 'ctaHref', 'contact'],
};

/** What the panel's own sections hold, or the specification alone. */
const NOT_A_FIELD = new Set(['type', 'id', 'notes', 'items', 'showOn', 'background', 'backgroundImage', 'backdrop', 'layout']);

/** A field the panel has no name for: its key, in words. */
const labelOf = (key: string): string =>
  FIELD_LABELS[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, first => first.toUpperCase());

/**
 * The text fields of a slide, in the order shown: title and subtitle, its
 * layout's own, then any other text it holds.
 */
export const slideTextFields = (slide: SlideSpec): string[] => {
  const held = slide as unknown as Record<string, unknown>;
  const fields = ['title', 'subtitle', ...(LAYOUT_FIELDS[slide.type] ?? [])];
  for (const [key, value] of Object.entries(held)) {
    if (typeof value === 'string' && !NOT_A_FIELD.has(key) && !fields.includes(key)) {
      fields.push(key);
    }
  }
  return fields;
};

/** The fields a slide of its layout cannot do without. */
const REQUIRED: Partial<Record<SlideType, string[]>> = {
  title: ['title'],
  section: ['title'],
  statement: ['statement'],
  artifact: ['title'],
  image: ['src'],
  screenshot: ['src'],
  quote: ['quote'],
  'feature-showcase': ['title', 'coreTitle'],
  code: ['code'],
  mermaid: ['diagram'],
  component: ['component'],
  closing: ['title'],
};

/** The slide with a string field set, or dropped when emptied and optional. */
const withField = (slide: SlideSpec, key: string, value: string, required: boolean): SlideSpec => {
  const next: Record<string, unknown> = { ...slide };
  if (value === '' && !required) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next as SlideSpec;
};

/** A slide written as its specification: YAML, as a deck's file is. */
export const slideSpecText = (slide: SlideSpec): string => stringifyYaml(slide);

/** The slide read from its specification as typed (YAML), or why it cannot be. */
export const slideFromSpec = (text: string): { slide: SlideSpec } | { problem: string } => {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    return { problem: `Not YAML yet: ${(error as Error).message.split('\n')[0]}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { problem: 'A slide is a mapping: type: …, and its fields.' };
  }
  const type = (parsed as Record<string, unknown>).type;
  if (typeof type !== 'string' || !(type in SLIDE_LAYOUT_LABELS)) {
    return { problem: `"type" names a layout: ${Object.keys(SLIDE_LAYOUT_LABELS).join(', ')}.` };
  }
  return { slide: parsed as SlideSpec };
};

/** A whole deck written as its specification: YAML, as a deck's file is (what *Export* downloads). */
export const deckSpecText = (spec: DeckSpec): string => deckSpecToYaml(spec);

/** The stem a deck's files are named by: its id, or its title made a slug when it has none. */
export const deckFileStem = (id: string | undefined, spec: DeckSpec): string =>
  (id ?? spec.deck.title)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'deck';

/** The file *Export* downloads the whole deck as: `<deck id>.deck`, its content YAML. */
export const deckFileName = (id: string | undefined, spec: DeckSpec): string => `${deckFileStem(id, spec)}.deck`;

/** The file *Export* downloads one slide as: `<deck id>-slide-<n>.slide.yaml`, `n` 1-based. */
export const slideFileName = (id: string | undefined, spec: DeckSpec, number: number): string =>
  `${deckFileStem(id, spec)}-slide-${number}.slide.yaml`;

/** What a file read as a deck's specification holds: a deck, one slide, or neither (and why). */
export type DeckFileContent =
  | { deck: DeckSpec }
  | { slide: SlideSpec; components?: DeckComponentSpec[] }
  | { problem: string };

/**
 * One slide of a deck as a slide file's text: the slide, and with it the
 * deck's own components it names, so the file draws wherever it is imported.
 */
export const slideFileText = (spec: DeckSpec, slide: SlideSpec): string =>
  slideToYaml(slide, componentsNamedBy(spec, [slide]));

/**
 * A file's text, read: YAML (JSON reads as YAML too). A mapping with `deck`
 * and `slides` is a deck, validated as one (`validateDeckSpec`): its errors
 * refuse it. A mapping with a `type` is a slide (`slideFromSpec`).
 */
export const readDeckFile = (text: string): DeckFileContent => {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    return { problem: `The file is neither YAML nor JSON: ${(error as Error).message.split('\n')[0]}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { problem: 'The file holds no deck and no slide: a deck is deck: … and slides: …, a slide is type: ….' };
  }
  const record = parsed as Record<string, unknown>;
  if ('deck' in record || 'slides' in record) {
    const result = validateDeckSpec(record);
    if (!result.valid || !result.spec) {
      const first = result.issues.find(issue => issue.severity !== 'warning') ?? result.issues[0];
      return { problem: `The file's deck is not valid: ${first ? `${first.where}: ${first.message}` : 'unknown issue'}` };
    }
    return { deck: result.spec };
  }
  // A slide written with the components it names: `slide: …` and `components: …`.
  const carried = 'slide' in record && record.slide && typeof record.slide === 'object';
  const slide = slideFromSpec(carried ? stringifyYaml(record.slide) : text);
  if ('problem' in slide) {
    return { problem: `The file's slide is not valid: ${slide.problem}` };
  }
  if (!carried || record.components === undefined) {
    return slide;
  }
  const wrong = validateDeckComponents(record.components)[0];
  if (wrong) {
    return { problem: `The file's components are not valid: ${wrong.where}: ${wrong.message}` };
  }
  return { slide: slide.slide, components: record.components as DeckComponentSpec[] };
};

/**
 * How *Import* loads a file: `replace` the deck with the file's deck,
 * `append` the file's deck's slides after the last slide, or add the file's
 * one `slide` after the last slide.
 */
export type DeckImportWay = 'replace' | 'append' | 'slide';

/**
 * The deck once a file is imported the given way, and the slide (0-based) to
 * land on; or why the file does not fit that way. The deck that comes out is
 * validated before it is handed back: a slide that would break it is refused.
 */
export const importDeckFile = (
  spec: DeckSpec,
  text: string,
  way: DeckImportWay,
): { spec: DeckSpec; index: number } | { problem: string } => importDeckContent(spec, readDeckFile(text), way);

/**
 * The deck once what a file holds (`readDeckFile`, or a PowerPoint read by
 * `deckOfPptx`) is imported the given way; or why it does not fit that way.
 */
export const importDeckContent = (
  spec: DeckSpec,
  read: DeckFileContent,
  way: DeckImportWay,
): { spec: DeckSpec; index: number } | { problem: string } => {
  if ('problem' in read) {
    return read;
  }
  let next: DeckSpec;
  let index: number;
  if (way === 'slide') {
    if (!('slide' in read)) {
      return {
        problem: `This file holds a whole deck (${read.deck.slides.length} slides), not one slide: import it with Replace the deck or Add its slides.`,
      };
    }
    try {
      next = mergeDeckComponents({ ...spec, slides: [...spec.slides, read.slide] }, read.components ?? []);
    } catch (error) {
      return { problem: (error as Error).message };
    }
    index = spec.slides.length;
  } else {
    if (!('deck' in read)) {
      return { problem: 'This file holds one slide, not a deck: import it with Add a slide.' };
    }
    if (way === 'replace') {
      next = read.deck;
      index = 0;
    } else {
      // The slides added bring the components they name: the file's deck carries them.
      try {
        next = mergeDeckComponents(
          { ...spec, slides: [...spec.slides, ...read.deck.slides] },
          componentsNamedBy(read.deck, read.deck.slides),
        );
      } catch (error) {
        return { problem: (error as Error).message };
      }
      index = spec.slides.length;
    }
  }
  const result = validateDeckSpec(next);
  if (!result.valid) {
    const first = result.issues.find(issue => issue.severity !== 'warning');
    return { problem: `The deck it makes is not valid: ${first ? `${first.where}: ${first.message}` : 'unknown issue'}` };
  }
  return { spec: next, index };
};

/**
 * The whole slide, as its specification: everything a layout holds (columns,
 * metrics, a chart's data…), edited as YAML. Each keystroke that reads as a
 * slide shows on it at once; one that does not yet is kept here, with why.
 */
const SlideSpecField = ({ slide, onChange }: { slide: SlideSpec; onChange?: (slide: SlideSpec) => void }): JSX.Element => {
  const written = slideSpecText(slide);
  const [draft, setDraft] = useState(written);
  const [problem, setProblem] = useState<string>();
  // What the slide says now, when it was changed elsewhere (a field above,
  // a text edited on the slide): the draft follows unless it is mid-typo.
  const last = useRef(written);
  useEffect(() => {
    if (written !== last.current) {
      last.current = written;
      setDraft(written);
      setProblem(undefined);
    }
  }, [written]);
  return (
    <FormControl>
      <FormControl.Label>Specification</FormControl.Label>
      <Textarea
        block
        rows={Math.min(24, Math.max(8, draft.split('\n').length))}
        resize="vertical"
        value={draft}
        readOnly={!onChange}
        onChange={event => {
          if (!onChange) {
            return;
          }
          const text = event.target.value;
          setDraft(text);
          const read = slideFromSpec(text);
          if ('problem' in read) {
            setProblem(read.problem);
            return;
          }
          setProblem(undefined);
          last.current = slideSpecText(read.slide);
          onChange(read.slide);
        }}
        data-slide-field="spec"
        spellCheck={false}
        sx={{ fontFamily: 'mono', fontSize: 0 }}
      />
      {problem ? (
        <FormControl.Validation variant="error">{problem}</FormControl.Validation>
      ) : (
        <FormControl.Caption>
          {onChange
            ? 'The whole slide, as YAML: what the fields of the Slide tab leave out is edited here.'
            : 'The whole slide, as YAML.'}
        </FormControl.Caption>
      )}
    </FormControl>
  );
};

/**
 * The whole deck as its specification (YAML, as *Export* writes it): its
 * `deck`, every slide and its components. Each keystroke that reads as a
 * valid deck is the deck at once; a text that does not is kept here with the
 * first thing wrong with it, and the deck is left as it was.
 */
const DeckSpecField = ({ spec, onChange }: { spec: DeckSpec; onChange?: (spec: DeckSpec) => void }): JSX.Element => {
  const written = deckSpecText(spec);
  const [draft, setDraft] = useState(written);
  const [problem, setProblem] = useState<string>();
  // The deck as it is now, when it was changed elsewhere: the draft follows unless it is mid-typo.
  const last = useRef(written);
  useEffect(() => {
    if (written !== last.current) {
      last.current = written;
      setDraft(written);
      setProblem(undefined);
    }
  }, [written]);
  return (
    <FormControl>
      <FormControl.Label>Specification</FormControl.Label>
      <Textarea
        block
        rows={24}
        resize="vertical"
        value={draft}
        readOnly={!onChange}
        onChange={event => {
          if (!onChange) {
            return;
          }
          const text = event.target.value;
          setDraft(text);
          const read = validateDeckText(text, YAML_SPEC_TEXT);
          if (!read.valid || !read.spec) {
            const first = read.issues.find(issue => issue.severity !== 'warning') ?? read.issues[0];
            setProblem(first ? `${first.where}: ${first.message}` : 'This is not a deck.');
            return;
          }
          setProblem(undefined);
          last.current = deckSpecText(read.spec);
          onChange(read.spec);
        }}
        data-deck-field="spec"
        spellCheck={false}
        sx={{ fontFamily: 'mono', fontSize: 0, 'textarea, &': { whiteSpace: 'pre', overflowWrap: 'normal' } }}
      />
      {problem ? (
        <FormControl.Validation variant="error">{problem}</FormControl.Validation>
      ) : (
        <FormControl.Caption>
          {onChange
            ? 'The whole deck, as YAML: its `deck`, every slide and its components. A text that is not a valid deck changes nothing.'
            : 'The whole deck, as YAML: its `deck`, every slide and its components.'}
        </FormControl.Caption>
      )}
    </FormControl>
  );
};

/** What each list of a slide is called in the panel. */
const LIST_LABELS: Record<string, string> = {
  items: 'Points',
  series: 'Bars',
  metrics: 'Metrics',
  channels: 'Channels',
  columns: 'Columns',
  rows: 'Rows',
  points: 'Points',
  steps: 'Steps',
  logos: 'Logos',
  cells: 'Cells',
};

type Row = Record<string, string | number | boolean | string[]>;

/** A list the panel can edit: plain texts, or rows of plain values. */
type EditableList =
  | { key: string; kind: 'texts'; values: string[] }
  | { key: string; kind: 'rows'; values: Row[]; columns: string[] };

const isPlain = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value);
/** A cell a row may hold: a plain value, or a list of texts (a column's bullets). */
const isCell = (value: unknown) => isPlain(value) || (Array.isArray(value) && value.every(each => typeof each === 'string'));

/**
 * The lists of a slide the panel edits: a list of texts (points), or of rows
 * whose values are plain or lists of texts (a chart's bars, label and value;
 * a column of bullets, its type and its items). A list of richer things (a
 * stack of blocks) is edited in the specification.
 */
export const slideLists = (slide: SlideSpec): EditableList[] => {
  const lists: EditableList[] = [];
  for (const [key, value] of Object.entries(slide as unknown as Record<string, unknown>)) {
    if (!Array.isArray(value) || key === 'showOn') {
      continue;
    }
    if (value.every(each => typeof each === 'string')) {
      lists.push({ key, kind: 'texts', values: value as string[] });
    } else if (
      value.length > 0 &&
      value.every(each => each && typeof each === 'object' && !Array.isArray(each) && Object.values(each).every(isCell))
    ) {
      const columns: string[] = [];
      for (const row of value as Row[]) {
        Object.keys(row).forEach(column => columns.includes(column) || columns.push(column));
      }
      lists.push({ key, kind: 'rows', values: value as Row[], columns });
    }
  }
  return lists;
};

/** Every kind of block a column or a stack holds, as the type field's dropdown offers them. */
export const BLOCK_TYPE_LABELS: Record<BlockSpec['type'], string> = {
  text: 'Text',
  bullets: 'Bullets',
  numbered: 'Numbered',
  image: 'Image',
  code: 'Code',
  mermaid: 'Diagram',
  metrics: 'Metrics',
  component: 'Component',
  stack: 'Stack',
};

const BLOCK_TYPES = Object.keys(BLOCK_TYPE_LABELS) as BlockSpec['type'][];

/** The other cells a block holds that are one of a closed set: a dropdown of them. */
const CELL_CHOICES: Record<string, Record<string, string>> = {
  fit: { contain: 'Contain', cover: 'Cover' },
};

/** A block's cells that run over lines: a Textarea, not a one-line input. */
const MULTILINE_CELLS = new Set(['code', 'diagram', 'content']);

/** A bullets block's mark, offered only on a bullets block (a metric's icon is another set). */
const BULLET_ICONS: Record<string, string> = { dot: 'Dot', check: 'Check', arrow: 'Arrow', none: 'None' };

const choicesOf = (row: Row, column: string): Record<string, string> | undefined => {
  const choices = column === 'icon' && row.type === 'bullets' ? BULLET_ICONS : CELL_CHOICES[column];
  return choices && row[column] !== undefined && String(row[column]) in choices ? choices : undefined;
};

/** The fields that belong to a block's kind: a row keeps its others (a column's title) through a change of type. */
const BLOCK_FIELDS = new Set([
  'content', 'items', 'icon', 'src', 'alt', 'caption', 'fit', 'code', 'language', 'lineNumbers', 'diagram', 'metrics', 'component', 'props', 'blocks',
]);

/**
 * A block made another kind, what it said carried over: its text, code,
 * diagram, picture address or component name becomes the new kind's own
 * (a bullet, a metric's label…); what the new kind needs and the old had
 * not gets a placeholder to write over.
 */
export const switchBlock = (block: Record<string, unknown>, to: BlockSpec['type']): Record<string, unknown> => {
  const points = Array.isArray(block.items) ? block.items.filter((each): each is string => typeof each === 'string' && each.trim() !== '') : [];
  const said = [block.content, points.join('\n'), block.code, block.diagram, block.caption, block.src, block.component]
    .find((value): value is string => typeof value === 'string' && value.trim() !== '') ?? '';
  const kept = Object.fromEntries(Object.entries(block).filter(([key]) => key !== 'type' && !BLOCK_FIELDS.has(key)));
  const own = ((): Record<string, unknown> => {
    switch (to) {
      case 'text':
        return { content: said || '…' };
      case 'bullets':
      case 'numbered':
        return { items: points.length ? points : [said || '…'] };
      case 'image':
        return { src: typeof block.src === 'string' ? block.src : '', ...(said && said !== block.src ? { alt: said } : {}) };
      case 'code':
        return { code: said || '…' };
      case 'mermaid':
        return { diagram: typeof block.diagram === 'string' ? block.diagram : 'flowchart LR\n  A --> B' };
      case 'metrics':
        return { metrics: [{ value: '—', label: said || '…' }] };
      case 'component':
        return { component: typeof block.component === 'string' ? block.component : '' };
      case 'stack':
        return { blocks: [{ type: 'text', content: said || '…' }] };
    }
  })();
  return { type: to, ...own, ...kept };
};

/** A row's cell as typed: a number stays a number when it reads as one. */
const cellValue = (before: unknown, text: string): string | number =>
  typeof before === 'number' && text.trim() !== '' && !Number.isNaN(Number(text)) ? Number(text) : text;

const ListField = ({
  slide,
  list,
  onChange,
}: {
  slide: SlideSpec;
  list: EditableList;
  onChange: (slide: SlideSpec) => void;
}): JSX.Element => {
  const label = LIST_LABELS[list.key] ?? labelOf(list.key);
  const write = (values: unknown[]) => onChange({ ...slide, [list.key]: values } as SlideSpec);
  if (list.kind === 'texts') {
    return (
      <FormControl>
        <FormControl.Label>{label}</FormControl.Label>
        <Textarea
          block
          rows={Math.max(4, list.values.length + 1)}
          resize="vertical"
          value={list.values.join('\n')}
          onChange={event => write(event.target.value.split('\n'))}
          data-slide-field={list.key}
        />
        <FormControl.Caption>One per line.</FormControl.Caption>
      </FormControl>
    );
  }
  // Rows holding a list (a column's bullets) are drawn one block each, their
  // fields stacked; rows of plain values stay one line each, a table.
  const stacked = list.values.some(row => Object.values(row).some(Array.isArray));
  return (
    <Box as="fieldset" sx={{ border: 0, p: 0, m: 0, display: 'flex', flexDirection: 'column', gap: 2 }} data-slide-field={list.key}>
      <Text as="legend" sx={{ fontWeight: 'bold', fontSize: 1, mb: 1 }}>
        {label}
      </Text>
      {list.values.map((row, position) => (
        <Box
          key={position}
          sx={
            stacked
              ? { display: 'flex', flexDirection: 'column', gap: 2, p: 2, border: '1px solid', borderColor: 'border.muted', borderRadius: 2 }
              : { display: 'flex', gap: 1, alignItems: 'flex-end' }
          }
          data-slide-row={position}
        >
          {stacked ? (
            <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
              {labelOf(list.key).replace(/s$/, '')} {position + 1}
            </Text>
          ) : null}
          {(stacked ? list.columns.filter(column => row[column] !== undefined) : list.columns).map(column => (
            <FormControl key={column} sx={{ flex: 1, minWidth: 0 }}>
              <FormControl.Label visuallyHidden={!stacked && position > 0}>{labelOf(column)}</FormControl.Label>
              {column === 'type' && BLOCK_TYPES.includes(row.type as BlockSpec['type']) ? (
                // A block's type is one of a closed set: a dropdown of them, never free text.
                <Select
                  block
                  size="small"
                  value={String(row.type)}
                  onChange={event =>
                    write(
                      list.values.map((each, at) =>
                        at === position ? switchBlock(each, event.target.value as BlockSpec['type']) : each,
                      ),
                    )
                  }
                  data-slide-cell={`${list.key}.${position}.${column}`}
                >
                  {BLOCK_TYPES.map(type => (
                    <Select.Option key={type} value={type}>
                      {BLOCK_TYPE_LABELS[type]}
                    </Select.Option>
                  ))}
                </Select>
              ) : choicesOf(row, column) ? (
                <Select
                  block
                  size="small"
                  value={String(row[column])}
                  onChange={event =>
                    write(list.values.map((each, at) => (at === position ? { ...each, [column]: event.target.value } : each)))
                  }
                  data-slide-cell={`${list.key}.${position}.${column}`}
                >
                  {Object.entries(choicesOf(row, column)!).map(([value, name]) => (
                    <Select.Option key={value} value={value}>
                      {name}
                    </Select.Option>
                  ))}
                </Select>
              ) : Array.isArray(row[column]) ? (
                <Textarea
                  block
                  rows={Math.max(3, (row[column] as string[]).length + 1)}
                  resize="vertical"
                  value={(row[column] as string[]).join('\n')}
                  onChange={event =>
                    write(
                      list.values.map((each, at) =>
                        at === position ? { ...each, [column]: event.target.value.split('\n') } : each,
                      ),
                    )
                  }
                  data-slide-cell={`${list.key}.${position}.${column}`}
                />
              ) : BLOCK_TYPES.includes(row.type as BlockSpec['type']) && MULTILINE_CELLS.has(column) ? (
                // A block's code, diagram or text runs over lines: written as such.
                <Textarea
                  block
                  rows={Math.max(3, String(row[column] ?? '').split('\n').length + 1)}
                  resize="vertical"
                  value={row[column] === undefined ? '' : String(row[column])}
                  onChange={event =>
                    write(list.values.map((each, at) => (at === position ? { ...each, [column]: event.target.value } : each)))
                  }
                  sx={column === 'code' || column === 'diagram' ? { fontFamily: 'mono' } : undefined}
                  data-slide-cell={`${list.key}.${position}.${column}`}
                />
              ) : (
              <TextInput
                block
                size="small"
                value={row[column] === undefined ? '' : String(row[column])}
                onChange={event =>
                  write(
                    list.values.map((each, at) =>
                      at === position ? { ...each, [column]: cellValue(each[column], event.target.value) } : each,
                    ),
                  )
                }
                data-slide-cell={`${list.key}.${position}.${column}`}
              />
              )}
            </FormControl>
          ))}
          <IconButton
            icon={TrashIcon}
            size="small"
            variant="invisible"
            aria-label={`Remove row ${position + 1} of ${label}`}
            data-slide-remove={`${list.key}.${position}`}
            onClick={() => write(list.values.filter((_, at) => at !== position))}
          />
        </Box>
      ))}
      <Box>
        <Button
          size="small"
          leadingVisual={PlusIcon}
          onClick={() => {
            const last = list.values[list.values.length - 1] ?? {};
            if (BLOCK_TYPES.includes(last.type as BlockSpec['type'])) {
              // A new block of the last one's kind, ready to write over.
              write([...list.values, switchBlock({}, last.type as BlockSpec['type'])]);
              return;
            }
            write([
              ...list.values,
              Object.fromEntries(
                list.columns.map(column => [column, Array.isArray(last[column]) ? [''] : typeof last[column] === 'number' ? 0 : '']),
              ),
            ]);
          }}
          data-slide-add={list.key}
        >
          Add a row
        </Button>
      </Box>
    </Box>
  );
};

/** A tab of *Edit slide*. */
export type SlidePanelTab = 'slide' | 'components' | 'spec';

const SLIDE_PANEL_TABS: ReadonlyArray<ViewTab<SlidePanelTab>> = [
  { id: 'slide', label: 'Slide', leadingVisual: TypographyIcon, title: 'What the slide says, as fields' },
  { id: 'components', label: 'Components', leadingVisual: CodeIcon, title: 'The deck’s React components: code and preview' },
  { id: 'spec', label: 'Specification', leadingVisual: FileCodeIcon, title: 'The slide or the whole deck, as YAML' },
];

/** The fields of a slide that name a component of the deck: a component slide's, a title's visual. */
const COMPONENT_NAME_FIELDS = new Set(['component', 'visual']);

/** A slide's props fields, each with the field that names the component they are given to. */
const SLIDE_PROPS_FIELDS: [string, string][] = [
  ['props', 'component'],
  ['visualProps', 'visual'],
];
const SLIDE_PROPS_LABELS: Record<string, string> = { props: 'Component props', visualProps: 'Visual props' };

/** The text fields each kind of block has, shown whether the block says them yet or not. */
const BLOCK_TEXT_FIELDS: Record<BlockSpec['type'], string[]> = {
  text: ['content'],
  bullets: [],
  numbered: [],
  image: ['src', 'alt', 'caption'],
  code: ['code', 'language', 'caption'],
  mermaid: ['diagram', 'caption'],
  metrics: [],
  component: [],
  stack: [],
};

const isBlock = (value: unknown): value is Record<string, unknown> & { type: BlockSpec['type'] } =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  typeof (value as { type?: unknown }).type === 'string' &&
  (value as { type: string }).type in BLOCK_TYPE_LABELS;

/**
 * The parts of a slide that hold one block each (a column's side: `left`,
 * `right`), and the lists of blocks its row lists cannot show (a column that
 * holds a component with props, a stack): each is edited as a block.
 */
export const slideBlocks = (slide: SlideSpec): { key: string; blocks: Record<string, unknown>[]; list: boolean }[] => {
  const shown = new Set(slideLists(slide).map(list => list.key));
  const found: { key: string; blocks: Record<string, unknown>[]; list: boolean }[] = [];
  for (const [key, value] of Object.entries(slide as unknown as Record<string, unknown>)) {
    if (isBlock(value)) {
      found.push({ key, blocks: [value], list: false });
    } else if (Array.isArray(value) && value.length > 0 && !shown.has(key) && value.every(isBlock)) {
      found.push({ key, blocks: value, list: true });
    }
  }
  return found;
};

/** A component's props, written as YAML: applied when they read as a map, said when they do not. */
const BlockPropsField = ({
  label = 'Props',
  props,
  onChange,
}: {
  label?: string;
  props: Record<string, unknown> | undefined;
  onChange: (props: Record<string, unknown> | undefined) => void;
}): JSX.Element => {
  const written = props && Object.keys(props).length > 0 ? stringifyYaml(props) : '';
  const [draft, setDraft] = useState(written);
  const [problem, setProblem] = useState<string>();
  const last = useRef(written);
  useEffect(() => {
    if (written !== last.current) {
      last.current = written;
      setDraft(written);
      setProblem(undefined);
    }
  }, [written]);
  return (
    <FormControl>
      <FormControl.Label>{label}</FormControl.Label>
      <Textarea
        block
        rows={Math.max(3, draft.split('\n').length)}
        resize="vertical"
        value={draft}
        onChange={event => {
          const text = event.target.value;
          setDraft(text);
          if (text.trim() === '') {
            setProblem(undefined);
            last.current = '';
            onChange(undefined);
            return;
          }
          let read: unknown;
          try {
            read = parseYaml(text);
          } catch (error) {
            setProblem(error instanceof Error ? error.message.split('\n')[0] : 'This is not YAML.');
            return;
          }
          if (!read || typeof read !== 'object' || Array.isArray(read)) {
            setProblem('Props are names and their values, one per line.');
            return;
          }
          setProblem(undefined);
          last.current = stringifyYaml(read);
          onChange(read as Record<string, unknown>);
        }}
        data-block-field="props"
        spellCheck={false}
        sx={{ fontFamily: 'mono', fontSize: 0 }}
      />
      {problem ? (
        <FormControl.Validation variant="error">{problem}</FormControl.Validation>
      ) : (
        <FormControl.Caption>What the slide gives the component, as YAML.</FormControl.Caption>
      )}
    </FormControl>
  );
};

/** What the application registered for every deck, again when a plugin registers or withdraws a component. */
const useRegisteredDeckComponents = (): readonly DeckComponentDefinition[] =>
  useSyncExternalStore(subscribeDeckComponents, deckComponentDefinitions, deckComponentDefinitions);

/**
 * The options of a component dropdown: the deck's own alone as a plain
 * list, as it always was; with registered components, each group under who
 * provides it.
 */
const ComponentOptions = ({ groups }: { groups: ComponentChoiceGroup[] }): JSX.Element =>
  groups.every(group => group.label === DECK_CHOICES || group.label === NAMED_CHOICE) ? (
    <>
      {groups
        .flatMap(group => group.names)
        .map(name => (
          <Select.Option key={name} value={name}>
            {name}
          </Select.Option>
        ))}
    </>
  ) : (
    <>
      {groups.map(group => (
        <Select.OptGroup key={group.label} label={group.label}>
          {group.names.map(name => (
            <Select.Option key={name} value={name}>
              {name}
            </Select.Option>
          ))}
        </Select.OptGroup>
      ))}
    </>
  );

/**
 * One block of a slide, edited: its kind, its texts, its points, the
 * component it draws with the props it gives it, and, for a stack, each block
 * it holds.
 */
const BlockField = ({
  label,
  block,
  components,
  onChange,
  onRemove,
}: {
  label: string;
  block: Record<string, unknown>;
  /** The names of the deck's components, for a component block to choose from. */
  components: string[];
  onChange: (block: Record<string, unknown>) => void;
  onRemove?: () => void;
}): JSX.Element => {
  const type = block.type as BlockSpec['type'];
  const texts = [...BLOCK_TEXT_FIELDS[type]];
  for (const [key, value] of Object.entries(block)) {
    if (typeof value === 'string' && key !== 'type' && key !== 'component' && !texts.includes(key)) {
      texts.push(key);
    }
  }
  const named = typeof block.component === 'string' ? block.component : '';
  const registered = useRegisteredDeckComponents();
  const choices = componentChoices(components, registered, named);
  const held = Array.isArray(block.blocks) ? (block.blocks as unknown[]).filter(isBlock) : [];
  return (
    <Card border shadow="none" p={2} gap={2} data-slide-block={label}>
      <Box display="flex" alignItems="center" justifyContent="space-between" gap={2}>
        <Text sx={{ fontWeight: 'semibold', fontSize: 1 }}>{label}</Text>
        {onRemove && <IconButton icon={TrashIcon} aria-label={`Remove ${label}`} size="small" variant="invisible" onClick={onRemove} />}
      </Box>
      <FormControl>
        <FormControl.Label>Kind</FormControl.Label>
        <Select
          block
          value={type}
          onChange={event => onChange(switchBlock(block, event.target.value as BlockSpec['type']))}
          data-block-field="type"
        >
          {BLOCK_TYPES.map(each => (
            <Select.Option key={each} value={each}>
              {BLOCK_TYPE_LABELS[each]}
            </Select.Option>
          ))}
        </Select>
      </FormControl>
      {type === 'component' && (
        <>
          <FormControl>
            <FormControl.Label>Component</FormControl.Label>
            {choices.length > 0 ? (
              <Select block value={named} onChange={event => onChange({ ...block, component: event.target.value })} data-block-field="component">
                <ComponentOptions groups={choices} />
              </Select>
            ) : (
              <TextInput block value={named} onChange={event => onChange({ ...block, component: event.target.value })} data-block-field="component" />
            )}
            <FormControl.Caption>Its preview, and its code when the deck carries it, are on the Components tab.</FormControl.Caption>
          </FormControl>
          <BlockPropsField
            props={block.props as Record<string, unknown> | undefined}
            onChange={props => {
              const next = { ...block };
              if (props) {
                next.props = props;
              } else {
                delete next.props;
              }
              onChange(next);
            }}
          />
        </>
      )}
      {texts.map(key => {
        const value = typeof block[key] === 'string' ? (block[key] as string) : '';
        const change = (text: string) => {
          const next = { ...block };
          if (text === '' && !BLOCK_TEXT_FIELDS[type].slice(0, 1).includes(key)) {
            delete next[key];
          } else {
            next[key] = text;
          }
          onChange(next);
        };
        return (
          <FormControl key={key}>
            <FormControl.Label>{labelOf(key)}</FormControl.Label>
            {MULTILINE_CELLS.has(key) ? (
              <Textarea
                block
                rows={4}
                resize="vertical"
                value={value}
                onChange={event => change(event.target.value)}
                data-block-field={key}
                sx={key === 'content' ? undefined : { fontFamily: 'mono' }}
              />
            ) : (
              <TextInput block value={value} onChange={event => change(event.target.value)} data-block-field={key} />
            )}
          </FormControl>
        );
      })}
      {/* Its points and its metrics, as a slide's own lists are edited. */}
      {slideLists(block as unknown as SlideSpec).map(list => (
        <ListField key={list.key} slide={block as unknown as SlideSpec} list={list} onChange={next => onChange(next as unknown as Record<string, unknown>)} />
      ))}
      {type === 'stack' && (
        <>
          {held.map((each, at) => (
            <BlockField
              key={at}
              label={`Block ${at + 1}`}
              block={each}
              components={components}
              onChange={next => onChange({ ...block, blocks: held.map((was, position) => (position === at ? next : was)) })}
              onRemove={held.length > 1 ? () => onChange({ ...block, blocks: held.filter((_, position) => position !== at) }) : undefined}
            />
          ))}
          <Button size="small" leadingVisual={PlusIcon} onClick={() => onChange({ ...block, blocks: [...held, switchBlock({}, 'text')] })} data-block-add="">
            Add a block
          </Button>
        </>
      )}
    </Card>
  );
};

type SlidePanelProps = {
  id: string;
  /** The deck the slide is of: its components, and its whole specification. */
  spec: DeckSpec;
  slide: SlideSpec | undefined;
  /** The current slide, 1-based. */
  number: number;
  /**
   * The slide as edited, on every keystroke: the deck shows it at once.
   * Absent, the slide is shown and not changed.
   */
  onChange?: (slide: SlideSpec) => void;
  /**
   * The deck as changed from the *Components* tab or from the deck's
   * specification. Absent, both are shown and not changed.
   */
  onSpecChange?: (spec: DeckSpec) => void;
  /** A slide was added from the *Components* tab: show it (0-based) once the deck has it. */
  onShowSlide?: (index: number) => void;
  /**
   * The deck with its components, when `spec` is drawn without them
   * (`DeckView`'s `wholeSpec`): awaited when *Components* or the deck's
   * specification is first opened, for a deck that is not changed here. A
   * deck that is changed here is whole in `spec`.
   */
  wholeSpec?: () => Promise<DeckSpec>;
  /** The editor of a component's code: a plain text area when absent. */
  CodeEditor?: ComponentType<ComponentCodeEditorProps>;
  onClose: () => void;
};

type WholeDeck = {
  /** The deck with its components; absent while they load, and when they could not be. */
  spec?: DeckSpec;
  problem?: string;
  retry: () => void;
};

/** `spec` as it is, or the whole deck `load` answers, asked for once `wanted`. */
const useWholeDeck = (spec: DeckSpec, load: (() => Promise<DeckSpec>) | undefined, wanted: boolean): WholeDeck => {
  const loader = useRef(load);
  loader.current = load;
  const lazy = Boolean(load);
  const [loaded, setLoaded] = useState<{ of: DeckSpec; spec?: DeckSpec; problem?: string }>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setLoaded(undefined);
    setAttempt(count => count + 1);
  };
  useEffect(() => {
    if (!lazy || !wanted || !loader.current) {
      return undefined;
    }
    let current = true;
    loader.current().then(
      whole => current && setLoaded({ of: spec, spec: whole }),
      (error: Error) => current && setLoaded({ of: spec, problem: error.message }),
    );
    return () => {
      current = false;
    };
  }, [lazy, wanted, spec, attempt]);
  if (!lazy) {
    return { spec, retry };
  }
  return loaded?.of === spec ? { spec: loaded.spec, problem: loaded.problem, retry } : { retry };
};

/** What the slide says, as fields: the *Slide* tab. */
const SlideFields = ({
  slide,
  components,
  onChange,
}: {
  slide: SlideSpec;
  /** The names of the deck's components. */
  components: string[];
  onChange: (slide: SlideSpec) => void;
}): JSX.Element => {
  // What the last change of layout from the dropdown could not carry over, until the slide changes again.
  const [switched, setSwitched] = useState<{ from: SlideSpec; slide: SlideSpec; lost: string }>();
  const held = slide as unknown as Record<string, unknown>;
  const required = new Set(REQUIRED[slide.type] ?? []);
  const registered = useRegisteredDeckComponents();
  return (
    <>
      {/* The slide's layout, the current one chosen: another one shows on the slide at once. */}
      <FormControl>
        <FormControl.Label>Layout</FormControl.Label>
        <Select
          block
          value={slide.type}
          onChange={event => {
            const to = event.target.value as SlideType;
            if (to === slide.type) {
              return;
            }
            const next = switchSlide(slide, to);
            setSwitched(next.lost ? { from: slide, slide: next.slide, lost: next.lost } : undefined);
            onChange(next.slide);
          }}
          data-slide-field="type"
        >
          {slideLayouts().map(({ type, label }) => (
            <Select.Option key={type} value={type}>
              {label}
            </Select.Option>
          ))}
        </Select>
        {switched && switched.slide === slide && (
          <Flash variant="warning" sx={{ fontSize: 1, mt: 1 }} data-slide-layout-lost="">
            <Text as="p" sx={{ m: 0 }}>Some of it did not come along: {switched.lost}</Text>
            <Button
              size="small"
              sx={{ mt: 2 }}
              onClick={() => {
                setSwitched(undefined);
                onChange(switched.from);
              }}
              data-slide-layout-back=""
            >
              Put it back
            </Button>
          </Flash>
        )}
      </FormControl>
      {slideTextFields(slide).map(key => {
        const value = typeof held[key] === 'string' ? (held[key] as string) : '';
        const change = (text: string) => onChange(withField(slide, key, text, required.has(key)));
        // The component a slide names is chosen among the deck's own, as a block's is.
        const choices = COMPONENT_NAME_FIELDS.has(key) ? componentChoices(components, registered, value) : [];
        if (choices.length > 0) {
          return (
            <FormControl key={key} required={required.has(key)}>
              <FormControl.Label>{labelOf(key)}</FormControl.Label>
              <Select block value={value} onChange={event => change(event.target.value)} data-slide-field={key}>
                {!required.has(key) && <Select.Option value="">None</Select.Option>}
                <ComponentOptions groups={choices} />
              </Select>
              <FormControl.Caption>Its preview, and its code when the deck carries it, are on the Components tab.</FormControl.Caption>
            </FormControl>
          );
        }
        return (
          <FormControl key={key} required={required.has(key)}>
            <FormControl.Label>{labelOf(key)}</FormControl.Label>
            {MULTILINE.has(key) ? (
              <Textarea
                block
                rows={4}
                resize="vertical"
                value={value}
                onChange={event => change(event.target.value)}
                data-slide-field={key}
                sx={key === 'code' || key === 'diagram' ? { fontFamily: 'mono' } : undefined}
              />
            ) : (
              <TextInput block value={value} onChange={event => change(event.target.value)} data-slide-field={key} />
            )}
          </FormControl>
        );
      })}
      {slideLists(slide).map(list => (
        <ListField key={list.key} slide={slide} list={list} onChange={onChange} />
      ))}
      {/* What the slide gives the component it names: a component slide's props, a title's visual's. */}
      {SLIDE_PROPS_FIELDS.filter(([key, named]) => typeof held[named] === 'string' || key in held).map(([key]) => (
        <BlockPropsField
          key={key}
          label={SLIDE_PROPS_LABELS[key]}
          props={held[key] as Record<string, unknown> | undefined}
          onChange={props => {
            const next: Record<string, unknown> = { ...slide };
            if (props) {
              next[key] = props;
            } else {
              delete next[key];
            }
            onChange(next as unknown as SlideSpec);
          }}
        />
      ))}
      {/* What a column or a stack holds: its words, its points, its component. */}
      {slideBlocks(slide).flatMap(({ key, blocks, list }) =>
        blocks.map((block, at) => (
          <BlockField
            key={`${key}-${at}`}
            label={list ? `${LIST_LABELS[key] ?? labelOf(key)} ${at + 1}` : labelOf(key)}
            block={block}
            components={components}
            onChange={next =>
              onChange({ ...slide, [key]: list ? blocks.map((was, position) => (position === at ? next : was)) : next } as SlideSpec)
            }
          />
        )),
      )}
      <FormControl>
        <FormControl.Label>Speaker notes</FormControl.Label>
        <Textarea
          block
          rows={5}
          resize="vertical"
          value={slide.notes ?? ''}
          onChange={event => onChange(withField(slide, 'notes', event.target.value, false))}
          data-slide-field="notes"
        />
        <FormControl.Caption>Shown by Notes, read aloud by Play, never printed.</FormControl.Caption>
      </FormControl>
    </>
  );
};

/** Nothing of a field set's own look: it only holds the fields of a deck that is not changed here. */
const READ_ONLY_FIELDS = { border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 16 } as const;

/**
 * *Edit slide*, on three tabs, the one open kept from slide to slide:
 *
 * - **Slide**: what the current slide says, as fields: its layout, its title
 *   and subtitle, the lines its layout has (a statement, a quote, a
 *   caption…), its lists, its speaker notes;
 * - **Components**: the React components the deck carries, each as its code
 *   and as a live preview (the editor's *Components* tab, in one column);
 * - **Specification**: the slide, or the whole deck, as YAML.
 *
 * With no `onChange` and no `onSpecChange` the three show the deck and
 * change nothing.
 */
export const SlidePanel = ({
  id,
  spec,
  slide,
  number,
  onChange,
  onSpecChange,
  onShowSlide,
  wholeSpec,
  CodeEditor,
  onClose,
}: SlidePanelProps): JSX.Element => {
  const [tab, setTab] = useState<SlidePanelTab>('slide');
  const [specOf, setSpecOf] = useState<'slide' | 'deck'>('slide');
  const readOnly = !onChange && !onSpecChange;
  const componentNames = (spec.components ?? []).map(component => component.name);
  // The whole deck is what Components and the deck's specification show.
  const whole = useWholeDeck(
    spec,
    onSpecChange ? undefined : wholeSpec,
    tab === 'components' || (tab === 'spec' && specOf === 'deck'),
  );
  const title = readOnly ? 'Inspect slide' : 'Edit slide';
  const none = <Text sx={{ color: 'fg.muted', fontSize: 1 }}>There is no slide to {readOnly ? 'show' : 'edit'}.</Text>;
  return (
    <DeckSidePanel id={id} title={title} onClose={onClose}>
      {slide ? (
        <Text sx={{ color: 'fg.muted', fontSize: 1 }}>
          Slide {number}, {SLIDE_LAYOUT_LABELS[slide.type]} · {onChange ? 'live editing' : 'read only'}
        </Text>
      ) : null}
      <ViewTabs tabs={SLIDE_PANEL_TABS} value={tab} onChange={setTab} label={title} mb={0} />
      {tab === 'slide' ? (
        <Box display="grid" gap={3} role="tabpanel" data-slide-panel-tab="slide">
          {!slide ? (
            none
          ) : onChange ? (
            <SlideFields slide={slide} components={componentNames} onChange={onChange} />
          ) : (
            <fieldset disabled style={READ_ONLY_FIELDS} data-slide-read-only="">
              <SlideFields slide={slide} components={componentNames} onChange={() => undefined} />
            </fieldset>
          )}
        </Box>
      ) : tab === 'components' ? (
        <Box display="grid" gap={3} minWidth={0} role="tabpanel" data-slide-panel-tab="components">
          {whole.spec ? (
            <DeckComponentsPanel
              spec={whole.spec}
              onChange={onSpecChange}
              slide={number - 1}
              onInserted={onShowSlide}
              CodeEditor={CodeEditor}
              narrow
            />
          ) : (
            <DeckComponentsLoading problem={whole.problem} retry={whole.retry} />
          )}
        </Box>
      ) : (
        <Box display="grid" gap={3} minWidth={0} role="tabpanel" data-slide-panel-tab="spec">
          <SegmentedControl aria-label="Specification of" size="small" fullWidth>
            <SegmentedControl.Button selected={specOf === 'slide'} onClick={() => setSpecOf('slide')}>
              Slide
            </SegmentedControl.Button>
            <SegmentedControl.Button selected={specOf === 'deck'} onClick={() => setSpecOf('deck')}>
              Deck
            </SegmentedControl.Button>
          </SegmentedControl>
          {specOf === 'slide' ? (
            slide ? (
              <SlideSpecField slide={slide} onChange={onChange} />
            ) : (
              none
            )
          ) : whole.spec ? (
            <DeckSpecField spec={whole.spec} onChange={onSpecChange} />
          ) : (
            <DeckComponentsLoading problem={whole.problem} retry={whole.retry} />
          )}
        </Box>
      )}
    </DeckSidePanel>
  );
};
