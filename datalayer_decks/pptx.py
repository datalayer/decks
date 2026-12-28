# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""PowerPoint files in and out of decks.

A deck leaves as a .pptx made of pictures: each slide of its print view,
captured in headless Chromium, fills one PowerPoint slide, and the slide's
speaker notes travel with it. The pictures keep the deck's look exactly, which
re-drawing the slides as PowerPoint shapes would not.

A .pptx comes in as a deck spec, read with python-pptx alone: each slide
becomes a title, bullets, image or section slide from its title, subtitle,
text and first picture, with its speaker notes. The browser reads a .pptx
with the same mapping, so a file imports the same way from either side.
"""

from __future__ import annotations

import base64
import io
from pathlib import PurePath
from typing import Any, Iterator

# 16:9, PowerPoint's own widescreen size: 13.333 in × 7.5 in.
SLIDE_WIDTH = 12_192_000
SLIDE_HEIGHT = 6_858_000
# The starter deck's template (starter_deck.json).
DEFAULT_TEMPLATE = "datalayer"
_BLANK_LAYOUT = 6
# The pictures a browser shows: an EMF, WMF or TIFF picture is skipped for the next one.
_SHOWN_IMAGE_TYPES = frozenset({"image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp", "image/bmp"})


def pptx_from_pictures(pictures: list[bytes], notes: list[str | None], title: str) -> bytes:
    """A 16:9 presentation with one PNG picture a slide, filling it, and its notes."""
    from pptx import Presentation

    presentation = Presentation()
    presentation.slide_width = SLIDE_WIDTH
    presentation.slide_height = SLIDE_HEIGHT
    presentation.core_properties.title = title
    layout = presentation.slide_layouts[_BLANK_LAYOUT]
    for index, picture in enumerate(pictures):
        slide = presentation.slides.add_slide(layout)
        slide.shapes.add_picture(io.BytesIO(picture), 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT)
        note = notes[index] if index < len(notes) else None
        if note:
            slide.notes_slide.notes_text_frame.text = note
    output = io.BytesIO()
    presentation.save(output)
    return output.getvalue()


def _placeholder_type(shape: Any) -> Any:
    return shape.placeholder_format.type if shape.is_placeholder else None


def _shapes(shapes: Any) -> Iterator[Any]:
    """The shapes in the order the slide stacks them, inside groups too."""
    from pptx.shapes.group import GroupShape

    for shape in shapes:
        if isinstance(shape, GroupShape):
            yield from _shapes(shape.shapes)
        else:
            yield shape


def _joined(shape: Any) -> str:
    """A title's or subtitle's paragraphs on one line."""
    return " ".join(text for text in (p.text.strip() for p in shape.text_frame.paragraphs) if text)


def _slide_spec(slide: Any, number: int) -> dict[str, Any]:
    """One PowerPoint slide as a deck slide: title, bullets, image or section."""
    from pptx.enum.shapes import PP_PLACEHOLDER
    from pptx.shapes.picture import Picture

    # Dates, footers, slide numbers and headers are not the slide's content.
    furniture = (PP_PLACEHOLDER.DATE, PP_PLACEHOLDER.FOOTER, PP_PLACEHOLDER.SLIDE_NUMBER, PP_PLACEHOLDER.HEADER)
    title = ""
    subtitle = ""
    centered = False
    paragraphs: list[str] = []
    picture = ""
    for shape in _shapes(slide.shapes):
        kind = _placeholder_type(shape)
        if kind in (PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE):
            centered = centered or kind == PP_PLACEHOLDER.CENTER_TITLE
            title = title or _joined(shape)
        elif kind == PP_PLACEHOLDER.SUBTITLE:
            subtitle = subtitle or _joined(shape)
        elif kind in furniture:
            continue
        elif isinstance(shape, Picture):
            if not picture:
                image = shape.image
                if image.content_type in _SHOWN_IMAGE_TYPES:
                    picture = f"data:{image.content_type};base64,{base64.b64encode(image.blob).decode('ascii')}"
        elif shape.has_text_frame:
            for paragraph in shape.text_frame.paragraphs:
                text = paragraph.text.strip()
                if text:
                    paragraphs.append(text)

    fallback = f"Slide {number}"
    spec: dict[str, Any]
    if centered:
        spec = {"type": "title", "title": title or fallback}
        if subtitle:
            spec["subtitle"] = subtitle
    elif paragraphs:
        spec = {"type": "bullets", "title": title or fallback, "items": paragraphs}
    elif picture:
        spec = {"type": "image"}
        if title:
            spec["title"] = title
        spec["src"] = picture
        spec["alt"] = title or fallback
    else:
        spec = {"type": "section", "title": title or fallback}
    if slide.has_notes_slide:
        # The notes slide's BODY placeholder, its paragraphs one a line.
        body = slide.notes_slide.notes_placeholder
        notes = "\n".join(paragraph.text for paragraph in body.text_frame.paragraphs).strip() if body else ""
        if notes:
            spec["notes"] = notes
    return spec


def deck_from_pptx(data: bytes, name: str) -> dict[str, Any]:
    """The deck spec of a .pptx: its title (else ``name`` without extension), each slide mapped."""
    from pptx import Presentation

    presentation = Presentation(io.BytesIO(data))
    title = (presentation.core_properties.title or "").strip() or PurePath(name).stem
    return {
        "deck": {"title": title, "template": DEFAULT_TEMPLATE},
        "slides": [_slide_spec(slide, number) for number, slide in enumerate(presentation.slides, start=1)],
    }
