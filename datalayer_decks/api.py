# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The decks API: list, read, write and delete decks.

Mounted under ``/decks`` by the host, and by any Reactor host that installed
this distribution, since the extension's Python plugin provides the same
router. The frontend plugin's ``backendUrl`` points here.

A deck is written as YAML, the way it is stored: ``POST /decks`` and
``PUT /decks/{id}`` take the spec as the body, sent with
``Content-Type: application/yaml``, and its address as query parameters
(``collection``, ``slug``). Any other content type is refused (415), as is
YAML that is not a deck (400, saying why). Reading answers JSON records
(``id``, ``collection``, ``slug``, ``spec``), the listing included.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response

from .storage import DeckNotFound, DeckStore, InvalidDeck, InvalidDeckId, StoreBusy, load_deck, split_id

#: What a deck is sent as.
DECK_CONTENT_TYPE = "application/yaml"
#: The media types a write may be sent as: YAML's, the registered one first.
DECK_MEDIA_TYPES = frozenset({"application/yaml", "application/x-yaml", "text/yaml"})

#: The request body a write documents: the spec, as YAML text.
_YAML_BODY = {"requestBody": {"required": True, "content": {DECK_CONTENT_TYPE: {"schema": {"type": "string"}}}}}

_COLLECTION = "The family, or empty for a standalone deck."
_SLUG = "The address segment: lowercase, digits, - _ ."


async def _raw_body(request: Request) -> bytes:
    """The request's bytes as sent: FastAPI does not parse them, so the route can say why it refuses them."""
    return await request.body()


def _sent_deck(body: bytes, content_type: str | None) -> dict[str, Any]:
    """The deck a write carries: YAML (415 otherwise), and a deck (400 saying why not)."""
    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    if media_type not in DECK_MEDIA_TYPES:
        raise HTTPException(status_code=415, detail=f"A deck is sent as YAML (Content-Type: {DECK_CONTENT_TYPE}).")
    try:
        return load_deck(body)
    except InvalidDeck as error:
        raise HTTPException(status_code=400, detail=f"Not a deck: {error}") from error


# The page and the JSON share an address, told apart by ``Accept``: a browser
# that cached the page it navigated to answered the app's own fetch with it.
_ONE_ADDRESS_TWO_ANSWERS = {"Vary": "Accept", "Cache-Control": "no-cache"}


def _wants_html(request: Request) -> bool:
    """A browser navigating, as opposed to a client fetching JSON.

    A navigation says ``text/html`` first; ``fetch`` says ``*/*`` or
    ``application/json``. Only the first preference is read, so a client that
    lists both in some order it did not think about is still answered JSON.
    """
    accept = request.headers.get("accept", "")
    return accept.split(",", 1)[0].strip().lower().startswith("text/html")


def build_decks_router(store: DeckStore, ui_index: Path | None = None) -> APIRouter:
    """The API, and — given the interface's ``index.html`` — its addresses.

    A deck's address and its print view live under the same ``/decks`` prefix
    as the API, because the address *is* the deck's identity. A route with a
    ``path`` parameter would swallow a browser opening ``/decks/talks/q2/print``
    and answer it "not a deck id", so when the host serves an interface, a
    navigation (``Accept: text/html``) or a ``/print`` address gets that
    interface instead; the interface reads the address and shows the deck.
    """
    router = APIRouter(prefix="/decks", tags=["decks"])

    @router.get("")
    def list_decks() -> list[dict[str, Any]]:
        return [record.to_dict() for record in store.list()]

    @router.get("/{identifier:path}", response_model=None)
    def get_deck(identifier: str, request: Request, response: Response) -> dict[str, Any] | Response:
        response.headers["Vary"] = "Accept"
        if ui_index is not None and (identifier.endswith("/print") or _wants_html(request)):
            # One address, two answers: a cache must not hand the page to a fetch for the JSON.
            return FileResponse(ui_index, headers=_ONE_ADDRESS_TWO_ANSWERS)
        try:
            return store.get(identifier).to_dict()
        except InvalidDeckId as error:
            raise HTTPException(status_code=400, detail=f"Not a deck id: {error}") from error
        except StoreBusy as error:
            raise HTTPException(status_code=503, detail=str(error), headers={"Retry-After": "1"}) from error
        except DeckNotFound as error:
            raise HTTPException(status_code=404, detail=f"No deck {identifier}") from error

    @router.post("", status_code=201, openapi_extra=_YAML_BODY)
    def create_deck(
        slug: str = Query(default="", description=f"{_SLUG} Required."),
        collection: str = Query(default="", description=_COLLECTION),
        body: bytes = Depends(_raw_body),
        content_type: str | None = Header(None),
    ) -> dict[str, Any]:
        """Add a deck at ``collection/slug``: the body is its spec, as YAML.

        The slug is checked here rather than by FastAPI, so a client sending
        something other than YAML hears that first (415), not a missing slug.
        """
        spec = _sent_deck(body, content_type)
        if not slug:
            raise HTTPException(status_code=400, detail="A deck is added at an address: ?slug=… (and ?collection=…).")
        try:
            return store.put(collection, slug, spec).to_dict()
        except InvalidDeckId as error:
            raise HTTPException(status_code=400, detail=f"Not a deck id: {error}") from error
        except StoreBusy as error:
            raise HTTPException(status_code=503, detail=str(error), headers={"Retry-After": "1"}) from error

    @router.put("/{identifier:path}", openapi_extra=_YAML_BODY)
    def replace_deck(
        identifier: str,
        slug: str | None = Query(default=None, description=f"{_SLUG} Omitted: the deck's own."),
        collection: str | None = Query(default=None, description=f"{_COLLECTION} Omitted: the deck's own."),
        body: bytes = Depends(_raw_body),
        content_type: str | None = Header(None),
    ) -> dict[str, Any]:
        """Replace a deck's spec (the body, as YAML) — and move it, when the query names another address.

        A rename is a PUT whose ``slug`` or ``collection`` differs from the
        identifier's. The new record is written first and the old one removed
        after, so a failure on the way leaves the deck where it was rather
        than nowhere.
        """
        spec = _sent_deck(body, content_type)
        try:
            own_collection, own_slug = split_id(identifier)
            target_collection = own_collection if collection is None else collection
            target_slug = own_slug if slug is None else slug
            # One change under one lock: no other write lands between the two.
            with store.locked():
                store.get(identifier)
                record = store.put(target_collection, target_slug, spec)
                if record.id != identifier:
                    store.delete(identifier)
            return record.to_dict()
        except InvalidDeckId as error:
            raise HTTPException(status_code=400, detail=f"Not a deck id: {error}") from error
        except StoreBusy as error:
            raise HTTPException(status_code=503, detail=str(error), headers={"Retry-After": "1"}) from error
        except DeckNotFound as error:
            raise HTTPException(status_code=404, detail=f"No deck {identifier}") from error

    @router.delete("/{identifier:path}", status_code=204)
    def delete_deck(identifier: str) -> None:
        try:
            store.delete(identifier)
        except InvalidDeckId as error:
            raise HTTPException(status_code=400, detail=f"Not a deck id: {error}") from error
        except StoreBusy as error:
            raise HTTPException(status_code=503, detail=str(error), headers={"Retry-After": "1"}) from error
        except DeckNotFound as error:
            raise HTTPException(status_code=404, detail=f"No deck {identifier}") from error

    return router
