/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { deckOfPptx, pptxBytesOfPictures } from '../pptx';
import { importDeckContent } from '../DeckPanels';
import type { DeckSpec } from '../types';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const SLIDE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';
const NOTES_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide';
const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

/** A 1×1 transparent PNG. */
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const shape = (type: string | undefined, paragraphs: string[]) => `
  <p:sp><p:nvSpPr><p:cNvPr id="2" name="s"/><p:cNvSpPr/><p:nvPr>${type === undefined ? '' : type === '' ? '<p:ph idx="1"/>' : `<p:ph type="${type}"/>`}</p:nvPr></p:nvSpPr>
  <p:txBody><a:bodyPr/>${paragraphs.map(text => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;

const picture = (id: string) => `
  <p:pic><p:nvPicPr><p:cNvPr id="3" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
  <p:blipFill><a:blip r:embed="${id}"/></p:blipFill></p:pic>`;

const slideXml = (shapes: string) =>
  `<?xml version="1.0"?><p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`;

const rels = (entries: [string, string, string][]) =>
  `<?xml version="1.0"?><Relationships xmlns="${REL}">${entries
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join('')}</Relationships>`;

/** A presentation of four slides: a title slide, a bullets one with notes, a picture alone, a title alone. */
const presentation = async (title?: string): Promise<ArrayBuffer> => {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0"?><p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst>${[1, 2, 3, 4]
      .map(n => `<p:sldId id="${255 + n}" r:id="rId${n}"/>`)
      .join('')}</p:sldIdLst></p:presentation>`,
  );
  zip.file('ppt/_rels/presentation.xml.rels', rels([1, 2, 3, 4].map(n => [`rId${n}`, SLIDE_REL, `slides/slide${n}.xml`])));
  zip.file('ppt/slides/slide1.xml', slideXml(shape('ctrTitle', ['Quarterly review']) + shape('subTitle', ['Q4 2026']) + shape('sldNum', ['1'])));
  zip.file(
    'ppt/slides/slide2.xml',
    slideXml(shape('title', ['Where we are']) + shape('', ['Revenue up', '', 'Costs down']) + shape('ftr', ['Confidential']) + shape(undefined, ['A text box'])),
  );
  zip.file('ppt/slides/_rels/slide2.xml.rels', rels([['rId9', NOTES_REL, '../notesSlides/notesSlide2.xml']]));
  zip.file(
    'ppt/notesSlides/notesSlide2.xml',
    `<?xml version="1.0"?><p:notes xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree>${shape('sldImg', [])}${shape('body', ['Say the numbers.', 'Then pause.'])}</p:spTree></p:cSld></p:notes>`,
  );
  zip.file('ppt/slides/slide3.xml', slideXml(picture('rId1') + picture('rId2')));
  zip.file('ppt/slides/_rels/slide3.xml.rels', rels([['rId1', IMAGE_REL, '../media/image1.emf'], ['rId2', IMAGE_REL, '../media/image2.png']]));
  zip.file('ppt/media/image1.emf', 'not shown by a browser');
  zip.file('ppt/media/image2.png', PNG_BASE64, { base64: true });
  zip.file('ppt/slides/slide4.xml', slideXml(shape('title', ['Thank you'])));
  if (title) {
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`,
    );
  }
  return zip.generateAsync({ type: 'arraybuffer' });
};

describe('deckOfPptx', () => {
  it('reads each slide as one of the deck’s kinds, its notes kept, the footer, date and number left out', async () => {
    const read = await deckOfPptx(await presentation('Review'), 'review.pptx');
    expect(read).toEqual({
      deck: {
        deck: { title: 'Review', template: 'datalayer' },
        slides: [
          { type: 'title', title: 'Quarterly review', subtitle: 'Q4 2026' },
          { type: 'bullets', title: 'Where we are', items: ['Revenue up', 'Costs down', 'A text box'], notes: 'Say the numbers.\nThen pause.' },
          { type: 'image', src: `data:image/png;base64,${PNG_BASE64}`, alt: 'Slide 3' },
          { type: 'section', title: 'Thank you' },
        ],
      },
    });
  });

  it('titles the deck by the file’s name when the file has no title', async () => {
    const read = await deckOfPptx(await presentation(), 'Board Meeting.pptx');
    expect('deck' in read && read.deck.deck.title).toBe('Board Meeting');
  });

  it('refuses a file that is not a PowerPoint, saying why', async () => {
    expect(await deckOfPptx(new TextEncoder().encode('deck: {}'), 'deck.pptx')).toEqual({
      problem: 'The file is not a PowerPoint file (.pptx).',
    });
    const zip = new JSZip();
    zip.file('word/document.xml', '<w/>');
    expect(await deckOfPptx(await zip.generateAsync({ type: 'arraybuffer' }), 'letter.pptx')).toEqual({
      problem: 'The file is not a PowerPoint presentation: it has no ppt/presentation.xml.',
    });
  });

  it('adds its slides after the last slide, or replaces the deck', async () => {
    const spec: DeckSpec = { deck: { title: 'Mine', template: 'datalayer' }, slides: [{ type: 'section', title: 'Mine' }] } as DeckSpec;
    const read = await deckOfPptx(await presentation('Review'), 'review.pptx');
    const appended = importDeckContent(spec, read, 'append');
    expect('spec' in appended && appended.spec.slides.map(slide => slide.type)).toEqual(['section', 'title', 'bullets', 'image', 'section']);
    expect('index' in appended && appended.index).toBe(1);
    const replaced = importDeckContent(spec, read, 'replace');
    expect('spec' in replaced && replaced.spec.deck.title).toBe('Review');
  });
});

describe('pptxBytesOfPictures', () => {
  it('writes a 16:9 slide a picture, with its notes, that reads back as picture slides', async () => {
    const data = `data:image/png;base64,${PNG_BASE64}`;
    const bytes = await pptxBytesOfPictures({ pictures: [data, data], notes: ['First words.', undefined], title: 'Talk' });
    const zip = await JSZip.loadAsync(bytes);
    const presentationXml = await zip.file('ppt/presentation.xml')!.async('text');
    expect(presentationXml).toContain('cx="12192000" cy="6858000"');
    const read = await deckOfPptx(bytes, 'talk.pptx');
    expect('deck' in read).toBe(true);
    const deck = (read as { deck: DeckSpec }).deck;
    expect(deck.deck.title).toBe('Talk');
    expect(deck.slides.map(slide => slide.type)).toEqual(['image', 'image']);
    expect(deck.slides[0].notes).toBe('First words.');
    expect(deck.slides[1].notes).toBeUndefined();
    expect((deck.slides[0] as { src: string }).src.startsWith('data:image/png;base64,')).toBe(true);
  });
});
