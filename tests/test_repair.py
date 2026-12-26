# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""`datalayer decks repair`: JSON and .yaml decks made .deck files, every deck checked."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import yaml
from typer.testing import CliRunner

from datalayer_decks.cli import app
from datalayer_decks.repair import repair
from datalayer_decks.storage import DeckNotFound, DeckStore
from datalayer_decks.validation import validate_deck

SOUND = {"deck": {"title": "Q3 review", "template": "datalayer"}, "slides": [{"type": "title", "title": "Q3 review"}]}


def _json(path: Path, value: object) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False))
    return path


def test_the_store_writes_and_reads_a_deck_file_holding_yaml(tmp_path: Path) -> None:
    store = DeckStore(tmp_path)
    store.put("talks", "q3", SOUND)
    path = tmp_path / "talks" / "q3.deck"
    assert path.is_file() and not list(tmp_path.rglob("*.json")) and not list(tmp_path.rglob("*.yaml"))
    assert yaml.safe_load(path.read_text()) == SOUND
    assert store.get("talks/q3").spec == SOUND
    assert [record.id for record in store.list()] == ["talks/q3"]


def test_a_json_deck_is_not_listed_until_repaired(tmp_path: Path) -> None:
    _json(tmp_path / "talks" / "old.json", SOUND)
    store = DeckStore(tmp_path)
    assert store.list() == [] and store.earlier_decks() == [tmp_path / "talks" / "old.json"]


def test_a_yaml_deck_is_not_read_until_repaired(tmp_path: Path) -> None:
    (tmp_path / "talks").mkdir()
    (tmp_path / "talks" / "old.yaml").write_text(yaml.safe_dump(SOUND))
    (tmp_path / "solo.yml").write_text(yaml.safe_dump(SOUND))
    store = DeckStore(tmp_path)
    assert store.list() == []
    with pytest.raises(DeckNotFound):
        store.get("talks/old")
    assert store.earlier_decks() == [tmp_path / "solo.yml", tmp_path / "talks" / "old.yaml"]


def test_repair_renames_yaml_decks_without_changing_a_byte(tmp_path: Path) -> None:
    written = "# my notes\ndeck:\n  title: Q3 review\n  template: datalayer\nslides:\n  - {type: title, title: Q3 review}\n"
    (tmp_path / "talks").mkdir()
    (tmp_path / "talks" / "q3.yaml").write_text(written)
    (tmp_path / "solo.yml").write_text(yaml.safe_dump(SOUND))
    said: list[str] = []
    report = repair(tmp_path, say=said.append)
    assert report.ok and report.converted == []
    assert report.renamed == [
        (tmp_path / "solo.yml", tmp_path / "solo.deck"),
        (tmp_path / "talks" / "q3.yaml", tmp_path / "talks" / "q3.deck"),
    ]
    assert said == ["renamed solo.yml → solo.deck", "renamed talks/q3.yaml → talks/q3.deck"]
    assert (tmp_path / "talks" / "q3.deck").read_text() == written
    assert not list(tmp_path.rglob("*.yaml")) and not list(tmp_path.rglob("*.yml"))
    assert [record.id for record in DeckStore(tmp_path).list()] == ["solo", "talks/q3"]
    assert DeckStore(tmp_path).earlier_decks() == []
    assert len(report.checked) == 2


def test_a_second_repair_renames_nothing(tmp_path: Path) -> None:
    (tmp_path / "q3.yaml").write_text(yaml.safe_dump(SOUND))
    assert len(repair(tmp_path).renamed) == 1
    before = {path: path.read_bytes() for path in tmp_path.rglob("*.deck")}
    again = repair(tmp_path)
    assert again.ok and again.renamed == [] and again.removed == [] and again.backups_renamed == 0
    assert {path: path.read_bytes() for path in tmp_path.rglob("*.deck")} == before


def test_a_deck_file_is_never_overwritten_by_its_yaml(tmp_path: Path) -> None:
    kept = yaml.safe_dump({**SOUND, "deck": {"title": "Kept"}})
    (tmp_path / "a.yaml").write_text(yaml.safe_dump(SOUND))
    (tmp_path / "q3.deck").write_text(kept)
    (tmp_path / "q3.yaml").write_text(yaml.safe_dump(SOUND))
    (tmp_path / "z.yaml").write_text(yaml.safe_dump(SOUND))
    report = repair(tmp_path)
    assert report.stopped is not None and report.stopped.path == tmp_path / "q3.yaml"
    assert "q3.deck exists beside it" in report.stopped.issues[0]
    assert (tmp_path / "q3.deck").read_text() == kept and (tmp_path / "q3.yaml").is_file()
    # What came before it is renamed, what comes after is not touched.
    assert (tmp_path / "a.deck").is_file() and (tmp_path / "z.yaml").is_file() and not (tmp_path / "z.deck").exists()


def test_a_yaml_whose_deck_file_holds_the_same_bytes_is_removed(tmp_path: Path) -> None:
    text = yaml.safe_dump(SOUND)
    (tmp_path / "q3.deck").write_text(text)
    (tmp_path / "q3.yaml").write_text(text)
    said: list[str] = []
    report = repair(tmp_path, say=said.append)
    assert report.ok and report.renamed == [] and report.removed == [tmp_path / "q3.yaml"]
    assert said == ["removed q3.yaml: q3.deck holds the same deck"]
    assert (tmp_path / "q3.deck").read_text() == text and not (tmp_path / "q3.yaml").exists()


def test_a_decks_backups_are_renamed_with_it(tmp_path: Path) -> None:
    folder = tmp_path / ".backups" / "talks" / "q3"
    folder.mkdir(parents=True)
    (folder / "20260101T000000000000Z.yaml").write_text(yaml.safe_dump(SOUND))
    (folder / "20260102T000000000000Z.yaml").write_text(yaml.safe_dump({**SOUND, "deck": {"title": "v2"}}))
    (tmp_path / "talks").mkdir()
    (tmp_path / "talks" / "q3.yaml").write_text(yaml.safe_dump(SOUND))
    report = repair(tmp_path)
    assert report.ok and report.backups_renamed == 2 and len(report.renamed) == 1
    assert [path.name for path in DeckStore(tmp_path).backups("talks/q3")] == [
        "20260101T000000000000Z.deck",
        "20260102T000000000000Z.deck",
    ]
    # The backups are history, not decks: none is listed or checked.
    assert report.checked == [tmp_path / "talks" / "q3.deck"]


def test_repair_converts_json_to_a_deck_file_and_removes_the_json(tmp_path: Path) -> None:
    deck = {**SOUND, "slides": [{"type": "title", "title": "Été — 🚀", "notes": "yes"}]}
    _json(tmp_path / "talks" / "q3.json", deck)
    _json(tmp_path / "solo.json", SOUND)
    report = repair(tmp_path)
    assert report.ok
    assert not list(tmp_path.rglob("*.json"))
    assert yaml.safe_load((tmp_path / "talks" / "q3.deck").read_text()) == deck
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
    assert (tmp_path / "a.deck").is_file() and not (tmp_path / "a.json").exists()
    assert (tmp_path / "b.json").is_file() and (tmp_path / "c.json").is_file()
    assert not (tmp_path / "c.deck").exists()


def test_a_deck_twin_with_another_deck_stops_the_repair(tmp_path: Path) -> None:
    _json(tmp_path / "q3.json", SOUND)
    (tmp_path / "q3.deck").write_text(yaml.safe_dump({**SOUND, "deck": {"title": "Other"}}))
    report = repair(tmp_path)
    assert report.stopped is not None and "exists beside it" in report.stopped.issues[0]
    assert (tmp_path / "q3.json").is_file()


def test_every_deck_is_checked_and_every_issue_said(tmp_path: Path) -> None:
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
    assert set(found) == {"broken.deck", "unsound.deck"}
    assert found["broken.deck"][0].startswith("not valid YAML at line")
    said = "\n".join(found["unsound.deck"])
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
    assert "converted talks/q3.json → talks/q3.deck" in done.output
    assert "1 converted from JSON, 0 renamed to .deck, 1 checked, 1 sound." in done.output
    (tmp_path / "talks" / "old.yaml").write_text(yaml.safe_dump(SOUND))
    renamed = runner.invoke(app, ["repair", str(tmp_path)])
    assert renamed.exit_code == 0, renamed.output
    assert "renamed talks/old.yaml → talks/old.deck" in renamed.output
    assert "0 converted from JSON, 1 renamed to .deck, 2 checked, 2 sound." in renamed.output
    again = runner.invoke(app, ["repair", str(tmp_path)])
    assert "0 converted from JSON, 0 renamed to .deck, 2 checked, 2 sound." in again.output
    (tmp_path / "bad.json").write_text('{"deck": ')
    stopped = runner.invoke(app, ["repair", str(tmp_path)])
    assert stopped.exit_code == 1
    assert "Stopped at" in stopped.output and "not valid JSON at line 1" in stopped.output
