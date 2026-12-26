# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""Whether a deck makes sense, checked the way the interface checks it.

The rules are the interface's (``src/validation.ts``): the slide types, the
templates, the icons, the fields each slide type needs and the limits come
from ``deck_rules.json``, which a test keeps equal to the TypeScript. What
the interface only warns about — a component, visual or backdrop that neither
the deck carries (``components``) nor its host registered — needs a browser's
registry and is not checked here. The deck's own components are checked
(``components.py``): a name each, once, and code.

An issue says where (``deck``, ``slides[3]``, ``slides[3].items[1]``) and
what, the way the interface shows it, so a person can find it in the file.
"""

from __future__ import annotations

import json
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources
from typing import Any


@dataclass(frozen=True)
class DeckIssue:
    """One thing wrong with a deck."""

    where: str
    message: str

    def __str__(self) -> str:
        return f"{self.where}: {self.message}"


@lru_cache(maxsize=1)
def deck_rules() -> dict[str, Any]:
    """The interface's rules, as ``deck_rules.json`` carries them."""
    return json.loads(resources.files(__package__).joinpath("deck_rules.json").read_text(encoding="utf-8"))


def _is_empty(value: Any) -> bool:
    return value is None or value == "" or (isinstance(value, list) and not value)


def _is_one_emoji(value: Any) -> bool:
    """One pictograph or flag, dressed (a skin tone, a joiner), with no words around it."""
    if not isinstance(value, str) or not value or len(value) > 16:
        return False
    pictograph = False
    for char in value:
        category = unicodedata.category(char)
        if category[0] in "LN" or char.isspace():
            return False
        if category == "So" or 0x1F1E6 <= ord(char) <= 0x1F1FF:
            pictograph = True
    return pictograph


def _titled(item: Any) -> bool:
    return isinstance(item, dict) and isinstance(item.get("title"), str) and bool(item["title"].strip())


def _columns_of(slide: dict[str, Any]) -> list[Any]:
    columns = slide.get("columns")
    if isinstance(columns, list) and columns:
        return columns
    return [side for side in (slide.get("left"), slide.get("right")) if side]


def shape_issue(data: Any) -> DeckIssue | None:
    """What makes a value no deck at all — not a mapping with a ``deck`` and a list of ``slides`` — or ``None``.

    The least a store keeps: what the slides say is the interface's to judge,
    and a deck being written may be unfinished.
    """
    if not isinstance(data, dict) or not isinstance(data.get("deck"), dict) or not isinstance(data.get("slides"), list):
        return DeckIssue("deck", 'A deck is `{ "deck": { "title": … }, "slides": [ … ] }`.')
    return None


def validate_deck(data: Any) -> list[DeckIssue]:
    """Everything wrong with a deck, rather than the first thing; ``[]`` when it is sound."""
    rules = deck_rules()
    shape = shape_issue(data)
    if shape is not None:
        return [shape]

    malformed = [
        DeckIssue(f"slides[{index}]", "A slide is an object with a `type`.")
        for index, slide in enumerate(data["slides"])
        if not isinstance(slide, dict) or not isinstance(slide.get("type"), str) or not slide["type"]
    ]
    if malformed:
        return malformed

    issues: list[DeckIssue] = []
    deck = data["deck"]
    if not deck.get("title"):
        issues.append(DeckIssue("deck", "A deck needs a `title`."))
    template = deck.get("template")
    if template and template not in rules["templates"]:
        issues.append(DeckIssue("deck", f'Unknown template "{template}". Known: {", ".join(rules["templates"])}.'))
    if "icon" in deck and (not isinstance(deck["icon"], str) or deck["icon"] not in rules["icons"]):
        issues.append(DeckIssue("deck", f'Unknown deck `icon` "{deck["icon"]}". Known: {", ".join(rules["icons"])}.'))
    if "emoji" in deck and not _is_one_emoji(deck["emoji"]):
        issues.append(DeckIssue("deck", "A deck’s `emoji` is one emoji (`🚀`), not words."))
    # The components the deck carries as code: a name each, once, and code.
    from .components import validate_components

    issues.extend(validate_components(data.get("components")))
    if not data["slides"]:
        issues.append(DeckIssue("slides", "A deck needs at least one slide."))
        return issues

    for index, slide in enumerate(data["slides"]):
        where = f"slides[{index}]"
        kind = slide["type"]
        if kind not in rules["slideTypes"]:
            issues.append(DeckIssue(where, f'Unknown slide type "{kind}". Known: {", ".join(rules["slideTypes"])}.'))
            continue
        if "notes" in slide and not isinstance(slide["notes"], str):
            issues.append(DeckIssue(where, "A slide’s `notes` are text (a string)."))
        show_on = slide.get("showOn")
        if "showOn" in slide and not (
            isinstance(show_on, str) or (isinstance(show_on, list) and all(isinstance(key, str) for key in show_on))
        ):
            issues.append(DeckIssue(where, "A slide’s `showOn` is a key or a list of keys (text)."))
        for field in rules["required"].get(kind, []):
            if _is_empty(slide.get(field)):
                issues.append(DeckIssue(where, f'A "{kind}" slide needs `{field}`.'))

        if kind == "feature-showcase" and isinstance(slide.get("features"), list) and len(slide["features"]) != 5:
            issues.append(DeckIssue(where, 'A "feature-showcase" slide needs exactly five features.'))

        if kind == "grid":
            most = rules["gridMaxColumns"]
            columns = slide.get("columns")
            if "columns" in slide and not (
                isinstance(columns, int) and not isinstance(columns, bool) and 1 <= columns <= most
            ):
                issues.append(DeckIssue(where, f'A "grid" slide\'s `columns` is a whole number from 1 to {most}.'))
            items = slide.get("items")
            if items is not None and not isinstance(items, list):
                issues.append(DeckIssue(f"{where}.items", 'A "grid" slide\'s `items` is a list of cells, each with a `title`.'))
            if isinstance(items, list):
                if len(items) > rules["gridMaxItems"]:
                    issues.append(DeckIssue(where, f'A "grid" slide holds at most {rules["gridMaxItems"]} items; split it in two.'))
                for position, item in enumerate(items):
                    if not _titled(item):
                        issues.append(DeckIssue(f"{where}.items[{position}]", "A grid item needs a `title`."))

        if kind in ("points", "rows"):
            most, one = (rules["pointsMaxItems"], "point") if kind == "points" else (rules["rowsMaxItems"], "row")
            items = slide.get("items")
            if not isinstance(items, list):
                issues.append(DeckIssue(where, f'A "{kind}" slide\'s `items` is a list of {one}s, each with a `title`.'))
            else:
                if len(items) > most:
                    issues.append(DeckIssue(where, f'A "{kind}" slide holds at most {most} {one}s; split it in two.'))
                for position, item in enumerate(items):
                    if not _titled(item):
                        issues.append(DeckIssue(f"{where}.items[{position}]", f"A {one} needs a `title`."))

        if kind in ("columns", "two-columns", "three-columns") and not _columns_of(slide):
            issues.append(DeckIssue(where, "A columns slide needs `columns`, or `left` and `right`."))
    return issues
