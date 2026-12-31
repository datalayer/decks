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
    """A stand-in for the Jupyter kernel `server` starts: nothing runs."""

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
    """``server`` starts its agent's sandbox on a stand-in kernel, not a Jupyter server."""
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
    assert "Location" in listed.output and str(tmp_path / "talks" / "hello.deck") in row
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
    for command in ("about", "new", "server", "ls", "show", "delete"):
        assert command in result.output


def test_serve_is_gone() -> None:
    """``server`` starts the decks; the old ``serve`` is no command at all."""
    result = runner.invoke(app, ["serve", "--no-ui", "--no-open"])
    assert result.exit_code != 0
    assert "No such command 'serve'" in result.output


def test_about_prints_the_version() -> None:
    from datalayer_decks import __version__

    about = runner.invoke(app, ["about"]).output
    assert __version__ in about
    assert "Datalayer Decks" in about and "Slide decks" in about and "decks server" in about


def test_server_loads_a_yaml_file_and_opens_its_deep_link(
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
        captured["mcp"] = TestClient(application).get("/config").json()["mcp_server"]
        captured["files"] = [toolset.description for toolset in application.state.mcp_host.declared_toolsets()]
        captured["options"] = options

    no_kernel(monkeypatch)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("reactor.host.run_reactor_host", run)
    stopped = _Kernel.stopped
    result = runner.invoke(app, ["server", str(deck), "--no-ui", "--no-open"])

    assert result.exit_code == 0, result.output
    # The agent's sandbox works in the folder `server` ran in, and stops with it.
    assert captured["sandbox"]["root"] == str(tmp_path.resolve())
    assert captured["sandbox"]["tools"] == ["execute_code"]
    assert "code sandbox: a Jupyter kernel in" in result.output
    # And an MCP server, with the file tools of the same folder.
    assert captured["mcp"]["url"] == "/mcp" and "write_file" in captured["mcp"]["tools"]
    assert captured["files"] == [
        f"List, read and write the files under {tmp_path.resolve()}.",
        # The decks toolset, on this server's rooms, for whoever asks for it.
        "Read and edit a collaborative slide deck with the people who have it open.",
    ]
    assert "The agent's MCP server: http://127.0.0.1:" in result.output
    # Off a terminal: one plain waiting line, then the sandbox's own line.
    waiting = result.output.index(f"Starting Jupyter in {tmp_path.resolve()}\u2026")
    assert waiting < result.output.index("code sandbox: a Jupyter kernel in")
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
    assert str(tmp_path / "talks" / "q3-review.deck") in made.output.replace("\n", "")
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


def test_new_refuses_a_file_named_yaml_and_names_the_deck_file(tmp_path: Path) -> None:
    refused = runner.invoke(app, ["new", str(tmp_path / "launch.yaml"), "--decks-dir", str(tmp_path)])
    assert refused.exit_code == 1 and "A deck file is named .deck" in refused.output
    assert list(tmp_path.iterdir()) == []


def test_new_writes_a_deck_file_and_refuses_an_existing_one(tmp_path: Path) -> None:
    import yaml

    path = tmp_path / "launch.deck"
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


def test_server_on_a_reachable_interface_is_refused_a_sandbox(monkeypatch: object) -> None:
    monkeypatch.setattr("reactor.host.run_reactor_host", lambda application, **options: None)
    result = runner.invoke(app, ["server", "--no-ui", "--no-open", "--host", "0.0.0.0"])
    assert result.exit_code == 1
    assert "loopback" in result.output
    assert "Starting Jupyter" not in result.output


class _RecordingConsole:
    """A rich console that keeps the status it shows, to see it start and stop."""

    @staticmethod
    def make(terminal: bool):
        import io

        from rich.console import Console

        class Recording(Console):
            shown: list = []

            def status(self, *args, **kwargs):  # type: ignore[override]
                status = super().status(*args, **kwargs)
                status.running = False
                start, stop = status.start, status.stop
                status.start = lambda: (start(), setattr(status, "running", True))[0]
                status.stop = lambda: (stop(), setattr(status, "running", False))[0]
                self.shown.append((kwargs.get("spinner"), status))
                return status

        return Recording(file=io.StringIO(), force_terminal=terminal, width=200)


def test_waiting_for_jupyter_on_a_terminal_runs_until_jupyter_is_ready(tmp_path: Path) -> None:
    from datalayer_decks.cli import WAITING_SPINNER, waiting_for_jupyter

    console = _RecordingConsole.make(terminal=True)
    with waiting_for_jupyter(tmp_path, console=console):
        # Jupyter is starting: the animated character runs beside the line.
        [(spinner, status)] = console.shown
        assert spinner == WAITING_SPINNER == "runner"
        assert status.running
    # Jupyter answered: the line is cleared.
    assert not status.running
    assert f"Starting Jupyter in {tmp_path}…" in console.file.getvalue()


def test_waiting_for_jupyter_stops_when_jupyter_does_not_start(tmp_path: Path) -> None:
    import pytest

    from datalayer_decks.cli import waiting_for_jupyter

    console = _RecordingConsole.make(terminal=True)
    with pytest.raises(RuntimeError):
        with waiting_for_jupyter(tmp_path, console=console):
            raise RuntimeError("Timed out waiting for Jupyter Server after 60s")
    [(_, status)] = console.shown
    assert not status.running


def test_waiting_for_jupyter_off_a_terminal_is_one_plain_line(tmp_path: Path) -> None:
    from datalayer_decks.cli import starting_jupyter_message, waiting_for_jupyter

    console = _RecordingConsole.make(terminal=False)
    with waiting_for_jupyter(tmp_path, console=console):
        pass
    assert console.shown == []
    assert console.file.getvalue() == f"Starting Jupyter in {tmp_path}…\n"
    assert starting_jupyter_message(tmp_path) == f"Starting Jupyter in {tmp_path}…"
