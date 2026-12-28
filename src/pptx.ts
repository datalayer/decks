/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck as a PowerPoint file, and a PowerPoint file as a deck, in the
 * reader's browser.
 *
 * *Export* (`pptxWrite`) writes each slide as the picture the video draws of it
 * (`drawSlides`): the slide as the reader sees it, whatever its kind — a
 * chart, a Mermaid diagram, a component — one picture filling a 16:9 slide,
 * with the slide's speaker notes as its notes. PowerPoint shows and presents
 * it as it is; its text is not editable there.
 *
 * *Import* reads the slides' text, first picture and notes, and makes each a
 * slide of the deck's own kinds, the same way `datalayer decks from-pptx`
 * does (`datalayer_decks/pptx.py`):
 *
 * - a slide with a centered title (PowerPoint's title slide) is a `title`
 *   slide, its subtitle kept;
 * - a slide with text besides its title is a `bullets` slide, a paragraph a
 *   bullet;
 * - a slide with a picture and no text is an `image` slide, the picture kept
 *   in the deck as a data address;
 * - any other slide is a `section`, titled by its title or "Slide n".
 *
 * The date, footer, header and slide number placeholders are left out; so
 * are pictures a browser does not show (EMF, WMF, TIFF).
 *
 * @module pptx
 */

import JSZip from 'jszip';
import { validateDeckSpec } from './validation';
import type { DeckFileContent } from './DeckPanels';
import type { DeckSpec, SlideSpec } from './types';

export { pptxBytesOfPictures, pptxOfPictures, PPTX_TYPE, type PptxPictures } from './pptxWrite';

const NS = {
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  dc: 'http://purl.org/dc/elements/1.1/',
};

/** Placeholders that are not the slide's content. */
const NOT_CONTENT = new Set(['dt', 'ftr', 'hdr', 'sldNum']);

/** The pictures a browser shows, by extension. */
const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

const parseXml = (text: string): Document => new DOMParser().parseFromString(text, 'application/xml');

const readXml = async (zip: JSZip, path: string): Promise<Document | undefined> => {
  const file = zip.file(path);
  return file ? parseXml(await file.async('text')) : undefined;
};

/** `ppt/slides/slide1.xml` → `ppt/slides/_rels/slide1.xml.rels`. */
const relsPathOf = (path: string): string => {
  const cut = path.lastIndexOf('/');
  return `${path.slice(0, cut)}/_rels/${path.slice(cut + 1)}.rels`;
};

/** A relationship's target, from the folder of the part that names it. */
const resolvePath = (from: string, target: string): string => {
  if (target.startsWith('/')) {
    return target.slice(1);
  }
  const parts = from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.') {
      parts.push(part);
    }
  }
  return parts.join('/');
};

type Relationship = { type: string; target: string };

const relationshipsOf = async (zip: JSZip, path: string): Promise<Map<string, Relationship>> => {
  const found = new Map<string, Relationship>();
  const rels = await readXml(zip, relsPathOf(path));
  if (!rels) {
    return found;
  }
  for (const rel of Array.from(rels.getElementsByTagNameNS(NS.rel, 'Relationship'))) {
    if (rel.getAttribute('TargetMode') === 'External') {
      continue;
    }
    found.set(rel.getAttribute('Id') ?? '', {
      type: rel.getAttribute('Type') ?? '',
      target: resolvePath(path, rel.getAttribute('Target') ?? ''),
    });
  }
  return found;
};

/** A text body's paragraphs: each one's runs and breaks, trimmed, the empty ones left out. */
const paragraphsOf = (body: Element | undefined): string[] =>
  body
    ? Array.from(body.getElementsByTagNameNS(NS.a, 'p'))
        .map(paragraph =>
          Array.from(paragraph.getElementsByTagNameNS('*', '*'))
            .filter(node => node.namespaceURI === NS.a && (node.localName === 't' || node.localName === 'br'))
            .map(node => (node.localName === 'br' ? '\n' : node.textContent ?? ''))
            .join('')
            .trim(),
        )
        .filter(Boolean)
    : [];

const childOf = (element: Element, ns: string, name: string): Element | undefined =>
  Array.from(element.children).find(child => child.namespaceURI === ns && child.localName === name);

/** A shape's placeholder type (`title`, `body`…), `body` for a typeless one; undefined when it is none. */
const placeholderOf = (shape: Element): string | undefined => {
  const properties = childOf(shape, NS.p, 'nvSpPr');
  const nv = properties && childOf(properties, NS.p, 'nvPr');
  const ph = nv && childOf(nv, NS.p, 'ph');
  return ph ? ph.getAttribute('type') ?? 'body' : undefined;
};

/** Shapes and pictures in the order the slide stacks them, inside groups too. */
const shapesOf = (tree: Element): Element[] =>
  Array.from(tree.children).flatMap(child =>
    child.namespaceURI !== NS.p
      ? []
      : child.localName === 'grpSp'
        ? shapesOf(child)
        : child.localName === 'sp' || child.localName === 'pic'
          ? [child]
          : [],
  );

const toBase64 = async (zip: JSZip, path: string): Promise<string | undefined> => {
  const file = zip.file(path);
  return file ? file.async('base64') : undefined;
};

type ReadSlide = {
  title?: string;
  centered: boolean;
  subtitle?: string;
  paragraphs: string[];
  picture?: string;
  notes?: string;
};

const readSlide = async (zip: JSZip, path: string): Promise<ReadSlide> => {
  const read: ReadSlide = { centered: false, paragraphs: [] };
  const xml = await readXml(zip, path);
  const rels = await relationshipsOf(zip, path);
  const tree = xml?.getElementsByTagNameNS(NS.p, 'spTree')[0];
  for (const shape of tree ? shapesOf(tree) : []) {
    if (shape.localName === 'pic') {
      if (read.picture) {
        continue;
      }
      const blip = shape.getElementsByTagNameNS(NS.a, 'blip')[0];
      const target = rels.get(blip?.getAttributeNS(NS.r, 'embed') ?? '')?.target;
      const type = target ? PICTURE_TYPES[target.split('.').pop()?.toLowerCase() ?? ''] : undefined;
      const data = target && type ? await toBase64(zip, target) : undefined;
      if (data) {
        read.picture = `data:${type};base64,${data}`;
      }
      continue;
    }
    const placeholder = placeholderOf(shape);
    if (placeholder && NOT_CONTENT.has(placeholder)) {
      continue;
    }
    const text = paragraphsOf(childOf(shape, NS.p, 'txBody'));
    if (placeholder === 'title' || placeholder === 'ctrTitle') {
      read.centered = read.centered || placeholder === 'ctrTitle';
      read.title = read.title || text.join(' ') || undefined;
    } else if (placeholder === 'subTitle') {
      read.subtitle = read.subtitle || text.join(' ') || undefined;
    } else {
      read.paragraphs.push(...text);
    }
  }
  const notesPath = Array.from(rels.values()).find(rel => rel.type.endsWith('/notesSlide'))?.target;
  const notesXml = notesPath ? await readXml(zip, notesPath) : undefined;
  const notesTree = notesXml?.getElementsByTagNameNS(NS.p, 'spTree')[0];
  if (notesTree) {
    const said = shapesOf(notesTree)
      .filter(shape => placeholderOf(shape) === 'body')
      .flatMap(shape => paragraphsOf(childOf(shape, NS.p, 'txBody')))
      .join('\n')
      .trim();
    if (said) {
      read.notes = said;
    }
  }
  return read;
};

/** A slide read from PowerPoint, as one of the deck's kinds (see the module's comment). */
export const slideOfPptx = (read: ReadSlide, number: number): SlideSpec => {
  const named = read.title || `Slide ${number}`;
  const notes = read.notes ? { notes: read.notes } : {};
  if (read.centered) {
    return {
      type: 'title',
      title: named,
      ...(read.subtitle ? { subtitle: read.subtitle } : {}),
      ...notes,
    } as SlideSpec;
  }
  if (read.paragraphs.length) {
    return { type: 'bullets', title: named, items: read.paragraphs, ...notes } as SlideSpec;
  }
  if (read.picture) {
    return {
      type: 'image',
      ...(read.title ? { title: read.title } : {}),
      src: read.picture,
      alt: named,
      ...notes,
    } as SlideSpec;
  }
  return { type: 'section', title: named, ...notes } as SlideSpec;
};

/**
 * A PowerPoint file as a deck, validated as one; or why it cannot be read.
 * `name` is the file's name: the deck's title when the file has none.
 */
export const deckOfPptx = async (data: ArrayBuffer | Uint8Array, name: string): Promise<DeckFileContent> => {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return { problem: 'The file is not a PowerPoint file (.pptx).' };
  }
  const presentationPath = 'ppt/presentation.xml';
  const presentation = await readXml(zip, presentationPath);
  if (!presentation) {
    return { problem: 'The file is not a PowerPoint presentation: it has no ppt/presentation.xml.' };
  }
  const rels = await relationshipsOf(zip, presentationPath);
  const paths = Array.from(presentation.getElementsByTagNameNS(NS.p, 'sldId'))
    .map(id => rels.get(id.getAttributeNS(NS.r, 'id') ?? '')?.target)
    .filter((path): path is string => Boolean(path));
  if (!paths.length) {
    return { problem: 'The presentation has no slide.' };
  }
  const slides: SlideSpec[] = [];
  for (const [index, path] of paths.entries()) {
    slides.push(slideOfPptx(await readSlide(zip, path), index + 1));
  }
  const core = await readXml(zip, 'docProps/core.xml');
  const title =
    core?.getElementsByTagNameNS(NS.dc, 'title')[0]?.textContent?.trim() ||
    name.replace(/\.pptx$/i, '') ||
    'Presentation';
  const deck = { deck: { title, template: 'datalayer' }, slides } as DeckSpec;
  const result = validateDeckSpec(deck);
  if (!result.valid) {
    const first = result.issues.find(issue => issue.severity !== 'warning');
    return { problem: `The deck it makes is not valid: ${first ? `${first.where}: ${first.message}` : 'unknown issue'}` };
  }
  return { deck };
};
