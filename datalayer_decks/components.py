# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The React components a deck carries as code (its ``components``), as data.

The twin of ``src/deckComponents/spec.ts``. A deck may hold, beside its
slides, a list of components::

    components:
      - name: RevenueChart
        description: Revenue per quarter, as bars.
        props: {year: 2026}
        code: |
          export default function RevenueChart({ year }) { … }

A slide draws one by naming it: a slide of ``type: component``, a column or a
block of ``type: component``, a title's ``visual``, an artifact's
``visual.component``, any slide's ``backdrop``. The interface compiles the
code and draws it in a sandboxed frame; here it is text, read and written:
which slides name which component, and the deck after one is added, changed,
renamed or removed. Nothing here runs the code.
"""

from __future__ import annotations

import copy
import re
from typing import Any, Callable, Mapping

from .validation import DeckIssue, deck_rules

#: The keys of a component, in the order they are written.
COMPONENT_KEYS = ("name", "description", "props", "code")

COMPONENT_NAME_RULE = (
    "A component is named like a React component: a capital letter, then letters and digits (`RevenueChart`)."
)
_NEEDS_CODE = "A component needs `code`: a TSX module whose default export is the component."


def _name_pattern() -> re.Pattern[str]:
    return re.compile(deck_rules()["componentName"])


def is_component_name(name: Any) -> bool:
    """Whether a value may name a component."""
    return isinstance(name, str) and _name_pattern().fullmatch(name) is not None


def deck_components(spec: Mapping[str, Any]) -> list[dict[str, Any]]:
    """The deck's own components; none when it carries none."""
    components = spec.get("components")
    return list(components) if isinstance(components, list) else []


def find_component(spec: Mapping[str, Any], name: str) -> dict[str, Any] | None:
    for component in deck_components(spec):
        if isinstance(component, dict) and component.get("name") == name:
            return component
    return None


Visit = Callable[[str, str, Callable[[str], None]], None]


def _visit_block(block: Any, where: str, visit: Visit) -> None:
    if not isinstance(block, dict):
        return
    if block.get("type") == "component" and isinstance(block.get("component"), str):
        visit(block["component"], where, lambda to: block.__setitem__("component", to))
    if block.get("type") == "stack" and isinstance(block.get("blocks"), list):
        for position, inner in enumerate(block["blocks"]):
            _visit_block(inner, f"{where}.blocks[{position}]", visit)


def _visit_slide(slide: Any, where: str, visit: Visit) -> None:
    """Every place a slide names a component, with the way to change the name there."""
    if not isinstance(slide, dict):
        return
    kind = slide.get("type")
    if isinstance(slide.get("backdrop"), str) and slide["backdrop"]:
        visit(slide["backdrop"], f"{where}.backdrop", lambda to: slide.__setitem__("backdrop", to))
    if kind == "component" and isinstance(slide.get("component"), str):
        visit(slide["component"], where, lambda to: slide.__setitem__("component", to))
    if kind == "title" and isinstance(slide.get("visual"), str) and slide["visual"]:
        visit(slide["visual"], f"{where}.visual", lambda to: slide.__setitem__("visual", to))
    if kind == "artifact" and isinstance(slide.get("visual"), dict):
        visual = slide["visual"]
        if isinstance(visual.get("component"), str) and visual["component"]:
            visit(visual["component"], f"{where}.visual", lambda to: visual.__setitem__("component", to))
    if kind in ("columns", "two-columns", "three-columns"):
        if isinstance(slide.get("columns"), list):
            for position, column in enumerate(slide["columns"]):
                _visit_block(column, f"{where}.columns[{position}]", visit)
        _visit_block(slide.get("left"), f"{where}.left", visit)
        _visit_block(slide.get("right"), f"{where}.right", visit)


def component_uses(spec: Mapping[str, Any], name: str | None = None) -> list[dict[str, Any]]:
    """Every place the slides name a component (``name``, or any): ``{name, slide, where}``, ``slide`` 1-based."""
    uses: list[dict[str, Any]] = []
    slides = spec.get("slides")
    for index, slide in enumerate(slides if isinstance(slides, list) else []):

        def note(named: str, where: str, _rename: Callable[[str], None], index: int = index) -> None:
            if name is None or named == name:
                uses.append({"name": named, "slide": index + 1, "where": where})

        _visit_slide(slide, f"slides[{index}]", note)
    return uses


def slides_naming(spec: Mapping[str, Any], name: str) -> list[int]:
    """The slides that name a component, 1-based, each once, in order."""
    seen: list[int] = []
    for use in component_uses(spec, name):
        if use["slide"] not in seen:
            seen.append(use["slide"])
    return seen


def validate_components(components: Any) -> list[DeckIssue]:
    """What is wrong with a deck's ``components``; ``[]`` when they are sound or absent."""
    if components is None:
        return []
    if not isinstance(components, list):
        return [DeckIssue("components", "A deck’s `components` is a list, each with a `name` and its `code`.")]
    issues: list[DeckIssue] = []
    seen: set[str] = set()
    for index, component in enumerate(components):
        where = f"components[{index}]"
        if not isinstance(component, dict):
            issues.append(DeckIssue(where, "A component is an object with a `name` and its `code`."))
            continue
        name = component.get("name")
        if not is_component_name(name):
            issues.append(DeckIssue(where, COMPONENT_NAME_RULE))
        elif name in seen:
            issues.append(DeckIssue(where, f"The deck has two components named {name}: a name is used once."))
        else:
            seen.add(name)
        code = component.get("code")
        if not isinstance(code, str) or not code.strip():
            issues.append(DeckIssue(where, _NEEDS_CODE))
        if "description" in component and not isinstance(component["description"], str):
            issues.append(DeckIssue(where, "A component’s `description` is text (a string)."))
        if "props" in component and not isinstance(component["props"], dict):
            issues.append(DeckIssue(where, "A component’s `props` is an object of example props (data)."))
    return issues


def tidy_component(component: Mapping[str, Any]) -> dict[str, Any]:
    """A component with its keys in the order they are written, and nothing empty of meaning."""
    return {key: component[key] for key in COMPONENT_KEYS if component.get(key) is not None}


def _with_components(spec: Mapping[str, Any], components: list[dict[str, Any]]) -> dict[str, Any]:
    """The deck with these components: the key dropped when there are none, kept last."""
    rest = {key: value for key, value in spec.items() if key != "components"}
    if components:
        rest["components"] = components
    return rest


def _a_name(name: Any) -> str:
    if not is_component_name(name):
        raise ValueError(COMPONENT_NAME_RULE)
    return name


def _some_code(code: Any) -> str:
    if not isinstance(code, str) or not code.strip():
        raise ValueError(_NEEDS_CODE)
    return code


def set_component(
    spec: Mapping[str, Any],
    name: str,
    *,
    code: str | None = None,
    description: str | None = None,
    props: Mapping[str, Any] | None = None,
    clear: tuple[str, ...] = (),
) -> dict[str, Any]:
    """The deck with a component added, or the one of that name changed.

    Only what is passed changes; ``clear`` names what is taken away
    (``description``, ``props``). A new component needs ``code``.
    """
    _a_name(name)
    current = find_component(spec, name)
    component: dict[str, Any] = dict(current) if current is not None else {"name": name}
    if code is not None or current is None:
        component["code"] = _some_code(code)
    if description is not None:
        component["description"] = description
    if props is not None:
        if not isinstance(props, Mapping):
            raise ValueError("A component’s `props` is an object of example props (data).")
        component["props"] = dict(props)
    for key in clear:
        if key in ("description", "props"):
            component.pop(key, None)
    if component.get("description") == "":
        component.pop("description")
    tidy = tidy_component(component)
    if current is None:
        return _with_components(spec, [*deck_components(spec), tidy])
    return _with_components(
        spec,
        [tidy if isinstance(each, dict) and each.get("name") == name else each for each in deck_components(spec)],
    )


def rename_component(spec: Mapping[str, Any], name: str, to: str) -> dict[str, Any]:
    """The deck with a component renamed, and every slide that named it naming the new name."""
    if find_component(spec, name) is None:
        raise ValueError(f"The deck has no component {name}.")
    _a_name(to)
    if to == name:
        return dict(spec)
    if find_component(spec, to) is not None:
        raise ValueError(f"The deck already has a component {to}.")
    renamed = copy.deepcopy(dict(spec))

    def rename(named: str, _where: str, change: Callable[[str], None]) -> None:
        if named == name:
            change(to)

    for slide in renamed.get("slides") or []:
        _visit_slide(slide, "slide", rename)
    for component in renamed["components"]:
        if isinstance(component, dict) and component.get("name") == name:
            component["name"] = to
    return renamed


def component_in_use(name: str, slides: list[int]) -> str:
    """The sentence a removal is refused with while slides name the component."""
    many = len(slides) != 1
    return (
        f"{name} is named by slide{'s' if many else ''} {', '.join(str(slide) for slide in slides)}: "
        f"change {'those slides' if many else 'that slide'} first."
    )


def remove_component(spec: Mapping[str, Any], name: str) -> dict[str, Any]:
    """The deck without a component; refused while a slide names it."""
    if find_component(spec, name) is None:
        raise ValueError(f"The deck has no component {name}.")
    slides = slides_naming(spec, name)
    if slides:
        raise ValueError(component_in_use(name, slides))
    return _with_components(
        spec, [each for each in deck_components(spec) if not (isinstance(each, dict) and each.get("name") == name)]
    )


def component_rows(spec: Mapping[str, Any]) -> list[dict[str, Any]]:
    """The deck's components to choose one from: name, description, the slides naming it, lines of code."""
    rows = []
    for component in deck_components(spec):
        if not isinstance(component, dict) or not isinstance(component.get("name"), str):
            continue
        code = component.get("code")
        row: dict[str, Any] = {"name": component["name"]}
        if isinstance(component.get("description"), str):
            row["description"] = component["description"]
        row["slides"] = slides_naming(spec, component["name"])
        row["lines"] = len(code.removesuffix("\n").split("\n")) if isinstance(code, str) else 0
        rows.append(row)
    return rows


__all__ = [
    "COMPONENT_KEYS",
    "COMPONENT_NAME_RULE",
    "component_in_use",
    "component_rows",
    "component_uses",
    "deck_components",
    "find_component",
    "is_component_name",
    "remove_component",
    "rename_component",
    "set_component",
    "slides_naming",
    "tidy_component",
    "validate_components",
]
