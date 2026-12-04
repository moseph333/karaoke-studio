"""Songs to start with, for somebody who does not know what to sing: the answer to the home
screen's "What should I sing?". Three lists.

``ready``: songs other people made on this server, the most favourited first. They are in
the library, so they open at once.

``standards``: songs everybody knows, from the studio's own list
(``backend/assets/karaoke_standards.json``, kept by hand). A day's order is the same for
everyone and the list is handed out a page at a time. Each song is looked up in Deezer's
search for its artwork, its preview and the link that starts it; one Deezer does not find,
or every one when Deezer is not asked, is listed by title and artist alone, without a link,
and the studio searches for it when it is picked.

``popular``: Deezer's chart, empty when Deezer is not asked or does not answer.

Deezer is asked only when the lists are asked for, never by a page that merely loads.
What it answered is kept for ``KEEP_SEC``, less than the quarter of an hour its preview
links last."""

import json
import math
import random
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import wait as wait_for
from datetime import date
from functools import cache
from pathlib import Path
from typing import Any

from backend import server_settings
from backend.services import song_search
from backend.services.song_search import Song

STANDARDS_FILE = Path(__file__).resolve().parent.parent / "assets" / "karaoke_standards.json"

PAGE_SIZE = 8
READY_SONGS = 5
POPULAR_SONGS = 8
# Deezer's preview links stop working after about fifteen minutes
KEEP_SEC = 600.0
# The lists answer within this, with whatever Deezer has said by then
DEADLINE_SEC = 6.0

# A pool of its own: search_songs waits on song_search's pool, so asking from inside that
# pool would leave its workers waiting for each other
_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="song-picks")
_LOCK = threading.Lock()
# The song Deezer has for a standard (None: it has none), and its chart, each with the
# time it stops being used
_FOUND: dict[tuple[str, str], tuple[float, Song | None]] = {}
_CHART: list[tuple[float, list[Song]]] = []


def reset() -> None:
    """Forgets what Deezer answered (tests)."""
    with _LOCK:
        _FOUND.clear()
        _CHART.clear()


@cache
def standards() -> tuple[dict[str, Any], ...]:
    """The studio's list of songs everybody knows: ``title``, ``artist`` and ``duet``."""
    listed = json.loads(STANDARDS_FILE.read_text(encoding="utf-8"))["songs"]
    return tuple(
        {"title": song["title"], "artist": song["artist"], "duet": bool(song.get("duet"))}
        for song in listed
    )


def page_count() -> int:
    return math.ceil(len(standards()) / PAGE_SIZE)


def standards_page(page: int, day: date | None = None) -> list[dict[str, Any]]:
    """One page of the list in the day's order. The order changes with the date and is the
    same for everybody that day, so what Deezer answered for a page serves every visitor;
    a page past the last starts over."""
    songs = list(standards())
    random.Random((day or date.today()).toordinal()).shuffle(songs)
    start = (page % page_count()) * PAGE_SIZE
    return songs[start : start + PAGE_SIZE]


def _key(entry: dict[str, Any]) -> tuple[str, str]:
    return song_search.fold(entry["title"]), song_search.fold(entry["artist"])


def find_standard(entry: dict[str, Any]) -> Song | None:
    """Deezer's song for a standard: the recording as released, by that act. Never a live
    take, a remix or a cover, which would not be the song the list means. None when Deezer
    lists no such song; raises LookupError when it did not answer."""
    outcome = song_search.search_songs(f"{entry['title']} {entry['artist']}", sources=("deezer",))
    if not outcome.sources:
        raise LookupError("Deezer did not answer")
    wanted = song_search.title_key(entry["title"])
    for song in outcome.results:
        # A remaster is the same recording, and for older songs the only one listed
        if set(song.versions) - {"remaster"} or song_search.title_key(song.title) != wanted:
            continue
        if song_search.same_artist(song.artist, entry["artist"]):
            return song
    return None


def _kept(entry: dict[str, Any]) -> tuple[bool, Song | None]:
    with _LOCK:
        kept = _FOUND.get(_key(entry))
    if kept and kept[0] > time.monotonic():
        return True, kept[1]
    return False, None


def _look_up(entry: dict[str, Any]) -> Song | None:
    song = find_standard(entry)
    with _LOCK:
        _FOUND[_key(entry)] = (time.monotonic() + KEEP_SEC, song)
    return song


def _chart() -> list[Song]:
    songs = song_search.chart_songs(POPULAR_SONGS * 2)
    if songs is None:
        raise LookupError("Deezer did not answer")
    with _LOCK:
        _CHART[:] = [(time.monotonic() + KEEP_SEC, songs)]
    return songs


def _answer(future: Future | None) -> Any:
    """What a finished lookup found; None for one that failed or is still running."""
    if future is None or not future.done() or future.exception() is not None:
        return None
    return future.result()


def catalog_picks(page: int = 0, day: date | None = None) -> dict[str, Any]:
    """The day's page of standards, each with Deezer's song for it (``song``, None when
    there is none to show), and the chart. Deezer is asked for what is not kept, side by
    side, and whatever has not answered within DEADLINE_SEC is left out of this answer."""
    entries = standards_page(page, day)
    asks_deezer = "deezer" in server_settings.song_search_sources()
    found: dict[tuple[str, str], Song | None] = {}
    lookups: dict[tuple[str, str], Future] = {}
    chart: list[Song] | None = None
    chart_lookup: Future | None = None
    if asks_deezer:
        with _LOCK:
            if _CHART and _CHART[0][0] > time.monotonic():
                chart = _CHART[0][1]
        if chart is None:
            chart_lookup = _POOL.submit(_chart)
        for entry in entries:
            kept, song = _kept(entry)
            if kept:
                found[_key(entry)] = song
            else:
                lookups[_key(entry)] = _POOL.submit(_look_up, entry)
        waiting = [*lookups.values(), *([chart_lookup] if chart_lookup else [])]
        if waiting:
            wait_for(waiting, timeout=DEADLINE_SEC)
        for key, lookup in lookups.items():
            found[key] = _answer(lookup)
        if chart is None:
            chart = _answer(chart_lookup)
    return {
        "standards": [{**entry, "song": found.get(_key(entry))} for entry in entries],
        "popular": (chart or [])[:POPULAR_SONGS],
        "page": page % page_count(),
        "pages": page_count(),
    }


def _made_at(proj: dict[str, Any]) -> float:
    made = proj.get("created_at")
    return float(made) if isinstance(made, (int, float)) and not isinstance(made, bool) else 0.0


def ready_songs(projects: list[dict[str, Any]], user: str = "") -> list[dict[str, Any]]:
    """The library songs to offer ``user``: ready, made by somebody else, not the demo song
    and not already among their favourites; the most favourited first, then the newest.
    ``projects`` are snapshots of the library's songs."""
    from backend.demo_song import DEMO_ID

    name = user.strip().casefold()

    def by_others(proj: dict[str, Any]) -> bool:
        if proj.get("status") != "ready" or proj.get("id") == DEMO_ID or not proj.get("title"):
            return False
        if name and str(proj.get("created_by") or "").strip().casefold() == name:
            return False
        fans = {str(fan).strip().casefold() for fan in proj.get("favorited_by") or []}
        return not (name and name in fans)

    songs = [proj for proj in projects if by_others(proj)]
    songs.sort(key=_made_at, reverse=True)
    songs.sort(key=lambda proj: len(proj.get("favorited_by") or []), reverse=True)
    return songs[:READY_SONGS]
