# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""What draws a deck in a conversation (``datalayer_decks/view/``) is built
by ``npm run build:view``, and a wheel carries it. A checkout that has not
built it tests the toolset with a stand-in drawing; ``test_view.py`` tests
the built one, and requires it where ``DATALAYER_DECKS_VIEW_BUILT`` is set
(the release, which builds it first)."""

import os
from importlib import resources

import pytest

from datalayer_decks.toolset import DecksExtension

VIEW_BUILT = (resources.files("datalayer_decks") / "view" / "view.js").is_file()
VIEW_REQUIRED = bool(os.environ.get("DATALAYER_DECKS_VIEW_BUILT"))

STAND_IN = "window.datalayerView = { render(root, data) { root.textContent = data.deck.title; } };"


@pytest.fixture(autouse=True)
def deck_view(monkeypatch):
    if not VIEW_BUILT and not VIEW_REQUIRED:
        monkeypatch.setattr(DecksExtension, "view_source", lambda self: (STAND_IN, ""))
