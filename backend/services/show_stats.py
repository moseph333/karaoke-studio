"""A venue's numbers: what its shows have sung, counted for the host screen's stats page.

Every song a singer finishes is written down once (``sung``, called when a night's queue is
saved with a song newly sung; see ``services/activity_log``): who sang, what, in which room,
and whether they signed up from a phone. A song the host puts straight back on (Undo on
"the song is over") is taken back (``unsung``) and not counted twice.

``summary`` reads them for one room, or for every room (the owner's page), over a stretch of
nights: how many songs, singers and nights, the songs sung most, the singers who sang most,
the songs guests loved most (``services/show_loves``), and each night by itself.

**A night is a day that starts at six in the morning**, in the time zone of whoever asks: a
show that runs past midnight is one night, and the queue's own night (the id a host renews
with "Start a new night") is not used, because a host who only clears the finished songs
never renews it. The server does not know where the venue is, so the page says how far its
clock is from UTC (``tz_minutes``).

Two singers are one when only the capitals and spacing of their names differ, as the queue
has it. A song is its recording, by name and artist: a library song, and every karaoke video
whose queue entry says which recording it follows (``song`` and ``by``, from the search that
found it). A video that names no recording is counted by itself.
"""

from __future__ import annotations

import datetime
import time
from typing import Any

from backend.services import activity_log, show_loves
from backend.services.show_singers import clean_partners, join_names

# A night runs from this hour to the same hour the next day, by the asker's clock
NIGHT_STARTS_AT_HOUR = 6
# An entry sung and put back within this long was not sung: the host pressed Undo, which a
# toast offers for ten seconds. Longer than that and the singer went again
UNDO_SEC = 60
# How many rows a list of songs or singers has
TOP = 10
# How many nights are listed one by one, the latest first
NIGHTS_LISTED = 60
# The furthest a clock is from UTC, in minutes, with room to spare
TZ_MAX_MINUTES = 16 * 60
DAYS_MAX = 3660


def sung(room: str, entry: dict[str, Any], night: str = "", phone: bool = False) -> None:
    """A singer finished this queue entry. Never raises."""
    source = entry.get("source") or {}
    library = source.get("kind") == "library"
    partners = clean_partners(entry.get("partners"), entry.get("singer"))
    activity_log.record(
        "sung",
        room=room,
        entry=entry.get("id"),
        singer=entry.get("singer"),
        # Who else sang it, for a duet or a group: it is a song of each of them. The log
        # keeps plain values, so the names are one text, a line each (a name has no line
        # break: ``show_singers`` joins its words with single spaces)
        **({"partners": "\n".join(partners)} if partners else {}),
        title=source.get("title"),
        artist=source.get("artist"),
        source="library" if library else "youtube",
        ref=source.get("projectId") if library else source.get("videoId"),
        song=source.get("song"),
        by=source.get("by"),
        night=night,
        phone=bool(phone),
    )


def unsung(room: str, entry_id: str, always: bool = False) -> None:
    """A queue entry that was sung waits again. It takes the song back when that follows
    within UNDO_SEC, or whenever ``always`` (the host named it as put back with Undo).
    Never raises."""
    activity_log.record("unsung", room=room, entry=entry_id, **({"always": True} if always else {}))


def _fold(text: Any) -> str:
    return " ".join(str(text or "").split()).casefold()


def _singers(event: dict[str, Any]) -> list[str]:
    """Everybody who sang a counted song, as written: its singer, then the partners."""
    singer = event.get("singer")
    partners = event.get("partners")
    listed = partners.split("\n") if isinstance(partners, str) else []
    return [str(singer or ""), *clean_partners(listed, singer)]


def _songs(room: str | None) -> list[dict[str, Any]]:
    """The songs sung in the room (every room when None), oldest first, without the ones
    that were put straight back on."""
    kept: list[dict[str, Any]] = []
    # Where each entry's latest song stands in ``kept``, by room and entry
    latest: dict[tuple[str, str], int] = {}
    for event in activity_log.events(("sung", "unsung")):
        where = event.get("room")
        if not isinstance(where, str) or (room is not None and where != room):
            continue
        key = (where, str(event.get("entry") or ""))
        if event["k"] == "sung":
            if not _fold(event.get("singer")) or not _fold(event.get("title")):
                continue
            latest[key] = len(kept)
            kept.append(event)
        else:
            at = latest.pop(key, None)
            if at is not None and (
                event.get("always") is True or event["t"] - kept[at]["t"] <= UNDO_SEC
            ):
                kept[at] = {}
    return [event for event in kept if event]


def night_of(when: float, tz_minutes: int) -> datetime.date:
    """The night a moment belongs to: its date by the asker's clock, six hours behind."""
    shifted = when + tz_minutes * 60 - NIGHT_STARTS_AT_HOUR * 3600
    return datetime.datetime.fromtimestamp(shifted, datetime.UTC).date()


def _named(event: dict[str, Any]) -> tuple[str, str, str]:
    """A sung song's name, whose it is and what that is: ``song`` for the recording a video
    follows, ``library`` for the venue's own song, ``youtube`` for a video that names no
    recording (its "artist" is then the channel that uploaded it)."""
    if _fold(event.get("song")):
        return str(event["song"]), str(event.get("by") or ""), "song"
    kind = "library" if event.get("source") == "library" else "youtube"
    return str(event.get("title") or ""), str(event.get("artist") or ""), kind


def _song_key(event: dict[str, Any]) -> tuple[str, ...]:
    """What makes two sung songs the same song: the recording, by name and artist, whether
    it was sung from the library or over a video that follows it; else the library song or
    the video itself."""
    name, by, kind = _named(event)
    if kind != "youtube" and _fold(by):
        return ("song", _fold(name), _fold(by))
    return (kind, str(event.get("ref") or _fold(name)))


def _top_songs(songs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: dict[tuple[str, ...], dict[str, Any]] = {}
    for event in songs:
        row = rows.setdefault(_song_key(event), {"count": 0, "singers": set(), "last": 0})
        row["count"] += 1
        row["singers"].update(_fold(name) for name in _singers(event))
        if event["t"] >= row["last"]:
            # Named as it was last sung: a video's title, a library song's as it is now
            name, by, kind = _named(event)
            row.update(last=event["t"], title=name, artist=by, source=kind)
    ranked = sorted(rows.values(), key=lambda row: (-row["count"], -row["last"]))
    return [
        {
            "title": row["title"],
            "artist": row["artist"] or "",
            "source": row["source"],
            "count": row["count"],
            "singers": len(row["singers"]),
            "last_sung": row["last"],
        }
        for row in ranked[:TOP]
    ]


def _top_singers(songs: list[dict[str, Any]], tz_minutes: int) -> list[dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for event in songs:
        for name in _singers(event):
            row = rows.setdefault(_fold(name), {"songs": 0, "nights": set(), "last": 0})
            row["songs"] += 1
            row["nights"].add(night_of(event["t"], tz_minutes))
            if event["t"] >= row["last"]:
                row.update(last=event["t"], singer=name)
    ranked = sorted(rows.values(), key=lambda row: (-row["songs"], -row["last"]))
    return [
        {
            "singer": row["singer"],
            "songs": row["songs"],
            "nights": len(row["nights"]),
            "last_sung": row["last"],
        }
        for row in ranked[:TOP]
    ]


def _top_loved(songs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The singings loved most (``services/show_loves``): each the latest singing of its
    queue entry, since an encore's loves are the first singing's, with how many people loved
    it. A singing nobody loved is not listed."""
    counts = show_loves.counts()
    latest: dict[tuple[str, str], dict[str, Any]] = {}
    for event in songs:
        key = (str(event.get("room") or ""), str(event.get("entry") or ""))
        if counts.get(key):
            latest[key] = event
    ranked = sorted(latest.items(), key=lambda item: (-counts[item[0]], -item[1]["t"]))
    rows = []
    for key, event in ranked[:TOP]:
        name, by, kind = _named(event)
        rows.append(
            {
                "singer": join_names(_singers(event)),
                "title": name,
                "artist": by or "",
                "source": kind,
                "loves": counts[key],
                "sung_at": event["t"],
            }
        )
    return rows


def _by_night(songs: list[dict[str, Any]], tz_minutes: int) -> list[dict[str, Any]]:
    """Each night by itself, the latest first."""
    nights: dict[datetime.date, dict[str, Any]] = {}
    for event in songs:
        night = nights.setdefault(
            night_of(event["t"], tz_minutes),
            {"songs": 0, "singers": set(), "phones": 0, "first": event["t"], "name": ""},
        )
        night["songs"] += 1
        night["singers"].update(_fold(name) for name in _singers(event))
        night["phones"] += 1 if event.get("phone") is True else 0
        night["last"] = event["t"]
        # The name the night ended under
        night["name"] = event.get("night") or night["name"]
    return [
        {
            "day": day.isoformat(),
            "name": night["name"],
            "songs": night["songs"],
            "singers": len(night["singers"]),
            "from_phones": night["phones"],
            "first_song": night["first"],
            "last_song": night["last"],
        }
        for day, night in sorted(nights.items(), reverse=True)
    ]


def summary(
    room: str | None = None,
    *,
    days: int = 0,
    tz_minutes: int = 0,
    now: float | None = None,
) -> dict[str, Any]:
    """What the room's shows have sung (every room's when ``room`` is None) over the last
    ``days`` nights, tonight included: 1 is tonight alone, 0 is everything counted.

    Answers ``since`` (when the first song was counted here, None when none has been),
    ``tonight`` (the night it is now, as a date), and for the stretch asked for: ``songs``,
    ``singers`` and ``nights`` (how many), ``from_phones`` (songs signed up for from a
    phone), ``library`` and ``videos`` (songs of each kind), ``top_songs`` and
    ``top_singers`` (the TOP of each), ``top_loved`` (the TOP singings guests loved most,
    each its ``singer``, ``title``, ``artist``, ``source``, how many ``loves`` and when it
    was ``sung_at``), and ``by_night`` (the latest NIGHTS_LISTED nights,
    each with its ``day``, ``name``, ``songs``, ``singers`` and when its first and last song
    ended)."""
    tz_minutes = max(-TZ_MAX_MINUTES, min(TZ_MAX_MINUTES, int(tz_minutes)))
    days = max(0, min(DAYS_MAX, int(days)))
    tonight = night_of(time.time() if now is None else now, tz_minutes)
    every = _songs(room)
    first = tonight - datetime.timedelta(days=days - 1) if days else None
    songs = [
        event
        for event in every
        if first is None or first <= night_of(event["t"], tz_minutes) <= tonight
    ]
    by_night = _by_night(songs, tz_minutes)
    return {
        "room": room,
        "days": days,
        "since": every[0]["t"] if every else None,
        "tonight": tonight.isoformat(),
        "songs": len(songs),
        "singers": len({_fold(name) for event in songs for name in _singers(event)}),
        "nights": len(by_night),
        "from_phones": sum(1 for event in songs if event.get("phone") is True),
        "library": sum(1 for event in songs if event.get("source") == "library"),
        "videos": sum(1 for event in songs if event.get("source") != "library"),
        "top_songs": _top_songs(songs),
        "top_singers": _top_singers(songs, tz_minutes),
        "top_loved": _top_loved(songs),
        "by_night": by_night[:NIGHTS_LISTED],
    }


def rooms() -> list[dict[str, Any]]:
    """Every room a song was sung in, with how many and when last, the busiest first: for
    the owner, who sees every room."""
    found: dict[str, dict[str, Any]] = {}
    for event in _songs(None):
        room = found.setdefault(event["room"], {"room": event["room"], "songs": 0})
        room["songs"] += 1
        room["last_song"] = event["t"]
    return sorted(found.values(), key=lambda room: (-room["songs"], room["room"]))
