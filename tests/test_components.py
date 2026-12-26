# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The React components a deck carries as code, on the Python side.

The same deck the interface edits: its ``components`` validated, written to
YAML with the code as a literal block and read back, and read, added,
changed, renamed and removed through the commands the agent tools name.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest
import yaml
from reactor import PluginPlatform

from datalayer_decks.commands import DECKS_DATA_COMMANDS
from datalayer_decks.components import (
    component_uses,
    remove_component,
    rename_component,
    set_component,
    validate_components,
)
from datalayer_decks.extension import extension
from datalayer_decks.repair import repair
from datalayer_decks.storage import DeckStore, dump_deck, load_deck
from datalayer_decks.validation import deck_rules, validate_deck

CODE = """import { Box } from '@datalayer/primer-addons';

export default function Launch({ label = "Go" }: { label?: string }) {
  return <Box p={3}>{label}</Box>;
}
"""

BUNDLE = json.loads((Path(__file__).resolve().parents[1] / "src" / "plugin" / "agentTools.json").read_text())


def a_deck() -> dict:
    return {
        "deck": {"title": "A talk", "template": "datalayer"},
        "slides": [
            {"type": "title", "title": "A talk", "visual": "Launch", "backdrop": "Launch"},
            {"type": "component", "component": "Launch", "props": {"label": "Now"}},
            {
                "type": "two-columns",
                "title": "Three",
                "left": {"type": "component", "component": "Launch"},
                "right": {
                    "type": "stack",
                    "blocks": [{"type": "text", "content": "Words"}, {"type": "component", "component": "Other"}],
                },
            },
            {"type": "artifact", "title": "Four", "visual": {"component": "Launch"}},
            {"type": "bullets", "title": "Five", "items": ["a"]},
        ],
        "components": [
            {"name": "Launch", "description": "A word in a box.", "props": {"label": "Lift off"}, "code": CODE}
        ],
    }


@pytest.fixture
def platform(tmp_path) -> PluginPlatform:
    store = DeckStore(tmp_path)
    store.put("local", "talk", a_deck())
    [(manifest, plugin)] = extension(store).plugins
    platform = PluginPlatform()
    platform.register_plugin(manifest, plugin)
    platform.store = store  # type: ignore[attr-defined]
    return platform


def run(platform: PluginPlatform, command: str, argument=None):
    return asyncio.run(platform.execute_command(DECKS_DATA_COMMANDS[command], argument))


# -- as data ------------------------------------------------------------------


def test_every_place_a_slide_names_a_component_is_found():
    assert [use["where"] for use in component_uses(a_deck(), "Launch")] == [
        "slides[0].backdrop",
        "slides[0].visual",
        "slides[1]",
        "slides[2].left",
        "slides[3].visual",
    ]
    assert [use for use in component_uses(a_deck()) if use["name"] == "Other"] == [
        {"name": "Other", "slide": 3, "where": "slides[2].right.blocks[1]"}
    ]


def test_a_deck_with_components_is_sound_and_broken_components_are_named():
    assert validate_deck(a_deck()) == []
    broken = a_deck()
    broken["components"] = [
        broken["components"][0],
        dict(broken["components"][0]),
        {"name": "bad name", "code": "x"},
        {"name": "Empty", "code": ""},
        "text",
    ]
    said = [str(issue) for issue in validate_deck(broken)]
    assert said[0] == "components[1]: The deck has two components named Launch: a name is used once."
    assert said[1].startswith("components[2]: A component is named like a React component")
    assert said[2] == "components[3]: A component needs `code`: a TSX module whose default export is the component."
    assert said[3] == "components[4]: A component is an object with a `name` and its `code`."
    assert "`components` is a list" in str(validate_components({})[0])


def test_set_adds_then_changes_only_what_is_passed():
    deck = set_component(a_deck(), "Chart", code="export default () => null;", description="Bars.")
    assert [each["name"] for each in deck["components"]] == ["Launch", "Chart"]
    changed = set_component(deck, "Chart", props={"year": 2026})
    assert changed["components"][1] == {
        "name": "Chart",
        "description": "Bars.",
        "props": {"year": 2026},
        "code": "export default () => null;",
    }
    cleared = set_component(changed, "Chart", clear=("description", "props"))
    assert cleared["components"][1] == {"name": "Chart", "code": "export default () => null;"}
    with pytest.raises(ValueError, match="needs `code`"):
        set_component(a_deck(), "Chart")
    with pytest.raises(ValueError, match="named like a React component"):
        set_component(a_deck(), "my-chart", code="x")


def test_rename_reaches_every_slide_and_leaves_the_deck_given_untouched():
    before = a_deck()
    renamed = rename_component(before, "Launch", "LiftOff")
    assert renamed["components"][0]["name"] == "LiftOff"
    assert component_uses(renamed, "Launch") == []
    assert len(component_uses(renamed, "LiftOff")) == 5
    assert len(component_uses(before, "Launch")) == 5
    with pytest.raises(ValueError, match="no component Nope"):
        rename_component(before, "Nope", "Other")
    two = set_component(before, "Chart", code="x")
    with pytest.raises(ValueError, match="already has a component Chart"):
        rename_component(two, "Launch", "Chart")


def test_remove_is_refused_while_a_slide_names_it():
    with pytest.raises(ValueError, match="Launch is named by slides 1, 2, 3, 4: change those slides first."):
        remove_component(a_deck(), "Launch")
    unused = a_deck()
    unused["slides"] = unused["slides"][4:]
    assert "components" not in remove_component(unused, "Launch")


# -- as YAML ------------------------------------------------------------------


def test_the_code_is_written_as_a_literal_block_and_reads_back_the_same():
    deck = a_deck()
    # Given out of order: the components first, the code before the name.
    scrambled = {
        "components": [{"code": CODE, "props": {"label": "Lift off"}, "name": "Launch", "description": "A word in a box."}],
        "slides": deck["slides"],
        "deck": deck["deck"],
    }
    text = dump_deck(scrambled)
    assert "  code: |\n    import { Box } from '@datalayer/primer-addons';\n" in text
    assert text.index("deck:") < text.index("slides:") < text.index("components:")
    carried = text[text.index("components:") :]
    assert carried.index("- name: Launch") < carried.index("  description:") < carried.index("  props:") < carried.index("  code: |")
    assert yaml.safe_load(text) == deck
    assert load_deck(text) == deck
    assert dump_deck(yaml.safe_load(text)) == text


def test_code_a_literal_block_cannot_hold_still_reads_back_the_same():
    awkward = 'export default () => "x";   \n\n\n\t// a line ending in spaces above\n'
    deck = a_deck()
    deck["components"] = [{"name": "Awkward", "code": awkward}]
    assert yaml.safe_load(dump_deck(deck))["components"][0]["code"] == awkward


def test_the_store_keeps_the_components_and_repair_checks_them(tmp_path):
    store = DeckStore(tmp_path)
    store.put("local", "talk", a_deck())
    assert store.get("local/talk").spec == a_deck()
    assert "  code: |" in (tmp_path / "local" / "talk.deck").read_text()
    assert repair(tmp_path).ok
    broken = a_deck()
    broken["components"].append({"name": "Launch", "code": "x"})
    (tmp_path / "local" / "broken.yaml").write_text(yaml.safe_dump(broken))
    report = repair(tmp_path)
    assert not report.ok
    assert any("two components named Launch" in issue for issue in report.problems[0].issues)


# -- through the commands an agent's tools name -------------------------------


def test_the_bundle_names_the_component_commands_this_tier_registers(platform):
    named = {tool["command"] for tool in BUNDLE["commands"]}
    for key in ("listComponents", "getComponent", "setComponent", "renameComponent", "deleteComponent"):
        assert DECKS_DATA_COMMANDS[key] in named
        assert DECKS_DATA_COMMANDS[key] in [entry["id"] for entry in platform.describe_commands()]


def test_an_agent_lists_and_reads_the_components(platform):
    listed = run(platform, "listComponents", {"id": "local/talk"})
    assert listed["components"] == [
        {"name": "Launch", "description": "A word in a box.", "slides": [1, 2, 3, 4], "lines": 5}
    ]
    assert listed["imports"] == deck_rules()["componentImports"]
    assert listed["imports"]["@datalayer/primer-addons"] == ["Box", "Card", "Notice", "useColorPalette"]
    assert listed["imports"]["@datalayer/decks"] == ["useColorMode"]
    read = run(platform, "getComponent", {"id": "local/talk", "name": "Launch"})
    assert read["component"]["code"] == CODE
    assert read["slides"] == [1, 2, 3, 4]
    with pytest.raises(Exception, match="has no component Nope"):
        run(platform, "getComponent", {"id": "local/talk", "name": "Nope"})
    with pytest.raises(Exception, match="Which component"):
        run(platform, "getComponent", {"id": "local/talk"})


def test_an_agent_adds_changes_renames_and_removes_a_component(platform):
    store: DeckStore = platform.store  # type: ignore[attr-defined]
    written = run(platform, "setComponent", {"id": "local/talk", "name": "Chart", "code": "export default () => null;"})
    assert written["component"] == "Chart"
    assert written["issues"] == []
    assert [each["name"] for each in store.get("local/talk").spec["components"]] == ["Launch", "Chart"]

    run(platform, "setComponent", {"id": "local/talk", "name": "Chart", "description": "Bars.", "props": {"year": 2026}})
    chart = store.get("local/talk").spec["components"][1]
    assert chart == {"name": "Chart", "description": "Bars.", "props": {"year": 2026}, "code": "export default () => null;"}
    run(platform, "setComponent", {"id": "local/talk", "name": "Chart", "description": None})
    assert "description" not in store.get("local/talk").spec["components"][1]

    renamed = run(platform, "renameComponent", {"id": "local/talk", "name": "Launch", "to": "LiftOff"})
    assert renamed["component"] == "LiftOff"
    spec = store.get("local/talk").spec
    assert spec["slides"][1]["component"] == "LiftOff"
    assert spec["slides"][0]["visual"] == "LiftOff"

    with pytest.raises(Exception, match="LiftOff is named by slides 1, 2, 3, 4"):
        run(platform, "deleteComponent", {"id": "local/talk", "name": "LiftOff"})
    run(platform, "deleteComponent", {"id": "local/talk", "name": "Chart"})
    assert [each["name"] for each in store.get("local/talk").spec["components"]] == ["LiftOff"]
    with pytest.raises(Exception, match="needs `code`"):
        run(platform, "setComponent", {"id": "local/talk", "name": "Fresh"})


def test_replacing_slides_keeps_the_components(platform):
    store: DeckStore = platform.store  # type: ignore[attr-defined]
    asyncio.run(
        platform.execute_command(
            DECKS_DATA_COMMANDS["addSlide"], {"id": "local/talk", "slide_spec": {"type": "section", "title": "More"}}
        )
    )
    spec = store.get("local/talk").spec
    assert len(spec["slides"]) == 6
    assert spec["components"][0]["code"] == CODE
