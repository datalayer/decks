# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The agent's MCP server ``server`` puts on the host, at ``/mcp``: the file tools of its folder, and
the ``decks`` toolset on the server's own rooms."""

from __future__ import annotations

import asyncio
import socket
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient
from mcp.server.mcpserver.exceptions import ToolError
from reactor_mcp_server import parse_selection

from datalayer_decks.host import create_app
from datalayer_decks.storage import DeckStore, load_deck


def _app(root: Path, tmp_path: Path):
    return create_app(with_ui=False, decks_dir=tmp_path / "store", files_root=root)


def _call(app, name: str, arguments: dict):
    server = app.state.mcp_host.build().server
    return asyncio.run(server.call_tool(name, arguments))


@pytest.fixture
def root(tmp_path: Path) -> Path:
    folder = tmp_path / "folder"
    folder.mkdir()
    (tmp_path / "secret.txt").write_text("not yours", encoding="utf-8")
    return folder


def test_config_names_the_server_and_its_tools(root: Path, tmp_path: Path) -> None:
    client = TestClient(_app(root, tmp_path), base_url="http://127.0.0.1:8797")
    assert client.get("/config").json()["mcp_server"] == {
        "url": "/mcp",
        "name": "datalayer-decks",
        "toolsets": ["files"],
        "tools": ["list_files", "read_file", "write_file"],
    }


def test_without_a_folder_there_is_no_server(tmp_path: Path) -> None:
    app = create_app(with_ui=False, decks_dir=tmp_path / "store")
    assert TestClient(app, base_url="http://127.0.0.1:8797").get("/config").json()["mcp_server"] is None


def test_the_tools_are_registered_with_the_products_note(root: Path, tmp_path: Path) -> None:
    built = _app(root, tmp_path).state.mcp_host.build()
    assert set(built.tool_names) == {"list_files", "read_file", "write_file"}
    [write] = [spec for spec in built.tools if spec.name == "write_file"]
    assert write.documentation.startswith("Write a text file (UTF-8)")
    assert len(write.documentation) > len("Write a text file (UTF-8): created, with its folders, or replaced whole.") + 40


def test_write_then_read_round_trips_inside_the_folder(root: Path, tmp_path: Path) -> None:
    app = _app(root, tmp_path)
    wrote = _call(app, "write_file", {"path": "notes/plan.md", "content": "Step one"})
    assert not wrote.is_error
    assert (root / "notes" / "plan.md").read_text(encoding="utf-8") == "Step one"
    read = _call(app, "read_file", {"path": "notes/plan.md"})
    assert read.structured_content["content"] == "Step one"
    listed = _call(app, "list_files", {})
    assert [entry["path"] for entry in listed.structured_content["entries"]] == ["notes"]


def test_a_path_outside_the_folder_is_refused(root: Path, tmp_path: Path) -> None:
    app = _app(root, tmp_path)
    with pytest.raises(ToolError, match="outside the folder"):
        _call(app, "read_file", {"path": "../secret.txt"})
    with pytest.raises(ToolError, match="outside the folder"):
        _call(app, "write_file", {"path": str(tmp_path / "secret.txt"), "content": "mine"})
    assert (tmp_path / "secret.txt").read_text(encoding="utf-8") == "not yours"


def test_the_endpoint_answers_this_machines_own_page_only(root: Path, tmp_path: Path) -> None:
    with TestClient(_app(root, tmp_path), base_url="http://127.0.0.1:8797") as client:
        assert client.get("/mcp/toolsets").json()["tools"] == ["list_files", "read_file", "write_file"]
        foreign = client.post("/mcp", headers={"Origin": "https://elsewhere.example"}, json={})
        assert foreign.status_code == 403
    with TestClient(_app(root, tmp_path), base_url="http://rebound.example:8797") as client:
        assert client.get("/mcp/toolsets").status_code == 403


# -- the `decks` toolset, on this server's rooms

DECK = {
    "deck": {"title": "Review"},
    "slides": [
        {"type": "title", "title": "Review", "subtitle": "Q3"},
        {"type": "bullets", "title": "Points", "items": ["One", "Two"]},
    ],
}


def test_the_toolset_is_served_to_whoever_asks_for_it(root: Path, tmp_path: Path) -> None:
    app = create_app(with_ui=False, decks_dir=tmp_path / "store", files_root=root, origin="http://127.0.0.1:8797")
    host = app.state.mcp_host
    # The page's agent has the decks_ commands: by default it sees the file tools only.
    assert set(host.build().tool_names) == {"list_files", "read_file", "write_file"}
    assert app.state.decks_config["mcp_server"]["toolsets"] == ["files"]
    asked = host.build(parse_selection("decks"))
    assert asked.toolsets == {"files", "decks"}
    assert {"deck_list", "deck_read", "deck_set_slide_field", "deck_get_presence"} <= set(asked.tool_names)
    # Without the server's address there are no rooms to join: file tools only.
    assert [toolset.name for toolset in _app(root, tmp_path).state.mcp_host.declared_toolsets()] == ["files"]


async def test_a_deck_file_is_edited_in_its_room_by_the_tools(root: Path, tmp_path: Path) -> None:
    """The tools the Datalayer MCP server serves for a deck of a space, on a
    `.deck` file: the first call seeds the room from the file, an edit is one
    operation in the room, and the server writes the file from the room."""
    store = DeckStore(tmp_path / "store")
    store.put("local", "review", DECK)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    app = create_app(
        with_ui=False, decks_dir=tmp_path / "store", files_root=root, origin=f"http://127.0.0.1:{port}"
    )
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    serving = asyncio.create_task(server.serve())
    try:
        while not server.started:
            await asyncio.sleep(0.01)
        mcp = app.state.mcp_host.build(parse_selection("decks")).server

        async def call(tool: str, **arguments):
            return (await mcp.call_tool(tool, arguments)).structured_content

        assert await call("deck_list") == {
            "total": 1,
            "offset": 0,
            "decks": [{"id": "local/review", "name": "Review", "space": "local", "slides": 2}],
        }
        read = await call("deck_read", room_id="local/review")
        assert read["deck"] == {"title": "Review"} and [slide["type"] for slide in read["slides"]] == ["title", "bullets"]
        points = read["slides"][1]["id"]
        await call("deck_set_slide_field", room_id="local/review", slide=points, path="items.2", value="Three")
        await call("deck_insert_slide", room_id="local/review", slide={"type": "statement", "statement": "Done"})
        # One room, one socket, kept between the calls.
        rooms = app.state.deck_rooms
        assert len(rooms.server.get_room("deck", "local/review").connections) == 1
        with pytest.raises(ToolError, match="No deck local/nothing"):
            await mcp.call_tool("deck_read", {"room_id": "local/nothing"})

        # The server writes the deck file from the room, a moment after the edit.
        def written() -> dict:
            return load_deck((tmp_path / "store" / "local" / "review.deck").read_bytes())

        deadline = asyncio.get_running_loop().time() + 10
        while len(written()["slides"]) != 3:
            assert asyncio.get_running_loop().time() < deadline
            await asyncio.sleep(0.05)
        slides = written()["slides"]
        assert slides[1]["items"] == ["One", "Two", "Three"] and slides[2]["statement"] == "Done"
    finally:
        server.should_exit = True
        await serving
