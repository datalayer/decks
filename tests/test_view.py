# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The page of a deck (`ui://datalayer-decks/view.html`): served, named by
`deck_show`, one document that fetches nothing; and, where the drawing is
built, the deck drawn by it in a browser's DOM (jsdom, under Node) with the
conversation's host played by the test."""

import json
import re
import shutil
import subprocess
from html import unescape
from pathlib import Path

import pytest
from loro_sync import MemoryStore, RoomServer
from loro_sync.mcp import Caller, DirectLocator, Rooms
from loro_sync.rooms import serve_websockets
from reactor_mcp_server import build_host
from reactor_mcp_server.extensions import apps
from reactor_mcp_server.extensions.apps import APP_MIME_TYPE

from datalayer_decks.toolset import SHOWN_SLIDES, DecksExtension

from conftest import VIEW_BUILT, VIEW_REQUIRED

ROOT = Path(__file__).parent.parent
URI = "ui://datalayer-decks/view.html"

DECK = {
    "deck": {"title": "Review", "template": "datalayer"},
    "slides": [
        {"id": "intro", "type": "title", "title": "Quarterly review", "subtitle": "Q3"},
        {"id": "points", "type": "bullets", "title": "Three points", "items": ["One <b>bold</b>", "Two"]},
        {"id": "live", "type": "component", "title": "Live", "component": "Bars"},
        {"id": "end", "type": "title", "title": "Thanks"},
    ],
    "components": [{"name": "Bars", "code": "export default () => { window.parent.postMessage('ran', '*'); return null; }"}],
}


@pytest.fixture
async def server():
    rooms_server = RoomServer(MemoryStore(), autosave_delay=0.05, idle_timeout=0.5)
    listener = await serve_websockets(rooms_server, "localhost", 0)

    async def caller() -> Caller:
        return Caller(credential="editor", user_id="agent:ada", name="Ada's agent")

    async def seed(kind, room_id, who):
        return DECK

    url = f"ws://localhost:{listener.sockets[0].getsockname()[1]}"
    rooms = Rooms(locator=DirectLocator(url), caller=caller, seed=seed, open_timeout=3.0)
    host = build_host([DecksExtension(rooms), apps.extension()], name="view-test")
    yield host.build().server
    await rooms.sessions.close()
    listener.close()
    await rooms_server.shutdown()
    await listener.wait_closed()


async def page_of(server) -> str:
    [content] = list(await server.read_resource(URI))
    assert content.mime_type == APP_MIME_TYPE
    return content.content


def scripts_of(html: str) -> list[str]:
    return re.findall(r"<script>(.*?)</script>", html, flags=re.S)


async def test_the_page_is_served_and_deck_show_names_it(server):
    tools = {tool.name: tool for tool in await server.list_tools()}
    assert tools["deck_show"].meta == {"ui": {"resourceUri": URI}}
    assert tools["deck_show"].annotations.read_only_hint is True
    # No other tool of the deck draws a page: a read by the agent shows nothing.
    assert [name for name, tool in tools.items() if tool.meta] == ["deck_show"]
    [resource] = [each for each in await server.list_resources() if str(each.uri) == URI]
    assert resource.mime_type == APP_MIME_TYPE
    # No origin to reach, no permission asked.
    assert resource.meta == {"ui": {"prefersBorder": True}}
    html = await page_of(server)
    assert html.startswith("<!doctype html>") and '"deck_show"' in scripts_of(html)[1]


async def test_the_page_is_one_document_that_fetches_nothing(server):
    html = unescape(await page_of(server))
    assert len(scripts_of(html)) == 2
    assert not re.search(r"<(script|link|iframe|object|embed)[^>]+(src|href|data)\s*=", html, flags=re.I)
    assert "default-src 'none'" in html and "connect-src 'none'" in html and "unsafe-eval" not in html


async def test_deck_show_answers_a_sentence_and_the_run_of_slides(server):
    result = await server.call_tool("deck_show", {"room_id": "review", "slide": "points"})
    assert not result.is_error
    assert [part.text for part in result.content] == ["The deck 'Review' is shown to the person, on slide 2 of 4."]
    shown = result.structured_content
    assert shown["deck"]["title"] == "Review" and shown["total_slides"] == 4
    assert [slide["id"] for slide in shown["slides"]] == ["intro", "points", "live", "end"]
    assert (shown["offset"], shown["slide"]) == (0, 1)
    assert shown["query"] == {"room_id": "review", "offset": 0, "limit": SHOWN_SLIDES}
    # The code of the deck's own components is not sent to the page.
    assert shown["components"] == ["Bars"] and "postMessage" not in json.dumps(shown)


async def test_deck_show_gives_the_run_that_holds_the_slide(server):
    result = await server.call_tool("deck_show", {"room_id": "review", "slide": 2, "limit": 2})
    shown = result.structured_content
    assert [slide["id"] for slide in shown["slides"]] == ["live", "end"]
    assert (shown["offset"], shown["slide"], shown["query"]["limit"]) == (2, 2, 2)
    past = (await server.call_tool("deck_show", {"room_id": "review", "offset": 40})).structured_content
    assert past["slides"] == [] and past["total_slides"] == 4


# -- the built drawing

built = pytest.mark.skipif(
    not VIEW_BUILT and not VIEW_REQUIRED, reason="datalayer_decks/view/ is not built (npm run build:view)"
)

BROWSER = r"""
const { createRequire } = require("module");
const { JSDOM } = createRequire(process.argv[1] + "/")("jsdom");
const [html, shown] = JSON.parse(require("fs").readFileSync(0, "utf8"));
const sent = [];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, beforeParse(window) {
  // No layout in jsdom: the conversation is 640 wide.
  Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get() { return 640; } });
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.parent.postMessage = (message) => sent.push(message);
} });
const { window } = dom;
const deliver = (data) => window.dispatchEvent(new window.MessageEvent("message", { data, source: window.parent }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const text = () => window.document.getElementById("dla-view").textContent;
(async () => {
  await settle();
  const first = sent.shift();
  deliver({ jsonrpc: "2.0", id: first.id, result: { protocolVersion: first.params.protocolVersion,
    hostCapabilities: { serverTools: {} }, hostContext: { theme: "dark" } } });
  await settle();
  deliver({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [], structuredContent: shown } });
  await settle();
  const out = { first: first.method, opened: text(), note: window.document.getElementById("dla-note").textContent };
  out.injected = window.document.querySelectorAll("#dla-view b, #dla-view script, #dla-view iframe").length;
  const press = (label) => [...window.document.querySelectorAll("button")].find((button) => button.textContent === label).click();
  press("Next"); await settle(); out.second = text();
  press("Next"); await settle(); out.third = text();
  // Past the run in hand: the next run is asked of the host.
  press("Next"); await settle(); out.asked = sent.filter((message) => message.method === "tools/call").map((message) => message.params);
  // Nothing of the deck ran: the only messages are the page's own.
  out.ran = sent.filter((message) => !message || message.jsonrpc !== "2.0");
  console.log(JSON.stringify(out));
  window.close();
})();
"""


@built
@pytest.mark.skipif(shutil.which("node") is None, reason="Node runs the page")
async def test_the_built_page_draws_the_deck(server):
    if not (ROOT / "node_modules" / "jsdom").exists() and not VIEW_REQUIRED:
        pytest.skip("jsdom is not installed beside the package (npm install)")
    html = await page_of(server)
    # The whole deck is four slides; the page is handed three, and told there is a fourth.
    shown = (await server.call_tool("deck_show", {"room_id": "review", "limit": 3})).structured_content
    assert shown["total_slides"] == 4 and len(shown["slides"]) == 3
    ran = subprocess.run(
        ["node", "-e", BROWSER, str(ROOT)], input=json.dumps([html, shown]), capture_output=True, text=True, timeout=120
    )
    assert ran.returncode == 0, ran.stderr[-2000:]
    out = json.loads(ran.stdout.strip().splitlines()[-1])
    assert out["first"] == "ui/initialize" and out["note"] == ""
    assert "Review" in out["opened"] and "Slide 1 of 4" in out["opened"] and "Quarterly review" in out["opened"]
    assert "Slide 2 of 4" in out["second"] and "Three points" in out["second"]
    # A deck's text is drawn as text: its markup is letters, not elements.
    assert "One <b>bold</b>" in out["second"] and out["injected"] == 0
    # A deck's own component is not drawn, and its code is not there to run.
    assert "The component Bars is drawn in the deck's own page" in out["third"]
    assert out["ran"] == []
    assert out["asked"] == [{"name": "deck_show", "arguments": {"room_id": "review", "offset": 3, "limit": 3, "slide": 3}}]


@built
def test_the_built_drawing_is_what_the_page_allows():
    script = (ROOT / "datalayer_decks" / "view" / "view.js").read_text(encoding="utf-8")
    style = (ROOT / "datalayer_decks" / "view" / "view.css").read_text(encoding="utf-8")
    assert "datalayerView" in script
    # Nothing evaluated, nothing fetched, nothing that closes its own element.
    assert not re.search(r"\beval\(|new Function\(", script)
    assert "</script" not in script.lower() and "</style" not in style.lower()
    assert not re.search(r"@import|url\(\s*['\"]?(https?:)?//", style, flags=re.I)
    # What the page leaves out is not carried: Reveal, Mermaid, the compiler of a deck's components.
    assert len(script) < 600_000
