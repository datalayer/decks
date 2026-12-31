# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""``datalayer decks``: the decks command group, and the ``decks`` script.

Two doors to the same commands. Installed beside the Datalayer CLI, this
distribution advertises a plugin under the ``datalayer.cli`` entry-point group
and the ``datalayer`` command gains a ``decks`` group — nobody has to know
which package a feature ships in. On its own, ``decks`` runs the
same group.

    datalayer decks server          # the API and the interface, one origin
    datalayer decks server talk.deck  # load and open one deck file
    datalayer decks pdf talk.deck    # the deck's print view saved as talk.pdf
    datalayer decks collage talk.deck  # every slide on one page: talk-collage.png and .pdf
    datalayer decks pptx talk.deck   # one picture a slide, with its notes: talk.pptx
    datalayer decks from-pptx talk.pptx  # a PowerPoint file read into talk.deck
    datalayer decks ls             # what the store holds
    datalayer decks repair         # .yaml and JSON decks made .deck files, every deck checked
    datalayer decks show <id>
    datalayer decks delete <id>
"""

from __future__ import annotations

import io
import json
import os
import re
import socket
import tempfile
import threading
import time
import webbrowser
from contextlib import contextmanager, nullcontext
from pathlib import Path
from typing import TYPE_CHECKING, Any, Iterator, Optional
from urllib.parse import urlencode

import typer
import yaml
from reactor import PluginManifest

from .__version__ import __version__
from .storage import (
    DECK_SUFFIX,
    EARLIER_SUFFIXES,
    STATE_DIR_VARIABLE,
    DeckNotFound,
    DeckStore,
    InvalidDeckId,
    split_id,
)

if TYPE_CHECKING:
    from rich.console import Console

app = typer.Typer(
    name="decks",
    help="Serve, list and look at presentations described as data.",
    no_args_is_help=True,
)

DEFAULT_PORT = 8797
_SLUG_CHARACTER = re.compile(r"[^a-z0-9._-]+")


def _store(decks_dir: Optional[Path]) -> DeckStore:
    return DeckStore(decks_dir)


def _load_deck(path: Path) -> dict[str, Any]:
    """Read a deck file, whatever its name: YAML (or JSON, which is YAML); reject obvious mistakes."""
    try:
        value = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as error:
        raise ValueError(f"Could not read {path}: {error}") from error
    if not isinstance(value, dict):
        raise ValueError("A deck file must contain a mapping at its top level.")
    metadata = value.get("deck")
    if not isinstance(metadata, dict) or not metadata.get("title"):
        raise ValueError("A deck file needs `deck.title`.")
    if not isinstance(value.get("slides"), list) or not value["slides"]:
        raise ValueError("A deck file needs a non-empty `slides` list.")
    return value


def _file_slug(path: Path) -> str:
    """Turn a filename into the same conservative address the store accepts."""
    slug = _SLUG_CHARACTER.sub("-", path.stem.lower()).strip("-._")
    return (slug or "deck")[:64]


#: The animated character that runs beside the line while Jupyter starts.
WAITING_SPINNER = "runner"


def starting_jupyter_message(folder: Path) -> str:
    """The line shown while Jupyter starts, naming the folder its kernel runs in."""
    return f"Starting Jupyter in {folder}…"


@contextmanager
def waiting_for_jupyter(folder: Path, console: Optional["Console"] = None) -> Iterator[None]:
    """Show that Jupyter is starting until the block ends.

    On a terminal, an animated character runs beside the line, which is
    cleared once Jupyter answers (or fails); elsewhere (a pipe, a log, CI)
    the line is printed once, plain.
    """
    from rich.console import Console

    console = console or Console(stderr=True)
    message = starting_jupyter_message(folder)
    if not console.is_terminal:
        console.print(message, highlight=False, markup=False, soft_wrap=True)
        yield
        return
    with console.status(message, spinner=WAITING_SPINNER):
        yield


@contextmanager
def _serving_sandbox(host: str) -> Iterator[Any]:
    """The agent's code sandbox for as long as the command serves, its start waited for.

    ``reactor.sandbox.serving_sandbox`` with :func:`waiting_for_jupyter`
    around the start only: the sandbox's ready line is printed once the
    waiting line is cleared, since a line printed while the animation runs
    is erased with it. Jupyter that does not answer within reactor's
    ``STARTUP_TIMEOUT`` ends the command with the reason (exit code 1), as
    does an interface refused a sandbox (then without the waiting line).
    """
    from reactor.sandbox import SANDBOX_TOOLS, SandboxUnavailable, is_loopback, start_local_sandbox

    folder = Path.cwd().resolve()
    try:
        with waiting_for_jupyter(folder) if is_loopback(host) else nullcontext():
            sandbox = start_local_sandbox(folder, host=host)
    except SandboxUnavailable as error:
        typer.secho(str(error), fg=typer.colors.RED, err=True)
        raise typer.Exit(1) from error
    typer.secho(
        f"The agent's code sandbox: a Jupyter kernel in {sandbox.root} (tools: {', '.join(SANDBOX_TOOLS)})",
        fg=typer.colors.GREEN,
        err=True,
    )
    try:
        yield sandbox
    finally:
        sandbox.stop()


@app.command()
def server(
    deck: Optional[Path] = typer.Argument(
        None,
        exists=True,
        dir_okay=False,
        readable=True,
        resolve_path=True,
        help="A .deck file to serve directly.",
    ),
    port: int = typer.Option(DEFAULT_PORT, help="Port to listen on."),
    host: str = typer.Option("127.0.0.1", help="Interface to bind."),
    decks_dir: Optional[Path] = typer.Option(
        None, "--decks-dir", help="Where decks are stored (else $DATALAYER_DECKS_DIR, else ~/.datalayer/decks)."
    ),
    state_dir: Optional[Path] = typer.Option(
        None,
        "--state-dir",
        help="Where the lock, the backups and the rooms are kept (else $DATALAYER_DECKS_STATE_DIR, else with the decks).",
    ),
    ui: bool = typer.Option(True, "--ui/--no-ui", help="Serve the built interface at /."),
    open_browser: bool = typer.Option(True, "--open/--no-open", help="Open the interface in a browser."),
    reload: bool = typer.Option(False, "--reload", help="Reload on code changes (development)."),
    name: Optional[str] = typer.Option(
        None,
        "--name",
        help="Who you are for the others on a deck (else $DATALAYER_DECKS_USER, else your user name).",
    ),
) -> None:
    """Serve the decks API and interface, optionally opening one deck file.

    A deck open in two browsers is edited in both at once: whoever can reach
    this server joins. It listens on this machine only unless --host says
    otherwise.

    The agent beside the decks gets a code sandbox: a Jupyter kernel on this
    machine, working in the folder the command runs in; and an MCP
    server at /mcp whose tools list, read and write the files of that folder.
    """
    from reactor.host import run_reactor_host
    from reactor_mcp_server import local_mcp_line

    from .host import create_app, ui_directory

    if ui and ui_directory() is None:
        typer.secho(
            "The interface has not been built: only the API will be served.\n"
            "Build it with `npm run build --prefix app` (or `make build-app`) in the "
            "datalayer_decks checkout, or install the wheel, which carries it.",
            fg=typer.colors.YELLOW,
            err=True,
        )
        ui = False

    specification: dict[str, Any] | None = None
    if deck is not None:
        try:
            specification = _load_deck(deck)
        except ValueError as error:
            raise typer.BadParameter(str(error), param_hint="DECK") from error

    # A directly served file is copied to an ephemeral store unless the caller
    # explicitly chose a persistent one. This keeps `server talk.deck` from
    # quietly modifying ~/.datalayer/decks.
    temporary: tempfile.TemporaryDirectory[str] | None = None
    selected_dir = decks_dir
    if specification is not None and selected_dir is None:
        temporary = tempfile.TemporaryDirectory(prefix="datalayer-decks-")
        selected_dir = Path(temporary.name)

    old_directory = os.environ.get("DATALAYER_DECKS_DIR")
    # Every store of this command keeps its state in the one place: the environment names it.
    old_state = os.environ.get(STATE_DIR_VARIABLE)
    if state_dir is not None:
        os.environ[STATE_DIR_VARIABLE] = str(state_dir)
    try:
        if specification is not None:
            assert selected_dir is not None
            slug = _file_slug(deck)
            DeckStore(selected_dir).put("local", slug, specification)
        path = f"decks/local/{slug}" if specification is not None else ""
        url = f"http://{host}:{port}/{path}"
        # Before the host listens: a sandbox that cannot start ends the command.
        with _serving_sandbox(host) as sandbox:
            # The agent's MCP server works in the sandbox's folder: loopback only, as it.
            application = create_app(
                with_ui=ui,
                decks_dir=selected_dir,
                sandbox=sandbox,
                files_root=sandbox.root,
                user_name=name,
                # Where the `decks` toolset joins this server's rooms: on this machine.
                origin=f"http://{host}:{port}",
            )
            typer.secho(local_mcp_line(application.state.mcp_host, f"http://{host}:{port}"), fg=typer.colors.GREEN, err=True)
            unrepaired = DeckStore(selected_dir).earlier_decks()
            if unrepaired:
                typer.secho(
                    f"{len(unrepaired)} deck(s) stored as .yaml or JSON are not listed: "
                    "`datalayer decks repair` makes them .deck files.",
                    fg=typer.colors.YELLOW,
                    err=True,
                )
            typer.secho(f"Datalayer Decks on {url}", fg=typer.colors.GREEN, err=True)
            if open_browser and ui:
                # Best effort, and only once the server is about to listen. A headless
                # machine simply has no browser to open.
                try:
                    webbrowser.open(url)
                except Exception:  # noqa: BLE001
                    pass
            run_reactor_host(application, host=host, port=port, reload=reload)
    finally:
        if old_directory is None:
            os.environ.pop("DATALAYER_DECKS_DIR", None)
        else:
            os.environ["DATALAYER_DECKS_DIR"] = old_directory
        if old_state is None:
            os.environ.pop(STATE_DIR_VARIABLE, None)
        else:
            os.environ[STATE_DIR_VARIABLE] = old_state
        if temporary is not None:
            temporary.cleanup()


def _print_query(specification: dict[str, Any], theme: Optional[str], mode: Optional[str]) -> str:
    """The print view's query: the theme and colour mode asked, else the deck's own."""
    metadata = specification.get("deck") or {}
    chosen = {
        "theme": theme or metadata.get("theme"),
        "mode": mode or metadata.get("colorMode") or "light",
    }
    return urlencode({key: value for key, value in chosen.items() if value})


def _pdf_pages(path: Path) -> int:
    """The number of pages of a PDF, counted from its page objects."""
    return len(re.findall(rb"/Type\s*/Page[^s]", path.read_bytes()))


@contextmanager
def _print_view(
    deck: Path, theme: Optional[str], mode: Optional[str], wait: float, scale: float = 1.0
) -> Iterator[Any]:
    """A headless Chromium page on the deck's print view, served on a free local port."""
    import uvicorn

    from .host import create_app, ui_directory

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as error:
        raise typer.BadParameter(
            "Playwright is needed: pip install 'datalayer_decks[pdf]' && playwright install chromium"
        ) from error
    if ui_directory() is None:
        raise typer.BadParameter(
            "The interface has not been built: build it with `make build-app` in the "
            "datalayer_decks checkout, or install the wheel, which carries it."
        )
    try:
        specification = _load_deck(deck)
    except ValueError as error:
        raise typer.BadParameter(str(error), param_hint="DECK") from error

    slug = _file_slug(deck)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    old_directory = os.environ.get("DATALAYER_DECKS_DIR")
    with tempfile.TemporaryDirectory(prefix="datalayer-decks-print-") as directory:
        try:
            DeckStore(Path(directory)).put("local", slug, specification)
            application = create_app(with_ui=True, decks_dir=Path(directory))
            server = uvicorn.Server(uvicorn.Config(application, host="127.0.0.1", port=port, log_level="warning"))
            thread = threading.Thread(target=server.run, daemon=True)
            thread.start()
            deadline = time.time() + 30
            while not server.started:
                if time.time() > deadline or not thread.is_alive():
                    raise typer.Exit(code=1)
                time.sleep(0.1)
            url = f"http://127.0.0.1:{port}/decks/local/{slug}/print?{_print_query(specification, theme, mode)}"
            try:
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch()
                    page = browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=scale)
                    # The print view opens the browser's print dialog once ready: not here.
                    page.add_init_script("window.print = () => {}")
                    page.goto(url, wait_until="networkidle")
                    page.wait_for_selector(".reveal .slides section", timeout=60_000)
                    page.wait_for_timeout(wait * 1000)
                    yield page
                    browser.close()
            finally:
                server.should_exit = True
                thread.join(timeout=10)
        finally:
            if old_directory is None:
                os.environ.pop("DATALAYER_DECKS_DIR", None)
            else:
                os.environ["DATALAYER_DECKS_DIR"] = old_directory


_DECK_ARGUMENT = typer.Argument(..., exists=True, dir_okay=False, readable=True, resolve_path=True, help="The YAML deck.")
_THEME_OPTION = typer.Option(None, help="Theme variant (else the deck's `theme`), e.g. metal.")
_MODE_OPTION = typer.Option(None, help="Colour mode: light or dark (else the deck's `colorMode`, else light).")
_WAIT_OPTION = typer.Option(4.0, help="Seconds to let diagrams and fonts draw before capturing.")


@app.command()
def pdf(
    deck: Path = _DECK_ARGUMENT,
    output: Optional[Path] = typer.Option(
        None, "--output", "-o", help="The PDF to write (else the deck's name with .pdf, beside it)."
    ),
    theme: Optional[str] = _THEME_OPTION,
    mode: Optional[str] = _MODE_OPTION,
    max_pages: Optional[int] = typer.Option(
        None, "--max-pages", help="Fail when the PDF has more pages than this (a slide that overflows adds one)."
    ),
    wait: float = _WAIT_OPTION,
) -> None:
    """Export a YAML deck to PDF: its print view, one slide a page, in headless Chromium.

    Needs the pdf extra: pip install 'datalayer_decks[pdf]' && playwright install chromium.
    """
    target = (output or deck.with_suffix(".pdf")).resolve()
    with _print_view(deck, theme, mode, wait) as page:
        page.pdf(path=str(target), prefer_css_page_size=True, print_background=True)
    pages = _pdf_pages(target)
    typer.echo(f"{target}: {pages} pages")
    if max_pages is not None and pages > max_pages:
        typer.secho(f"Over the limit of {max_pages} pages.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1)


def _collage_columns(count: int, columns: Optional[int]) -> int:
    """The grid's width: the columns asked, else the smallest square that holds every slide."""
    if columns is not None:
        if columns < 1:
            raise typer.BadParameter("--columns must be at least 1.")
        return columns
    width = 1
    while width * width < count:
        width += 1
    return width


@app.command()
def collage(
    deck: Path = _DECK_ARGUMENT,
    png: Optional[Path] = typer.Option(None, "--png", help="The PNG to write (else <deck>-collage.png, beside it)."),
    pdf_path: Optional[Path] = typer.Option(
        None, "--pdf", help="The one-page PDF to write (else <deck>-collage.pdf, beside it)."
    ),
    columns: Optional[int] = typer.Option(None, help="Slides per row (else the smallest square grid)."),
    gap: int = typer.Option(32, help="Pixels between slides and around them."),
    scale: float = typer.Option(1.0, help="Device pixel ratio of each slide's capture (2 for a sharper collage)."),
    theme: Optional[str] = _THEME_OPTION,
    mode: Optional[str] = _MODE_OPTION,
    wait: float = _WAIT_OPTION,
) -> None:
    """Every slide of a YAML deck on one page: a PNG and a one-page PDF, in a grid.

    Needs the pdf extra: pip install 'datalayer_decks[pdf]' && playwright install chromium.
    """
    try:
        from PIL import Image
    except ImportError as error:
        raise typer.BadParameter("Pillow is needed: pip install 'datalayer_decks[pdf]'") from error

    stem = deck.with_suffix("")
    png_target = (png or Path(f"{stem}-collage.png")).resolve()
    pdf_target = (pdf_path or Path(f"{stem}-collage.pdf")).resolve()
    with _print_view(deck, theme, mode, wait, scale) as page:
        slides = page.query_selector_all(".pdf-page") or page.query_selector_all(".reveal .slides section")
        if not slides:
            raise typer.BadParameter("The print view drew no slide.", param_hint="DECK")
        shots = [Image.open(io.BytesIO(slide.screenshot())).convert("RGB") for slide in slides]
    width = max(shot.width for shot in shots)
    height = max(shot.height for shot in shots)
    across = _collage_columns(len(shots), columns)
    down = -(-len(shots) // across)
    sheet = Image.new("RGB", (across * width + (across + 1) * gap, down * height + (down + 1) * gap), "white")
    for index, shot in enumerate(shots):
        x = gap + (index % across) * (width + gap)
        y = gap + (index // across) * (height + gap)
        sheet.paste(shot, (x, y))
    sheet.save(png_target)
    sheet.save(pdf_target, "PDF", resolution=96.0)
    typer.echo(f"{png_target}: {len(shots)} slides, {across} × {down}")
    typer.echo(f"{pdf_target}: 1 page")


@app.command()
def pptx(
    deck: Path = _DECK_ARGUMENT,
    output: Optional[Path] = typer.Option(
        None, "--output", "-o", help="The .pptx to write (else the deck's name with .pptx, beside it)."
    ),
    scale: float = typer.Option(2.0, help="Device pixel ratio of each slide's capture (1 for a lighter file)."),
    theme: Optional[str] = _THEME_OPTION,
    mode: Optional[str] = _MODE_OPTION,
    wait: float = _WAIT_OPTION,
) -> None:
    """Export a YAML deck to PowerPoint: one picture a slide, with its notes.

    Needs the pptx extra: pip install 'datalayer_decks[pptx]' && playwright install chromium.
    """
    try:
        from .pptx import pptx_from_pictures

        import pptx as _python_pptx  # noqa: F401
    except ImportError as error:
        raise typer.BadParameter(
            "python-pptx is needed: pip install 'datalayer_decks[pptx]' && playwright install chromium"
        ) from error

    target = (output or deck.with_suffix(".pptx")).resolve()
    with _print_view(deck, theme, mode, wait, scale) as page:
        slides = page.query_selector_all(".pdf-page") or page.query_selector_all(".reveal .slides section")
        if not slides:
            raise typer.BadParameter("The print view drew no slide.", param_hint="DECK")
        pictures = [slide.screenshot() for slide in slides]
    specification = _load_deck(deck)
    notes = [slide.get("notes") if isinstance(slide, dict) else None for slide in specification.get("slides") or []]
    title = (specification.get("deck") or {}).get("title") or _title_of(deck.stem)
    target.write_bytes(pptx_from_pictures(pictures, notes, title))
    typer.echo(f"{target}: {len(pictures)} slides")


@app.command("from-pptx")
def from_pptx(
    presentation: Path = typer.Argument(
        ..., exists=True, dir_okay=False, readable=True, resolve_path=True, help="The PowerPoint file (.pptx)."
    ),
    output: Optional[Path] = typer.Option(
        None, "--output", "-o", help="The deck file to write (else the file's name with .deck, beside it)."
    ),
) -> None:
    """Import a PowerPoint file as a .deck file, with its speaker notes.

    Each slide becomes a title, bullets, image or section slide.

    Needs python-pptx: pip install 'datalayer_decks[pptx]'.
    """
    try:
        from .pptx import deck_from_pptx

        spec = deck_from_pptx(presentation.read_bytes(), presentation.name)
    except ImportError as error:
        raise typer.BadParameter("python-pptx is needed: pip install 'datalayer_decks[pptx]'") from error
    except Exception as error:  # python-pptx raises its own errors on a file that is not a .pptx
        raise typer.BadParameter(f"Not a PowerPoint file: {error}", param_hint="PRESENTATION") from error
    target = (output or presentation.with_suffix(DECK_SUFFIX)).resolve()
    target.write_text(yaml.safe_dump(spec, sort_keys=False, allow_unicode=True), encoding="utf-8")
    typer.echo(f"{target}: {len(spec['slides'])} slides")


@app.command("ls")
def list_decks(
    decks_dir: Optional[Path] = typer.Option(None, "--decks-dir"),
    as_json: bool = typer.Option(False, "--json", help="Machine-readable output."),
) -> None:
    """The decks in the store, one per line."""
    store = _store(decks_dir)
    records = store.list()
    if as_json:
        typer.echo(json.dumps([r.to_dict() for r in records], indent=2))
        return
    if not records:
        typer.echo(f"No decks in {store.directory}. Make one with `datalayer decks new`, or an agent.")
        return
    from rich.console import Console
    from rich.table import Table

    table = Table(box=None, header_style="bold", pad_edge=False)
    table.add_column("Deck", style="cyan", no_wrap=True)
    table.add_column("Slides", justify="right")
    table.add_column("Title")
    table.add_column("Location", style="dim", overflow="fold")
    for record in records:
        title = record.spec.get("deck", {}).get("title", "")
        slides = len(record.spec.get("slides", []))
        table.add_row(record.id, str(slides), title, str(store._path(record.id)))
    Console().print(table)


@app.command()
def repair(
    folder: Optional[Path] = typer.Argument(
        None, help="The folder of decks (else --decks-dir, else $DATALAYER_DECKS_DIR, else ~/.datalayer/decks)."
    ),
    decks_dir: Optional[Path] = typer.Option(None, "--decks-dir"),
) -> None:
    """Make every deck of a folder a .deck file, and check each one.

    Each JSON deck is converted (read back to prove it is the same deck) and
    its JSON removed. A JSON file that cannot be read stops the repair, with
    where and why. Each .yaml or .yml deck is renamed .deck, and the store's
    backups with it; a .deck file already there is never overwritten. Then
    every deck is parsed and checked as the interface checks a deck, and each
    issue is printed. Running it again changes nothing.
    """
    from datalayer_decks.repair import repair as run_repair

    directory = (folder or _store(decks_dir).directory).expanduser()
    if not directory.is_dir():
        typer.secho(f"{directory} is not a folder.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1)
    typer.echo(f"Repairing the decks in {directory}")
    report = run_repair(directory, say=typer.echo)
    if report.stopped is not None:
        typer.secho(f"Stopped at {report.stopped.path}:", fg=typer.colors.RED, err=True)
        for line in report.stopped.issues:
            typer.secho(f"  {line}", fg=typer.colors.RED, err=True)
        typer.secho(
            f"{len(report.converted)} deck(s) converted and {len(report.renamed)} renamed before it; "
            "nothing after it was touched. "
            "Fix that file (or move it away), then repair again.",
            err=True,
        )
        raise typer.Exit(code=1)
    for problem in report.problems:
        typer.secho(f"{problem.path.relative_to(directory)}:", fg=typer.colors.RED, err=True)
        for line in problem.issues:
            typer.secho(f"  {line}", err=True)
    sound = len(report.checked) - len(report.problems)
    summary = (
        f"{len(report.converted)} converted from JSON, {len(report.renamed)} renamed to {DECK_SUFFIX}"
        + (f" ({report.backups_renamed} backups too)" if report.backups_renamed else "")
        + (f", {len(report.removed)} .yaml removed (same as their {DECK_SUFFIX})" if report.removed else "")
        + f", {len(report.checked)} checked, {sound} sound"
    )
    if report.problems:
        typer.secho(f"{summary}, {len(report.problems)} with issues.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1)
    typer.secho(f"{summary}.", fg=typer.colors.GREEN)


def _with_title(value: Any, title: str) -> Any:
    """Every string of ``value`` with ``{title}`` said as the deck's title."""
    if isinstance(value, str):
        return value.replace("{title}", title)
    if isinstance(value, list):
        return [_with_title(item, title) for item in value]
    if isinstance(value, dict):
        return {key: _with_title(item, title) for key, item in value.items()}
    return value


def starter_deck(title: str, subtitle: Optional[str] = None, template: Optional[str] = None) -> dict[str, Any]:
    """The deck *New deck* creates in the interface: ``starter_deck.json``, the copy of
    ``src/plugin/starterDeck.json`` (a test keeps the two equal), with the title said."""
    from importlib import resources

    starter = json.loads(resources.files(__package__).joinpath("starter_deck.json").read_text(encoding="utf-8"))
    spec = _with_title(starter, title)
    if subtitle:
        spec["deck"]["subtitle"] = subtitle
        spec["slides"][0]["subtitle"] = subtitle
    if template:
        spec["deck"]["template"] = template
    return spec


def _title_of(name: str) -> str:
    """`q3-review` → `Q3 review`: a deck named after its file or slug."""
    words = re.split(r"[-_.\s]+", name.strip())
    said = " ".join(word for word in words if word)
    return (said[:1].upper() + said[1:]) or "Untitled deck"


@app.command()
def new(
    deck: str = typer.Argument(
        ..., help="A deck file (a name ending in .deck), or a deck id in the store (`collection/slug` or `slug`)."
    ),
    title: Optional[str] = typer.Option(None, "--title", help="Its title (else made from its name)."),
    subtitle: Optional[str] = typer.Option(None, "--subtitle", help="Its subtitle, on the cover too."),
    template: Optional[str] = typer.Option(None, "--template", help="Its template (else datalayer)."),
    decks_dir: Optional[Path] = typer.Option(None, "--decks-dir"),
) -> None:
    """Create the deck New deck creates in the interface: a .deck file, or a deck in the store.

    An existing one is refused.
    """
    if deck.endswith(DECK_SUFFIX):
        path = Path(deck)
        if path.exists():
            typer.secho(f"{path} exists already.", fg=typer.colors.RED, err=True)
            raise typer.Exit(code=1)
        spec = starter_deck(title or _title_of(path.stem), subtitle, template)
        path.write_text(yaml.safe_dump(spec, sort_keys=False, allow_unicode=True), encoding="utf-8")
        typer.echo(f"Created {path}. Open it with `datalayer decks server {path}`.")
        return
    if deck.endswith(EARLIER_SUFFIXES):
        typer.secho(
            f"A deck file is named {DECK_SUFFIX}: {Path(deck).with_suffix(DECK_SUFFIX)}.", fg=typer.colors.RED, err=True
        )
        raise typer.Exit(code=1)
    store = _store(decks_dir)
    try:
        collection, slug = split_id(deck)
    except InvalidDeckId:
        typer.secho(f"{deck} is not a deck id: `collection/slug` or `slug`.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1) from None
    try:
        store.get(deck)
    except DeckNotFound:
        pass
    else:
        typer.secho(f"There is a deck {deck} already.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1)
    record = store.put(collection, slug, starter_deck(title or _title_of(slug), subtitle, template))
    typer.echo(f"Created {record.id} in {store._path(record.id)}. Open it with `datalayer decks server`.")


@app.command()
def show(
    deck_id: str = typer.Argument(..., help="The deck id, `collection/slug` or `slug`."),
    decks_dir: Optional[Path] = typer.Option(None, "--decks-dir"),
) -> None:
    """One deck's specification, as JSON."""
    try:
        record = _store(decks_dir).get(deck_id)
    except DeckNotFound:
        typer.secho(f"There is no deck {deck_id}.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1) from None
    typer.echo(json.dumps(record.to_dict(), indent=2))


@app.command()
def delete(
    deck_id: str = typer.Argument(..., help="The deck id, `collection/slug` or `slug`."),
    decks_dir: Optional[Path] = typer.Option(None, "--decks-dir"),
    yes: bool = typer.Option(False, "--yes", "-y", help="Do not ask."),
) -> None:
    """Delete a deck.

    Irreversible.
    """
    store = _store(decks_dir)
    try:
        store.get(deck_id)
    except DeckNotFound:
        typer.secho(f"There is no deck {deck_id}.", fg=typer.colors.RED, err=True)
        raise typer.Exit(code=1) from None
    if not yes and not typer.confirm(f"Delete {deck_id}?"):
        raise typer.Exit(code=1)
    store.delete(deck_id)
    typer.echo(f"Deleted {deck_id}.")


#: What `decks about` says: what Decks is, what it does here, where to read more.
ABOUT_LINES: tuple[tuple[str, str], ...] = (
    ("🃏", "Slide decks described as data: a spec says what each slide is, a template says how it looks."),
    ("🎨", "One deck, many looks: change its theme or its colour mode and the whole deck follows."),
    ("🧩", "A Reactor plugin: the same decks open in any Reactor shell, Datalayer's included."),
    ("🖨️", "Here, in the terminal: serve decks, keep them in a store, print them to PDF or as a collage."),
)
#: The commands `decks about` points at first.
ABOUT_COMMANDS: tuple[tuple[str, str], ...] = (
    ("datalayer decks server [DECK]", "the decks in your browser"),
    ("datalayer decks new DECK", "the starter deck, as New deck makes it"),
    ("datalayer decks ls", "the decks of the store"),
    ("datalayer decks pdf DECK", "the print view as a PDF"),
    ("datalayer decks collage DECK", "every slide on one page"),
)
ABOUT_LINK = "https://github.com/datalayer/decks"


@app.command()
def about() -> None:
    """What Decks is, and its version."""
    from rich.console import Console
    from rich.padding import Padding
    from rich.table import Table

    console = Console()
    points = Table.grid(padding=(0, 2))
    points.add_column(no_wrap=True)
    points.add_column()
    for emoji, line in ABOUT_LINES:
        points.add_row(emoji, line)
    starts = Table.grid(padding=(0, 2))
    starts.add_column(style="green", no_wrap=True)
    starts.add_column(style="dim")
    for command, what in ABOUT_COMMANDS:
        starts.add_row(command, what)
    console.print()
    console.print(f"[bold]☰ 🃏 Datalayer Decks[/bold] [dim]{__version__}[/dim]", highlight=False)
    console.print()
    console.print(Padding(points, (0, 0, 0, 2)))
    console.print()
    console.print("  [bold]Start with[/bold]")
    console.print(Padding(starts, (0, 0, 0, 4)))
    console.print()
    console.print(f"  📖 [link={ABOUT_LINK}]{ABOUT_LINK}[/link]", highlight=False)
    console.print()


# ── The Datalayer CLI plugin ──────────────────────────────────────────────

#: The identity of the extension, for the reactor that hosts the CLI.
manifest = PluginManifest(
    name="decks",
    version=__version__,
    description="The `decks` command group: about, new, server, ls, show, delete, pdf, collage.",
    author="Datalayer",
    tags=["cli", "decks"],
)


class DecksCliExtension:
    """The plugin: registers the ``decks`` group into the host CLI."""

    def provide_cli(self, cli: "typer.Typer") -> None:
        cli.add_typer(app, name="decks")


def plugin() -> tuple[PluginManifest, DecksCliExtension]:
    """What the ``datalayer.cli`` entry point resolves to."""
    return manifest, DecksCliExtension()


def main() -> None:
    """The ``decks`` console script: the same group, on its own."""
    app()
