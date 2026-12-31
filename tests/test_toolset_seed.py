# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""An agent first in a deck: the room is seeded as its editor would, once,
whoever else seeds it in the same instant."""

import asyncio

import pytest
from loro import LoroDoc
from loro_sync import DeckModel, MemoryStore, RoomClient, RoomServer, protocol
from loro_sync.mcp import Caller, DirectLocator, Rooms, blank_seed
from loro_sync.rooms import serve_websockets
from mcp.server.mcpserver.exceptions import ToolError
from reactor_mcp_server import build_host
from reactor_mcp_server.extensions import apps

from datalayer_decks.toolset import DecksExtension

DECK = {
    "deck": {"title": "Review"},
    "slides": [
        {"id": "intro", "type": "title", "title": "Review", "subtitle": "Q3"},
        {"id": "points", "type": "bullets", "title": "Points", "items": ["One", "Two"]},
    ],
    "components": [{"name": "Bars", "code": "export default () => null"}],
}


class Served:
    def __init__(self, listener, server):
        self.listener = listener
        self.server = server
        self.url = f"ws://localhost:{listener.sockets[0].getsockname()[1]}"
        self.who = Caller(credential="editor", user_id="agent:ada", name="Ada's agent")
        self.content = {"deck": DECK}
        self.asked = []
        self.held_to_reading = False
        self.rooms = Rooms(
            locator=DirectLocator(self.url), caller=self.caller, seed=self.seed, authorize=self.authorize, open_timeout=3.0
        )
        self.mcp = build_host([DecksExtension(self.rooms), apps.extension()], name="toolset-test").build().server

    async def caller(self) -> Caller:
        return self.who

    async def seed(self, kind: str, room_id: str, caller: Caller):
        self.asked.append((kind, room_id, caller.credential))
        return self.content[kind]

    def authorize(self, session, action: str) -> None:
        if self.held_to_reading and action == "write":
            raise ValueError("You are held to reading here.")

    async def call(self, tool: str, **arguments):
        result = await self.mcp.call_tool(tool, arguments)
        assert not result.is_error
        return result.structured_content

    async def refused(self, tool: str, **arguments) -> str:
        with pytest.raises(ToolError) as caught:
            await self.mcp.call_tool(tool, arguments)
        return str(caught.value)

    def client(self, kind: str, room_id: str, token: str = "editor", doc=None) -> RoomClient:
        return RoomClient(self.url, kind, room_id, token=token, doc=doc, open_timeout=3.0)


async def admit(request):
    return "view" if request.token == "viewer" else "update"


@pytest.fixture
async def served():
    server = RoomServer(MemoryStore(), admit=admit, autosave_delay=0.05, idle_timeout=0.5)
    listener = await serve_websockets(server, "localhost", 0)
    served = Served(listener, server)
    yield served
    await served.rooms.sessions.close()
    listener.close()
    await server.shutdown()
    await listener.wait_closed()


async def until(condition, timeout=3.0):
    deadline = asyncio.get_running_loop().time() + timeout
    while not condition():
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError("Condition not met in time")
        await asyncio.sleep(0.005)


# -- the agent is first in


async def test_an_agent_first_in_a_deck_seeds_what_its_editor_would(served):
    read = await served.call("deck_read", room_id="k1")
    assert read["deck"] == {"title": "Review"} and [each["id"] for each in read["slides"]] == ["intro", "points"]
    assert read["components"] == ["Bars"]
    await served.call("deck_set_slide_field", room_id="k1", slide="intro", path="title", value="The review")
    # Asked once: the room holds the deck from then on.
    assert served.asked == [("deck", "k1", "editor")]

    # The editor joins: it finds a deck, so it seeds nothing, and reads the one deck.
    async with served.client("deck", "k1") as editor:
        deck = DeckModel(editor.doc)
        assert deck.seeded and protocol.read_kind(editor.doc) == "deck" and len(deck.tree.roots) == 1
        assert deck.to_dict() == {**DECK, "slides": [{**DECK["slides"][0], "title": "The review"}, DECK["slides"][1]]}
        assert editor.doc.get_map("meta").get_value() == {"kind": "deck", "schema": 1}


async def test_rooms_kept_nowhere_else_start_blank(served):
    served.rooms.seed = blank_seed
    added = await served.call("deck_insert_slide", room_id="b2", slide={"type": "title", "title": "First"})
    assert added["index"] == 0 and added["total_slides"] == 1
    assert (await served.call("deck_read", room_id="b2"))["deck"] == {"title": "Untitled"}


async def test_a_server_not_told_what_rooms_start_from_leaves_them_to_their_editor(served):
    served.rooms.seed = None
    message = await served.refused("deck_read", room_id="n1")
    assert "room is empty" in message and "Open it there" in message
    # Who is in the room is still answered.
    assert (await served.call("deck_get_presence", room_id="n1"))["access"] == "update"


# -- both seed in the same instant


async def test_an_agent_and_an_editor_seeding_a_deck_at_once_make_one_deck(served):
    offline = LoroDoc()
    DeckModel(offline).seed(DECK)
    await served.call("deck_read", room_id="c2")
    (session,) = served.rooms.sessions._sessions.values()
    agent = session.model
    async with served.client("deck", "c2", doc=offline) as editor:
        deck = DeckModel(editor.doc)
        await until(lambda: len(agent.tree.roots) == 2)
        # Two roots, one deck: the same for both, its slides not doubled.
        assert len(deck.tree.roots) == 2 and deck.root_id == agent.root_id
        assert deck.to_dict() == agent.to_dict() == DECK
        assert (await served.call("deck_read", room_id="c2"))["total_slides"] == 2
        # The next write drops the other root, for everybody.
        await served.call("deck_set_slide_field", room_id="c2", slide="points", path="items.2", value="Three")
        await until(lambda: len(deck.tree.roots) == 1 and deck.get_slide("points")["items"] == ["One", "Two", "Three"])
        assert len(agent.tree.roots) == 1 and deck.root_id == agent.root_id
        assert deck.slide_ids() == ["intro", "points"] and [each["name"] for each in deck.components()] == ["Bars"]


# -- who may only view seeds nothing


@pytest.mark.parametrize(
    "kind, read, write",
    [
        ("deck", ("deck_read", {}), ("deck_insert_slide", {"slide": {"type": "title"}})),
    ],
)
async def test_a_view_only_room_is_not_seeded(served, kind, read, write):
    served.who = Caller(credential="viewer")
    message = await served.refused(write[0], room_id="v1", **write[1])
    assert f"You may only view the {kind} v1" in message and "nothing was changed" in message
    message = await served.refused(read[0], room_id="v1", **read[1])
    assert "room is empty and you may only view it" in message
    assert served.asked == []
    assert (await served.call(f"{kind}_get_presence", room_id="v1"))["access"] == "view"
    async with served.client(kind, "v1") as owner:
        await asyncio.sleep(0.05)
        model = DeckModel(owner.doc)
        assert not model.seeded and protocol.read_kind(owner.doc) is None


async def test_a_caller_held_to_reading_seeds_nothing(served):
    served.held_to_reading = True
    assert "room is empty and you may only view it" in await served.refused("deck_read", room_id="h1")
    assert "held to reading" in await served.refused("deck_insert_slide", room_id="h1", slide={"type": "title"})
    assert served.asked == []
    # Somebody who may edit loads it; the reader then reads.
    served.held_to_reading = False
    served.who = Caller(credential="other")
    await served.call("deck_read", room_id="h1")
    served.held_to_reading = True
    served.who = Caller(credential="editor", user_id="agent:ada")

    async def read():
        try:
            return await served.call("deck_read", room_id="h1")
        except ToolError:
            return None

    deadline = asyncio.get_running_loop().time() + 3.0
    while not await read():
        assert asyncio.get_running_loop().time() < deadline
        await asyncio.sleep(0.005)
    assert (await read())["total_slides"] == 2
