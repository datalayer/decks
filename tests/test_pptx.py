# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""PowerPoint in and out: a .pptx read into a deck, pictures written into a .pptx."""

from __future__ import annotations

import base64
import io
from pathlib import Path

import pytest
import yaml
from typer.testing import CliRunner

from datalayer_decks.cli import app
from datalayer_decks.pptx import SLIDE_HEIGHT, SLIDE_WIDTH, deck_from_pptx, pptx_from_pictures

pptx = pytest.importorskip("pptx")
Image = pytest.importorskip("PIL.Image")

runner = CliRunner()


def _picture(color: str = "red", kind: str = "PNG") -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (4, 3), color).save(output, kind)
    return output.getvalue()


def _presentation(title: str | None = "Quarterly review") -> bytes:
    """Four slides: a title slide, bullets with notes, pictures alone, a title alone."""
    from pptx.util import Inches

    presentation = pptx.Presentation()
    presentation.core_properties.title = title or ""
    layouts = presentation.slide_layouts

    opening = presentation.slides.add_slide(layouts[0])  # Title Slide: ctrTitle + subTitle
    opening.shapes.title.text = "Q3 review"
    opening.placeholders[1].text = "  Where we are  "

    bullets = presentation.slides.add_slide(layouts[1])  # Title and Content
    bullets.shapes.title.text = "Results"
    body = bullets.placeholders[1].text_frame
    body.text = "Revenue up"
    for line in ("", " Costs flat ", "Hiring on track"):
        body.add_paragraph().text = line
    notes = bullets.notes_slide.notes_text_frame
    notes.text = "  Say the numbers slowly."
    notes.add_paragraph().text = "Then pause.  "

    pictured = presentation.slides.add_slide(layouts[6])  # Blank
    # A TIFF picture is not one a browser shows: the PNG after it is taken.
    pictured.shapes.add_picture(io.BytesIO(_picture("green", "TIFF")), Inches(1), Inches(1))
    pictured.shapes.add_picture(io.BytesIO(_picture()), Inches(3), Inches(1))

    section = presentation.slides.add_slide(layouts[5])  # Title Only
    section.shapes.title.text = "Next steps"

    output = io.BytesIO()
    presentation.save(output)
    return output.getvalue()


def test_deck_from_pptx_maps_each_slide() -> None:
    deck = deck_from_pptx(_presentation(), "review.pptx")
    picture = "data:image/png;base64," + base64.b64encode(_picture()).decode("ascii")
    assert deck == {
        "deck": {"title": "Quarterly review", "template": "datalayer"},
        "slides": [
            {"type": "title", "title": "Q3 review", "subtitle": "Where we are"},
            {
                "type": "bullets",
                "title": "Results",
                "items": ["Revenue up", "Costs flat", "Hiring on track"],
                "notes": "Say the numbers slowly.\nThen pause.",
            },
            {"type": "image", "src": picture, "alt": "Slide 3"},
            {"type": "section", "title": "Next steps"},
        ],
    }


def test_deck_title_falls_back_to_the_file_name() -> None:
    deck = deck_from_pptx(_presentation(title=None), "folder/q3-review.pptx")
    assert deck["deck"]["title"] == "q3-review"


def test_footer_placeholders_are_not_content() -> None:
    """A slide's date, footer and slide number are left out of its bullets."""
    from pptx.enum.shapes import PP_PLACEHOLDER

    presentation = pptx.Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[1])
    slide.shapes.title.text = "Agenda"
    slide.placeholders[1].text = "Welcome"
    furniture = (PP_PLACEHOLDER.DATE, PP_PLACEHOLDER.FOOTER, PP_PLACEHOLDER.SLIDE_NUMBER)
    for placeholder in slide.slide_layout.placeholders:
        if placeholder.placeholder_format.type in furniture:
            slide.shapes.clone_placeholder(placeholder)
    cloned = [s for s in slide.placeholders if s.placeholder_format.type in furniture]
    assert len(cloned) == 3
    for shape in cloned:
        shape.text = "furniture"
    output = io.BytesIO()
    presentation.save(output)
    deck = deck_from_pptx(output.getvalue(), "agenda.pptx")
    assert deck["slides"] == [{"type": "bullets", "title": "Agenda", "items": ["Welcome"]}]


def test_pptx_from_pictures_round_trips() -> None:
    data = pptx_from_pictures([_picture("red"), _picture("blue")], ["First notes", None], "My talk")
    presentation = pptx.Presentation(io.BytesIO(data))
    assert (presentation.slide_width, presentation.slide_height) == (SLIDE_WIDTH, SLIDE_HEIGHT)
    assert round(presentation.slide_width / presentation.slide_height, 3) == round(16 / 9, 3)
    assert presentation.core_properties.title == "My talk"
    slides = list(presentation.slides)
    assert len(slides) == 2
    assert slides[0].notes_slide.notes_text_frame.text == "First notes"
    assert not slides[1].has_notes_slide
    shape = slides[0].shapes[0]
    assert (shape.left, shape.top, shape.width, shape.height) == (0, 0, SLIDE_WIDTH, SLIDE_HEIGHT)

    deck = deck_from_pptx(data, "talk.pptx")
    assert deck["deck"]["title"] == "My talk"
    assert [slide["type"] for slide in deck["slides"]] == ["image", "image"]
    assert deck["slides"][0]["notes"] == "First notes"
    assert "notes" not in deck["slides"][1]
    assert deck["slides"][1]["alt"] == "Slide 2"
    assert deck["slides"][0]["src"].startswith("data:image/png;base64,")


def test_from_pptx_command_writes_a_deck_file(tmp_path: Path) -> None:
    source = tmp_path / "review.pptx"
    source.write_bytes(_presentation())
    result = runner.invoke(app, ["from-pptx", str(source)])
    assert result.exit_code == 0, result.output
    target = tmp_path / "review.deck"
    assert result.output.strip() == f"{target}: 4 slides"
    spec = yaml.safe_load(target.read_text(encoding="utf-8"))
    assert spec == deck_from_pptx(source.read_bytes(), source.name)

    chosen = tmp_path / "out" / "talk.deck"
    chosen.parent.mkdir()
    result = runner.invoke(app, ["from-pptx", str(source), "-o", str(chosen)])
    assert result.exit_code == 0, result.output
    assert chosen.exists()


def test_from_pptx_command_refuses_another_file(tmp_path: Path) -> None:
    source = tmp_path / "notes.pptx"
    source.write_text("not a presentation", encoding="utf-8")
    result = runner.invoke(app, ["from-pptx", str(source)])
    assert result.exit_code != 0
    assert not (tmp_path / "notes.deck").exists()
