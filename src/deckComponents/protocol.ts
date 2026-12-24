/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * What the page and a component's frame say to each other, and the page's
 * side of the conversation.
 *
 * The frame is another origin (an opaque one: `sandbox="allow-scripts"`), so
 * the only way across is `postMessage`, and everything that crosses is data:
 * JSON-shaped props, CSS variables as strings, sizes as numbers, an error as
 * a sentence. Each message names the protocol and the channel of its frame
 * (a random id written in the frame's document); the page also checks that a
 * message came from the frame's own window before it reads it
 * (`DeckComponentFrame`), and trusts nothing in it beyond its shape.
 *
 * The page to the frame:
 * - `theme`: the colour mode and the CSS variables to draw in;
 * - `render`: the compiled component, its props and how it is fitted;
 * - `props`: new props for the component already drawn;
 * - `snapshot`: a request for a picture of what is drawn.
 *
 * The frame to the page:
 * - `ready`: the runtime is up and listening;
 * - `rendered`: the component drew;
 * - `size`: what the content measures;
 * - `error`: the component could not be loaded or drawn, and why;
 * - `snapshot`: the picture asked for, as SVG.
 *
 * @module deckComponents/protocol
 */

/** The protocol's name and version: a frame built for another is not answered. */
export const FRAME_PROTOCOL = 'datalayer-deck-frame/1';

/** The theme a frame draws in: what the page is wearing, as data. */
export type FrameTheme = {
  colorMode: 'light' | 'dark';
  /** CSS custom properties, set on the frame's root: the design system's and the deck's (`--dla-deck-*`). */
  variables: Record<string, string>;
  /**
   * The palette of the theme in force (`getColorPalette` of primer-addons):
   * its roles and hues as colours, and `isLight`. What `useColorPalette()`
   * answers in the frame.
   */
  palette?: Record<string, string | boolean>;
  /** The text the component sits in on the slide: inherited there, said here. */
  text?: { color?: string; fontFamily?: string; fontSize?: string; lineHeight?: string };
};

/** How the component is fitted: as tall as its content, or filling the box it is given. */
export type FrameFit = 'content' | 'fill';

type Envelope = { protocol: typeof FRAME_PROTOCOL; channel: string };

export type HostToFrame =
  | { type: 'theme'; theme: FrameTheme }
  | { type: 'render'; code: string; props: Record<string, unknown>; fit: FrameFit }
  | { type: 'props'; props: Record<string, unknown> }
  | { type: 'snapshot'; id: number };

export type FrameToHost =
  | { type: 'ready' }
  | { type: 'rendered' }
  | { type: 'size'; width: number; height: number }
  | { type: 'error'; phase: 'load' | 'render' | 'event'; message: string }
  | { type: 'snapshot'; id: number; svg?: string; width: number; height: number };

export type HostMessage = Envelope & HostToFrame;
export type FrameMessage = Envelope & FrameToHost;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const FRAME_TYPES = new Set(['ready', 'rendered', 'size', 'error', 'snapshot']);
const HOST_TYPES = new Set(['theme', 'render', 'props', 'snapshot']);

const inChannel = (data: unknown, channel: string, types: Set<string>): data is Record<string, unknown> =>
  isRecord(data) &&
  data.protocol === FRAME_PROTOCOL &&
  data.channel === channel &&
  typeof data.type === 'string' &&
  types.has(data.type);

/** Whether a value is a message of this channel's frame. */
export const isFrameMessage = (data: unknown, channel: string): data is FrameMessage =>
  inChannel(data, channel, FRAME_TYPES);

/** Whether a value is a message of this channel's page. */
export const isHostMessage = (data: unknown, channel: string): data is HostMessage =>
  inChannel(data, channel, HOST_TYPES);

/** The largest size a frame may say it has, in CSS pixels: a slide is 1280 by 720. */
export const FRAME_SIZE_LIMIT = 10_000;
/** The longest error a frame may send. */
export const FRAME_ERROR_LIMIT = 2_000;
/** The largest picture a frame may send, in characters of SVG. */
export const FRAME_SNAPSHOT_LIMIT = 8_000_000;

const measure = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(FRAME_SIZE_LIMIT, Math.ceil(value))) : 0;

/**
 * Props as they cross: JSON data. A function, a symbol or an element does
 * not cross and is left out; props that cannot be written as JSON (a cycle)
 * are refused with a sentence.
 */
export const jsonProps = (
  props: unknown,
): { props: Record<string, unknown>; error?: undefined } | { props?: undefined; error: string } => {
  if (props === undefined || props === null) {
    return { props: {} };
  }
  if (!isRecord(props)) {
    return { error: 'A component’s props are an object.' };
  }
  try {
    return { props: JSON.parse(JSON.stringify(props)) as Record<string, unknown> };
  } catch (error) {
    return { error: `The props cannot be sent to the component: ${error instanceof Error ? error.message : String(error)}` };
  }
};

/** A picture of what a frame drew. */
export type FrameSnapshot = { svg: string; width: number; height: number };

export type DeckFrameHostOptions = {
  /** The frame's channel: the id written in its document. */
  channel: string;
  /** Send a message to the frame's window. */
  post: (message: HostMessage) => void;
  onSize?: (size: { width: number; height: number }) => void;
  /** The component could not be loaded or drawn. `fatal` is false for an error in an event handler. */
  onError?: (message: string, fatal: boolean) => void;
  onRendered?: () => void;
  /** How long a picture is waited for, in milliseconds. */
  snapshotTimeout?: number;
};

/**
 * The page's side of one frame.
 *
 * What is asked before the frame is `ready` is kept and sent when it is, the
 * theme before the component, so the first paint is in the right colours. A
 * frame that says `ready` again (it was reloaded) is sent everything again.
 */
export class DeckFrameHost {
  private ready = false;
  private theme: FrameTheme | undefined;
  private rendering: { code: string; props: Record<string, unknown>; fit: FrameFit } | undefined;
  private asked = 0;
  private readonly waiting = new Map<number, (snapshot: FrameSnapshot | undefined) => void>();

  constructor(private readonly options: DeckFrameHostOptions) {}

  private send(message: HostToFrame): void {
    this.options.post({ protocol: FRAME_PROTOCOL, channel: this.options.channel, ...message } as HostMessage);
  }

  /** Whether the frame said it is listening. */
  get isReady(): boolean {
    return this.ready;
  }

  /** The theme to draw in, now and on every later change. */
  setTheme(theme: FrameTheme): void {
    this.theme = theme;
    if (this.ready) {
      this.send({ type: 'theme', theme });
    }
  }

  /** Draw this compiled component with these props. Props that are not data are refused through `onError`. */
  render(code: string, props: unknown, fit: FrameFit = 'content'): void {
    const data = jsonProps(props);
    if (data.error !== undefined) {
      this.options.onError?.(data.error, true);
      return;
    }
    this.rendering = { code, props: data.props, fit };
    if (this.ready) {
      this.send({ type: 'render', ...this.rendering });
    }
  }

  /** New props for the component already asked for. */
  setProps(props: unknown): void {
    const data = jsonProps(props);
    if (data.error !== undefined) {
      this.options.onError?.(data.error, true);
      return;
    }
    if (!this.rendering) {
      return;
    }
    this.rendering = { ...this.rendering, props: data.props };
    if (this.ready) {
      this.send({ type: 'props', props: data.props });
    }
  }

  /** A picture of what the frame drew; `undefined` when it has none to give in time. */
  snapshot(): Promise<FrameSnapshot | undefined> {
    if (!this.ready) {
      return Promise.resolve(undefined);
    }
    const id = ++this.asked;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        resolve(undefined);
      }, this.options.snapshotTimeout ?? 3_000);
      this.waiting.set(id, snapshot => {
        clearTimeout(timer);
        resolve(snapshot);
      });
      this.send({ type: 'snapshot', id });
    });
  }

  /**
   * A message that arrived from the frame's window. Answers whether it was
   * one of this frame's; anything else is ignored.
   */
  receive(data: unknown): boolean {
    if (!isFrameMessage(data, this.options.channel)) {
      return false;
    }
    switch (data.type) {
      case 'ready':
        this.ready = true;
        if (this.theme) {
          this.send({ type: 'theme', theme: this.theme });
        }
        if (this.rendering) {
          this.send({ type: 'render', ...this.rendering });
        }
        return true;
      case 'rendered':
        this.options.onRendered?.();
        return true;
      case 'size':
        this.options.onSize?.({ width: measure(data.width), height: measure(data.height) });
        return true;
      case 'error': {
        const message = typeof data.message === 'string' ? data.message.slice(0, FRAME_ERROR_LIMIT) : 'Unknown error.';
        this.options.onError?.(message, data.phase !== 'event');
        return true;
      }
      case 'snapshot': {
        const resolve = this.waiting.get(data.id);
        if (resolve) {
          this.waiting.delete(data.id);
          resolve(
            typeof data.svg === 'string' && data.svg.length > 0 && data.svg.length <= FRAME_SNAPSHOT_LIMIT
              ? { svg: data.svg, width: measure(data.width), height: measure(data.height) }
              : undefined,
          );
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** The frame is gone, or being loaded again: nothing is sent until it is `ready`. */
  reset(): void {
    this.ready = false;
    for (const resolve of this.waiting.values()) {
      resolve(undefined);
    }
    this.waiting.clear();
  }
}
