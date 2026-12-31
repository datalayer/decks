# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""``datalayer decks repair``: every deck of a folder stored as a ``.deck`` file, and sound.

Three passes over the folder (the store's directory, or any folder of decks),
the store's lock held while files change:

1. **JSON to ``.deck``.** Each ``*.json`` deck is read, written beside it as
   ``*.deck`` (YAML) with the same data, read back to prove it holds the same
   deck, and only then is the JSON removed. A JSON file that cannot be read
   stops the repair at once, with the file, the line, the column and the
   parser's words: nothing after it is touched, and what was converted before
   it stays converted (each conversion is whole on its own). A JSON deck whose
   ``.deck`` twin already exists with other content stops it too: which one is
   the deck is the person's call.
2. **``.yaml`` to ``.deck``.** Each ``*.yaml`` / ``*.yml`` deck is renamed
   ``*.deck``: the same file under its new name, not a byte of it changed. A
   ``.deck`` twin is never overwritten: holding the same bytes, the ``.yaml``
   is removed; holding anything else, the repair stops there. The store's
   backups (``.backups``) are renamed the same way, so a deck keeps its
   history. A second repair finds nothing left to rename.
3. **Every deck checked.** Each ``*.deck`` file is parsed (a malformed one is
   reported with its line and column) and checked the way the interface
   checks a deck (``validation.py``). Every issue of every file is reported,
   not the first one.

The ``.``-folders (the backups) are left out of the first and the third pass.
The repair succeeds when nothing stopped it and no deck has an issue.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import yaml

from datalayer_decks.storage import BACKUP_DIR, DECK_SUFFIX, DeckStore, directory_lock, dump_deck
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
    #: The ``.yaml`` decks renamed ``.deck``: ``(from, to)``.
    renamed: list[tuple[Path, Path]] = field(default_factory=list)
    #: The ``.yaml`` decks removed because their ``.deck`` twin held the same bytes.
    removed: list[Path] = field(default_factory=list)
    #: How many backups were renamed ``.deck``.
    backups_renamed: int = 0
    checked: list[Path] = field(default_factory=list)
    problems: list[FileProblem] = field(default_factory=list)
    #: The conversion that stopped the repair, when one did.
    stopped: FileProblem | None = None

    @property
    def ok(self) -> bool:
        return self.stopped is None and not self.problems


class RepairStopped(Exception):
    """A deck could not be converted or renamed; the repair goes no further."""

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
    """One JSON deck made a ``.deck`` file beside it, the JSON removed; raises `RepairStopped`."""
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
    target = path.with_suffix(DECK_SUFFIX)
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
        temporary = target.with_suffix(f"{DECK_SUFFIX}.tmp")
        temporary.write_text(written, encoding="utf-8")
        temporary.replace(target)
    # Read back before the JSON goes: the file must hold the very same deck.
    if yaml.safe_load(target.read_text(encoding="utf-8")) != data:
        raise RepairStopped(FileProblem(path, [f"{target.name} does not read back as the same deck; the JSON is kept"]))
    path.unlink()
    return target


#: The extensions a deck had before ``.deck``, renamed by the repair.
YAML_SUFFIXES = (".yaml", ".yml")


def rename_yaml_deck(path: Path) -> Path | None:
    """One ``.yaml`` deck renamed ``.deck``, its bytes untouched.

    Answers the ``.deck`` file, or ``None`` when a twin already held the same
    bytes and the ``.yaml`` was removed. A twin holding anything else is never
    overwritten: `RepairStopped`.
    """
    target = path.with_suffix(DECK_SUFFIX)
    if target.exists():
        try:
            same = target.is_file() and target.read_bytes() == path.read_bytes()
        except OSError as error:
            raise RepairStopped(FileProblem(path, [f"cannot be read: {error}"])) from error
        if not same:
            raise RepairStopped(
                FileProblem(path, [f"{target.name} exists beside it with another deck: keep one of the two, then repair again"])
            )
        path.unlink()
        return None
    try:
        path.rename(target)
    except OSError as error:
        raise RepairStopped(FileProblem(path, [f"cannot be renamed {target.name}: {error}"])) from error
    return target


def _backups_in(state: Path) -> list[Path]:
    """The store's backups still named ``.yaml``, in its state directory."""
    backups = state / BACKUP_DIR
    if not backups.is_dir():
        return []
    return sorted(path for path in backups.rglob("*") if path.is_file() and path.suffix in YAML_SUFFIXES)


def check_yaml_deck(path: Path) -> list[str]:
    """What is wrong with one deck file; ``[]`` when it is sound."""
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as error:
        return [f"cannot be read: {error}"]
    except yaml.YAMLError as error:
        return [_yaml_error(error)]
    issues: list[DeckIssue] = validate_deck(data)
    return [str(issue) for issue in issues]


def repair(folder: Path, say: Callable[[str], None] = lambda _line: None) -> RepairReport:
    """Make every JSON and ``.yaml`` deck of ``folder`` a ``.deck`` file, then check every deck."""
    report = RepairReport()
    # Where the folder's store keeps its lock and its backups: the folder, unless a state directory is named.
    state = DeckStore(folder).state_directory
    backups = _backups_in(state)
    # The store's lock, as a save takes it: a server on this folder waits.
    with directory_lock(state):
        for path in _decks_in(folder, (".json",)):
            try:
                target = convert_json_deck(path)
            except RepairStopped as stop:
                report.stopped = stop.problem
                return report
            report.converted.append((path, target))
            say(f"converted {path.relative_to(folder)} → {target.relative_to(folder)}")
        for path in [*_decks_in(folder, YAML_SUFFIXES), *backups]:
            backup = path in backups
            try:
                target = rename_yaml_deck(path)
            except RepairStopped as stop:
                report.stopped = stop.problem
                return report
            if backup:
                report.backups_renamed += 1
            elif target is None:
                report.removed.append(path)
                say(f"removed {path.relative_to(folder)}: {path.with_suffix(DECK_SUFFIX).name} holds the same deck")
            else:
                report.renamed.append((path, target))
                say(f"renamed {path.relative_to(folder)} → {target.relative_to(folder)}")
    for path in _decks_in(folder, (DECK_SUFFIX,)):
        report.checked.append(path)
        issues = check_yaml_deck(path)
        if issues:
            report.problems.append(FileProblem(path, issues))
    return report
