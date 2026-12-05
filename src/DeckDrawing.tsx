/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Drawing on the slide while the deck is open: a Pencil that draws freehand
 * with the mouse, a pen or a finger, an Eraser that removes the strokes it
 * touches, and Clear slide.
 *
 * The strokes are an SVG laid over the slide, inside Reveal's `.slides` box,
 * in the slide's own coordinates: they scale with it and stay where they
 * were drawn, in the page and presenting. Each slide keeps its own while the
 * deck is open — back on a slide, its drawing is back — and none of it goes
 * into the spec. With no tool on, the overlay lets every click through.
 *
 * @module DeckDrawing
 */

import type { JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PencilIcon, TrashIcon } from '@primer/octicons-react';
import { Box, SplitButton, type SplitButtonOption } from '@datalayer/primer-addons';
import {
  DRAWING_COLOURS,
  ERASER_RADIUS,
  PENCIL_SIZES,
  PENCIL_WIDTH,
  eraseAt,
  pathOf,
  sweep,
  toSlidePoint,
  type DrawingPoint,
  type DrawingStroke,
  type DrawingTool,
  type SlideDrawings,
} from './drawing';

/** An eraser, which octicons lack: a rubber tilted on its edge. */
export const EraserIcon = (): JSX.Element => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="octicon">
    <path d="M9.06 1.94a1.5 1.5 0 0 1 2.12 0l2.88 2.88a1.5 1.5 0 0 1 0 2.12L8.5 12.5H14a.75.75 0 0 1 0 1.5H5.56a1.5 1.5 0 0 1-1.06-.44l-2.56-2.56a1.5 1.5 0 0 1 0-2.12Zm1.06 1.06L6.56 6.56l3.88 3.88L13 7.88a.5.5 0 0 0 0-.7L10.82 3a.5.5 0 0 0-.7 0ZM5.5 7.62 3 10.12a.5.5 0 0 0 0 .7l2.56 2.56a.5.5 0 0 0 .35.12h.52l2.95-2.94Z" />
  </svg>
);

/** The drawing of an open deck: the strokes per slide, the tool, whether it is on, the colour and the pencil's width. */
export type DeckDrawingState = {
  drawings: SlideDrawings;
  tool: DrawingTool;
  on: boolean;
  colour: string;
  /** The pencil's width for the next strokes, in slide coordinates (`PENCIL_SIZES`). */
  width: number;
  setWidth: (width: number) => void;
  setTool: (tool: DrawingTool) => void;
  setOn: (on: boolean | ((on: boolean) => boolean)) => void;
  setColour: (colour: string) => void;
  /** The strokes of a slide, replaced. */
  setStrokes: (index: number, strokes: readonly DrawingStroke[]) => void;
  /** Every stroke of a slide, gone. */
  clear: (index: number) => void;
};

/** What `DeckView` holds while a deck is open: nothing of it is saved. */
export const useDeckDrawing = (): DeckDrawingState => {
  const [drawings, setDrawings] = useState<SlideDrawings>({});
  const [tool, setTool] = useState<DrawingTool>('pencil');
  const [on, setOn] = useState(false);
  const [colour, setColour] = useState(DRAWING_COLOURS[0].value);
  const [width, setWidth] = useState(PENCIL_WIDTH);
  const setStrokes = useCallback((index: number, strokes: readonly DrawingStroke[]) => {
    setDrawings(all => ({ ...all, [index]: strokes }));
  }, []);
  const clear = useCallback((index: number) => {
    setDrawings(all => {
      const { [index]: _gone, ...rest } = all;
      return rest;
    });
  }, []);
  return { drawings, tool, on, colour, width, setWidth, setTool, setOn, setColour, setStrokes, clear };
};

const CLEAR = 'clear';
const SIZE = 'size-';

/**
 * The toolbar's drawing control: the main part switches the tool on and
 * off, the caret picks Pencil or Eraser (which switches it on), a colour, the
 * pencil's size (S, M, L, XL), or Clear slide.
 */
export const DrawControl = ({
  drawing,
  index,
  onDone,
}: {
  drawing: DeckDrawingState;
  /** The slide on screen, 0-based: the one Clear slide clears. */
  index: number;
  /** After any of its actions: the presenting overlay closes on it. */
  onDone?: () => void;
}): JSX.Element => {
  const { tool, on, colour, width, setTool, setOn, setColour, setWidth, clear } = drawing;
  const empty = !(drawing.drawings[index]?.length);
  const options: SplitButtonOption[] = [
    { value: 'pencil', label: 'Pencil', icon: PencilIcon, description: 'Draw on the slide' },
    { value: 'eraser', label: 'Eraser', icon: EraserIcon, description: 'Remove the lines it touches' },
    ...DRAWING_COLOURS.map(each => ({
      value: each.value,
      label: each.label,
      leadingVisual: (
        <Box as="span" display="inline-block" width={12} height={12} borderRadius="50%" sx={{ bg: each.value }} />
      ),
      action: true,
      selected: colour === each.value,
      group: 'Colour',
    })),
    ...PENCIL_SIZES.map(each => ({
      value: `${SIZE}${each.value}`,
      label: each.label,
      leadingVisual: (
        <Box as="span" display="inline-flex" width={16} alignItems="center" justifyContent="center">
          <Box as="span" display="block" width={16} height={Math.max(1, Math.round(each.width / 2))} borderRadius={2} sx={{ bg: 'fg.default' }} />
        </Box>
      ),
      action: true,
      selected: width === each.width,
      group: 'Size',
    })),
    {
      value: CLEAR,
      label: 'Clear slide',
      icon: TrashIcon,
      action: true,
      variant: 'danger' as const,
      disabled: empty,
      group: 'This slide',
    },
  ];
  return (
    <SplitButton
      aria-label="Draw"
      menuLabel="Drawing tools"
      options={options}
      value={tool}
      pressed={on}
      variant={on ? 'primary' : 'default'}
      onRun={() => {
        setOn(current => !current);
        onDone?.();
      }}
      onChange={next => {
        setTool(next as DrawingTool);
        setOn(true);
        onDone?.();
      }}
      onSelect={value => {
        onDone?.();
        if (value === CLEAR) {
          clear(index);
          return;
        }
        const size = PENCIL_SIZES.find(each => `${SIZE}${each.value}` === value);
        if (size) {
          setWidth(size.width);
          setTool('pencil');
          setOn(true);
          return;
        }
        setColour(value);
        setTool('pencil');
        setOn(true);
      }}
    />
  );
};

let strokeCount = 0;
const nextStrokeId = (): string => `stroke-${Date.now().toString(36)}-${(strokeCount += 1)}`;

/**
 * The strokes of the slide on screen, over it, and the tool at work on them.
 *
 * Drawn into `target`, Reveal's `.slides` box, which Reveal sizes to the
 * slide's coordinates and scales to the room it has: the SVG's view box is
 * those coordinates, so a stroke scales with the slide. The pointer events
 * are listened to on the SVG itself and kept from Reveal, whose touch swipe
 * would otherwise turn a line drawn with a finger into a change of slide.
 */
export const DrawingOverlay = ({
  target,
  size,
  strokes,
  tool,
  colour,
  width = PENCIL_WIDTH,
  hidden = false,
  onStrokes,
}: {
  target: HTMLElement | null;
  /** The slide's coordinates: its width and height. */
  size: { width: number; height: number };
  strokes: readonly DrawingStroke[];
  /** The tool at work; none lets every click through. */
  tool?: DrawingTool;
  colour: string;
  /** The pencil's width for a new stroke, in slide coordinates; each stroke keeps its own. */
  width?: number;
  /** Not drawn at all: the overview shows every slide, not this one. */
  hidden?: boolean;
  onStrokes: (strokes: readonly DrawingStroke[]) => void;
}): JSX.Element | null => {
  const svg = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<DrawingStroke | undefined>();
  // The latest of what the listeners read, without listening again on every stroke.
  const latest = useRef({ strokes, onStrokes, colour, width, size });
  latest.current = { strokes, onStrokes, colour, width, size };

  useEffect(() => {
    const element = svg.current;
    if (!element || !tool) {
      return undefined;
    }
    let drawing: DrawingStroke | undefined;
    let last: DrawingPoint | undefined;
    let pointer: number | undefined;
    const pointOf = (event: PointerEvent): DrawingPoint =>
      toSlidePoint(event.clientX, event.clientY, element.getBoundingClientRect(), latest.current.size);
    const erase = (points: DrawingPoint[]) => {
      let left = latest.current.strokes;
      for (const point of points) {
        left = eraseAt(left, point, ERASER_RADIUS);
      }
      if (left !== latest.current.strokes) {
        latest.current.strokes = left;
        latest.current.onStrokes(left);
      }
    };
    // A touch or a pen is kept from Reveal (its swipe); a mouse press goes
    // on to it, which is how an embedded deck takes the keyboard.
    const keep = (event: Event) => {
      if ((event as Partial<PointerEvent>).pointerType !== 'mouse') {
        event.stopPropagation();
      }
    };
    const down = (event: PointerEvent) => {
      // The left button only, and not with Control: on a Mac, Control-click
      // is the right-click, which opens the presenting overlay, not a line.
      if (event.pointerType === 'mouse' && (event.button !== 0 || event.ctrlKey)) {
        return;
      }
      keep(event);
      event.preventDefault();
      pointer = event.pointerId;
      element.setPointerCapture?.(event.pointerId);
      const point = pointOf(event);
      last = point;
      if (tool === 'eraser') {
        erase([point]);
        return;
      }
      drawing = { id: nextStrokeId(), colour: latest.current.colour, width: latest.current.width, points: [point] };
      setLive(drawing);
    };
    const move = (event: PointerEvent) => {
      if (pointer !== event.pointerId || !last) {
        return;
      }
      keep(event);
      event.preventDefault();
      const point = pointOf(event);
      if (tool === 'eraser') {
        erase(sweep(last, point, ERASER_RADIUS));
      } else if (drawing) {
        drawing = { ...drawing, points: [...drawing.points, point] };
        setLive(drawing);
      }
      last = point;
    };
    const up = (event: PointerEvent) => {
      if (pointer !== event.pointerId) {
        return;
      }
      keep(event);
      pointer = undefined;
      last = undefined;
      if (drawing) {
        const done = drawing;
        drawing = undefined;
        setLive(undefined);
        const next = [...latest.current.strokes, done];
        latest.current.strokes = next;
        latest.current.onStrokes(next);
      }
    };
    // A right-click in the middle of a line (the right button pressed while
    // the left draws) drops that line: a right-click never leaves a stroke.
    // A long press of a finger or a pen is part of what it draws.
    const dropped = (event: MouseEvent) => {
      const type = (event as Partial<PointerEvent>).pointerType;
      if (type && type !== 'mouse') {
        return;
      }
      if (pointer !== undefined) {
        try {
          element.releasePointerCapture?.(pointer);
        } catch {
          // Already released: the pointer is gone.
        }
      }
      pointer = undefined;
      last = undefined;
      if (drawing) {
        drawing = undefined;
        setLive(undefined);
      }
    };
    element.addEventListener('contextmenu', dropped);
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    for (const name of ['touchstart', 'touchmove', 'touchend'] as const) {
      element.addEventListener(name, keep, { passive: true });
    }
    return () => {
      element.removeEventListener('contextmenu', dropped);
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      for (const name of ['touchstart', 'touchmove', 'touchend'] as const) {
        element.removeEventListener(name, keep);
      }
      setLive(undefined);
    };
  }, [tool, target]);

  if (!target) {
    return null;
  }
  const drawn = live ? [...strokes, live] : strokes;
  return createPortal(
    <svg
      ref={svg}
      className="dla-deck-drawing"
      data-tool={tool ?? 'none'}
      viewBox={`0 0 ${size.width} ${size.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 30,
        overflow: 'visible',
        display: hidden ? 'none' : 'block',
        pointerEvents: tool ? 'auto' : 'none',
        touchAction: tool ? 'none' : 'auto',
        cursor: tool === 'pencil' ? 'crosshair' : tool === 'eraser' ? 'cell' : 'auto',
      }}
    >
      {drawn.map(stroke => (
        <path
          key={stroke.id}
          data-stroke={stroke.id}
          d={pathOf(stroke.points)}
          fill="none"
          stroke={stroke.colour}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>,
    target,
  );
};
