# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The rooms of the local decks server: the door, two people on one deck, and the deck file.

The people here are ``loro-sync``'s Python clients on a server listening on
a port of its own. They write a deck the way ``@datalayer/decks`` does (the
schema at the top of ``src/collab/binding.ts``): the server only reads it.
"""

from __future__ import annotations

import asyncio
import threading
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

import pytest
import uvicorn
from fastapi.testclient import TestClient
from loro import LoroDoc, LoroMap, LoroMovableList, LoroText
from loro_sync.client import RoomClient, RoomRefused

from datalayer_decks import create_app
from datalayer_decks.rooms import (
    DECK_KIND,
    IDENTITY_COLORS,
    SYNC_PREFIX,
    DeckRoomStore,
    deck_of,
    local_identity,
)
from datalayer_decks.storage import DeckStore, lock_path

SPEC = {
    "deck": {"title": "Hello", "template": "datalayer"},
    "slides": [
        {"id": "s1", "type": "title", "title": "Hello"},
        {"id": "s2", "type": "bullets", "title": "Why", "items": ["First", "Second"]},
        {"id": "s3", "type": "statement", "statement": "The end"},
    ],
}

#: The keys whose strings are texts people type in (a few of `TEXT_KEYS`).
TEXTS = {"title", "items", "statement"}
ADA = {"id": "ada", "name": "Ada", "color": "#8250df"}
BOB = {"id": "bob", "name": "Bob", "color": "#1f6feb"}


def _fill(target: LoroMap, value: dict[str, Any]) -> None:
    for key, each in value.items():
        if isinstance(each, str) and key in TEXTS:
            target.insert_container(key, LoroText()).insert(0, each)
        elif isinstance(each, list):
            held = target.insert_container(key, LoroMovableList())
            for at, item in enumerate(each):
                held.insert_container(at, LoroText()).insert(0, item)
        elif isinstance(each, dict):
            _fill(target.insert_container(key, LoroMap()), each)
        else:
            target.insert(key, each)


def seed(doc: LoroDoc, spec: dict[str, Any]) -> None:
    """Write `spec` into an empty room, as the first person in does."""
    meta = doc.get_map("meta")
    meta.insert("kind", DECK_KIND)
    meta.insert("schema", 1)
    tree = doc.get_tree("deck")
    tree.enable_fractional_index(0)
    root = tree.create()
    _fill(tree.get_meta(root).insert_container("deck", LoroMap()), spec["deck"])
    for at, slide in enumerate(spec["slides"]):
        _fill(tree.get_meta(tree.create_at(at, root)), slide)
    doc.commit()


def slide_node(doc: LoroDoc, identifier: str) -> Any:
    tree = doc.get_tree("deck")
    root = min(tree.roots, key=lambda node: (node.peer, node.counter))
    for node in tree.children(root):
        if tree.get_meta(node).get("id").value == identifier:
            return node
    raise KeyError(identifier)


class Running:
    """The decks server, listening on a port of its own for as long as the block lasts."""

    def __init__(self, directory: Path, state: Path | None = None) -> None:
        self.app = create_app(with_ui=False, decks_dir=directory, state_dir=state, user_name="Ada")
        self.server = uvicorn.Server(uvicorn.Config(self.app, host="127.0.0.1", port=0, log_level="warning"))
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def __enter__(self) -> "Running":
        self.thread.start()
        deadline = time.monotonic() + 10
        while not self.server.started:
            assert time.monotonic() < deadline, "the server did not start"
            time.sleep(0.02)
        port = self.server.servers[0].sockets[0].getsockname()[1]
        self.http = f"http://127.0.0.1:{port}"
        self.rooms = f"ws://127.0.0.1:{port}{SYNC_PREFIX}/ws"
        self.token = self.app.state.deck_rooms.token
        return self

    def __exit__(self, *exc: Any) -> None:
        # Stopping saves every room: the application's lifespan ends.
        self.server.should_exit = True
        self.thread.join(15)
        assert not self.thread.is_alive(), "the server did not stop"

    def client(self, user: dict[str, str], token: str | None = None) -> RoomClient:
        return RoomClient(self.rooms, DECK_KIND, "talks/hello", token=token or self.token, user=user, reconnect=False)


async def until(condition: Callable[[], Any], what: str, timeout: float = 10.0) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, f"never: {what}"
        await asyncio.sleep(0.02)


def run(scenario: Callable[[], Awaitable[None]]) -> None:
    asyncio.run(scenario())


def test_the_door_answers_what_the_cloud_answers(tmp_path: Path) -> None:
    DeckStore(tmp_path).put("talks", "hello", SPEC)
    api = TestClient(create_app(with_ui=False, decks_dir=tmp_path, user_name="Ada"))

    door = api.get(f"{SYNC_PREFIX}/deck/talks/hello")
    assert door.status_code == 200
    answer = door.json()
    assert set(answer) == {"endpoint", "kind", "token", "access"}
    assert answer["endpoint"] == f"{SYNC_PREFIX}/ws"
    assert (answer["kind"], answer["access"]) == ("deck", "update")
    assert answer["token"] == api.app.state.deck_rooms.token

    assert api.get(f"{SYNC_PREFIX}/deck/talks/nothing").status_code == 404
    assert api.get(f"{SYNC_PREFIX}/deck/../etc/passwd").status_code in (400, 404)

    said = api.get("/config").json()["collaboration"]
    assert said["door"] == SYNC_PREFIX
    assert said["identity"]["name"] == "Ada"


def test_who_the_person_is(monkeypatch: pytest.MonkeyPatch) -> None:
    ada = local_identity("Ada")
    assert ada["id"] == "local:Ada" and ada["name"] == "Ada"
    assert ada["color"] in IDENTITY_COLORS
    # The same at every start.
    assert local_identity("Ada") == ada
    monkeypatch.setenv("DATALAYER_DECKS_USER", "Grace")
    assert local_identity()["name"] == "Grace"
    monkeypatch.delenv("DATALAYER_DECKS_USER")
    assert local_identity()["name"]


def test_two_people_edit_one_deck_and_the_file_follows(tmp_path: Path) -> None:
    decks = DeckStore(tmp_path)
    decks.put("talks", "hello", SPEC)

    async def scenario() -> None:
        with Running(tmp_path) as server:
            ada = server.client(ADA)
            await ada.connect(timeout=10)
            await ada.wait_synced(timeout=10)
            # The server seeds nothing: the first person in does.
            assert deck_of(ada.doc) is None
            seed(ada.doc, SPEC)

            bob = server.client(BOB)
            await bob.connect(timeout=10)
            await bob.wait_synced(timeout=10)
            assert deck_of(bob.doc) == SPEC

            # An edit: a few letters of one text, not the slide.
            title = bob.doc.get_tree("deck").get_meta(slide_node(bob.doc, "s1")).get("title").container
            title.insert(5, ", world")
            bob.commit()
            await until(lambda: deck_of(ada.doc)["slides"][0]["title"] == "Hello, world", "the edit crossed")

            # A move: the last slide first.
            tree = ada.doc.get_tree("deck")
            tree.mov_to(slide_node(ada.doc, "s3"), 0, tree.roots[0])
            ada.commit()
            await until(
                lambda: [slide["id"] for slide in deck_of(bob.doc)["slides"]] == ["s3", "s1", "s2"],
                "the move crossed",
            )

            # Presence: where each is, told to the other.
            ada.set_presence({"slide": "s3"})
            bob.set_presence({"slide": "s1", "path": ["title"]})
            await until(lambda: len(ada.peers()) == 1 and len(bob.peers()) == 1, "presence crossed")
            (seen,) = ada.peers().values()
            assert seen["user"] == BOB and seen["kind"] == "deck"
            assert seen["selection"] == {"slide": "s1", "path": ["title"]}

            # The deck file follows the room, written by the server.
            await until(lambda: decks.get("talks/hello").spec == deck_of(ada.doc), "the file followed")
            assert decks.get("talks/hello").spec["slides"][1]["title"] == "Hello, world"
            await ada.close()
            await bob.close()

        # The file reads as any deck does, to what knows nothing of rooms.
        after = TestClient(create_app(with_ui=False, decks_dir=tmp_path)).get("/decks/talks/hello").json()["spec"]
        assert [slide["id"] for slide in after["slides"]] == ["s3", "s1", "s2"]
        assert (tmp_path / ".rooms" / "deck" / "talks" / "hello.loro").is_file()
        assert [record.id for record in DeckStore(tmp_path).list()] == ["talks/hello"]

        # A server started again holds the room: nobody seeds it twice.
        with Running(tmp_path) as server:
            again = server.client(ADA)
            await again.connect(timeout=10)
            await again.wait_synced(timeout=10)
            assert deck_of(again.doc) == decks.get("talks/hello").spec
            await again.close()

        # The file changed while nobody had the deck open: the file wins, the room starts empty.
        changed = {**SPEC, "deck": {**SPEC["deck"], "title": "Rewritten"}}
        decks.put("talks", "hello", changed)
        with Running(tmp_path) as server:
            fresh = server.client(ADA)
            await fresh.connect(timeout=10)
            await fresh.wait_synced(timeout=10)
            assert deck_of(fresh.doc) is None
            await fresh.close()
        assert decks.get("talks/hello").spec == changed

    run(scenario)


def test_a_state_directory_leaves_the_folder_with_its_deck_files_only(tmp_path: Path) -> None:
    folder, state = tmp_path / "decks", tmp_path / "state"
    decks = DeckStore(folder, state)
    decks.put("talks", "hello", SPEC)

    async def scenario() -> None:
        with Running(folder, state) as server:
            ada = server.client(ADA)
            await ada.connect(timeout=10)
            await ada.wait_synced(timeout=10)
            seed(ada.doc, SPEC)
            title = ada.doc.get_tree("deck").get_meta(slide_node(ada.doc, "s1")).get("title").container
            title.insert(5, ", world")
            ada.commit()
            await until(lambda: decks.get("talks/hello").spec["slides"][0]["title"] == "Hello, world", "the file followed")
            await ada.close()

    run(scenario)
    # A write again, more than a backup's interval is not needed: the first replacement is backed up.
    decks.put("talks", "hello", SPEC)
    # The folder holds the deck, and nothing the store or the rooms keep.
    assert sorted(path.relative_to(folder).as_posix() for path in folder.rglob("*")) == ["talks", "talks/hello.deck"]
    assert (state / ".rooms" / "deck" / "talks" / "hello.loro").is_file()
    # The lock is in neither: one place of the person's own, for every process on the folder.
    assert lock_path(folder).is_file() and folder not in lock_path(folder).parents
    assert not (state / ".decks.lock").exists()
    assert lock_path(folder) == lock_path(tmp_path / "state" / ".." / "decks")
    assert DeckStore(folder).state_directory == folder and lock_path(folder) != lock_path(state)
    assert decks.backups("talks/hello") and all(state in backup.parents for backup in decks.backups("talks/hello"))


def test_the_state_directory_is_named_by_the_environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert DeckStore(tmp_path).state_directory == tmp_path
    monkeypatch.setenv("DATALAYER_DECKS_STATE_DIR", str(tmp_path / "state"))
    assert DeckStore(tmp_path).state_directory == tmp_path / "state"
    assert DeckStore(tmp_path, tmp_path / "other").state_directory == tmp_path / "other"


def test_a_room_is_a_decks_and_asks_for_the_servers_token(tmp_path: Path) -> None:
    DeckStore(tmp_path).put("talks", "hello", SPEC)

    async def scenario() -> None:
        with Running(tmp_path) as server:
            with pytest.raises(RoomRefused):
                await server.client(ADA, token="not-the-token").connect(timeout=10)
            nowhere = RoomClient(server.rooms, DECK_KIND, "talks/nothing", token=server.token, reconnect=False)
            with pytest.raises(RoomRefused):
                await nowhere.connect(timeout=10)

    run(scenario)


def test_the_store_keeps_the_snapshot_and_the_file_together(tmp_path: Path) -> None:
    decks = DeckStore(tmp_path)
    decks.put("talks", "hello", SPEC)
    store = DeckRoomStore(decks)
    gone: list[str] = []
    store.on_gone = gone.append

    async def scenario() -> None:
        # Nothing kept, and nothing for the server to seed from.
        assert await store.load_snapshot(DECK_KIND, "talks/hello") is None
        assert await store.load_canonical(DECK_KIND, "talks/hello") is None

        await store.save_snapshot(DECK_KIND, "talks/hello", b"snapshot")
        assert await store.load_snapshot(DECK_KIND, "talks/hello") == b"snapshot"

        # The room writes its deck: the file says it, and the snapshot still stands.
        edited = {**SPEC, "deck": {**SPEC["deck"], "title": "Edited"}}
        await store.save_canonical(DECK_KIND, "talks/hello", edited)
        assert decks.get("talks/hello").spec == edited
        assert await store.load_snapshot(DECK_KIND, "talks/hello") == b"snapshot"

        # A room nobody seeded has no deck to write.
        await store.save_canonical(DECK_KIND, "talks/hello", None)
        assert decks.get("talks/hello").spec == edited

        # The file written by something else: kept aside when the room replaces it.
        outside = {**SPEC, "deck": {**SPEC["deck"], "title": "Outside"}}
        decks.put("talks", "hello", outside)
        assert await store.load_snapshot(DECK_KIND, "talks/hello") is None
        before = len(decks.backups("talks/hello"))
        await store.save_canonical(DECK_KIND, "talks/hello", edited)
        assert decks.get("talks/hello").spec == edited
        assert len(decks.backups("talks/hello")) == before + 1
        assert "Outside" in decks.backups("talks/hello")[-1].read_text(encoding="utf-8")

        # A deleted deck is not brought back, and the room is told.
        decks.delete("talks/hello")
        await store.save_canonical(DECK_KIND, "talks/hello", edited)
        assert gone == ["talks/hello"]
        assert [record.id for record in decks.list()] == []
        assert await store.load_snapshot(DECK_KIND, "talks/hello") is None

        with pytest.raises(ValueError):
            await store.save_snapshot(DECK_KIND, "../escape", b"x")

    run(scenario)


def test_two_seeds_of_one_room_read_as_one_deck() -> None:
    first, second = LoroDoc(), LoroDoc()
    first.peer_id, second.peer_id = 7, 3
    seed(first, SPEC)
    seed(second, {**SPEC, "deck": {**SPEC["deck"], "title": "The other"}})
    first.import_(_snapshot(second))
    second.import_(_snapshot(first))
    # Both read the same deck, whole: the one of the lowest peer. No slide twice.
    assert deck_of(first) == deck_of(second)
    assert deck_of(first)["deck"]["title"] == "The other"
    assert [slide["id"] for slide in deck_of(first)["slides"]] == ["s1", "s2", "s3"]


def _snapshot(doc: LoroDoc) -> bytes:
    from loro import ExportMode

    return doc.export(ExportMode.Snapshot())
