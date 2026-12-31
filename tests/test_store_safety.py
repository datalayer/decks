# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The store's writes: one at a time, never waiting forever, with backups."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
import yaml

from datalayer_decks import storage
from datalayer_decks.repair import repair
from datalayer_decks.storage import DeckStore, StoreBusy, directory_lock


def _deck(title: str) -> dict:
    return {"deck": {"title": title}, "slides": [{"type": "title", "title": title}]}


def test_the_lock_is_reentrant_in_a_thread(tmp_path: Path) -> None:
    store = DeckStore(tmp_path)
    with store.locked():
        store.put("talks", "a", _deck("A"))  # takes the lock again: no deadlock
        with store.locked():
            store.delete("talks/a")
    assert store.list() == []


def test_another_process_holding_the_lock_makes_a_write_fail_in_bounded_time(tmp_path: Path, monkeypatch) -> None:
    holder = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import sys, time; from pathlib import Path; from datalayer_decks.storage import directory_lock\n"
            "with directory_lock(Path(sys.argv[1])):\n    print('held', flush=True); time.sleep(5)",
            str(tmp_path),
        ],
        stdout=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1])},
    )
    try:
        assert holder.stdout is not None and holder.stdout.readline().strip() == "held"
        monkeypatch.setattr(storage, "LOCK_TIMEOUT", 0.3)
        started = time.monotonic()
        with pytest.raises(StoreBusy):
            with directory_lock(tmp_path, timeout=0.3):
                pass
        assert time.monotonic() - started < 2
    finally:
        holder.kill()
        holder.wait()
    # Released with its process: the next write goes through.
    DeckStore(tmp_path).put("", "after", _deck("After"))


def test_two_threads_writing_one_store_never_interleave(tmp_path: Path) -> None:
    store = DeckStore(tmp_path)
    inside = 0
    overlaps = []
    guard = threading.Lock()

    def write(n: int) -> None:
        nonlocal inside
        for i in range(20):
            with store.locked():
                with guard:
                    inside += 1
                    overlaps.append(inside)
                store.put("t", f"d{n}", _deck(f"{n}-{i}"))
                with guard:
                    inside -= 1

    threads = [threading.Thread(target=write, args=(n,)) for n in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert not any(thread.is_alive() for thread in threads)
    assert max(overlaps) == 1
    assert sorted(record.id for record in store.list()) == ["t/d0", "t/d1", "t/d2", "t/d3"]


def test_a_save_backs_up_what_it_replaces_at_most_once_a_minute(tmp_path: Path, monkeypatch) -> None:
    store = DeckStore(tmp_path)
    store.put("talks", "q3", _deck("v1"))
    assert store.backups("talks/q3") == []  # nothing replaced yet
    store.put("talks", "q3", _deck("v2"))
    store.put("talks", "q3", _deck("v3"))
    backups = store.backups("talks/q3")
    assert len(backups) == 1 and yaml.safe_load(backups[0].read_text())["deck"]["title"] == "v1"
    assert backups[0].parent == tmp_path / ".backups" / "talks" / "q3"
    monkeypatch.setattr(storage, "BACKUP_EVERY", 0.0)
    store.put("talks", "q3", _deck("v4"))
    assert [yaml.safe_load(p.read_text())["deck"]["title"] for p in store.backups("talks/q3")] == ["v1", "v3"]


def test_a_delete_is_always_backed_up_and_backups_are_bounded(tmp_path: Path, monkeypatch) -> None:
    store = DeckStore(tmp_path)
    store.put("", "solo", _deck("solo"))
    store.delete("solo")
    assert [p.parent.name for p in store.backups("solo")] == ["solo"]
    assert (tmp_path / ".backups" / "-" / "solo").is_dir()
    monkeypatch.setattr(storage, "BACKUP_EVERY", 0.0)
    monkeypatch.setattr(storage, "BACKUP_KEEP", 3)
    for i in range(6):
        store.put("", "solo", _deck(f"v{i}"))
    assert len(store.backups("solo")) == 3


def test_backups_are_neither_decks_nor_repaired(tmp_path: Path, monkeypatch) -> None:
    store = DeckStore(tmp_path)
    monkeypatch.setattr(storage, "BACKUP_EVERY", 0.0)
    store.put("talks", "q3", _deck("v1"))
    store.put("talks", "q3", _deck("v2"))
    # A stray JSON and a broken file in the backups are not the repair's to
    # convert or check; a backup named .yaml is only renamed, as a deck is.
    (tmp_path / ".backups" / "talks" / "q3" / "old.json").write_text("{not json")
    (tmp_path / ".backups" / "talks" / "q3" / "broken.yaml").write_text("deck: [")
    assert [record.id for record in store.list()] == ["talks/q3"]
    report = repair(tmp_path)
    assert report.ok and report.converted == []
    assert report.checked == [tmp_path / "talks" / "q3.deck"]
    assert report.backups_renamed == 1 and (tmp_path / ".backups" / "talks" / "q3" / "broken.deck").is_file()
    assert (tmp_path / ".backups" / "talks" / "q3" / "old.json").is_file()


def test_a_process_given_a_state_directory_and_one_given_none_wait_for_each_other(tmp_path: Path) -> None:
    folder, state = tmp_path / "decks", tmp_path / "state"
    folder.mkdir()
    holder = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import sys, time; from datalayer_decks.storage import DeckStore\n"
            "with DeckStore(sys.argv[1], sys.argv[2]).locked():\n    print('held', flush=True); time.sleep(5)",
            str(folder),
            str(state),
        ],
        stdout=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1])},
    )
    try:
        assert holder.stdout is not None and holder.stdout.readline().strip() == "held"
        started = time.monotonic()
        with pytest.raises(StoreBusy):
            # The same folder, reached by another path and with no state directory.
            with directory_lock(tmp_path / "state" / ".." / "decks", timeout=0.3):
                pass
        assert time.monotonic() - started < 2
    finally:
        holder.kill()
        holder.wait()
    # Nothing was written in the folder for the lock.
    assert list(folder.iterdir()) == []
