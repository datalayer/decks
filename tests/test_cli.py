# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The ``decks`` command group, on its own and as a Datalayer CLI plugin."""

from __future__ import annotations

import json
from pathlib import Path

import typer
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from datalayer_decks.cli import app, plugin
from datalayer_decks.storage import DeckStore

runner = CliRunner()
SPEC = {"deck": {"title": "Hello"}, "slides": [{"type": "title", "title": "Hi"}]}


class _Kernel:
    """A stand-in for the Jupyter kernel `serve` starts: nothing runs."""

    stopped = 0

    def start(self) -> None: ...

    def stop(self) -> None:
        _Kernel.stopped += 1

    def run_code(self, code: str, timeout: float) -> object:
        from types import SimpleNamespace

        return SimpleNamespace(
            execution_ok=True, execution_error=None, code_error=None, interrupted=False,
            success=True, stdout="", stderr="", results=[],
        )


def no_kernel(monkeypatch) -> None:
    """``serve`` starts its agent's sandbox on a stand-in kernel, not a Jupyter server."""
    import reactor.sandbox as sandbox

    real = sandbox.start_local_sandbox
    monkeypatch.setattr(
        sandbox,
        "start_local_sandbox",
        lambda root, *, host, factory=None: real(root, host=host, factory=lambda _root: _Kernel()),
    )


def test_list_show_delete(tmp_path: Path) -> None:
    store = DeckStore(tmp_path)
    store.put("talks", "hello", SPEC)
    listed = runner.invoke(app, ["ls", "--decks-dir", str(tmp_path)], env={"COLUMNS": "400"})
    assert listed.exit_code == 0, listed.output
    row = next(line for line in listed.output.splitlines() if "talks/hello" in line)
    assert row.split()[:3] == ["talks/hello", "1", "Hello"]
    assert "Location" in listed.output and str(tmp_path / "talks" / "hello.json") in row
    as_json = runner.invoke(app, ["ls", "--decks-dir", str(tmp_path), "--json"])
    assert json.loads(as_json.output)[0]["id"] == "talks/hello"
    shown = runner.invoke(app, ["show", "talks/hello", "--decks-dir", str(tmp_path)])
    assert json.loads(shown.output)["spec"] == SPEC
    missing = runner.invoke(app, ["show", "nope", "--decks-dir", str(tmp_path)])
    assert missing.exit_code == 1
    deleted = runner.invoke(app, ["delete", "talks/hello", "--decks-dir", str(tmp_path), "--yes"])
    assert deleted.exit_code == 0 and store.list() == []


def test_the_plugin_adds_the_group_to_a_host_cli() -> None:
    manifest, extension = plugin()
    assert manifest.name == "decks"
    host = typer.Typer()
    extension.provide_cli(host)
    result = runner.invoke(host, ["decks", "--help"])
    assert result.exit_code == 0
    for command in ("about", "new", "serve", "ls", "show", "delete"):
        assert command in result.output


def test_about_prints_the_version() -> None:
    from datalayer_decks import __version__

    about = runner.invoke(app, ["about"]).output
    assert __version__ in about
    assert "Datalayer Decks" in about and "Slide decks" in about and "decks serve" in about


def test_serve_loads_a_yaml_file_and_opens_its_deep_link(
    tmp_path: Path, monkeypatch: object
) -> None:
    deck = tmp_path / "My Welcome.yaml"
    deck.write_text(
        """deck:\n  title: Welcome\n  template: datalayer\nslides:\n  - type: title\n    title: Hello\n"""
    )
    captured: dict[str, object] = {}

    def run(application: object, **options: object) -> None:
        captured["decks"] = TestClient(application).get("/decks").json()
        captured["sandbox"] = TestClient(application).get("/config").json()["sandbox"]
        captured["options"] = options

    no_kernel(monkeypatch)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("reactor.host.run_reactor_host", run)
    stopped = _Kernel.stopped
    result = runner.invoke(app, ["serve", str(deck), "--no-ui", "--no-open"])

    assert result.exit_code == 0, result.output
    # The agent's sandbox works in the folder `serve` ran in, and stops with it.
    assert captured["sandbox"]["root"] == str(tmp_path.resolve())
    assert captured["sandbox"]["tools"] == ["execute_code"]
    assert "code sandbox: a Jupyter kernel in" in result.output
    assert _Kernel.stopped == stopped + 1
    records = captured["decks"]
    assert isinstance(records, list)
    assert records[0]["id"] == "local/my-welcome"
    assert records[0]["spec"]["deck"]["title"] == "Welcome"
    assert "http://127.0.0.1:8797/decks/local/my-welcome" in result.output


def test_every_description_keeps_the_house_style() -> None:
    # The line a listing shows beside a command, as the Datalayer CLI lists
    # this package's: one sentence ending with a period, a capital, short
    # enough not to wrap, not opening with the command's own name.
    from reactor.cli import help_style_violations

    host = typer.Typer(name="datalayer")
    host.command("other", help="Do the other thing.")(lambda: None)
    host.add_typer(app)

    assert help_style_violations(host) == []


def test_pdf_prints_in_the_theme_asked_else_the_decks_own() -> None:
    from datalayer_decks.cli import _print_query

    deck = {"deck": {"title": "T", "theme": "metal", "colorMode": "dark"}}
    assert _print_query(deck, None, None) == "theme=metal&mode=dark"
    assert _print_query(deck, "datalayer", "light") == "theme=datalayer&mode=light"
    assert _print_query({"deck": {"title": "T"}}, None, None) == "mode=light"


def test_pdf_is_a_command_of_the_group() -> None:
    import re

    result = CliRunner().invoke(app, ["pdf", "--help"])
    assert result.exit_code == 0
    # Rich styles the help in a colour terminal (CI): its escape codes split an option's name.
    plain = re.sub(r"\x1b\[[0-9;]*m", "", result.output)
    assert "--max-pages" in plain
    assert CliRunner().invoke(app, ["collage", "--help"]).exit_code == 0


def test_collage_fills_the_smallest_square_unless_told() -> None:
    from datalayer_decks.cli import _collage_columns

    assert _collage_columns(10, None) == 4
    assert _collage_columns(9, None) == 3
    assert _collage_columns(1, None) == 1
    assert _collage_columns(10, 5) == 5


def test_new_stores_the_starter_deck_new_deck_makes(tmp_path: Path) -> None:
    made = runner.invoke(app, ["new", "talks/q3-review", "--decks-dir", str(tmp_path)])
    assert made.exit_code == 0, made.output
    assert str(tmp_path / "talks" / "q3-review.json") in made.output.replace("\n", "")
    spec = DeckStore(tmp_path).get("talks/q3-review").spec
    assert spec["deck"]["title"] == "Q3 review"
    # The deck New deck makes in the interface: its tour, the title said, notes on every slide.
    assert [slide["type"] for slide in spec["slides"]] == [
        "title", "section", "bullets", "metrics", "chart", "mermaid", "timeline", "statement", "closing",
    ]
    assert spec["slides"][0]["title"] == "Q3 review" and all(slide["notes"] for slide in spec["slides"])
    assert "Welcome to Q3 review." in spec["slides"][0]["notes"]
    assert "{title}" not in json.dumps(spec)
    again = runner.invoke(app, ["new", "talks/q3-review", "--decks-dir", str(tmp_path)])
    assert again.exit_code == 1
    bad = runner.invoke(app, ["new", "Not An Id", "--decks-dir", str(tmp_path)])
    assert bad.exit_code == 1


def test_new_writes_a_yaml_file_and_refuses_an_existing_one(tmp_path: Path) -> None:
    import yaml

    path = tmp_path / "launch.yaml"
    made = runner.invoke(app, ["new", str(path), "--title", "Launch day", "--subtitle", "For the board", "--template", "brand"])
    assert made.exit_code == 0, made.output
    written = yaml.safe_load(path.read_text())
    assert written["deck"]["title"] == "Launch day" and written["deck"]["template"] == "brand"
    assert written["deck"]["subtitle"] == written["slides"][0]["subtitle"] == "For the board"
    assert runner.invoke(app, ["new", str(path)]).exit_code == 1


def test_about_lists_new() -> None:
    assert "decks new DECK" in runner.invoke(app, ["about"]).output


def test_the_starter_deck_is_the_one_the_interface_declares() -> None:
    """``datalayer_decks/starter_deck.json`` is the copy of ``src/plugin/starterDeck.json``."""
    root = Path(__file__).resolve().parents[1]
    copy = json.loads((root / "datalayer_decks" / "starter_deck.json").read_text())
    assert copy == json.loads((root / "src" / "plugin" / "starterDeck.json").read_text())


def test_serve_on_a_reachable_interface_is_refused_a_sandbox(monkeypatch: object) -> None:
    monkeypatch.setattr("reactor.host.run_reactor_host", lambda application, **options: None)
    result = runner.invoke(app, ["serve", "--no-ui", "--no-open", "--host", "0.0.0.0"])
    assert result.exit_code == 1
    assert "loopback" in result.output
