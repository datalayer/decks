# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""Where decks live on disk: one ``.deck`` file per deck, in one directory.

A deck is data, so its storage is the plainest thing that holds data: a file
named after the deck, in a directory the operator can back up, version and
read with ``cat``. No database, because a presentation does not need one and
a dependency it does not need is one more thing to install before the first
slide is on screen.

Addresses follow the frontend's: a deck of a family is ``family/slug.deck``,
a standalone one ``slug.deck``. The id the API speaks is the address without
the extension.

A ``.deck`` file holds YAML, because a deck is written and read by people as
much as by programs: the same format the CLI loads (``datalayer decks server
talk.deck``) and the interface exports. Only ``.deck`` files are decks here: a
deck stored as ``.yaml`` or as JSON by an earlier version is not read;
``datalayer decks repair`` makes it a ``.deck`` file (``repair.py``).

Writes are serialised: every write takes the lock of the folder, an OS file
lock, so two processes on one folder wait for each other too. The lock file
is not in the folder: it is in a place of the person's own
(``~/.datalayer/locks/decks``, or under ``$DATALAYER_LOCKS_DIR``), named
from the folder's real path, so every process on a folder meets the one
lock whatever state directory it was given, and nothing is written in the
folder for it. The wait is bounded (`LOCK_TIMEOUT`), so nothing can wait forever
on a lock: a write that cannot have it fails with `StoreBusy`. The lock is
reentrant within a thread, so a write made while holding it (a rename's put
then delete, a repair) does not lock itself out. Reads take no lock: a deck is
written beside and renamed over, so a reader never sees half of one.

Saving keeps backups: before a deck is replaced, the version being replaced
is copied to ``.backups/<collection or ->/<slug>/<UTC time>.deck`` when its
last backup is a minute old or more (`BACKUP_EVERY`), and before a deck is
deleted it is always copied there. The newest `BACKUP_KEEP` of a deck are
kept. ``.``-names are never deck addresses, so neither the lock nor the
backups can be taken for a deck.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import lru_cache
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

import yaml

from .validation import shape_issue

#: Where decks are kept when nothing says otherwise.
DEFAULT_DECKS_DIR = Path(os.environ.get("DATALAYER_DECKS_DIR", "~/.datalayer/decks")).expanduser()

_SEGMENT = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")


#: The extension a stored deck has. The file holds YAML.
DECK_SUFFIX = ".deck"
#: The extensions earlier versions stored a deck under: not read, and made
#: ``.deck`` by ``datalayer decks repair``.
EARLIER_SUFFIXES = (".yaml", ".yml", ".json")

#: The environment variable that names the store's state directory.
STATE_DIR_VARIABLE = "DATALAYER_DECKS_STATE_DIR"
#: The variable that names where the locks of every folder are, else `DEFAULT_LOCKS_DIR`.
LOCKS_DIR_VARIABLE = "DATALAYER_LOCKS_DIR"
#: Where the locks are: a place of the person's own, never a folder of decks.
DEFAULT_LOCKS_DIR = "~/.datalayer/locks"
#: How long a write waits for the lock before it gives up (seconds).
LOCK_TIMEOUT = 10.0
#: Where backups go, in the store's state directory; never a deck address.
BACKUP_DIR = ".backups"
#: The least time between two backups of one deck (seconds).
BACKUP_EVERY = 60.0
#: How many backups of one deck are kept, the newest.
BACKUP_KEEP = 200


class StoreBusy(TimeoutError):
    """The store's lock was not had in time: another write holds it."""


try:  # POSIX
    import fcntl

    def _try_lock(handle: Any) -> bool:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except BlockingIOError:
            return False

    def _unlock(handle: Any) -> None:
        fcntl.flock(handle.fileno(), fcntl.LOCK_UN)

except ImportError:  # Windows
    import msvcrt

    def _try_lock(handle: Any) -> bool:
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return True
        except OSError:
            return False

    def _unlock(handle: Any) -> None:
        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)


#: Per lock file: the thread holding it, how deep, and the open handle.
_HELD: dict[Path, tuple[int, int, Any]] = {}
_HELD_GUARD = threading.Lock()


@lru_cache(maxsize=256)
def _lock_file(directory: str, root: str) -> Path:
    name = hashlib.sha256(str(Path(directory).resolve()).encode("utf-8")).hexdigest()[:32]
    return Path(root).expanduser() / "decks" / f"{name}.lock"


def lock_path(directory: Path) -> Path:
    """The lock file of a folder of decks: one for the folder's real path, outside the folder.

    Every process on the folder finds the same file, whatever state directory
    it keeps its backups and rooms in.
    """
    return _lock_file(str(directory), os.environ.get(LOCKS_DIR_VARIABLE) or DEFAULT_LOCKS_DIR)


@contextmanager
def directory_lock(directory: Path, timeout: float = LOCK_TIMEOUT) -> Iterator[None]:
    """The lock of a folder of decks: exclusive, reentrant in a thread, bounded wait.

    ``directory`` is the folder of decks; its lock file is `lock_path` of it.
    """
    path = lock_path(directory)
    path.parent.mkdir(parents=True, exist_ok=True)
    me = threading.get_ident()
    with _HELD_GUARD:
        held = _HELD.get(path)
        if held is not None and held[0] == me:
            _HELD[path] = (me, held[1] + 1, held[2])
            reentered = True
        else:
            reentered = False
    if reentered:
        try:
            yield
        finally:
            with _HELD_GUARD:
                owner, depth, handle = _HELD[path]
                _HELD[path] = (owner, depth - 1, handle)
        return
    handle = open(path, "a+")  # noqa: SIM115 - held until released below
    deadline = time.monotonic() + timeout
    while not _try_lock(handle):
        if time.monotonic() >= deadline:
            handle.close()
            raise StoreBusy(f"The decks in {directory} are being written by another process; try again.")
        time.sleep(0.02)
    with _HELD_GUARD:
        _HELD[path] = (me, 1, handle)
    try:
        yield
    finally:
        with _HELD_GUARD:
            del _HELD[path]
        try:
            _unlock(handle)
        finally:
            handle.close()


class _DeckDumper(yaml.SafeDumper):
    """YAML as a deck is stored: text over several lines as a literal block (``code: |``)."""


def _text(dumper: yaml.SafeDumper, value: str) -> yaml.ScalarNode:
    # Asked for as a literal block: a component's code reads in the file as it was typed.
    # Where YAML cannot write one (a line ending in a space), it quotes the text itself.
    if "\n" in value:
        return dumper.represent_scalar("tag:yaml.org,2002:str", value, style="|")
    return dumper.represent_scalar("tag:yaml.org,2002:str", value)


_DeckDumper.add_representer(str, _text)


def ordered_deck(spec: dict[str, Any]) -> dict[str, Any]:
    """A deck with its keys in the order they are written: ``deck``, ``slides``, the rest, then its ``components``."""
    first = {key: spec[key] for key in ("deck", "slides") if key in spec}
    rest = {key: value for key, value in spec.items() if key not in ("deck", "slides", "components")}
    ordered = {**first, **rest}
    components = spec.get("components")
    if isinstance(components, list) and components:
        ordered["components"] = [
            {
                **{key: each[key] for key in ("name", "description", "props", "code") if key in each},
                **{key: value for key, value in each.items() if key not in ("name", "description", "props", "code")},
            }
            if isinstance(each, dict)
            else each
            for each in components
        ]
    elif components is not None and not isinstance(components, list):
        ordered["components"] = components
    return ordered


def dump_deck(spec: dict[str, Any]) -> str:
    """A deck as the store writes it: YAML, its keys in their order, its text as written."""
    return yaml.dump(ordered_deck(spec), Dumper=_DeckDumper, sort_keys=False, allow_unicode=True, width=1000)


class InvalidDeck(ValueError):
    """Text that is not a deck: not YAML, or not a ``deck`` with a list of ``slides``. The message says why."""


def load_deck(raw: bytes | str) -> dict[str, Any]:
    """A deck sent as YAML, read and checked to be a deck; ``InvalidDeck`` says why not."""
    try:
        text = raw.decode("utf-8") if isinstance(raw, bytes) else raw
    except UnicodeDecodeError as error:
        raise InvalidDeck(f"A deck is UTF-8 text: {error}.") from error
    try:
        spec = yaml.safe_load(text)
    except yaml.YAMLError as error:
        mark = getattr(error, "problem_mark", None)
        where = f" (line {mark.line + 1}, column {mark.column + 1})" if mark is not None else ""
        problem = getattr(error, "problem", None) or str(error)
        raise InvalidDeck(f"Not YAML{where}: {problem}.") from error
    issue = shape_issue(spec)
    if issue is not None:
        raise InvalidDeck(issue.message)
    return spec


def _address_of(directory: Path, path: Path) -> tuple[str, str] | None:
    """``(collection, slug)`` of a file in the store, ``None`` deeper than an address can say."""
    parts = path.relative_to(directory).with_suffix("").parts
    if len(parts) > 2:
        return None
    return (parts[0], parts[1]) if len(parts) == 2 else ("", parts[0])


def _in_hidden_folder(directory: Path, path: Path) -> bool:
    """Under a ``.``-folder of the store (its backups): not a deck."""
    return any(part.startswith(".") for part in path.relative_to(directory).parts[:-1])


class DeckNotFound(KeyError):
    """No deck at that id."""


class InvalidDeckId(ValueError):
    """An id that could reach outside the directory, or is not an address."""


@dataclass(frozen=True)
class DeckRecord:
    """One stored deck, as the API returns it."""

    id: str
    collection: str
    slug: str
    spec: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "collection": self.collection, "slug": self.slug, "spec": self.spec}


def deck_id(collection: str, slug: str) -> str:
    return f"{collection}/{slug}" if collection else slug


def split_id(identifier: str) -> tuple[str, str]:
    """``family/slug`` → ``("family", "slug")``; ``slug`` → ``("", "slug")``.

    Every segment is checked against a strict pattern before it becomes part
    of a path: this is the only defence between a URL and the filesystem, so
    ``..``, absolute paths and separators are refused rather than resolved.
    """
    parts = identifier.strip("/").split("/")
    if len(parts) > 2 or not all(_SEGMENT.match(part) for part in parts):
        raise InvalidDeckId(identifier)
    return (parts[0], parts[1]) if len(parts) == 2 else ("", parts[0])


class DeckStore:
    """The directory of decks.

    What the store keeps beside the decks (the backups, the rooms of open
    decks) is in its state directory: ``state_directory``, else
    ``$DATALAYER_DECKS_STATE_DIR``, else the directory of decks itself. A
    state directory elsewhere leaves a folder of decks with its deck files only.
    """

    def __init__(self, directory: Path | str | None = None, state_directory: Path | str | None = None) -> None:
        # The environment is the store's business, not each caller's: the
        # extension constructs a store with no arguments when a host discovers
        # it, and it must land in the same directory `--decks-dir` chose.
        chosen = directory or os.environ.get("DATALAYER_DECKS_DIR")
        self.directory = Path(chosen).expanduser() if chosen else DEFAULT_DECKS_DIR
        state = state_directory or os.environ.get(STATE_DIR_VARIABLE)
        #: Where the backups and the rooms are kept.
        self.state_directory = Path(state).expanduser() if state else self.directory

    def _path(self, identifier: str) -> Path:
        collection, slug = split_id(identifier)
        name = f"{slug}{DECK_SUFFIX}"
        return self.directory / collection / name if collection else self.directory / name

    def list(self) -> list[DeckRecord]:
        if not self.directory.is_dir():
            return []
        records: list[DeckRecord] = []
        for path in sorted(self.directory.rglob(f"*{DECK_SUFFIX}")):
            if _in_hidden_folder(self.directory, path):
                continue  # the backups, never decks
            address = _address_of(self.directory, path)
            if address is None:
                continue  # deeper than an address can say; not ours
            collection, slug = address
            try:
                spec = yaml.safe_load(path.read_text(encoding="utf-8"))
            except yaml.YAMLError:
                continue  # not readable as a deck: `datalayer decks repair` says why
            if not isinstance(spec, dict):
                continue
            records.append(DeckRecord(deck_id(collection, slug), collection, slug, spec))
        return records

    def get(self, identifier: str) -> DeckRecord:
        path = self._path(identifier)
        if not path.is_file():
            raise DeckNotFound(identifier)
        collection, slug = split_id(identifier)
        return DeckRecord(deck_id(collection, slug), collection, slug, yaml.safe_load(path.read_text(encoding="utf-8")))

    @contextmanager
    def locked(self) -> Iterator[None]:
        """The store's write lock, for several writes that are one change (a rename)."""
        with directory_lock(self.directory):
            yield

    def _backup_folder(self, identifier: str) -> Path:
        collection, slug = split_id(identifier)
        return self.state_directory / BACKUP_DIR / (collection or "-") / slug

    def backups(self, identifier: str) -> list[Path]:
        """A deck's backups, oldest first."""
        folder = self._backup_folder(identifier)
        return sorted(folder.glob(f"*{DECK_SUFFIX}")) if folder.is_dir() else []

    def _backup(self, identifier: str, path: Path, *, always: bool) -> None:
        """Copy the deck about to be replaced or deleted, at most once a minute unless `always`."""
        if not path.is_file():
            return
        existing = self.backups(identifier)
        if not always and existing and time.time() - existing[-1].stat().st_mtime < BACKUP_EVERY:
            return
        folder = self._backup_folder(identifier)
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        shutil.copy2(path, folder / f"{stamp}{DECK_SUFFIX}")
        # copy2 keeps the deck's time; the backup's own time says when it was taken.
        os.utime(folder / f"{stamp}{DECK_SUFFIX}")
        for old in self.backups(identifier)[:-BACKUP_KEEP]:
            old.unlink()

    def put(self, collection: str, slug: str, spec: dict[str, Any]) -> DeckRecord:
        identifier = deck_id(collection, slug)
        path = self._path(identifier)
        with self.locked():
            path.parent.mkdir(parents=True, exist_ok=True)
            self._backup(identifier, path, always=False)
            # Written beside and renamed over: a reader listing the directory never
            # sees half a deck, and a crash mid-write leaves the old one intact.
            temporary = path.with_suffix(f"{DECK_SUFFIX}.tmp")
            temporary.write_text(dump_deck(spec), encoding="utf-8")
            temporary.replace(path)
        return DeckRecord(identifier, collection, slug, spec)

    def delete(self, identifier: str) -> None:
        path = self._path(identifier)
        with self.locked():
            if not path.is_file():
                raise DeckNotFound(identifier)
            self._backup(identifier, path, always=True)
            path.unlink()

    def earlier_decks(self) -> list[Path]:
        """Decks an earlier version stored as ``.yaml`` or JSON: not listed, and
        made ``.deck`` files by ``datalayer decks repair``."""
        if not self.directory.is_dir():
            return []
        return [
            path
            for path in sorted(self.directory.rglob("*"))
            if path.suffix in EARLIER_SUFFIXES
            and path.is_file()
            and not _in_hidden_folder(self.directory, path)
            and _address_of(self.directory, path) is not None
        ]
