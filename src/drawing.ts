/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * Drawing on a slide: the strokes, in the slide's own coordinates (the
 * 1280×720 a slide is designed in, or what the deck's config says), so they
 * scale with the slide and sit where they were drawn at any size, presenting
 * included.
 *
 * Kept per slide while the deck is open, never saved into the spec.
 *
 * @module drawing
 */

/** A point on the slide, in its coordinates. */
export type DrawingPoint = readonly [x: number, y: number];

/** One freehand line. */
export type DrawingStroke = {
  id: string;
  colour: string;
  /** Its width, in slide coordinates. */
  width: number;
  points: DrawingPoint[];
};

/** What the drawing control does when on. */
export type DrawingTool = 'pencil' | 'eraser';

/** The strokes of every slide drawn on, by 0-based slide index. */
export type SlideDrawings = Readonly<Record<number, readonly DrawingStroke[]>>;

/** The pencil's colours: readable on a light slide and on a dark one. */
export const DRAWING_COLOURS: readonly { value: string; label: string }[] = [
  { value: '#e5484d', label: 'Red' },
  { value: '#0090ff', label: 'Blue' },
  { value: '#30a46c', label: 'Green' },
  { value: '#ffb224', label: 'Amber' },
];

/** The pencil's sizes: each stroke keeps the width it was drawn with. */
export const PENCIL_SIZES: readonly { value: string; label: string; width: number }[] = [
  { value: 's', label: 'S', width: 2 },
  { value: 'm', label: 'M', width: 4 },
  { value: 'l', label: 'L', width: 8 },
  { value: 'xl', label: 'XL', width: 14 },
];

/** The pencil's width at first (M), in slide coordinates. */
export const PENCIL_WIDTH = 4;

/** How far around the eraser a stroke is touched, in slide coordinates. */
export const ERASER_RADIUS = 14;

/**
 * A point of the screen in slide coordinates: where it falls in the box the
 * slide is drawn in (`rect`, the overlay's), scaled to the slide's size.
 */
export const toSlidePoint = (
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
): DrawingPoint => [
  rect.width ? ((clientX - rect.left) / rect.width) * size.width : 0,
  rect.height ? ((clientY - rect.top) / rect.height) * size.height : 0,
];

/** An SVG path through the points: a dot for a single point. */
export const pathOf = (points: readonly DrawingPoint[]): string => {
  if (points.length === 0) {
    return '';
  }
  const round = (n: number) => Math.round(n * 10) / 10;
  const [first, ...rest] = points;
  const head = `M${round(first[0])} ${round(first[1])}`;
  if (rest.length === 0) {
    return `${head}l0.01 0`;
  }
  return `${head}${rest.map(([x, y]) => `L${round(x)} ${round(y)}`).join('')}`;
};

/** The distance from `p` to the segment `a`–`b`. */
const distanceToSegment = (p: DrawingPoint, a: DrawingPoint, b: DrawingPoint): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

/** Whether the eraser at `point` touches the stroke: within its radius of the line, its width counted. */
export const strokeTouched = (stroke: DrawingStroke, point: DrawingPoint, radius = ERASER_RADIUS): boolean => {
  const reach = radius + stroke.width / 2;
  const { points } = stroke;
  if (points.length === 1) {
    return Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) <= reach;
  }
  for (let at = 1; at < points.length; at++) {
    if (distanceToSegment(point, points[at - 1], points[at]) <= reach) {
      return true;
    }
  }
  return false;
};

/** The strokes the eraser leaves, at `point` — the ones it touches removed whole. */
export const eraseAt = (
  strokes: readonly DrawingStroke[],
  point: DrawingPoint,
  radius = ERASER_RADIUS,
): readonly DrawingStroke[] => {
  const left = strokes.filter(stroke => !strokeTouched(stroke, point, radius));
  return left.length === strokes.length ? strokes : left;
};

/**
 * The points of an eraser's move from `from` to `to`, one every radius: a
 * quick swipe crosses a stroke between two pointer events, and checking only
 * where the events land would miss it.
 */
export const sweep = (from: DrawingPoint, to: DrawingPoint, radius = ERASER_RADIUS): DrawingPoint[] => {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / radius));
  return Array.from({ length: steps }, (_, at) => {
    const t = (at + 1) / steps;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as const;
  });
};
