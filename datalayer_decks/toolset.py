# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

"""The `decks` toolset: read and edit a deck's slides, texts and components."""

from __future__ import annotations

from typing import Annotated, Any, Dict, Optional, Sequence, Union

from loro_sync.kinds.deck import DeckModel, parse_path
from loro_sync.mcp import KindExtension, RoomSession, discover_rooms, page
from mcp.types import CallToolResult
from loro_sync.protocol import KIND_DECK
from pydantic import Field
from reactor_mcp_server import ToolSpec

from .__version__ import __version__

RoomId = Annotated[str, Field(description="The deck's id: the room to work in.")]
SlideRef = Annotated[
    Union[int, str],
    Field(description="The slide: its id (a string), or its position from 0 (a number)."),
]
Path = Annotated[
    str,
    Field(description="Where in the slide, as a dotted path of keys and indexes: `title`, `items.2`, `left.blocks.0.content`."),
]

# How many slides the page of a deck holds at once: the default, and the most.
SHOWN_SLIDES = 20
SHOWN_SLIDES_MAX = 50


def _model(session: RoomSession) -> Any:
    return session.model


def _outline(index: int, slide: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {"index": index, "id": slide.get("id"), "type": slide.get("type")}
    for key in ("title", "heading", "statement", "quote"):
        if isinstance(slide.get(key), str) and slide[key]:
            out["title"] = slide[key]
            break
    return out


class DecksExtension(KindExtension):
    kind = KIND_DECK
    toolset = "decks"
    plugin = "datalayer-decks"
    version = __version__
    model = DeckModel
    where = "the slide they are on"
    seeds = True
    # What draws a deck in a conversation (`deck_show`): datalayer_decks/view/, built by `npm run build:view`.
    view = "datalayer_decks"
    description = "Read and edit a collaborative slide deck with the people who have it open."
    instructions = (
        "A deck is a list of slides, each with an id that stays its own while slides move, and each an "
        "object whose `type` says its layout. Read the deck with deck_read and a slide with deck_read_slide "
        "before editing: copy the shape of the slides that exist. Change one field with deck_set_slide_field "
        "rather than replacing a slide. Every edit is seen at once by everybody who has the deck open. "
        "deck_show draws the deck in the conversation, for the person: call it when they ask to see the deck "
        "or a slide, not to read it yourself."
    )

    def tools(self) -> Sequence[ToolSpec]:
        async def read(
            room_id: RoomId,
            offset: Annotated[int, Field(description="The first slide to list, from 0.")] = 0,
            limit: Annotated[int, Field(description="How many slides to list.")] = 50,
        ) -> Dict[str, Any]:
            """Read a deck: its meta and an outline of its slides, a page at a time.

            Returns `deck` (title, template...), `total_slides`, the `slides`
            of the page (`index`, `id`, `type`, `title`), the names of its
            `components`, and `next_offset` when there are more slides.
            """
            async with self.read(room_id) as session:
                model = _model(session)
                slides = model.slides()
                positions = page(len(slides), offset, limit)
                out: Dict[str, Any] = {
                    "deck": model.meta,
                    "total_slides": len(slides),
                    "slides": [_outline(at, slides[at]) for at in positions],
                    "components": [each["name"] for each in model.components()],
                }
                if positions.stop < len(slides):
                    out["next_offset"] = positions.stop
                return out

        async def show(
            room_id: RoomId,
            slide: Annotated[
                Optional[Union[int, str]],
                Field(description="The slide to open on: its id (a string), or its position from 0 (a number). The first of the run when left out."),
            ] = None,
            offset: Annotated[int, Field(description="The first slide of the run the page holds, from 0.", ge=0)] = 0,
            limit: Annotated[int, Field(description="How many slides the page holds.", ge=1, le=SHOWN_SLIDES_MAX)] = SHOWN_SLIDES,
        ) -> CallToolResult:
            """Show a deck to the person, drawn in the conversation: its slides, one at a time.

            For the person, where the conversation draws pages (MCP Apps).
            To read the deck yourself, use deck_read and deck_read_slide. The
            page holds a run of slides and asks for the next run by itself. A
            deck's own components and its diagrams are not drawn there.

            Returns a sentence saying what is shown; the page is handed the
            `deck`, the `slides` of the run, its `offset`, `total_slides`, the
            `slide` it opens on and the names of the deck's `components`.
            """
            async with self.read(room_id) as session:
                model = _model(session)
                slides = model.slides()
                at = offset
                if slide is not None:
                    at = model.index_of(model.get_slide(slide)["id"])
                    # The run that holds the slide asked for.
                    offset = at - at % limit
                positions = page(len(slides), offset, limit)
                at = min(max(at, positions.start), max(positions.stop - 1, positions.start))
                meta = model.meta
                title = meta.get("title") or "Untitled"
                said = (
                    f"The deck {title!r} is shown to the person, on slide {at + 1} of {len(slides)}."
                    if slides
                    else f"The deck {title!r} is shown to the person: it has no slide yet."
                )
                return self.shown(
                    said,
                    {
                        "deck": meta,
                        "slides": [slides[position] for position in positions],
                        "offset": positions.start,
                        "total_slides": len(slides),
                        "slide": at,
                        # Their names only: the code of a deck's components is not sent to the page.
                        "components": [each["name"] for each in model.components()],
                    },
                    {"room_id": room_id, "offset": positions.start, "limit": limit},
                )

        async def read_slide(room_id: RoomId, slide: SlideRef) -> Dict[str, Any]:
            """Read one slide in full. Returns its `index` and the `slide` object."""
            async with self.read(room_id) as session:
                model = _model(session)
                found = model.get_slide(slide)
                return {"index": model.index_of(found["id"]), "slide": found}

        async def insert_slide(
            room_id: RoomId,
            slide: Annotated[
                Dict[str, Any],
                Field(description="The slide: an object with a `type` and the fields of that layout. An `id` is given to it when it has none."),
            ],
            index: Annotated[
                Optional[int], Field(description="The position to insert at, from 0. Omit to append at the end.")
            ] = None,
        ) -> Dict[str, Any]:
            """Insert a slide. Returns its `id`, its `index` and `total_slides`."""
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.insert_slide(index, slide)
                session.show({"slide": slide_id})
                return {"id": slide_id, "index": model.index_of(slide_id), "total_slides": len(model)}

        async def duplicate_slide(
            room_id: RoomId,
            slide: SlideRef,
            index: Annotated[
                Optional[int], Field(description="The position of the copy, from 0. Omit to put it right after the slide.")
            ] = None,
        ) -> Dict[str, Any]:
            """Copy a slide under a new id. Returns the copy's `id`, its `index` and `total_slides`."""
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.duplicate_slide(slide, index)
                session.show({"slide": slide_id})
                return {"id": slide_id, "index": model.index_of(slide_id), "total_slides": len(model)}

        async def delete_slide(room_id: RoomId, slide: SlideRef) -> Dict[str, Any]:
            """Delete a slide. Returns the `deleted` slide's outline and `total_slides`."""
            async with self.write(room_id) as session:
                model = _model(session)
                found = model.get_slide(slide)
                deleted = _outline(model.index_of(found["id"]), found)
                model.delete_slide(found["id"])
                return {"deleted": deleted, "total_slides": len(model)}

        async def move_slide(
            room_id: RoomId,
            slide: SlideRef,
            to_index: Annotated[int, Field(description="The position it ends at, from 0.")],
        ) -> Dict[str, Any]:
            """Move a slide to another position. Returns its `id`, its new `index` and `total_slides`."""
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.get_slide(slide)["id"]
                model.move_slide(slide_id, to_index)
                session.show({"slide": slide_id})
                return {"id": slide_id, "index": model.index_of(slide_id), "total_slides": len(model)}

        async def set_slide_field(
            room_id: RoomId,
            slide: SlideRef,
            path: Path,
            value: Annotated[
                Any,
                Field(description="The new value: a string, a number, a boolean, an object or an array. A path ending at an array's length appends."),
            ],
        ) -> Dict[str, Any]:
            """Set one field of a slide, anywhere in it. A text is changed
            only where it differs, so what somebody else is typing in it is
            kept; an object is changed key by key.

            Returns the slide's `id`, the `path` and the `value` now there.
            """
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.get_slide(slide)["id"]
                model.set_slide_field(slide_id, path, value)
                session.show({"slide": slide_id, "path": parse_path(path)})
                return {"id": slide_id, "path": path, "value": model.get_slide_field(slide_id, path)}

        async def delete_slide_field(room_id: RoomId, slide: SlideRef, path: Path) -> Dict[str, Any]:
            """Remove a field of a slide, or one element of one of its arrays.

            Returns the slide's `id` and the `deleted` path.
            """
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.get_slide(slide)["id"]
                model.delete_slide_field(slide_id, path)
                session.show({"slide": slide_id})
                return {"id": slide_id, "deleted": path}

        async def edit_slide_text(
            room_id: RoomId,
            slide: SlideRef,
            path: Path,
            position: Annotated[int, Field(description="The character index to edit at, from 0.", ge=0)],
            delete: Annotated[int, Field(description="How many characters to remove from there.", ge=0)] = 0,
            insert: Annotated[str, Field(description="The text to insert there.")] = "",
        ) -> Dict[str, Any]:
            """Edit a text of a slide in place: at a character index, remove
            some characters and insert some text. For a small change in a
            long text (speaker notes, a code block).

            Returns the slide's `id`, the `path` and the `text` afterwards.
            """
            async with self.write(room_id) as session:
                model = _model(session)
                slide_id = model.get_slide(slide)["id"]
                text = model.splice_slide_text(slide_id, path, position, delete, insert)
                session.show({"slide": slide_id, "path": parse_path(path)})
                return {"id": slide_id, "path": path, "text": text}

        async def set_meta_field(
            room_id: RoomId,
            path: Annotated[str, Field(description="Where in the deck's meta, as a dotted path: `title`, `footer.note`.")],
            value: Annotated[Any, Field(description="The new value.")],
        ) -> Dict[str, Any]:
            """Set one field of the deck's meta (its title, its template, its footer...).

            Returns the deck's meta afterwards (`deck`).
            """
            async with self.write(room_id) as session:
                model = _model(session)
                model.set_meta_field(path, value)
                return {"deck": model.meta}

        async def read_component(
            room_id: RoomId,
            name: Annotated[str, Field(description="The component's name, from deck_read.")],
        ) -> Dict[str, Any]:
            """Read one component the deck carries. Returns its `name`, `code`, `description` and `props`."""
            async with self.read(room_id) as session:
                return _model(session).get_component(name)

        async def set_component(
            room_id: RoomId,
            component: Annotated[
                Dict[str, Any],
                Field(description="The component: `name` (required), `code`, `description`, `props`."),
            ],
        ) -> Dict[str, Any]:
            """Add a component to the deck, or change the one of that name.

            Returns its `name` and whether it was `added` (false: changed).
            """
            async with self.write(room_id) as session:
                added = _model(session).set_component(component)
                return {"name": component["name"], "added": added}

        async def delete_component(
            room_id: RoomId,
            name: Annotated[str, Field(description="The component's name.")],
        ) -> Dict[str, Any]:
            """Remove a component from the deck. Returns the `deleted` name."""
            async with self.write(room_id) as session:
                _model(session).delete_component(name)
                return {"deleted": name}


        return [
            self.spec("read", read, "Read Deck", read_only=True),
            self.spec("read_slide", read_slide, "Read Slide", read_only=True),
            self.show_spec(show, "Show Deck"),
            self.spec("insert_slide", insert_slide, "Insert Slide"),
            self.spec("duplicate_slide", duplicate_slide, "Duplicate Slide"),
            self.spec("delete_slide", delete_slide, "Delete Slide", destructive=True),
            self.spec("move_slide", move_slide, "Move Slide", idempotent=True),
            self.spec("set_slide_field", set_slide_field, "Set Slide Field", destructive=True, idempotent=True),
            self.spec("delete_slide_field", delete_slide_field, "Delete Slide Field", destructive=True),
            self.spec("edit_slide_text", edit_slide_text, "Edit Slide Text", destructive=True),
            self.spec("set_meta_field", set_meta_field, "Set Deck Meta Field", destructive=True, idempotent=True),
            self.spec("read_component", read_component, "Read Deck Component", read_only=True),
            self.spec("set_component", set_component, "Set Deck Component", destructive=True, idempotent=True),
            self.spec("delete_component", delete_component, "Delete Deck Component", destructive=True),
            *self.shared(),
        ]


def extension() -> DecksExtension:
    """The `reactor.mcp.extensions` entry point: on the rooms of the process."""
    return DecksExtension(discover_rooms())


__all__ = ["DecksExtension", "extension"]
