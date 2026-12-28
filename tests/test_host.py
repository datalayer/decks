# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The standalone host: only Decks, and its API on the same store."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from datalayer_decks.host import create_app
from datalayer_decks.rooms import local_identity


def test_the_plugin_is_registered_once_and_the_api_uses_its_store(tmp_path: Path) -> None:
    app = create_app(with_ui=False, decks_dir=tmp_path)
    platform = app.state.reactor
    names = [record["name"] for record in platform.list_plugins()]
    assert names == ["decks"]
    client = TestClient(app)
    created = client.post(
        "/decks",
        params={"collection": "t", "slug": "one"},
        content="deck:\n  title: One\nslides: []\n",
        headers={"content-type": "application/yaml"},
    )
    assert created.status_code == 201
    assert (tmp_path / "t" / "one.deck").is_file()
    assert [d["id"] for d in client.get("/decks").json()] == ["t/one"]
    assert client.get("/plugins/frontend-extensions").json() == []
    assert [record["name"] for record in platform.list_plugins()] == ["decks"]
    # The plugin the API answers for is the registered one, over the same directory.
    plugin = platform.implementation_of("decks")
    assert plugin is not None and Path(plugin.store.directory) == tmp_path


def test_the_host_says_what_it_was_started_with(tmp_path: Path, monkeypatch) -> None:
    """``/config`` is how the interface learns where its agent reaches the model."""
    monkeypatch.delenv("DATALAYER_AI_INFERENCE_URL", raising=False)
    # The rooms open decks are edited in: their door, and who the person here is in them.
    collaboration = {"door": "/api/spacer/v1/sync", "identity": local_identity("Ada")}
    bare = TestClient(create_app(with_ui=False, decks_dir=tmp_path, user_name="Ada"))
    assert bare.get("/config").json() == {
        "ai_inference_url": None,
        "sandbox": None,
        "mcp_server": None,
        "collaboration": collaboration,
    }

    monkeypatch.setenv("DATALAYER_AI_INFERENCE_URL", "https://inference.example")
    configured = TestClient(
        create_app(with_ui=False, decks_dir=tmp_path, user_name="Ada")
    )
    assert configured.get("/config").json() == {
        "ai_inference_url": "https://inference.example",
        "sandbox": None,
        "mcp_server": None,
        "collaboration": collaboration,
    }
    # An explicit URL wins over the environment.
    explicit = TestClient(
        create_app(with_ui=False, decks_dir=tmp_path, ai_inference_url="https://other.example")
    )
    assert explicit.get("/config").json()["ai_inference_url"] == "https://other.example"


def test_the_agents_code_sandbox_is_described_and_served(tmp_path: Path) -> None:
    """``server`` hands the host a started sandbox: ``/config`` says it, ``/sandbox`` runs it."""
    from types import SimpleNamespace

    from reactor.sandbox import LocalCodeSandbox

    class Kernel:
        def start(self) -> None: ...

        def stop(self) -> None: ...

        def run_code(self, code: str, timeout: float) -> SimpleNamespace:
            return SimpleNamespace(
                execution_ok=True, execution_error=None, code_error=None, interrupted=False,
                success=True, stdout="talk.yaml\n", stderr="", results=[],
            )

    sandbox = LocalCodeSandbox(tmp_path, factory=lambda root: Kernel()).start()
    client = TestClient(create_app(with_ui=False, decks_dir=tmp_path, sandbox=sandbox), base_url="http://127.0.0.1:8797")
    assert client.get("/config").json()["sandbox"] == {
        "url": "/sandbox",
        "variant": "jupyter-server",
        "root": str(tmp_path.resolve()),
        "tools": ["execute_code"],
    }
    ran = client.post("/sandbox/execute", json={"code": "import os; print(*os.listdir())"})
    assert ran.status_code == 200 and ran.json()["stdout"] == "talk.yaml\n"
