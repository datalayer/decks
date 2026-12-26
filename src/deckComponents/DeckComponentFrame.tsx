/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A component a deck carries as code, drawn: compiled here as text
 * (`compile.ts`), run in a sandboxed frame with no network
 * (`frameDocument.ts`), spoken to by messages (`protocol.ts`).
 *
 * In the frame's place, as a plain sentence and never a blank: what does not
 * compile, what the component threw, and a frame that did not start or left
 * its document.
 *
 * The frame is laid out by what its content measures (`fit: 'content'`, the
 * width its place gives it and the height the content takes) or fills the
 * box it is given (`fit: 'fill'`: a backdrop, a slide that is the component).
 * It lives in the slide's own coordinates, so it is scaled with the slide and
 * printed with it.
 *
 * A picture of a slide (PowerPoint, PNG, the video) is drawn from the page's
 * own elements and cannot see inside a frame: `pictureDeckFrames` asks each
 * frame for a picture of what it drew and shows that in its place while the
 * slide is drawn.
 *
 * @module deckComponents/DeckComponentFrame
 */

import type { CSSProperties, JSX } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDecksTheme } from '../host';
import { compileDeckComponent, type CompiledComponent } from './compile';
import { useDeckComponentsScope } from './scope';
import { FRAME_SANDBOX, frameDocument, randomId } from './frameDocument';
import { frameThemeOf } from './frameTheme';
import { DeckFrameHost, type FrameFit } from './protocol';

export type DeckComponentFrameProps = {
  /** The component's name, for its messages and the frame's title. */
  name: string;
  /** Its source, TSX. */
  code: string;
  /** Its props: JSON data. */
  props?: Record<string, unknown>;
  fit?: FrameFit;
  /** The least height the frame takes, in pixels, before its content is measured. */
  minHeight?: number;
};

type Runtime = { js: string; css: string };

/** How long after its document loaded a frame may take to say it is ready. */
const FRAME_START_MS = 2_000;

let runtime: Promise<Runtime> | undefined;

/** The frame's runtime, loaded once: a host whose decks carry no component never loads it. */
const loadRuntime = (): Promise<Runtime> => {
  runtime ??= import('./frameRuntime').then(module => ({ js: module.frameRuntimeJs, css: module.frameRuntimeCss }));
  runtime.catch(() => {
    runtime = undefined;
  });
  return runtime;
};

type LiveFrame = { element: HTMLElement; host: DeckFrameHost };

/** The frames on the page, for `pictureDeckFrames`. */
const live = new Set<LiveFrame>();

/**
 * Show, in place of each component frame inside `within`, a picture of what
 * it drew, for as long as the slide is being drawn into a picture. Answers
 * the way back. A frame that gives no picture in time keeps its place, empty.
 */
export const pictureDeckFrames = async (within: Element): Promise<() => void> => {
  const shown: (() => void)[] = [];
  await Promise.all(
    Array.from(live)
      .filter(frame => within.contains(frame.element))
      .map(async ({ element, host }) => {
        const snapshot = await host.snapshot();
        const image = element.querySelector<HTMLImageElement>('img[data-deck-frame-picture]');
        const frame = element.querySelector<HTMLIFrameElement>('iframe');
        if (!snapshot || !image || !frame) {
          return;
        }
        await new Promise<void>(resolve => {
          image.onload = () => resolve();
          image.onerror = () => resolve();
          image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(snapshot.svg)}`;
        });
        image.style.display = 'block';
        frame.style.visibility = 'hidden';
        shown.push(() => {
          image.style.display = 'none';
          image.removeAttribute('src');
          frame.style.visibility = '';
        });
      }),
  );
  return () => shown.forEach(restore => restore());
};

/**
 * Wait until every component frame inside `within` has drawn, or said why it
 * cannot (its place then holds a sentence), or `timeout` milliseconds passed:
 * before a slide is drawn into a picture, before a deck is printed.
 */
export const deckFramesSettled = async (within: ParentNode, timeout = 8_000): Promise<void> => {
  const deadline = Date.now() + timeout;
  while (within.querySelector('[data-deck-component-state="pending"]') && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
};

/** A sentence in the component's place. */
const Complaint = ({ name, children }: { name: string; children: string }): JSX.Element => (
  <div className="dla-slide-error" role="alert" data-deck-component-error={name} style={COMPLAINT}>
    <strong>{name}</strong>
    <span style={{ whiteSpace: 'pre-wrap' }}>{children}</span>
  </div>
);

// The deck's stylesheet draws `.dla-slide-error` on a slide; the editor's preview has no deck around it.
const COMPLAINT: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: '16px 18px',
  borderRadius: 12,
  border: '2px dashed var(--dla-deck-danger, var(--fgColor-danger, #cf222e))',
  fontSize: 16,
  lineHeight: 1.4,
  textAlign: 'left',
};

const FRAME: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%',
  border: 0,
  background: 'transparent',
  // The frame's document says `light` too: a frame whose scheme differs from its element's is painted opaque.
  colorScheme: 'light',
};

const PICTURE: CSSProperties = { display: 'none', position: 'absolute', inset: 0, width: '100%', height: '100%' };

export const DeckComponentFrame = ({
  name,
  code,
  props,
  fit = 'content',
  minHeight = 0,
}: DeckComponentFrameProps): JSX.Element => {
  const theme = useDecksTheme();
  const { variables, eager } = useDeckComponentsScope();
  const wrapper = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const { channel, nonce } = useMemo(() => ({ channel: randomId(), nonce: randomId() }), []);

  const [compiled, setCompiled] = useState<CompiledComponent | undefined>();
  const [loaded, setLoaded] = useState<Runtime | undefined>();
  const [failure, setFailureState] = useState<string | undefined>();
  // Read by the effect that sends the component: after a failure it is sent whole again.
  const failed = useRef(false);
  const setFailure = useCallback((message: string | undefined) => {
    failed.current = message !== undefined;
    setFailureState(message);
  }, []);
  const [height, setHeight] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const loads = useRef(0);
  const started = useRef<number | undefined>(undefined);

  /*
   * The frame is made when its place first shows: a deck holds every slide in
   * the page and shows one, and a frame is a document with React in it. A
   * printed deck shows them all at once (`eager`), as does a page with no
   * way to tell (no `IntersectionObserver`).
   */
  const [seen, setSeen] = useState(() => eager || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = wrapper.current;
    if (seen || !element) {
      return undefined;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setSeen(true);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);

  // The page's side of the frame: made once, told where to post as the frame mounts.
  const host = useMemo(
    () =>
      new DeckFrameHost({
        channel,
        post: message => frame.current?.contentWindow?.postMessage(message, '*'),
        onSize: size => setHeight(size.height),
        onRendered: () => {
          setFailure(undefined);
          setDrawn(true);
        },
        onError: (message, fatal) => {
          if (fatal) {
            setFailure(message);
          }
        },
      }),
    [channel, setFailure],
  );

  // A frame that mounts is a new document: nothing is sent to it until it says it is ready.
  const mountFrame = useCallback(
    (element: HTMLIFrameElement | null) => {
      if (element && element !== frame.current) {
        loads.current = 0;
        host.reset();
      }
      frame.current = element;
    },
    [host],
  );

  useEffect(() => {
    let current = true;
    setCompiled(undefined);
    void compileDeckComponent(code).then(result => {
      if (current) {
        setCompiled(result);
      }
    });
    return () => {
      current = false;
    };
  }, [code]);

  useEffect(() => {
    let current = true;
    loadRuntime().then(
      value => {
        if (current) {
          setLoaded(value);
        }
      },
      error => {
        if (current) {
          setFailure(`The frame's runtime could not be loaded: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [setFailure]);

  // Only what the frame's own window says is read.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (frame.current?.contentWindow && event.source === frame.current.contentWindow) {
        host.receive(event.data);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [host]);

  // Known to `pictureDeckFrames` while on the page.
  useEffect(() => {
    const element = wrapper.current;
    if (!element) {
      return undefined;
    }
    const entry: LiveFrame = { element, host };
    live.add(entry);
    return () => {
      live.delete(entry);
    };
  });

  const compiledCode = compiled?.code;
  const propsText = JSON.stringify(props ?? {});
  const sent = useRef<{ code: string; fit: FrameFit } | undefined>(undefined);
  useEffect(() => {
    if (compiledCode === undefined) {
      return;
    }
    const data = JSON.parse(propsText) as Record<string, unknown>;
    if (sent.current?.code === compiledCode && sent.current.fit === fit && !failed.current) {
      host.setProps(data);
      return;
    }
    sent.current = { code: compiledCode, fit };
    setFailure(undefined);
    setDrawn(false);
    host.render(compiledCode, data, fit);
  }, [host, compiledCode, propsText, fit, setFailure]);

  useEffect(() => {
    host.setTheme(frameThemeOf(theme, variables, wrapper.current));
  }, [host, theme.theme, theme.colorMode, variables]);

  const srcDoc = useMemo(
    () => (loaded && seen ? frameDocument({ channel, nonce, runtime: loaded.js, css: loaded.css }) : undefined),
    [loaded, seen, channel, nonce],
  );

  const onLoad = () => {
    loads.current += 1;
    if (loads.current > 1) {
      // Its document was replaced: the component navigated its frame away.
      host.reset();
      setFailure('The component left its frame and was stopped.');
    } else {
      // Its `ready` is a message and may land after this event: asked a moment later.
      window.clearTimeout(started.current);
      started.current = window.setTimeout(() => {
        if (!host.isReady) {
          setFailure('The component’s frame did not start: this page’s content security policy may forbid it.');
        }
      }, FRAME_START_MS);
    }
  };
  useEffect(() => () => window.clearTimeout(started.current), []);

  if (compiled?.error !== undefined) {
    return <Complaint name={name}>{`This component does not compile. ${compiled.error}`}</Complaint>;
  }
  if (failure !== undefined) {
    return <Complaint name={name}>{failure}</Complaint>;
  }
  const fill = fit === 'fill';
  const box: CSSProperties = fill
    ? { position: 'relative', flex: '1 1 auto', width: '100%', height: '100%', minWidth: 0, minHeight: 0 }
    : {
        position: 'relative',
        flex: '0 1 auto',
        width: '100%',
        minWidth: 0,
        minHeight: 0,
        maxHeight: '100%',
        height: Math.max(height, minHeight) || 150,
      };
  return (
    <div
      ref={wrapper}
      data-deck-component={name}
      data-deck-component-fit={fit}
      data-deck-component-state={drawn ? 'drawn' : 'pending'}
      style={box}
    >
      {srcDoc !== undefined && (
        <iframe
          ref={mountFrame}
          title={`${name} (a component of the deck)`}
          sandbox={FRAME_SANDBOX}
          srcDoc={srcDoc}
          referrerPolicy="no-referrer"
          onLoad={onLoad}
          style={FRAME}
        />
      )}
      <img data-deck-frame-picture="" alt="" style={PICTURE} />
    </div>
  );
};

export default DeckComponentFrame;
