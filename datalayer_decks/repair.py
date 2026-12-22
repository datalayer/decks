# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""``datalayer decks repair``: every deck of a folder stored as YAML, and sound.

Two passes over the folder (the store's directory, or any folder of decks),
its ``.``-folders (the store's ``.backups``) left out, the store's lock held
while files change:

1. **JSON to YAML.** Each ``*.json`` deck is read, written beside it as
   ``*.yaml`` with the same data, read back to prove the YAML holds the same
   deck, and only then is the JSON removed. A JSON file that cannot be read
   stops the repair at once, with the file, the line, the column and the
   parser's words: nothing after it is touched, and what was converted before
   it stays converted (each conversion is whole on its own). A JSON deck whose
   YAML twin already exists with other content stops it too: which one is the
   deck is the person's call.
2. **Every YAML deck checked.** Each ``*.yaml`` / ``*.yml`` file is parsed (a
   malformed one is reported with its line and column) and checked the way
   the interface checks a deck (``validation.py``). Every issue of every file
   is reported, not the first one.

The repair succeeds when nothing stopped it and no deck has an issue.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import yaml

from datalayer_decks.storage import directory_lock, dump_deck
from datalayer_decks.validation import DeckIssue, validate_deck


@dataclass
class FileProblem:
    """Why one file is not a sound deck."""

    path: Path
    issues: list[str]


@dataclass
class RepairReport:
    """What a repair did and found."""

    converted: list[tuple[Path, Path]] = field(default_factory=list)
    checked: list[Path] = field(default_factory=list)
    problems: list[FileProblem] = field(default_factory=list)
    #: The conversion that stopped the repair, when one did.
    stopped: FileProblem | None = None

    @property
    def ok(self) -> bool:
        return self.stopped is None and not self.problems


class RepairStopped(Exception):
    """A JSON deck could not be converted; the repair goes no further."""

    def __init__(self, problem: FileProblem) -> None:
        super().__init__(f"{problem.path}: {'; '.join(problem.issues)}")
        self.problem = problem


def _json_error(path: Path, text: str, error: json.JSONDecodeError) -> FileProblem:
    lines = text.splitlines()
    line = lines[error.lineno - 1] if 0 < error.lineno <= len(lines) else ""
    pointer = " " * max(error.colno - 1, 0) + "^"
    return FileProblem(
        path,
        [f"not valid JSON at line {error.lineno}, column {error.colno}: {error.msg}", f"  {line}", f"  {pointer}"],
    )


def _yaml_error(error: yaml.YAMLError) -> str:
    mark = getattr(error, "problem_mark", None)
    problem = getattr(error, "problem", None) or str(error)
    if mark is not None:
        return f"not valid YAML at line {mark.line + 1}, column {mark.column + 1}: {problem}"
    return f"not valid YAML: {problem}"


def _decks_in(folder: Path, suffixes: tuple[str, ...]) -> list[Path]:
    """The deck files of a folder; never under a ``.``-folder (the store's backups)."""
    return sorted(
        path
        for path in folder.rglob("*")
        if path.is_file()
        and path.suffix in suffixes
        and not any(part.startswith(".") for part in path.relative_to(folder).parts[:-1])
    )


def convert_json_deck(path: Path) -> Path:
    """One JSON deck made YAML beside it, the JSON removed; raises `RepairStopped`."""
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as error:
        raise RepairStopped(FileProblem(path, [f"cannot be read: {error}"])) from error
    try:
        data: Any = json.loads(text)
    except json.JSONDecodeError as error:
        raise RepairStopped(_json_error(path, text, error)) from error
    if not isinstance(data, dict):
        raise RepairStopped(FileProblem(path, ["holds no deck: its top level is not a mapping"]))
    target = path.with_suffix(".yaml")
    written = dump_deck(data)
    if target.exists():
        try:
            existing = yaml.safe_load(target.read_text(encoding="utf-8"))
        except yaml.YAMLError:
            existing = None
        if existing != data:
            raise RepairStopped(
                FileProblem(path, [f"{target.name} exists beside it with another deck: keep one of the two, then repair again"])
            )
    else:
        temporary = target.with_suffix(".yaml.tmp")
        temporary.write_text(written, encoding="utf-8")
        temporary.replace(target)
    # Read back before the JSON goes: the YAML must hold the very same deck.
    if yaml.safe_load(target.read_text(encoding="utf-8")) != data:
        raise RepairStopped(FileProblem(path, [f"{target.name} does not read back as the same deck; the JSON is kept"]))
    path.unlink()
    return target


def check_yaml_deck(path: Path) -> list[str]:
    """What is wrong with one YAML deck; ``[]`` when it is sound."""
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as error:
        return [f"cannot be read: {error}"]
    except yaml.YAMLError as error:
        return [_yaml_error(error)]
    issues: list[DeckIssue] = validate_deck(data)
    return [str(issue) for issue in issues]


def repair(folder: Path, say: Callable[[str], None] = lambda _line: None) -> RepairReport:
    """Convert every JSON deck of ``folder`` to YAML, then check every YAML deck."""
    report = RepairReport()
    # The store's lock, as a save takes it: a server on this folder waits.
    with directory_lock(folder):
        for path in _decks_in(folder, (".json",)):
            try:
                target = convert_json_deck(path)
            except RepairStopped as stop:
                report.stopped = stop.problem
                return report
            report.converted.append((path, target))
            say(f"converted {path.relative_to(folder)} → {target.relative_to(folder)}")
    for path in _decks_in(folder, (".yaml", ".yml")):
        report.checked.append(path)
        issues = check_yaml_deck(path)
        if issues:
            report.problems.append(FileProblem(path, issues))
    return report
