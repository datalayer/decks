/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A PowerPoint file written from pictures: one 16:9 slide a picture, with its
 * speaker notes.
 *
 * Written part by part with JSZip rather than by a PowerPoint library: the
 * ones there are load Node's `fs` and `https` in their browser builds, which
 * every bundler of every host would then have to be told to leave out. The
 * package holds what PowerPoint, Keynote, Google Slides and LibreOffice need
 * to open it: one slide master with a blank layout and a theme, a notes
 * master with its own theme, the slides, and their notes pages.
 *
 * @module pptxWrite
 */

import JSZip from 'jszip';

/** A 16:9 slide in EMU (PowerPoint's *Widescreen*, 13.333 × 7.5 in). */
export const PPTX_SLIDE_CX = 12192000;
export const PPTX_SLIDE_CY = 6858000;

/** A PowerPoint file's media type. */
export const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export type PptxPictures = {
  /** One PNG data address a slide. */
  pictures: string[];
  /** Each slide's speaker notes, when it has some. */
  notes: (string | undefined)[];
  title: string;
};

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NAMESPACES = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';

/** Text made safe inside an element or an attribute. */
export const escapeXml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters XML 1.0 refuses (control characters but tab and line ends).
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const relationships = (entries: [id: string, type: string, target: string][]): string =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    .join('')}</Relationships>`;

const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const CLR_MAP =
  'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';

/** Office's own theme, the plainest one every reader knows. */
const theme = (name: string): string =>
  `${XML}<a:theme xmlns:a="${NS_A}" name="${name}"><a:themeElements>` +
  '<a:clrScheme name="Office">' +
  '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>' +
  '<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>' +
  '<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>' +
  '<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>' +
  '</a:clrScheme>' +
  '<a:fontScheme name="Office">' +
  '<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>' +
  '</a:fontScheme>' +
  '<a:fmtScheme name="Office">' +
  '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
  '</a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';

const SLIDE_MASTER =
  `${XML}<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld>` +
  `<p:clrMap ${CLR_MAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
  '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles>' +
  '</p:sldMaster>';

const SLIDE_LAYOUT =
  `${XML}<p:sldLayout ${NAMESPACES} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld>` +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

/** A placeholder of the notes pages: the slide's picture, or the notes' text. */
const notesShape = (id: number, type: 'sldImg' | 'body', y: number, cy: number, body = ''): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${type === 'body' ? 'Notes' : 'Slide image'}"/><p:cNvSpPr><a:spLocks noGrp="1"${type === 'sldImg' ? ' noRot="1" noChangeAspect="1"' : ''}/></p:cNvSpPr>` +
  `<p:nvPr><p:ph type="${type}" idx="${type === 'body' ? 1 : 2}"/></p:nvPr></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="685800" y="${y}"/><a:ext cx="5486400" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  (type === 'body' ? `<p:txBody><a:bodyPr/><a:lstStyle/>${body || '<a:p><a:endParaRPr lang="en-US"/></a:p>'}</p:txBody>` : '') +
  '</p:sp>';

const NOTES_MASTER =
  `${XML}<p:notesMaster ${NAMESPACES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}` +
  `${notesShape(2, 'sldImg', 685800, 3086100)}${notesShape(3, 'body', 4114800, 4114800)}</p:spTree></p:cSld>` +
  `<p:clrMap ${CLR_MAP}/><p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle></p:notesMaster>`;

/** The notes as paragraphs, a line a paragraph. */
const notesParagraphs = (notes: string): string =>
  notes
    .split(/\r?\n/)
    .map(line =>
      line
        ? `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`
        : '<a:p><a:endParaRPr lang="en-US"/></a:p>',
    )
    .join('');

const notesSlide = (notes: string): string =>
  `${XML}<p:notes ${NAMESPACES}><p:cSld><p:spTree>${GROUP}` +
  `${notesShape(2, 'sldImg', 685800, 3086100)}${notesShape(3, 'body', 4114800, 4114800, notesParagraphs(notes))}` +
  '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>';

const slide = (number: number): string =>
  `${XML}<p:sld ${NAMESPACES}><p:cSld><p:spTree>${GROUP}` +
  `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Slide ${number}" descr="Slide ${number}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
  '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${PPTX_SLIDE_CX}" cy="${PPTX_SLIDE_CY}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
  '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';

/** A PNG data address's bytes, as base64. */
const pngBase64 = (data: string, number: number): string => {
  const match = /^data:image\/png;base64,(.+)$/.exec(data);
  if (!match) {
    throw new Error(`Slide ${number} is not a PNG picture.`);
  }
  return match[1];
};

/** The PowerPoint file's bytes: a 16:9 slide a picture, each with its notes when it has some. */
export const pptxBytesOfPictures = async ({ pictures, notes, title }: PptxPictures): Promise<ArrayBuffer> => {
  if (!pictures.length) {
    throw new Error('A PowerPoint file needs one slide at least.');
  }
  const zip = new JSZip();
  const count = pictures.length;
  const numbers = pictures.map((_, index) => index + 1);
  const said = numbers.map(number => notes[number - 1]?.trim() || '');
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      `<Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentationml.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.presentationml.slideMaster+xml"/>` +
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${CT}.presentationml.slideLayout+xml"/>` +
      `<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="${CT}.presentationml.notesMaster+xml"/>` +
      `<Override PartName="/ppt/theme/theme1.xml" ContentType="${CT}.theme+xml"/>` +
      `<Override PartName="/ppt/theme/theme2.xml" ContentType="${CT}.theme+xml"/>` +
      `<Override PartName="/ppt/presProps.xml" ContentType="${CT}.presentationml.presProps+xml"/>` +
      `<Override PartName="/ppt/viewProps.xml" ContentType="${CT}.presentationml.viewProps+xml"/>` +
      `<Override PartName="/ppt/tableStyles.xml" ContentType="${CT}.presentationml.tableStyles+xml"/>` +
      numbers
        .map(
          number =>
            `<Override PartName="/ppt/slides/slide${number}.xml" ContentType="${CT}.presentationml.slide+xml"/>` +
            (said[number - 1]
              ? `<Override PartName="/ppt/notesSlides/notesSlide${number}.xml" ContentType="${CT}.presentationml.notesSlide+xml"/>`
              : ''),
        )
        .join('') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      `<Override PartName="/docProps/app.xml" ContentType="${CT}.extended-properties+xml"/>` +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/>` +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/>` +
      '</Relationships>',
  );
  zip.file(
    'docProps/core.xml',
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${escapeXml(title)}</dc:title><dc:creator>Datalayer Decks</dc:creator></cp:coreProperties>`,
  );
  zip.file(
    'docProps/app.xml',
    `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Datalayer Decks</Application><Slides>${count}</Slides><Notes>${said.filter(Boolean).length}</Notes></Properties>`,
  );
  // The presentation's parts: rId1 the master, rId2 the notes master, rId3 the theme, rId4–6 the properties, then the slides.
  const SLIDES_FROM = 7;
  zip.file(
    'ppt/presentation.xml',
    `${XML}<p:presentation ${NAMESPACES} saveSubsetFonts="1">` +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
      `<p:sldIdLst>${numbers.map(number => `<p:sldId id="${255 + number}" r:id="rId${SLIDES_FROM + number - 1}"/>`).join('')}</p:sldIdLst>` +
      `<p:sldSz cx="${PPTX_SLIDE_CX}" cy="${PPTX_SLIDE_CY}"/><p:notesSz cx="6858000" cy="9144000"/>` +
      '</p:presentation>',
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    relationships([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'notesMaster', 'notesMasters/notesMaster1.xml'],
      ['rId3', 'theme', 'theme/theme1.xml'],
      ['rId4', 'presProps', 'presProps.xml'],
      ['rId5', 'viewProps', 'viewProps.xml'],
      ['rId6', 'tableStyles', 'tableStyles.xml'],
      ...numbers.map(number => [`rId${SLIDES_FROM + number - 1}`, 'slide', `slides/slide${number}.xml`] as [string, string, string]),
    ]),
  );
  zip.file('ppt/presProps.xml', `${XML}<p:presentationPr ${NAMESPACES}/>`);
  zip.file(
    'ppt/viewProps.xml',
    `${XML}<p:viewPr ${NAMESPACES}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`,
  );
  zip.file(
    'ppt/tableStyles.xml',
    `${XML}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`,
  );
  zip.file('ppt/slideMasters/slideMaster1.xml', SLIDE_MASTER);
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    relationships([
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'theme', '../theme/theme1.xml'],
    ]),
  );
  zip.file('ppt/slideLayouts/slideLayout1.xml', SLIDE_LAYOUT);
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relationships([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  zip.file('ppt/notesMasters/notesMaster1.xml', NOTES_MASTER);
  zip.file('ppt/notesMasters/_rels/notesMaster1.xml.rels', relationships([['rId1', 'theme', '../theme/theme2.xml']]));
  zip.file('ppt/theme/theme1.xml', theme('Datalayer Decks'));
  zip.file('ppt/theme/theme2.xml', theme('Datalayer Decks notes'));
  for (const number of numbers) {
    zip.file(`ppt/media/image${number}.png`, pngBase64(pictures[number - 1], number), { base64: true });
    zip.file(`ppt/slides/slide${number}.xml`, slide(number));
    const notesText = said[number - 1];
    zip.file(
      `ppt/slides/_rels/slide${number}.xml.rels`,
      relationships([
        ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
        ['rId2', 'image', `../media/image${number}.png`],
        ...(notesText ? [['rId3', 'notesSlide', `../notesSlides/notesSlide${number}.xml`] as [string, string, string]] : []),
      ]),
    );
    if (notesText) {
      zip.file(`ppt/notesSlides/notesSlide${number}.xml`, notesSlide(notesText));
      zip.file(
        `ppt/notesSlides/_rels/notesSlide${number}.xml.rels`,
        relationships([
          ['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'],
          ['rId2', 'slide', `../slides/slide${number}.xml`],
        ]),
      );
    }
  }
  return zip.generateAsync({ type: 'arraybuffer', mimeType: PPTX_TYPE, compression: 'DEFLATE' });
};

/** The same file, as a Blob to download. */
export const pptxOfPictures = async (deck: PptxPictures): Promise<Blob> =>
  new Blob([await pptxBytesOfPictures(deck)], { type: PPTX_TYPE });
