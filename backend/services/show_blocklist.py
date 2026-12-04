"""A venue's do-not-play list: the artists and songs a show does not take.

A bar has songs it is tired of and artists it will not have sung. The host of its karaoke
night keeps a list of them on the host screen ("Do not play"), each entry an ``artist`` or a
``song`` and the words typed for it. The list is the room's (``show_night`` has the rooms): a
venue's host screen is in ``main``, and a show somebody runs at home has a list of its own,
empty until they write one. It is not part of a night, so "Start a new night" leaves it be.

What the list does:

- **Guests** (the venue's code, ``show_join``) are never offered what is on it. A karaoke
  video or a song of the library that matches leaves their lists, a sign-up for one is
  refused with the reason, and so is asking for one to be made (``routers/show``).
- **The host** is told, not stopped: the host screen marks a matching video, library song,
  phone sign-up and queue entry "Do not play" and still takes it. The host is the one who
  keeps the list, and a ticket on the bar is the host's to decide.

**The rule** (``matches``). A karaoke video has no artist and song fields, only a title such
as "Darius Rucker - Wagon Wheel (Karaoke Version)", so the rule reads titles:

- An entry of **one word** must be a whole name in the title: a part of it between dashes,
  brackets, bars or "by", "feat." and "in the style of", with words like "karaoke" and
  "version" left off its ends. The artist "Queen" matches "Queen - Bohemian Rhapsody" and
  "Bohemian Rhapsody (in the style of Queen)", never "ABBA - Dancing Queen".
- An entry of **two words or more** also matches wherever the title has those words in a
  row: "Wagon Wheel" matches "wagon wheel karaoke darius rucker".
- Capitals, accents, apostrophes, dots and a leading "The" do not count ("Beyonce" is
  "Beyoncé", "REM" is "R.E.M.", "Beatles" is "The Beatles", and "The Police" is one word).
- A **song** is looked for in the title alone. An **artist** is looked for in the title and
  in the artist beside it (a library song's artist, a video's channel), and may be one of
  several named together ("Elton John & Kiki Dee", "Future, Drake").

The rule's words are data (``backend/assets/shared/show_blocklist_rule.json``) and the rule
exists twice: here, for what guests are refused, and in ``frontend/src/utils/showBlocklist.ts``,
for what the host screen marks. Both run ``show_blocklist_cases.json``.

The file (``<data dir>/show_blocklist.json``) is read on every call and written atomically;
nothing is kept in memory.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import unicodedata
import uuid
from pathlib import Path
from typing import Any

from backend import config
from backend.project_store import write_text_atomically
from backend.services.show_requests import clean
from backend.shared_assets import load

logger = logging.getLogger("karaoke_backend")

BLOCKLIST_FILE_NAME = "show_blocklist.json"
MAIN_ROOM = "main"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
# Rooms with a list of their own. Past this, the one whose list was added to longest ago
# makes way, never ``main``
MAX_ROOMS = 200
KINDS = ("artist", "song")

_RULE: dict[str, Any] = load("show_blocklist_rule")
MAX_ENTRIES: int = _RULE["limits"]["entries"]
WORDS_MAX: int = _RULE["limits"]["words"]
_REMOVED = frozenset(_RULE["removed"])
_SPOKEN: dict[str, str] = _RULE["spoken"]
_SEPARATORS = frozenset(_RULE["separators"])
_CUTS = tuple(tuple(cut) for cut in _RULE["cut_at"])
_BETWEEN_ARTISTS = frozenset(_RULE["between_artists"])
_VERSION_WORDS = frozenset(_RULE["version_words"])
_BREAK = "|"
_COMMA = ","

FULL_DETAIL = (
    f"The list holds {MAX_ENTRIES} artists and songs, which is as many as it takes. "
    "Remove one to add another."
)

_lock = threading.RLock()


class ListFull(Exception):
    """The room's list holds MAX_ENTRIES entries already."""


def blocklist_file() -> Path:
    return Path(config.DATA_DIR) / BLOCKLIST_FILE_NAME


# --- The rule -----------------------------------------------------------------------------


def _plain(text: str) -> str:
    """Lower case, without accents, apostrophes or dots, and with "&", "+" and "$" as they
    are said."""
    out: list[str] = []
    for ch in unicodedata.normalize("NFKD", text.lower()):
        if ch in _REMOVED or unicodedata.category(ch).startswith("M"):
            continue
        out.append(_SPOKEN.get(ch, ch))
    return "".join(out)


def _marked(text: str) -> str:
    """The text's letters and digits with single marks between them: ``|`` where the title
    starts another part, a comma where it has one, a space for anything else. A hyphen
    inside a word ("Jay-Z") is a space; one that stands alone starts another part."""
    chars = list(_plain(text))
    out: list[str] = []
    for index, ch in enumerate(chars):
        if ch.isalnum():
            out.append(ch)
        elif ch in _SEPARATORS:
            out.append(_BREAK)
        elif ch == "-":
            inside = (
                0 < index < len(chars) - 1
                and chars[index - 1].isalnum()
                and chars[index + 1].isalnum()
            )
            out.append(" " if inside else _BREAK)
        elif ch == _COMMA:
            out.append(_COMMA)
        else:
            out.append(" ")
    return "".join(out)


def _all_words(text: str) -> list[str]:
    return _marked(text).replace(_BREAK, " ").replace(_COMMA, " ").split()


def _cut(words: list[str]) -> list[list[str]]:
    """A part's words, divided where it says "by", "feat" or "style of"."""
    pieces: list[list[str]] = [[]]
    index = 0
    while index < len(words):
        for cut in _CUTS:
            if tuple(words[index : index + len(cut)]) == cut:
                pieces.append([])
                index += len(cut)
                break
        else:
            pieces[-1].append(words[index])
            index += 1
    return [piece for piece in pieces if piece]


def _name(words: list[str]) -> str:
    """A part of a title as a name: without the version words at its ends (unless it is
    made of nothing else) and without a leading "the"."""
    kept = list(words)
    while kept and kept[0] in _VERSION_WORDS:
        kept.pop(0)
    while kept and kept[-1] in _VERSION_WORDS:
        kept.pop()
    if not kept:
        kept = list(words)
    if len(kept) > 1 and kept[0] == "the":
        kept = kept[1:]
    return " ".join(kept)


def _names(text: str, *, artists: bool) -> set[str]:
    """The whole names a title is made of. With ``artists``, also each of several artists a
    part names together ("elton john and kiki dee", "future, drake")."""
    names: set[str] = set()
    for part in _marked(text).split(_BREAK):
        for piece in _cut(part.replace(_COMMA, " ").split()):
            names.add(_name(piece))
        if not artists:
            continue
        for chunk in part.split(_COMMA):
            for piece in _cut(chunk.split()):
                one: list[str] = []
                for word in [*piece, None]:
                    if word is None or word in _BETWEEN_ARTISTS:
                        if one:
                            names.add(_name(one))
                        one = []
                    else:
                        one.append(word)
    names.discard("")
    return names


def names_in(text: str) -> frozenset[str]:
    """The whole names a title (or an artist) is made of, as the rule reads them, without
    the parts that only say what kind of video it is ("karaoke version", "with lyrics").
    "ABBA - Dancing Queen (Karaoke Version)" and "Dancing Queen - ABBA | Karaoke" both give
    "abba" and "dancing queen": how ``show_history`` tells that two videos are one song."""
    return frozenset(
        name
        for name in _names(text, artists=False)
        if not all(word in _VERSION_WORDS for word in name.split())
    )


def key_words(words: str) -> list[str]:
    """An entry's words as they are compared: plain, and without a leading "the". Empty for
    words with no letter or digit in them, which match nothing."""
    plain = _all_words(words)
    return plain[1:] if len(plain) > 1 and plain[0] == "the" else plain


class _Read:
    """What a title and the artist beside it say, read once for every entry of a list."""

    def __init__(self, title: str, artist: str = "") -> None:
        self.song_names = _names(title, artists=False)
        self.artist_names = _names(title, artists=True) | _names(artist, artists=True)
        self.title_words = f" {' '.join(_all_words(title))} "
        self.artist_words = f" {' '.join(_all_words(artist))} "

    def has(self, kind: str, words: str) -> bool:
        key = key_words(words)
        if not key:
            return False
        name = " ".join(key)
        if name in (self.artist_names if kind == "artist" else self.song_names):
            return True
        if len(key) < 2:
            return False
        if f" {name} " in self.title_words:
            return True
        return kind == "artist" and f" {name} " in self.artist_words


def matches(kind: str, words: str, title: str, artist: str = "") -> bool:
    """Whether an entry (``kind`` and its ``words``) is what this title, and the artist
    beside it, name. See the module's docstring for the rule."""
    return _Read(title, artist).has(kind, words)


def blocked_by(
    entries: list[dict[str, Any]], title: str, artist: str = ""
) -> dict[str, Any] | None:
    """The first entry of a list that the title and artist match, or None."""
    if not entries:
        return None
    read = _Read(title, artist)
    return next((entry for entry in entries if read.has(entry["kind"], entry["words"])), None)


def refusal(entry: dict[str, Any]) -> str:
    """Why a guest cannot have what the entry names, in words for the guest."""
    if entry["kind"] == "artist":
        return f"This venue does not take songs by {entry['words']}. Pick another song."
    return f"This venue does not take “{entry['words']}”. Pick another song."


# --- The list -----------------------------------------------------------------------------


def _entry(raw: Any) -> dict[str, Any] | None:
    """A stored entry as the API gives it, or None for something that is not one."""
    if not isinstance(raw, dict):
        return None
    entry_id = raw.get("id")
    words = clean(raw.get("words"), WORDS_MAX)
    if not isinstance(entry_id, str) or not entry_id or raw.get("kind") not in KINDS:
        return None
    if not key_words(words):
        return None
    added_at = raw.get("added_at")
    return {
        "id": entry_id,
        "kind": raw["kind"],
        "words": words,
        "added_at": added_at if isinstance(added_at, int) and not isinstance(added_at, bool) else 0,
    }


def _read() -> dict[str, list[dict[str, Any]]]:
    """Every room's list, each in the order it was added to. A missing file is no lists, and
    so is one that cannot be read: guests are then refused nothing, and the next entry
    starts the file again."""
    path = blocklist_file()
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        logger.warning(f"Could not read {path.name}, starting the do-not-play lists again: {e}")
        return {}
    raw = stored.get("rooms") if isinstance(stored, dict) else None
    if not isinstance(raw, dict):
        return {}
    rooms: dict[str, list[dict[str, Any]]] = {}
    for name, listed in raw.items():
        if not isinstance(name, str) or not re.fullmatch(ROOM_PATTERN, name):
            continue
        if not isinstance(listed, list):
            continue
        entries: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in listed:
            entry = _entry(item)
            if entry and entry["id"] not in seen:
                seen.add(entry["id"])
                entries.append(entry)
        if entries:
            rooms[name] = entries[:MAX_ENTRIES]
    return rooms


def _write(rooms: dict[str, list[dict[str, Any]]]) -> None:
    """Raises what the disk raised (OSError on a full one), leaving the file as it was."""
    kept = {name: entries for name, entries in rooms.items() if entries}
    text = json.dumps({"version": 1, "rooms": kept}, ensure_ascii=False, indent=1)
    write_text_atomically(blocklist_file(), text)


def _in_order(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(entries, key=lambda entry: (entry["words"].casefold(), entry["kind"]))


def listing(room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """The room's list by its words, each entry an ``id``, a ``kind`` (``artist`` or
    ``song``), the ``words`` and when it was added (``added_at``, seconds since 1970)."""
    with _lock:
        return _in_order(_read().get(room, []))


def add(kind: str, words: str, room: str = MAIN_ROOM) -> dict[str, Any]:
    """Puts an artist or a song on the room's list and returns the entry. One that is on it
    already (the same kind and the same words as they are compared) is returned as it is.
    Raises ValueError for a kind that is not one or words with no letter or digit, ListFull
    when the list has no room, and OSError when the disk refuses the write."""
    words = clean(words, WORDS_MAX)
    key = key_words(words)
    if kind not in KINDS or not key:
        raise ValueError("an entry needs a kind and words")
    with _lock:
        rooms = _read()
        entries = rooms.get(room, [])
        same = next(
            (e for e in entries if e["kind"] == kind and key_words(e["words"]) == key), None
        )
        if same:
            return same
        if len(entries) >= MAX_ENTRIES:
            raise ListFull()
        if room not in rooms and len(rooms) >= MAX_ROOMS:
            idle = [name for name in rooms if name != MAIN_ROOM]
            if idle:
                del rooms[min(idle, key=lambda name: max(e["added_at"] for e in rooms[name]))]
        entry = {
            "id": uuid.uuid4().hex[:12],
            "kind": kind,
            "words": words,
            "added_at": int(time.time()),
        }
        rooms[room] = [*entries, entry]
        _write(rooms)
        return entry


def remove(entry_id: str, room: str = MAIN_ROOM) -> bool:
    """Takes an entry off the room's list; False when it has none with that id. Raises
    OSError when the disk refuses the write."""
    with _lock:
        rooms = _read()
        entries = rooms.get(room, [])
        kept = [e for e in entries if e["id"] != entry_id]
        if len(kept) == len(entries):
            return False
        rooms[room] = kept
        _write(rooms)
        return True
