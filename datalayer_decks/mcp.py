# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The MCP server ``decks server`` gives the agent beside its page.

A reactor MCP server (``reactor_mcp_server``), at ``/mcp`` of the host's own
origin:

- the file tools of the folder the command runs in
  (:class:`~reactor_mcp_server.FilesExtension`: list, read and write, nothing
  outside that folder), and :class:`DecksFilesNote`, Decks's word on them.
  The page reads where it is from ``/config`` and its agent calls the tools
  as its own;
- the ``decks`` toolset (:mod:`datalayer_decks.toolset`), on this server's
  own rooms (:func:`local_rooms`): the ``deck_`` tools the Datalayer MCP
  server serves for a deck of a space, here for a ``.deck`` file, with the
  page ``deck_show`` draws in a conversation (MCP Apps). Asked for
  by name (``/mcp?decks``): the page's agent has the ``decks_`` commands,
  an agent outside the page (a terminal, an editor) asks for the toolset.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from loro_sync.mcp import Caller, RoomLocation, RoomLocator, Rooms, RoomUnavailable
from reactor import PluginManifest
from reactor_mcp_server import (
    FilesExtension,
    McpExtension,
    describe_local_mcp_server,
    files_tool_note,
    include_local_mcp_server,
)

from reactor_mcp_server.extensions import apps

from .__version__ import __version__
from .rooms import DECK_KIND, SYNC_PREFIX, DeckRooms
from .storage import DeckNotFound, InvalidDeckId
from .toolset import DecksExtension

#: The name the MCP server says it has.
MCP_SERVER_NAME = "datalayer-decks"


class DecksFilesNote(McpExtension):
    """What the files of the folder are to Decks: an extension of the file tools, no tool of its own."""

    def manifest(self) -> PluginManifest:
        return PluginManifest(
            name="decks-files",
            version=__version__,
            display_name="Decks files",
            description="What the file tools are for beside Decks.",
        )

    def toolsets(self) -> tuple[()]:
        return ()

    def tool_extensions(self):  # noqa: ANN201 — reactor_mcp_server's pairs
        return (
            files_tool_note("write_file", "Decks are not files here: create and change them with the decks_ tools. This writes the person's other files, such as notes, data or images a deck can use."),
            files_tool_note("read_file", "A deck is read with the decks_ tools; this reads the person's other files, such as notes or data to make a deck from."),
        )


class LocalDoor(RoomLocator):
    """This server's own door, asked in the process: the room of a deck is on
    this server, joined with the server's token."""

    def __init__(self, rooms: DeckRooms, origin: str) -> None:
        if not origin.startswith(("http://", "https://")):
            raise ValueError(f"The server's origin starts with http:// or https://, not {origin!r}")
        self.rooms = rooms
        # `ws` for `http`, `wss` for `https`.
        self.base_url = f"ws{origin.rstrip('/')[len('http'):]}{SYNC_PREFIX}/ws"

    async def locate(self, kind: str, room_id: str, credential: str | None) -> RoomLocation:
        if kind != DECK_KIND:
            raise RoomUnavailable(f"This server keeps decks, not {kind}s.")
        try:
            answer = await asyncio.to_thread(self.rooms.door, room_id)
        except HTTPException as error:
            raise RoomUnavailable(f"{error.detail}.") from error
        return RoomLocation(self.base_url, answer["token"])


def local_rooms(rooms: DeckRooms, origin: str) -> Rooms:
    """Where the ``decks`` toolset finds its rooms on this server, and what
    it reads from the decks directory: the deck file an empty room starts
    from, and the decks there are."""
    from .commands import deck_summary  # noqa: PLC0415 - commands import the store's rules

    store = rooms.decks

    async def seed(kind: str, room_id: str, caller: Caller) -> dict[str, Any]:
        try:
            return (await asyncio.to_thread(store.get, room_id)).spec
        except (DeckNotFound, InvalidDeckId) as error:
            raise RoomUnavailable(f"No deck {room_id}.") from error

    async def catalogue(kind: str, caller: Caller, space: str | None) -> list[dict[str, Any]]:
        listed = []
        for record in await asyncio.to_thread(store.list):
            if space and record.collection != space:
                continue
            summary = deck_summary(record)
            listed.append(
                {"id": record.id, "name": summary["title"], "space": record.collection, "slides": summary["slides"]}
            )
        return listed

    return Rooms(locator=LocalDoor(rooms, origin), seed=seed, catalogue=catalogue, default=False)


def include_mcp_server(app: Any, root: Path, rooms: DeckRooms | None = None, origin: str | None = None) -> dict[str, Any]:
    """Serve the agent's MCP server on ``app`` for the files under ``root``; what ``/config`` says of it.

    With the server's ``rooms`` and its ``origin`` (``http://127.0.0.1:8797``),
    the ``decks`` toolset is served too, for whoever asks for it.
    """
    extensions: list[Any] = [FilesExtension(root), DecksFilesNote()]
    if rooms is not None and origin:
        # The toolset, and the foundation's extension that serves its page (`deck_show`, MCP Apps).
        extensions.extend([DecksExtension(local_rooms(rooms, origin)), apps.extension()])
    host = include_local_mcp_server(app, extensions, name=MCP_SERVER_NAME)
    return describe_local_mcp_server(host)
