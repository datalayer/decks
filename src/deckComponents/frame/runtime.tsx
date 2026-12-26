/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The inside of a component's frame.
 *
 * The frame is a document of its own, of an origin of its own (an opaque
 * one), with no network (`frameDocument.ts`): this is all that runs there
 * beside the component. It listens to the page (`protocol.ts`), wears the
 * theme it is sent, runs the compiled component it is sent with the modules
 * of the import surface (`modules.ts`), draws it with React, and says back
 * what it measures and what went wrong.
 *
 * The component's code is run as a script of the frame's own nonce: the
 * frame's policy allows no `eval`. Whatever the code does, it does to this
 * document alone.
 *
 * @module deckComponents/frame/runtime
 */

import { Component, createElement, useEffect, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  FRAME_PROTOCOL,
  isHostMessage,
  type FrameFit,
  type FrameTheme,
  type FrameToHost,
} from '../protocol';
import { COMPONENT_IMPORT_MODULES, FRAME_REACT } from '../surface';
import { FRAME_MODULES } from './modules';
import { setFrameTheme } from './theme';

/** What the frame's document says of itself, before the runtime (`frameDocument.ts`). */
export type DeckFrameConfig = { channel: string; nonce: string };

type Factory = (
  require: (name: string) => unknown,
  module: { exports: Record<string, unknown> },
  exports: Record<string, unknown>,
  react: typeof React,
) => void;

type FrameWindow = Window & {
  __deckFrame?: DeckFrameConfig;
  __deckDefine?: (factory: Factory) => void;
};

/** What was thrown, as a sentence: an `Error`'s message, by its shape (whatever made it). */
const messageOf = (error: unknown): string => {
  if (typeof error === 'string' && error) {
    return error;
  }
  const said = (error as { message?: unknown; name?: unknown } | null | undefined) ?? {};
  if (typeof said.message === 'string' && said.message) {
    return said.message;
  }
  return typeof said.name === 'string' && said.name ? said.name : 'Unknown error.';
};

/** A module of the surface, refusing by name what it does not export. */
const guarded = (name: string, module: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(module, {
    get(target, key) {
      if (typeof key !== 'string' || key in target || key === '__esModule' || key === 'then') {
        return (target as Record<string | symbol, unknown>)[key as string];
      }
      throw new Error(`"${key}" is not something a deck component may import from "${name}".`);
    },
  });

const frameRequire = (name: string): unknown => {
  const module = FRAME_MODULES[name];
  if (!module) {
    throw new Error(
      `A deck component may not import "${name}". It may import: ${COMPONENT_IMPORT_MODULES.join(', ')}.`,
    );
  }
  return guarded(name, module);
};

type BoundaryProps = { onError: (message: string) => void; children?: ReactNode };

/** What the component throws while drawing is said to the page, and its place left empty here. */
class Boundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onError(messageOf(error));
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** Tells the page once the component is on the document. */
const Drawn = ({ onDrawn, children }: { onDrawn: () => void; children?: ReactNode }): ReactNode => {
  useEffect(() => {
    onDrawn();
  });
  return children;
};

const escapeAttribute = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Start listening. Called once, by the frame's own script (`entry.ts`). */
export const startDeckFrame = (
  scope: FrameWindow = window as FrameWindow,
  page: Window | null = scope.parent,
): void => {
  const config = scope.__deckFrame;
  const document = scope.document;
  const mount = document.getElementById('root');
  if (!config || !page || page === scope || !mount) {
    return;
  }
  const say = (message: FrameToHost): void => {
    page.postMessage({ protocol: FRAME_PROTOCOL, channel: config.channel, ...message }, '*');
  };

  let root: Root | undefined;
  let generation = 0;
  let current: { Component: ComponentType<Record<string, unknown>>; props: Record<string, unknown> } | undefined;

  const wear = (theme: FrameTheme): void => {
    const html = document.documentElement;
    const mode = theme.colorMode === 'dark' ? 'dark' : 'light';
    html.setAttribute('data-color-mode', mode);
    html.setAttribute('data-light-theme', 'light');
    html.setAttribute('data-dark-theme', 'dark');
    for (const [name, value] of Object.entries(theme.variables ?? {})) {
      if (name.startsWith('--') && typeof value === 'string') {
        html.style.setProperty(name, value);
      }
    }
    const text = theme.text ?? {};
    const body = document.body.style;
    if (text.color) body.color = text.color;
    if (text.fontFamily) body.fontFamily = text.fontFamily;
    if (text.fontSize) body.fontSize = text.fontSize;
    if (text.lineHeight) body.lineHeight = text.lineHeight;
    // What the component's hooks answer (`useColorMode`, `useColorPalette`), drawn again on a change.
    setFrameTheme(mode, theme.palette);
  };

  /** Run the compiled module and answer its default export. */
  const load = (code: string): ComponentType<Record<string, unknown>> => {
    let factory: Factory | undefined;
    scope.__deckDefine = given => {
      factory = given;
    };
    const script = document.createElement('script');
    script.nonce = config.nonce;
    script.textContent = `window.__deckDefine(function (require, module, exports, ${FRAME_REACT}) {\n${code}\n});`;
    document.head.appendChild(script);
    script.remove();
    scope.__deckDefine = undefined;
    if (!factory) {
      throw new Error('The component’s code could not be read as JavaScript.');
    }
    const module: { exports: Record<string, unknown> } = { exports: {} };
    factory(frameRequire, module, module.exports, React);
    const exported = module.exports.default;
    if (typeof exported !== 'function' && !(typeof exported === 'object' && exported !== null && '$$typeof' in exported)) {
      throw new Error('The default export is not a React component: write `export default function Name() { … }`.');
    }
    return exported as ComponentType<Record<string, unknown>>;
  };

  const draw = (): void => {
    if (!current) {
      return;
    }
    root ??= createRoot(mount);
    const { Component: Drawing, props } = current;
    root.render(
      <Boundary key={generation} onError={message => say({ type: 'error', phase: 'render', message })}>
        <Drawn onDrawn={() => say({ type: 'rendered' })}>{createElement(Drawing, props)}</Drawn>
      </Boundary>,
    );
  };

  const render = (code: string, props: Record<string, unknown>, fit: FrameFit): void => {
    document.documentElement.setAttribute('data-fit', fit === 'fill' ? 'fill' : 'content');
    generation += 1;
    try {
      current = { Component: load(code), props };
    } catch (error) {
      current = undefined;
      root?.render(null);
      say({ type: 'error', phase: 'load', message: messageOf(error) });
      return;
    }
    draw();
  };

  /** What is drawn, as a picture: the document's own markup and styles in an SVG. */
  const picture = (id: number): void => {
    const width = Math.ceil(document.documentElement.clientWidth);
    const height = Math.ceil(Math.max(mount.scrollHeight, document.documentElement.clientHeight));
    try {
      const css = Array.from(document.styleSheets)
        .map(sheet => {
          try {
            return Array.from(sheet.cssRules)
              .map(rule => rule.cssText)
              .join('\n');
          } catch {
            return '';
          }
        })
        .join('\n')
        .replace(/]]>/g, ']] >');
      const html = document.documentElement;
      const style = `${html.getAttribute('style') ?? ''};${document.body.getAttribute('style') ?? ''};width:${width}px;height:${height}px`;
      const markup = new XMLSerializer().serializeToString(mount);
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
        '<foreignObject x="0" y="0" width="100%" height="100%">' +
        `<div xmlns="http://www.w3.org/1999/xhtml" data-color-mode="${escapeAttribute(html.getAttribute('data-color-mode') ?? 'light')}" ` +
        `data-light-theme="light" data-dark-theme="dark" style="${escapeAttribute(style)}">` +
        `<style><![CDATA[${css}]]></style>${markup}</div></foreignObject></svg>`;
      say({ type: 'snapshot', id, svg, width, height });
    } catch {
      say({ type: 'snapshot', id, width, height });
    }
  };

  scope.addEventListener('message', event => {
    if (event.source !== page || !isHostMessage(event.data, config.channel)) {
      return;
    }
    const message = event.data;
    switch (message.type) {
      case 'theme':
        wear(message.theme);
        return;
      case 'render':
        render(String(message.code), message.props ?? {}, message.fit);
        return;
      case 'props':
        if (current) {
          current = { ...current, props: message.props ?? {} };
          draw();
        }
        return;
      case 'snapshot':
        picture(message.id);
        return;
      default:
    }
  });

  // What the content measures, said whenever it changes.
  let last = '';
  const measure = (): void => {
    const width = Math.ceil(mount.scrollWidth);
    const height = Math.ceil(mount.scrollHeight);
    const now = `${width}x${height}`;
    if (now !== last) {
      last = now;
      say({ type: 'size', width, height });
    }
  };
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(measure).observe(mount);
  }

  // A link opens nothing: followed, it would load its page in the frame, in the component's place.
  document.addEventListener(
    'click',
    event => {
      const target = event.target as { closest?: (selector: string) => Element | null } | null;
      if (target?.closest?.('a[href], area[href]')) {
        event.preventDefault();
      }
    },
    true,
  );

  // An error outside drawing (an event handler, a timer): said, the drawing kept.
  scope.addEventListener('error', event => {
    say({ type: 'error', phase: 'event', message: messageOf(event.error ?? event.message) });
  });
  scope.addEventListener('unhandledrejection', event => {
    say({ type: 'error', phase: 'event', message: messageOf(event.reason) });
  });

  say({ type: 'ready' });
};
