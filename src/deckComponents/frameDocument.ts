/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The document a deck's component is drawn in.
 *
 * A deck is data that travels: shared, published, imported from a file,
 * written by an agent. Its components are code, and that code must never
 * run as the page that shows the deck. So each is drawn in a frame that is:
 *
 * - **another origin.** The `<iframe>` is `sandbox="allow-scripts"` and
 *   nothing more: its document has an opaque origin, so it reads no cookie,
 *   no storage, nothing of the page or of its site, and cannot navigate the
 *   page, open a window, submit a form or ask for a permission;
 * - **without a network.** The document's own policy (below) is
 *   `default-src 'none'`: no fetch, no socket, no remote script, style,
 *   font, frame or picture. Scripts are the two this file writes and the
 *   component's, by nonce; styles are inline; pictures and fonts are
 *   `data:` (and `blob:` pictures the component makes itself);
 * - **fed by messages alone** (`protocol.ts`): data in, data out.
 *
 * The document is written here as text and given to the frame as `srcdoc`.
 * A `srcdoc` document also takes the policy of the page that holds it, so a
 * host whose own policy forbids inline scripts must allow this one's nonce
 * or the frame stays empty (and the slide says so after a moment).
 *
 * @module deckComponents/frameDocument
 */

import { FRAME_PROTOCOL } from './protocol';

/** The frame's `sandbox`: scripts, and nothing else. Never `allow-same-origin`. */
export const FRAME_SANDBOX = 'allow-scripts';

/** The frame's content security policy, for a nonce. */
export const frameContentSecurityPolicy = (nonce: string): string =>
  [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'media-src data: blob:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

/**
 * What the frame's document looks like before the component: nothing of its
 * own. The background is the slide's, seen through; the colour scheme is
 * said once and never changed, because a frame whose scheme differs from
 * its `<iframe>`'s is given an opaque background by the browser (the
 * `<iframe>` says `light` too, see `DeckComponentFrame`).
 */
export const FRAME_BASE_CSS = [
  ':root { color-scheme: light; }',
  'html, body { margin: 0; padding: 0; background: transparent; }',
  'body { overflow: hidden; font-family: var(--dla-deck-font, system-ui, sans-serif); color: var(--dla-deck-foreground, inherit); }',
  '#root { display: flow-root; width: 100%; box-sizing: border-box; }',
  'html[data-fit="fill"], html[data-fit="fill"] body, html[data-fit="fill"] #root { height: 100%; }',
  '*, *::before, *::after { box-sizing: border-box; }',
].join('\n');

/** A script's text made safe to sit inside a `<script>` element. */
export const inlineScript = (text: string): string =>
  text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

/** A stylesheet's text made safe to sit inside a `<style>` element. */
const inlineStyle = (text: string): string => text.replace(/<\/(style)/gi, '<\\/$1');

/** A random id: a frame's channel, a document's nonce. */
export const randomId = (): string => {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
};

export type FrameDocumentInput = {
  /** The channel the frame speaks on (`randomId()`). */
  channel: string;
  /** The nonce of the document's scripts (`randomId()`). */
  nonce: string;
  /** The frame's runtime, as JavaScript (`frameRuntime.ts`). */
  runtime: string;
  /** The stylesheet of what the runtime holds (the design system's). */
  css?: string;
};

/** The frame's document, as the text of its `srcdoc`. */
export const frameDocument = ({ channel, nonce, runtime, css = '' }: FrameDocumentInput): string => {
  if (!/^[a-z0-9]+$/i.test(channel) || !/^[a-z0-9]+$/i.test(nonce)) {
    throw new Error('A frame’s channel and nonce are letters and digits.');
  }
  const config = JSON.stringify({ channel, nonce, protocol: FRAME_PROTOCOL });
  return [
    '<!doctype html>',
    '<html data-color-mode="light" data-light-theme="light" data-dark-theme="dark" data-fit="content">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${frameContentSecurityPolicy(nonce)}">`,
    `<style>${inlineStyle(css)}</style>`,
    `<style>${FRAME_BASE_CSS}</style>`,
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script nonce="${nonce}">window.__deckFrame = ${config};</script>`,
    `<script nonce="${nonce}">${inlineScript(runtime)}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
};
