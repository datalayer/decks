# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""Decks edited with others: the rooms of the local decks server.

An open deck is edited in a room of ``loro-sync``: one WebSocket per person
and per deck, a Loro document the server relays and keeps. The addresses are
the cloud's, so the interface takes one path whichever server it talks to:

- the door, ``GET /api/spacer/v1/sync/deck/{id}``, answers where the room is
  and with which token: ``{endpoint, kind, token, access}``;
- the room, ``WS /api/spacer/v1/sync/ws/deck/{id}?token=``.

The server does not seed a deck's room: the first person in does, from the
deck it read (``@datalayer/decks`` owns the schema, written at the top of
``src/collab/binding.ts``). The server only reads that schema, to write the
deck file.

**The deck file and the room.** A deck is its ``.deck`` file: what ``decks
ls``, the API, the MCP tools, the exports and a text editor read. A room adds
two files beside it, under ``.rooms/deck/`` in the store's state directory (the decks directory unless one is named):
``<slug>.loro``, the room's Loro snapshot (the history that lets a person
who was offline merge), and ``<slug>.json``, what the deck file was when the
room last wrote it.

- While a deck is open in a room, the server alone writes the deck file,
  from the room, a moment after each pause in the editing and when the last
  person leaves. The interface writes nothing: its changes go into the room.
  The file is always a whole, readable deck. A file changed by something else
  meanwhile is replaced by the room's deck at its next change; what was
  replaced is kept in ``.backups``.
- When nobody has the deck open, the file is the deck. A room opened later
  starts from its snapshot only if the file still is what the room last
  wrote; a file changed since (by the CLI, a tool, an editor) wins: the
  snapshot is left aside and the first person in seeds the room from the
  file.
- A deck deleted while its room is open is not brought back: the room is
  closed and says so.

**Who may join.** Whoever can reach the server. The door asks nobody who
they are and hands the server's token to whoever asks, as the rest of this
server's API answers anybody: the token only tells this server's rooms from
another's. ``decks server`` listens on ``127.0.0.1`` unless told otherwise,
so by default the people on a deck are the browsers of this machine.
"""

from __future__ import annotations

import asyncio
import getpass
import hashlib
import json
import logging
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator, Callable

from fastapi import APIRouter, FastAPI, HTTPException, WebSocket
from loro import LoroDoc
from loro_sync.kinds import KindHandler
from loro_sync.rooms import AdmissionRequest, LocalDirectoryStore, RoomServer, starlette_endpoint

from .storage import DeckNotFound, DeckStore, InvalidDeckId, split_id

logger = logging.getLogger(__name__)

#: The kind of room a deck is edited in.
DECK_KIND = "deck"
#: Where the door and the rooms are served: the cloud's addresses.
SYNC_PREFIX = "/api/spacer/v1/sync"
#: The folder of the decks directory the rooms are kept in. A ``.``-name is never a deck's address.
ROOMS_DIR = ".rooms"
#: The close code of a room that stops for good (``loro-sync``: refused).
CLOSE_REFUSED = 4003

#: The root containers of a deck's document (``src/collab/binding.ts``).
_TREE = "deck"
_COMPONENTS = "components"

#: The colours a person may be given: readable on a light page and on a dark one.
IDENTITY_COLORS = (
    "#8250df",
    "#1f6feb",
    "#1a7f37",
    "#bf3989",
    "#bc4c00",
    "#0e8a8a",
    "#cf222e",
    "#9a6700",
)


def local_identity(name: str | None = None) -> dict[str, str]:
    """Who the person at this server is, for the others on a deck.

    The name given (``decks server --name``, ``$DATALAYER_DECKS_USER``), else
    the operating system's user. The colour is made from the name, so it is
    the same at every start. The interface adds the browser to the id, and
    makes the colour from both: two browsers on one server are two people.
    """
    chosen = (name or os.environ.get("DATALAYER_DECKS_USER") or "").strip()
    if not chosen:
        try:
            chosen = getpass.getuser()
        except (KeyError, OSError):
            # No account for this process (a container's bare uid).
            chosen = "local"
    digest = hashlib.sha256(chosen.encode("utf-8")).digest()
    return {"id": f"local:{chosen}", "name": chosen, "color": IDENTITY_COLORS[digest[0] % len(IDENTITY_COLORS)]}


def deck_of(doc: LoroDoc) -> dict[str, Any] | None:
    """The deck a room's document holds, or ``None`` for a room nobody seeded.

    The reading half of the schema of ``src/collab/binding.ts``: the deck is
    the tree's root (the one with the lowest id, when two people seeded the
    room in the same instant), its slides the root's children in order, its
    components the entries of the ``components`` map in their ``order``.
    """
    tree = doc.get_tree(_TREE)
    roots = tree.roots
    if not roots:
        return None
    root = min(roots, key=lambda node: (node.peer, node.counter))
    meta = tree.get_meta(root).get_deep_value().get("deck")
    if not isinstance(meta, dict):
        return None
    spec: dict[str, Any] = {
        "deck": meta,
        "slides": [tree.get_meta(slide).get_deep_value() for slide in tree.children(root) or []],
    }
    components = doc.get_map(_COMPONENTS).get_deep_value()
    if components:
        ordered = sorted(components.values(), key=lambda each: (each.get("order", 0), each.get("name", "")))
        spec["components"] = [{key: value for key, value in each.items() if key != "order"} for each in ordered]
    return spec


class DeckKindHandler(KindHandler):
    """A deck's room: seeded by its first client, written to the deck file by the server."""

    kind = DECK_KIND
    seeds = False
    canonical = True

    def export_canonical(self, doc: LoroDoc) -> dict[str, Any] | None:
        return deck_of(doc)


def _sha256(path: Path) -> str | None:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except FileNotFoundError:
        return None


class DeckRoomStore(LocalDirectoryStore):
    """Where the rooms of a decks directory are kept, and how a room writes its deck file.

    A room's id is its deck's (``collection/slug``, or ``slug``). Its snapshot
    is ``.rooms/deck/<collection or ->/<slug>.loro``; beside it,
    ``<slug>.json`` records the deck file as the room last wrote it (its
    SHA-256), which is how a file changed by something else is told.
    """

    def __init__(self, decks: DeckStore) -> None:
        super().__init__(decks.state_directory / ROOMS_DIR)
        self.decks = decks
        #: Told the id of a deck found deleted while its room was being saved.
        self.on_gone: Callable[[str], None] | None = None

    def _path(self, kind: str, room_id: str, suffix: str) -> Path:
        if kind != DECK_KIND:
            raise ValueError(f"Not a kind kept here: {kind!r}")
        # Checked as a deck's address: no way out of the directory.
        collection, slug = split_id(room_id)
        return self.root / kind / (collection or "-") / f"{slug}{suffix}"

    def _recorded(self, room_id: str) -> str | None:
        raw = self._read(self._path(DECK_KIND, room_id, ".json"))
        if raw is None:
            return None
        try:
            recorded = json.loads(raw).get("deck_sha256")
        except (ValueError, AttributeError):
            return None
        return recorded if isinstance(recorded, str) else None

    def _record(self, room_id: str) -> None:
        digest = _sha256(self.decks._path(room_id))
        if digest is not None:
            self._write(
                self._path(DECK_KIND, room_id, ".json"),
                json.dumps({"deck_sha256": digest}).encode("utf-8"),
            )

    def _snapshot_if_current(self, room_id: str) -> bytes | None:
        snapshot = self._read(self._path(DECK_KIND, room_id, ".loro"))
        if snapshot is None:
            return None
        current = _sha256(self.decks._path(room_id))
        if current is None or current != self._recorded(room_id):
            # The deck was deleted, or its file is not what this room last wrote: the file wins.
            return None
        return snapshot

    def _save_snapshot(self, room_id: str, snapshot: bytes) -> None:
        self._write(self._path(DECK_KIND, room_id, ".loro"), snapshot)
        if self._recorded(room_id) is None:
            # A room that has not written its deck yet was seeded from the file as it is now.
            self._record(room_id)

    def _write_deck(self, room_id: str, spec: dict[str, Any]) -> bool:
        """Write the room's deck to its file. False when the deck is gone."""
        collection, slug = split_id(room_id)
        with self.decks.locked():
            try:
                current = self.decks.get(room_id).spec
            except DeckNotFound:
                return False
            if current != spec:
                path = self.decks._path(room_id)
                if _sha256(path) != self._recorded(room_id):
                    # Written by something else while the room was open: kept before it is replaced.
                    self.decks._backup(room_id, path, always=True)
                self.decks.put(collection, slug, spec)
            self._record(room_id)
        return True

    async def load_snapshot(self, kind: str, room_id: str) -> bytes | None:
        return await asyncio.to_thread(self._snapshot_if_current, room_id)

    async def save_snapshot(self, kind: str, room_id: str, snapshot: bytes) -> None:
        await asyncio.to_thread(self._save_snapshot, room_id, snapshot)

    async def load_canonical(self, kind: str, room_id: str) -> None:
        # The server does not seed a deck: its first client does, from the deck it read.
        return None

    async def save_canonical(self, kind: str, room_id: str, data: Any) -> None:
        if data is None:
            # Nobody seeded the room yet: there is no deck to write.
            return
        written = await asyncio.to_thread(self._write_deck, room_id, data)
        if not written and self.on_gone is not None:
            self.on_gone(room_id)


class DeckRooms:
    """The rooms of a decks directory: their server, their door, their token.

    ``autosave_delay`` is how long after a pause in the editing a room is
    saved, ``canonical_interval`` the least time between two writes of a deck
    file while it is being edited (it is always written when the last person
    leaves), ``idle_timeout`` how long an empty room stays in memory.
    """

    def __init__(
        self,
        decks: DeckStore,
        *,
        autosave_delay: float = 1.0,
        canonical_interval: float = 2.0,
        idle_timeout: float = 10.0,
    ) -> None:
        self.decks = decks
        #: Tells this server's rooms from another's. Not a secret: the door hands it out.
        self.token = secrets.token_urlsafe(24)
        self.store = DeckRoomStore(decks)
        self.store.on_gone = self._gone
        self.server = RoomServer(
            self.store,
            admit=self._admit,
            handlers={DECK_KIND: DeckKindHandler()},
            require_token=True,
            autosave_delay=autosave_delay,
            canonical_interval=canonical_interval,
            idle_timeout=idle_timeout,
        )

    def exists(self, identifier: str) -> bool:
        try:
            self.decks.get(identifier)
        except (DeckNotFound, InvalidDeckId):
            return False
        return True

    async def _admit(self, request: AdmissionRequest) -> str | None:
        if not secrets.compare_digest(request.token or "", self.token):
            return None
        # A room is a deck's: there is none for a deck that is not there.
        if not await asyncio.to_thread(self.exists, request.room_id):
            return None
        return "update"

    def _gone(self, identifier: str) -> None:
        """The deck was deleted while its room was open: the room stops, for good, and is not saved."""
        logger.info("The deck %s is gone: its room is closed", identifier)
        self.server._spawn(
            self.server.evict(DECK_KIND, identifier, save=False, code=CLOSE_REFUSED, reason="deck deleted")
        )

    def door(self, identifier: str) -> dict[str, str]:
        """What the door answers for a deck: the cloud's answer, the room being on this server."""
        try:
            self.decks.get(identifier)
        except InvalidDeckId as error:
            raise HTTPException(status_code=400, detail=f"Not a deck id: {error}") from error
        except DeckNotFound as error:
            raise HTTPException(status_code=404, detail=f"No deck {identifier}") from error
        # A path on this server: the client joins on the host it asked the door at,
        # whatever stands between the two (a proxy, another scheme).
        return {
            "endpoint": f"{SYNC_PREFIX}/ws",
            "kind": DECK_KIND,
            "token": self.token,
            "access": "update",
        }

    async def shutdown(self) -> None:
        """Save every room and close its connections: clients reconnect to the next server."""
        await self.server.shutdown()


def build_sync_router(rooms: DeckRooms) -> APIRouter:
    """The door and the rooms, at the cloud's addresses."""
    router = APIRouter(prefix=SYNC_PREFIX, tags=["sync"])

    @router.get("/deck/{identifier:path}")
    def door(identifier: str) -> dict[str, str]:
        """Where the room of a deck is, and the token to join it with."""
        return rooms.door(identifier)

    @router.websocket("/ws/{kind}/{identifier:path}")
    async def room(websocket: WebSocket, kind: str, identifier: str, token: str | None = None) -> None:
        await starlette_endpoint(rooms.server, websocket, kind, identifier, token)

    return router


def include_deck_rooms(app: FastAPI, decks: DeckStore, name: str | None = None) -> dict[str, Any]:
    """Serve the rooms of ``decks`` on ``app``; answers what ``/config`` says of them.

    The rooms are saved when the application stops. To be called before the
    interface's catch-all is mounted.
    """
    rooms = DeckRooms(decks)
    app.state.deck_rooms = rooms
    app.include_router(build_sync_router(rooms))
    previous = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[Any]:
        async with previous(application) as state:
            try:
                yield state
            finally:
                await rooms.shutdown()

    app.router.lifespan_context = lifespan
    return {"door": SYNC_PREFIX, "identity": local_identity(name)}
