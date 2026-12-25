# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The decks API over a directory: create, list, read, replace, delete, refuse."""

from __future__ import annotations

from pathlib import Path

import yaml
from fastapi.testclient import TestClient

from datalayer_decks import create_app
from datalayer_decks.storage import DeckStore

SPEC = {"deck": {"title": "Hello", "template": "datalayer"}, "slides": [{"type": "title", "title": "Hello"}]}


YAML = {"content-type": "application/yaml"}


def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(with_ui=False, decks_dir=tmp_path))


def as_yaml(spec: object) -> str:
    return yaml.safe_dump(spec, sort_keys=False, allow_unicode=True)


def test_a_deck_round_trips(tmp_path: Path) -> None:
    api = client(tmp_path)
    created = api.post("/decks", params={"collection": "talks", "slug": "hello"}, content=as_yaml(SPEC), headers=YAML)
    assert created.status_code == 201
    assert created.json()["id"] == "talks/hello"
    assert (tmp_path / "talks" / "hello.deck").is_file()

    assert [d["id"] for d in api.get("/decks").json()] == ["talks/hello"]
    assert api.get("/decks/talks/hello").json()["spec"] == SPEC

    changed = {**SPEC, "deck": {**SPEC["deck"], "title": "Hello again"}}
    assert api.put("/decks/talks/hello", content=as_yaml(changed), headers=YAML).status_code == 200
    assert api.get("/decks/talks/hello").json()["spec"]["deck"]["title"] == "Hello again"

    assert api.delete("/decks/talks/hello").status_code == 204
    assert api.get("/decks/talks/hello").status_code == 404


def test_a_standalone_deck_has_a_flat_address(tmp_path: Path) -> None:
    api = client(tmp_path)
    api.post("/decks", params={"slug": "investors"}, content=as_yaml(SPEC), headers=YAML)
    assert (tmp_path / "investors.deck").is_file()
    assert api.get("/decks/investors").json()["collection"] == ""


def test_ids_cannot_leave_the_directory(tmp_path: Path) -> None:
    api = client(tmp_path)
    assert api.get("/decks/../etc/passwd").status_code in (400, 404)
    assert api.post("/decks", params={"slug": "../escape"}, content=as_yaml(SPEC), headers=YAML).status_code == 400
    assert api.post("/decks", params={"collection": "a/b", "slug": "x"}, content=as_yaml(SPEC), headers=YAML).status_code == 400
    assert not (tmp_path.parent / "escape.deck").exists()


def test_a_deck_is_written_as_yaml_and_stored_as_sent(tmp_path: Path) -> None:
    api = client(tmp_path)
    for media_type in ("application/yaml; charset=utf-8", "application/x-yaml", "text/yaml"):
        sent = api.post("/decks", params={"slug": "typed"}, content=as_yaml(SPEC), headers={"content-type": media_type})
        assert sent.status_code == 201, media_type
        assert sent.json()["spec"] == SPEC
        assert api.delete("/decks/typed").status_code == 204
    api.post("/decks", params={"collection": "talks", "slug": "hello"}, content=as_yaml(SPEC), headers=YAML)
    assert yaml.safe_load((tmp_path / "talks" / "hello.deck").read_text()) == SPEC


def test_a_deck_sent_as_anything_but_yaml_is_refused(tmp_path: Path) -> None:
    api = client(tmp_path)
    as_json = api.post("/decks", json={"collection": "talks", "slug": "hello", "spec": SPEC})
    assert as_json.status_code == 415
    assert as_json.json()["detail"] == "A deck is sent as YAML (Content-Type: application/yaml)."
    bare = api.post("/decks", params={"slug": "hello"}, content=as_yaml(SPEC))
    assert bare.status_code == 415
    api.post("/decks", params={"slug": "hello"}, content=as_yaml(SPEC), headers=YAML)
    put_json = api.put("/decks/hello", json=SPEC)
    assert put_json.status_code == 415
    assert api.get("/decks/hello").json()["spec"] == SPEC
    assert [d["id"] for d in api.get("/decks").json()] == ["hello"]


def test_yaml_that_is_not_a_deck_is_refused_saying_why(tmp_path: Path) -> None:
    api = client(tmp_path)
    broken = api.post("/decks", params={"slug": "x"}, content="deck: [unclosed\n", headers=YAML)
    assert broken.status_code == 400
    assert broken.json()["detail"].startswith("Not a deck: Not YAML (line ")
    no_slides = api.post("/decks", params={"slug": "x"}, content=as_yaml({"deck": {"title": "T"}}), headers=YAML)
    assert no_slides.status_code == 400
    assert "slides" in no_slides.json()["detail"]
    a_list = api.post("/decks", params={"slug": "x"}, content="- one\n- two\n", headers=YAML)
    assert a_list.status_code == 400
    no_slug = api.post("/decks", content=as_yaml(SPEC), headers=YAML)
    assert no_slug.status_code == 400 and "?slug=" in no_slug.json()["detail"]
    assert api.get("/decks").json() == []
    api.post("/decks", params={"slug": "kept"}, content=as_yaml(SPEC), headers=YAML)
    assert api.put("/decks/kept", content="slides: []\n", headers=YAML).status_code == 400
    assert api.get("/decks/kept").json()["spec"] == SPEC


def test_the_reactor_lists_the_decks_plugin(tmp_path: Path) -> None:
    api = client(tmp_path)
    names = [p["name"] for p in api.get("/plugins").json()]
    assert "decks" in names


def test_a_put_to_another_address_moves_the_deck(tmp_path: Path) -> None:
    client = globals()['client'](tmp_path)
    client.post(
        "/decks",
        params={"collection": "talks", "slug": "old"},
        content=as_yaml({"deck": {"title": "T"}, "slides": []}),
        headers=YAML,
    )
    moved = client.put(
        "/decks/talks/old",
        params={"collection": "archive", "slug": "new"},
        content=as_yaml({"deck": {"title": "T, renamed"}, "slides": []}),
        headers=YAML,
    )
    assert moved.status_code == 200 and moved.json()["id"] == "archive/new"
    assert not (tmp_path / "talks" / "old.deck").exists()
    assert (tmp_path / "archive" / "new.deck").is_file()
    assert client.get("/decks/talks/old").status_code == 404
    assert [d["id"] for d in client.get("/decks").json()] == ["archive/new"]


def test_a_browser_gets_the_interface_at_a_deck_address(tmp_path: Path) -> None:
    from fastapi import FastAPI

    from datalayer_decks.api import build_decks_router

    index = tmp_path / "ui" / "index.html"
    index.parent.mkdir()
    index.write_text("<!doctype html><title>Decks</title>")
    store = DeckStore(tmp_path / "store")
    store.put("talks", "q2", {"deck": {"title": "Q2"}, "slides": []})
    app = FastAPI()
    app.include_router(build_decks_router(store, index))
    client = TestClient(app)
    html = {"accept": "text/html,application/xhtml+xml,*/*;q=0.8"}
    # The print view, and a deep link, are the interface's business.
    assert client.get("/decks/talks/q2/print?theme=matrix&mode=dark", headers=html).text.startswith("<!doctype html>")
    page = client.get("/decks/talks/q2", headers=html)
    assert page.headers["content-type"].startswith("text/html")
    # One address, two answers: a cache must not hand the page to the app's fetch for the JSON.
    assert page.headers["vary"] == "Accept" and page.headers["cache-control"] == "no-cache"
    assert client.get("/decks/talks/q2", headers={"accept": "application/json"}).headers["vary"] == "Accept"
    # A client fetching JSON still gets the deck, and a missing one a 404.
    assert client.get("/decks/talks/q2", headers={"accept": "application/json"}).json()["id"] == "talks/q2"
    assert client.get("/decks/talks/q2").json()["id"] == "talks/q2"
    assert client.get("/decks/talks/nope").status_code == 404
    # Without an interface the API answers as before, whoever asks.
    bare = TestClient(FastAPI()); bare.app.include_router(build_decks_router(store))
    assert bare.get("/decks/talks/q2", headers=html).json()["id"] == "talks/q2"
