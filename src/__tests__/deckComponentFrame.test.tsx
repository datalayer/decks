/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The sandboxed frame a deck's component is drawn in: its document (the
 * sandbox and the policy), what the page and the frame say to each other
 * (with a fake frame), the frame's own runtime, and the element a slide
 * holds.
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DeckComponentFrame,
  DeckComponentsProvider,
  DeckFrameHost,
  FRAME_PROTOCOL,
  FRAME_SANDBOX,
  compileDeckComponent,
  deckFramesSettled,
  frameContentSecurityPolicy,
  frameDocument,
  inlineScript,
  isFrameMessage,
  isHostMessage,
  jsonProps,
  type FrameToHost,
  type HostMessage,
} from '../deckComponents';
import { startDeckFrame } from '../deckComponents/frame/runtime';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHANNEL = 'abc123';
const theme = { colorMode: 'dark' as const, variables: { '--dla-deck-accent': '#0af' } };

/** A frame that speaks the protocol: what the page posts is kept, and it answers when told to. */
const fakeFrame = () => {
  const posted: HostMessage[] = [];
  const sizes: { width: number; height: number }[] = [];
  const errors: [string, boolean][] = [];
  let rendered = 0;
  const host = new DeckFrameHost({
    channel: CHANNEL,
    post: message => posted.push(message),
    onSize: size => sizes.push(size),
    onError: (message, fatal) => errors.push([message, fatal]),
    onRendered: () => {
      rendered += 1;
    },
    snapshotTimeout: 30,
  });
  const say = (message: FrameToHost, channel = CHANNEL) => host.receive({ protocol: FRAME_PROTOCOL, channel, ...message });
  return { host, posted, sizes, errors, say, rendered: () => rendered };
};

describe('the frame’s document', () => {
  it('is sandboxed to scripts alone, with no network', () => {
    expect(FRAME_SANDBOX).toBe('allow-scripts');
    const policy = frameContentSecurityPolicy('n0nce');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'nonce-n0nce'");
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(policy).not.toMatch(/https?:|\*/);
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("base-uri 'none'");
  });

  it('states its policy before any script, and carries its channel and its runtime', () => {
    const html = frameDocument({ channel: CHANNEL, nonce: 'n0nce', runtime: 'console.log("</script><script>alert(1)")', css: 'a{}' });
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
    expect(html).toContain(`"channel":"${CHANNEL}"`);
    expect(html.match(/<script nonce="n0nce">/g)).toHaveLength(2);
    // The runtime's text cannot close its own element.
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(inlineScript('a</SCRIPT>b<!--c')).toBe('a<\\/SCRIPT>b<\\!--c');
    expect(() => frameDocument({ channel: 'a"b', nonce: 'n', runtime: '' })).toThrow(/letters and digits/);
  });
});

describe('what the page and the frame say to each other', () => {
  it('keeps what is asked until the frame is ready, then sends the theme before the component', () => {
    const { host, posted, say } = fakeFrame();
    host.setTheme(theme);
    host.render('exports.default = 1;', { title: 'T' }, 'fill');
    expect(posted).toEqual([]);
    expect(say({ type: 'ready' })).toBe(true);
    expect(posted.map(message => message.type)).toEqual(['theme', 'render']);
    expect(posted[1]).toEqual({
      protocol: FRAME_PROTOCOL,
      channel: CHANNEL,
      type: 'render',
      code: 'exports.default = 1;',
      props: { title: 'T' },
      fit: 'fill',
    });
    // Ready again (the frame was reloaded): everything again.
    say({ type: 'ready' });
    expect(posted.map(message => message.type)).toEqual(['theme', 'render', 'theme', 'render']);
  });

  it('sends later changes at once, and new props without the code', () => {
    const { host, posted, say } = fakeFrame();
    say({ type: 'ready' });
    host.render('code', {});
    host.setProps({ n: 2 });
    host.setTheme(theme);
    expect(posted.map(message => message.type)).toEqual(['render', 'props', 'theme']);
    expect(posted[1]).toMatchObject({ type: 'props', props: { n: 2 } });
  });

  it('sends props as data alone, and refuses the ones that are not', () => {
    const { host, posted, errors, say } = fakeFrame();
    say({ type: 'ready' });
    host.render('code', { label: 'a', onClick: () => undefined, nested: { when: new Date(0) } });
    expect(posted[0]).toMatchObject({ props: { label: 'a', nested: { when: '1970-01-01T00:00:00.000Z' } } });
    expect('onClick' in (posted[0] as { props: object }).props).toBe(false);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    host.render('code', cyclic);
    expect(errors[0][0]).toContain('cannot be sent');
    expect(jsonProps([1, 2]).error).toBe('A component’s props are an object.');
    expect(jsonProps(undefined)).toEqual({ props: {} });
  });

  it('reads a size as numbers within bounds, and an error as a sentence', () => {
    const { sizes, errors, say, rendered } = fakeFrame();
    say({ type: 'size', width: 640.2, height: 1e9 });
    say({ type: 'size', width: Number.NaN, height: -4 } as FrameToHost);
    expect(sizes).toEqual([
      { width: 641, height: 10_000 },
      { width: 0, height: 0 },
    ]);
    say({ type: 'error', phase: 'render', message: 'x'.repeat(5_000) });
    say({ type: 'error', phase: 'event', message: 'clicked badly' });
    expect(errors[0][0]).toHaveLength(2_000);
    expect(errors.map(each => each[1])).toEqual([true, false]);
    say({ type: 'rendered' });
    expect(rendered()).toBe(1);
  });

  it('ignores what is not of its channel or its protocol', () => {
    const { host, sizes, say } = fakeFrame();
    expect(say({ type: 'size', width: 1, height: 1 }, 'other')).toBe(false);
    expect(host.receive({ protocol: 'something/9', channel: CHANNEL, type: 'size', width: 1, height: 1 })).toBe(false);
    expect(host.receive({ protocol: FRAME_PROTOCOL, channel: CHANNEL, type: 'render', code: 'x' })).toBe(false);
    expect(host.receive('ready')).toBe(false);
    expect(host.receive(null)).toBe(false);
    expect(sizes).toEqual([]);
    expect(isFrameMessage({ protocol: FRAME_PROTOCOL, channel: CHANNEL, type: 'ready' }, CHANNEL)).toBe(true);
    expect(isHostMessage({ protocol: FRAME_PROTOCOL, channel: CHANNEL, type: 'ready' }, CHANNEL)).toBe(false);
  });

  it('asks for a picture and gets it, or nothing in time', async () => {
    const { host, posted, say } = fakeFrame();
    expect(await host.snapshot()).toBeUndefined();
    say({ type: 'ready' });
    const asked = host.snapshot();
    const request = posted[posted.length - 1] as { type: string; id: number };
    expect(request.type).toBe('snapshot');
    say({ type: 'snapshot', id: request.id, svg: '<svg/>', width: 10, height: 20 });
    expect(await asked).toEqual({ svg: '<svg/>', width: 10, height: 20 });
    // No answer: nothing, after the wait.
    expect(await host.snapshot()).toBeUndefined();
    // Reset: a frame that went away answers nothing, and nothing is sent to it.
    const pending = host.snapshot();
    host.reset();
    expect(await pending).toBeUndefined();
    expect(host.isReady).toBe(false);
  });
});

describe('the frame’s own runtime', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 30));

  it('says it is ready, wears the theme, draws the component, and says what went wrong', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    // Another window stands for the page: what the runtime posts to, and reads from.
    const pageFrame = document.createElement('iframe');
    document.body.appendChild(pageFrame);
    const page = pageFrame.contentWindow as Window;
    const said: (FrameToHost & { channel: string })[] = [];
    page.postMessage = ((message: FrameToHost & { channel: string }) => said.push(message)) as typeof page.postMessage;
    // The document's own window: where a script of the document runs (the test's `window` is a copy of it).
    const frameWindow = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window;
    (frameWindow as unknown as { __deckFrame: object }).__deckFrame = { channel: CHANNEL, nonce: 'n0nce' };
    startDeckFrame(frameWindow as never, page);
    expect(said.map(message => message.type)).toEqual(['ready']);

    const tell = (message: object, source: Window = page) =>
      frameWindow.dispatchEvent(new MessageEvent('message', { source, data: { protocol: FRAME_PROTOCOL, channel: CHANNEL, ...message } }));

    tell({ type: 'theme', theme: { ...theme, text: { color: 'rgb(1, 2, 3)' } } });
    expect(document.documentElement.getAttribute('data-color-mode')).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--dla-deck-accent')).toBe('#0af');
    expect(document.body.style.color).toBe('rgb(1, 2, 3)');

    const compiled = await compileDeckComponent(
      "import { useState } from 'react';\nexport default function Hello({ who }: { who: string }) { const [n] = useState(2); return <p id=\"hello\">Hello {who} {n}</p>; }",
    );
    // From anyone but the page: not read.
    tell({ type: 'render', code: compiled.code, props: { who: 'intruder' }, fit: 'content' }, frameWindow);
    await settle();
    expect(document.getElementById('hello')).toBeNull();

    await act(async () => {
      tell({ type: 'render', code: compiled.code, props: { who: 'deck' }, fit: 'fill' });
      await settle();
    });
    expect(document.getElementById('hello')?.textContent).toBe('Hello deck 2');
    expect(document.documentElement.getAttribute('data-fit')).toBe('fill');
    expect(said.some(message => message.type === 'rendered')).toBe(true);

    await act(async () => {
      tell({ type: 'props', props: { who: 'again' } });
      await settle();
    });
    expect(document.getElementById('hello')?.textContent).toBe('Hello again 2');

    // A module outside the surface, should one get past the compile step: refused by the frame itself.
    await act(async () => {
      tell({ type: 'render', code: "var x = require('fs'); exports.default = function A() { return null; };", props: {}, fit: 'content' });
      await settle();
    });
    const refused = said.filter(message => message.type === 'error').pop() as { phase: string; message: string };
    expect(refused.phase).toBe('load');
    expect(refused.message).toContain('may not import "fs"');
    expect(document.getElementById('hello')).toBeNull();

    // A name the surface does not have, of a module it has.
    const beyond = await compileDeckComponent("import { Dialog } from '@primer/react';\nexport default () => <Dialog />;");
    await act(async () => {
      tell({ type: 'render', code: beyond.code, props: {}, fit: 'content' });
      await settle();
    });
    const errors = said.filter(message => message.type === 'error') as unknown as { message: string }[];
    expect(errors[errors.length - 1].message).toContain('"Dialog" is not something a deck component may import from "@primer/react"');

    // What the component throws while drawing.
    const throwing = await compileDeckComponent("export default function Boom() { throw new Error('boom'); }");
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      tell({ type: 'render', code: throwing.code, props: {}, fit: 'content' });
      await settle();
    });
    quiet.mockRestore();
    expect(said.some(message => message.type === 'error' && (message as { message: string }).message === 'boom')).toBe(true);

    // A picture of what is drawn.
    const fine = await compileDeckComponent('export default () => <b>ok</b>;');
    await act(async () => {
      tell({ type: 'render', code: fine.code, props: {}, fit: 'content' });
      await settle();
    });
    tell({ type: 'snapshot', id: 7 });
    const picture = said.filter(message => message.type === 'snapshot').pop() as unknown as { id: number; svg?: string };
    expect(picture.id).toBe(7);
    expect(picture.svg).toContain('<foreignObject');
    expect(picture.svg).toContain('>ok</b>');
  });

  it('answers the theme it was told to the component’s hooks, and a link opens nothing', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const pageFrame = document.createElement('iframe');
    document.body.appendChild(pageFrame);
    const page = pageFrame.contentWindow as Window;
    const said: (FrameToHost & { channel: string })[] = [];
    page.postMessage = ((message: FrameToHost & { channel: string }) => said.push(message)) as typeof page.postMessage;
    const frameWindow = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window;
    (frameWindow as unknown as { __deckFrame: object }).__deckFrame = { channel: CHANNEL, nonce: 'n0nce' };
    startDeckFrame(frameWindow as never, page);
    const tell = (message: object) =>
      frameWindow.dispatchEvent(new MessageEvent('message', { source: page, data: { protocol: FRAME_PROTOCOL, channel: CHANNEL, ...message } }));

    const themed = await compileDeckComponent(
      [
        "import { useColorMode } from '@datalayer/decks';",
        "import { useColorPalette } from '@datalayer/primer-addons';",
        "import { Link } from '@primer/react';",
        'export default function Themed() {',
        '  const palette = useColorPalette();',
        '  return (',
        '    <p>',
        '      <span id="mode">{useColorMode()}</span>',
        '      <span id="glow">{String(palette.glow)}</span>',
        '      <span id="light">{String(palette.isLight)}</span>',
        '      <Link id="away" href="https://example.org/">Elsewhere</Link>',
        '    </p>',
        '  );',
        '}',
      ].join('\n'),
    );
    expect(themed.error).toBeUndefined();
    // What crosses is data: a palette's colours are kept, anything else of it is not.
    tell({ type: 'theme', theme: { colorMode: 'dark', variables: {}, palette: { glow: '#0af', isLight: false, odd: { nested: true } } } });
    await act(async () => {
      tell({ type: 'render', code: themed.code, props: {}, fit: 'content' });
      await settle();
    });
    expect(said.filter(message => message.type === 'error')).toEqual([]);
    expect(document.getElementById('mode')?.textContent).toBe('dark');
    expect(document.getElementById('glow')?.textContent).toBe('#0af');
    expect(document.getElementById('light')?.textContent).toBe('false');

    // The theme changes: the component is drawn again, in what the page wears now.
    await act(async () => {
      tell({ type: 'theme', theme: { colorMode: 'light', variables: {}, palette: { glow: '#f50', isLight: true } } });
      await settle();
    });
    expect(document.getElementById('mode')?.textContent).toBe('light');
    expect(document.getElementById('glow')?.textContent).toBe('#f50');
    expect(document.getElementById('light')?.textContent).toBe('true');

    // A link looks like one and goes nowhere: the click is stopped before the frame would leave.
    const link = document.getElementById('away') as HTMLAnchorElement;
    expect(link.tagName).toBe('A');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    const elsewhere = new MouseEvent('click', { bubbles: true, cancelable: true });
    (document.getElementById('mode') as HTMLElement).dispatchEvent(elsewhere);
    expect(elsewhere.defaultPrevented).toBe(false);
  });
});

describe('the element a slide holds', () => {
  const roots: Root[] = [];
  afterEach(() => {
    roots.forEach(root => act(() => root.unmount()));
    roots.length = 0;
    document.body.innerHTML = '';
  });
  const mount = async (code: string, props?: Record<string, unknown>): Promise<HTMLElement> => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => {
      root.render(
        createElement(
          DeckComponentsProvider,
          {
            components: [],
            variables: { '--dla-deck-accent': 'red', '--dla-deck-heading-weight': 700 },
            children: createElement(DeckComponentFrame, { name: 'Hello', code, props }),
          },
        ),
      );
    });
    // The compiler and the frame's runtime are loaded on first use.
    for (let waited = 0; waited < 80 && !host.querySelector('iframe, [data-deck-component-error]'); waited++) {
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 50));
      });
    }
    // And the compiled component, a moment after the frame.
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    return host;
  };
  const fromFrame = async (frame: HTMLIFrameElement, message: FrameToHost, channel: string, source?: Window | null) => {
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: source === undefined ? frame.contentWindow : source,
          data: { protocol: FRAME_PROTOCOL, channel, ...message },
        }),
      );
    });
  };
  const channelOf = (frame: HTMLIFrameElement): string => /"channel":"([a-f0-9]+)"/.exec(frame.srcdoc)?.[1] ?? '';

  it('is a frame sandboxed to scripts alone, sent the theme and the compiled component once it is ready', async () => {
    const host = await mount('export default ({ who }) => <p>{who}</p>;', { who: 'deck' });
    const frame = host.querySelector('iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain("default-src 'none'");
    expect(host.querySelector('[data-deck-component="Hello"]')?.getAttribute('data-deck-component-state')).toBe('pending');
    const posted: HostMessage[] = [];
    (frame.contentWindow as Window).postMessage = ((message: HostMessage) => posted.push(message)) as Window['postMessage'];
    const channel = channelOf(frame);
    expect(channel).toMatch(/^[a-f0-9]{32}$/);

    await fromFrame(frame, { type: 'ready' }, channel);
    expect(posted.map(message => message.type)).toEqual(['theme', 'render']);
    const sentTheme = posted[0] as Extract<HostMessage, { type: 'theme' }>;
    expect(sentTheme.theme.variables['--dla-deck-accent']).toBe('red');
    expect(sentTheme.theme.variables['--dla-deck-heading-weight']).toBe('700');
    expect(sentTheme.theme.variables['--fgColor-default']).toBeTruthy();
    expect((posted[1] as Extract<HostMessage, { type: 'render' }>).props).toEqual({ who: 'deck' });

    await fromFrame(frame, { type: 'size', width: 600, height: 321 }, channel);
    expect((host.querySelector('[data-deck-component="Hello"]') as HTMLElement).style.height).toBe('321px');
    await fromFrame(frame, { type: 'rendered' }, channel);
    expect(host.querySelector('[data-deck-component-state="drawn"]')).not.toBeNull();
    await deckFramesSettled(host, 50);
  });

  it('reads nothing that did not come from its own frame', async () => {
    const host = await mount('export default () => null;');
    const frame = host.querySelector('iframe') as HTMLIFrameElement;
    const channel = channelOf(frame);
    await fromFrame(frame, { type: 'error', phase: 'render', message: 'forged' }, channel, window);
    expect(host.querySelector('[data-deck-component-error]')).toBeNull();
    await fromFrame(frame, { type: 'error', phase: 'render', message: 'real' }, 'wrongchannel');
    expect(host.querySelector('[data-deck-component-error]')).toBeNull();
  });

  it('shows in its place what does not compile and what the component threw, never a blank', async () => {
    const broken = await mount('export default function A() { return <div>; }');
    expect(broken.querySelector('iframe')).toBeNull();
    expect(broken.querySelector('[data-deck-component-error="Hello"]')?.textContent).toMatch(/does not compile\. Line 1, column \d+/);

    const host = await mount('export default () => null;');
    const frame = host.querySelector('iframe') as HTMLIFrameElement;
    await fromFrame(frame, { type: 'error', phase: 'render', message: 'title is not defined' }, channelOf(frame));
    expect(host.querySelector('iframe')).toBeNull();
    expect(host.querySelector('[data-deck-component-error="Hello"]')?.textContent).toContain('title is not defined');

    // An error in an event handler is not a reason to take the drawing away.
    const kept = await mount('export default () => null;');
    const keptFrame = kept.querySelector('iframe') as HTMLIFrameElement;
    await fromFrame(keptFrame, { type: 'error', phase: 'event', message: 'click failed' }, channelOf(keptFrame));
    expect(kept.querySelector('iframe')).not.toBeNull();
  });
});
