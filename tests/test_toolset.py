# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The `decks` toolset against a room server over real WebSockets: what a tool
writes, a second client of the room sees."""

import asyncio

import pytest
from loro_sync import DeckModel, MemoryStore, RoomClient, RoomServer
from loro_sync.mcp import Caller, DirectLocator, Rooms
from loro_sync.rooms import serve_websockets
from mcp.server.mcpserver.exceptions import ToolError
from reactor_mcp_server import build_host
from reactor_mcp_server.extensions import apps

from datalayer_decks.toolset import DecksExtension
from datalayer_decks.__version__ import __version__

DECK = {
    "deck": {"title": "Review"},
    "slides": [
        {"id": "intro", "type": "title", "title": "Review", "subtitle": "Q3"},
        {"id": "points", "type": "bullets", "title": "Points", "items": ["One", "Two"]},
    ],
    "components": [{"name": "Bars", "code": "export default () => null"}],
}


class Served:
    """A room server, an MCP host on it, and who the next tool call is for."""

    def __init__(self, listener, server):
        self.listener = listener
        self.server = server
        self.url = f"ws://localhost:{listener.sockets[0].getsockname()[1]}"
        self.who = Caller(credential="editor", user_id="agent:ada", name="Ada's agent")
        self.rooms = Rooms(locator=DirectLocator(self.url), caller=self.caller, open_timeout=3.0)
        self.extensions = [DecksExtension(self.rooms), apps.extension()]
        self.host = build_host(self.extensions, name="toolset-test")
        self.mcp = self.host.build().server

    async def caller(self) -> Caller:
        return self.who

    async def call(self, tool: str, **arguments):
        result = await self.mcp.call_tool(tool, arguments)
        assert not result.is_error
        return result.structured_content

    def client(self, kind: str, room_id: str, token: str = "editor") -> RoomClient:
        return RoomClient(self.url, kind, room_id, token=token, open_timeout=3.0)


async def admit(request):
    """`viewer` may only view; everybody else edits."""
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


async def until_async(read, timeout=3.0):
    deadline = asyncio.get_running_loop().time() + timeout
    while not await read():
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError("Condition not met in time")
        await asyncio.sleep(0.005)


# -- decks


async def refused(served, tool: str, **arguments) -> str:
    with pytest.raises(ToolError) as caught:
        await served.mcp.call_tool(tool, arguments)
    return str(caught.value)


# -- what is served


async def test_the_toolset_says_what_it_is(served):
    (toolset,) = served.host.declared_toolsets()
    assert toolset.name == "decks" and toolset.instructions
    extension = served.extensions[0]
    assert extension.manifest().name == "datalayer-decks" and extension.manifest().version == __version__
    tools = await served.mcp.list_tools()
    assert len(tools) == 15 and "deck_list" not in {tool.name for tool in tools}
    for tool in tools:
        assert tool.name.startswith("deck_"), tool.name
        assert tool.title and tool.annotations.title == tool.title, tool.name
        assert "Returns" in tool.description, tool.name
        said = tool.annotations
        assert None not in (said.read_only_hint, said.destructive_hint, said.idempotent_hint), tool.name
        assert said.open_world_hint is False, tool.name
        assert "room_id" in tool.input_schema["required"], tool.name
        for name, argument in tool.input_schema["properties"].items():
            assert argument.get("description"), f"{tool.name}.{name}"
        reads = tool.name.split("_", 1)[1].startswith(("read", "list", "get", "show"))
        assert said.read_only_hint is reads, tool.name
    # Destructive is a tool that removes something. An edit that replaces a text is a write.
    assert sorted(tool.name for tool in tools if tool.annotations.destructive_hint) == ['deck_delete_component', 'deck_delete_slide', 'deck_delete_slide_field']


def test_the_entry_point_is_the_toolset():
    import tomllib
    from pathlib import Path

    project = tomllib.loads((Path(__file__).resolve().parents[1] / "pyproject.toml").read_text())["project"]
    assert project["entry-points"]["reactor.mcp.extensions"] == {"datalayer-decks": "datalayer_decks.toolset:extension"}


async def test_a_catalogue_gives_the_toolset_its_list(served):
    async def catalogue(kind, caller, space):
        return [{"id": "a", "name": "First"}, {"id": "b", "name": "Second"}]

    rooms = Rooms(locator=DirectLocator(served.url), caller=served.caller, catalogue=catalogue)
    host = build_host([DecksExtension(rooms), apps.extension()], name="listed")
    answer = (await host.build().server.call_tool("deck_list", {"limit": 1})).structured_content
    assert answer == {"total": 2, "offset": 0, "decks": [{"id": "a", "name": "First"}]}
    host.stop()


async def test_deck_tools_edit_what_a_second_client_sees(served):
    assert "room is empty" in await refused(served, "deck_read", room_id="k1")
    async with served.client("deck", "k1") as other:
        deck = DeckModel(other.doc)
        deck.seed(DECK)
        async def seeded():
            try:
                return await served.call("deck_read", room_id="k1")
            except ToolError:
                return None
        await until_async(seeded)

        read = await served.call("deck_read", room_id="k1", limit=1)
        assert read["deck"] == {"title": "Review"} and read["total_slides"] == 2 and read["next_offset"] == 1
        assert read["slides"] == [{"index": 0, "id": "intro", "type": "title", "title": "Review"}]
        assert read["components"] == ["Bars"]
        assert (await served.call("deck_read_slide", room_id="k1", slide=1))["slide"] == DECK["slides"][1]

        added = await served.call(
            "deck_insert_slide", room_id="k1", slide={"type": "statement", "statement": "Ship it"}, index=1
        )
        assert added["index"] == 1 and added["total_slides"] == 3
        copy = await served.call("deck_duplicate_slide", room_id="k1", slide="points")
        assert copy["index"] == 3
        await served.call("deck_move_slide", room_id="k1", slide=copy["id"], to_index=0)
        await served.call("deck_set_slide_field", room_id="k1", slide="points", path="items.2", value="Three")
        field = await served.call("deck_set_slide_field", room_id="k1", slide="intro", path="title", value="The review")
        assert field == {"id": "intro", "path": "title", "value": "The review"}
        text = await served.call(
            "deck_edit_slide_text", room_id="k1", slide="intro", path="subtitle", position=2, insert=" 2026"
        )
        assert text["text"] == "Q3 2026"
        await served.call("deck_delete_slide_field", room_id="k1", slide="points", path="items.0")
        await served.call("deck_set_meta_field", room_id="k1", path="title", value="Board review")
        await served.call("deck_delete_slide", room_id="k1", slide=added["id"])
        await until(lambda: deck.slide_ids() == [copy["id"], "intro", "points"] and deck.meta["title"] == "Board review")
        assert deck.get_slide("intro") == {"id": "intro", "type": "title", "title": "The review", "subtitle": "Q3 2026"}
        assert deck.get_slide("points")["items"] == ["Two", "Three"]
        assert deck.get_slide(copy["id"])["items"] == ["One", "Two"]

        assert (await served.call("deck_set_component", room_id="k1", component={"name": "Line", "code": "l"}))["added"]
        assert (await served.call("deck_read_component", room_id="k1", name="Line")) == {"name": "Line", "code": "l"}
        await served.call("deck_delete_component", room_id="k1", name="Bars")
        await until(lambda: [each["name"] for each in deck.components()] == ["Line"])

        assert "No slide with id 'gone'" in await refused(served, "deck_read_slide", room_id="k1", slide="gone")
        assert "no text" in await refused(
            served, "deck_edit_slide_text", room_id="k1", slide="intro", path="type", position=0
        )


# -- spreadsheets


async def test_a_read_only_room_reads_and_refuses_writes(served):
    async with served.client("deck", "r1") as owner:
        DeckModel(owner.doc).seed(DECK)
        await owner.flush()
        served.who = Caller(credential="viewer")

        async def readable():
            try:
                return await served.call("deck_read", room_id="r1")
            except ToolError:
                return None

        await until_async(readable)
        version = owner.doc.oplog_vv.encode()
        message = await refused(served, "deck_insert_slide", room_id="r1", **{"slide": {"type": "title"}})
        assert "You may only view the deck r1" in message and "nothing was changed" in message
        (session,) = served.rooms.sessions._sessions.values()
        assert session.read_only and session.client.access == "view"
        await asyncio.sleep(0.05)
        assert owner.doc.oplog_vv.encode() == version
        assert (await served.call("deck_get_presence", room_id="r1"))["access"] == "view"


async def test_the_agent_shows_on_the_slide_it_edits(served):
    async with served.client("deck", "p2") as other:
        DeckModel(other.doc).seed(DECK)
        await other.flush()
        async def edited():
            try:
                return await served.call("deck_set_slide_field", room_id="p2", slide="points", path="items.0", value="1")
            except ToolError:
                return None
        await until_async(edited)
        await until(lambda: any(
            peer["selection"] == {"slide": "points", "path": ["items", 0]} for peer in other.peers().values()
        ))
