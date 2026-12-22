# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""`datalayer decks repair`: JSON decks made YAML, every deck checked."""

from __future__ import annotations

import json
from pathlib import Path

import yaml
from typer.testing import CliRunner

from datalayer_decks.cli import app
from datalayer_decks.repair import repair
from datalayer_decks.storage import DeckStore
from datalayer_decks.validation import validate_deck

SOUND = {"deck": {"title": "Q3 review", "template": "datalayer"}, "slides": [{"type": "title", "title": "Q3 review"}]}


def _json(path: Path, value: object) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False))
    return path


def test_the_store_writes_and_reads_yaml(tmp_path: Path) -> None:
    store = DeckStore(tmp_path)
    store.put("talks", "q3", SOUND)
    path = tmp_path / "talks" / "q3.yaml"
    assert path.is_file() and not list(tmp_path.rglob("*.json"))
    assert yaml.safe_load(path.read_text()) == SOUND
    assert store.get("talks/q3").spec == SOUND
    assert [record.id for record in store.list()] == ["talks/q3"]


def test_a_json_deck_is_not_listed_until_repaired(tmp_path: Path) -> None:
    _json(tmp_path / "talks" / "old.json", SOUND)
    store = DeckStore(tmp_path)
    assert store.list() == [] and store.json_decks() == [tmp_path / "talks" / "old.json"]


def test_repair_converts_json_to_yaml_and_removes_the_json(tmp_path: Path) -> None:
    deck = {**SOUND, "slides": [{"type": "title", "title": "Été — 🚀", "notes": "yes"}]}
    _json(tmp_path / "talks" / "q3.json", deck)
    _json(tmp_path / "solo.json", SOUND)
    report = repair(tmp_path)
    assert report.ok
    assert not list(tmp_path.rglob("*.json"))
    assert yaml.safe_load((tmp_path / "talks" / "q3.yaml").read_text()) == deck
    assert DeckStore(tmp_path).get("solo").spec == SOUND
    assert len(report.converted) == 2 and len(report.checked) == 2


def test_a_json_file_that_cannot_be_read_stops_the_repair_with_where(tmp_path: Path) -> None:
    _json(tmp_path / "a.json", SOUND)
    (tmp_path / "b.json").write_text('{\n  "deck": {"title": "x"},\n  "slides": [,]\n}')
    _json(tmp_path / "c.json", SOUND)
    report = repair(tmp_path)
    assert not report.ok and report.stopped is not None
    assert report.stopped.path == tmp_path / "b.json"
    assert "line 3, column" in report.stopped.issues[0]
    # Converted before it, untouched after it, the broken one kept.
    assert (tmp_path / "a.yaml").is_file() and not (tmp_path / "a.json").exists()
    assert (tmp_path / "b.json").is_file() and (tmp_path / "c.json").is_file()
    assert not (tmp_path / "c.yaml").exists()


def test_a_yaml_twin_with_another_deck_stops_the_repair(tmp_path: Path) -> None:
    _json(tmp_path / "q3.json", SOUND)
    (tmp_path / "q3.yaml").write_text(yaml.safe_dump({**SOUND, "deck": {"title": "Other"}}))
    report = repair(tmp_path)
    assert report.stopped is not None and "exists beside it" in report.stopped.issues[0]
    assert (tmp_path / "q3.json").is_file()


def test_every_yaml_deck_is_checked_and_every_issue_said(tmp_path: Path) -> None:
    (tmp_path / "good.yaml").write_text(yaml.safe_dump(SOUND))
    (tmp_path / "broken.yaml").write_text("deck:\n  title: [unclosed\nslides: []\n")
    (tmp_path / "unsound.yml").write_text(
        yaml.safe_dump(
            {
                "deck": {"template": "nope", "emoji": "rocket"},
                "slides": [{"type": "wat"}, {"type": "bullets"}, {"type": "grid", "items": [{}] , "columns": 9}],
            }
        )
    )
    report = repair(tmp_path)
    assert not report.ok and report.stopped is None
    found = {problem.path.name: problem.issues for problem in report.problems}
    assert set(found) == {"broken.yaml", "unsound.yml"}
    assert found["broken.yaml"][0].startswith("not valid YAML at line")
    said = "\n".join(found["unsound.yml"])
    for expected in (
        "deck: A deck needs a `title`.",
        'Unknown template "nope"',
        "`emoji` is one emoji",
        'slides[0]: Unknown slide type "wat"',
        'slides[1]: A "bullets" slide needs `items`.',
        "slides[2]: A \"grid\" slide's `columns` is a whole number from 1 to 6.",
        "slides[2].items[0]: A grid item needs a `title`.",
    ):
        assert expected in said, expected


def test_the_validator_takes_a_sound_deck_and_the_starter() -> None:
    assert validate_deck(SOUND) == []
    starter = json.loads((Path(__file__).resolve().parents[1] / "datalayer_decks" / "starter_deck.json").read_text())
    assert validate_deck(starter) == []
    assert validate_deck({**SOUND, "deck": {"title": "x", "emoji": "🚀"}}) == []


def test_the_command_says_what_it_did_and_fails_on_issues(tmp_path: Path) -> None:
    runner = CliRunner()
    _json(tmp_path / "talks" / "q3.json", SOUND)
    done = runner.invoke(app, ["repair", str(tmp_path)])
    assert done.exit_code == 0, done.output
    assert "converted talks/q3.json → talks/q3.yaml" in done.output
    assert "1 converted from JSON, 1 checked, 1 sound." in done.output
    (tmp_path / "bad.json").write_text('{"deck": ')
    stopped = runner.invoke(app, ["repair", str(tmp_path)])
    assert stopped.exit_code == 1
    assert "Stopped at" in stopped.output and "not valid JSON at line 1" in stopped.output
