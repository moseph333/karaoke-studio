"""Search API router: the song search behind the intake box (songs from the music catalogs,
see ``services/song_search``), the YouTube upload search it falls back to, and the songs
offered to somebody who does not know what to sing (``services/song_picks``). All three
mark the results that are already in the library."""

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from backend.background_jobs import BUSY_PIPELINE_STATES
from backend.project_store import PROJECTS_LOCK, merge_disk_projects
from backend.schemas import SearchRequest, SongSearchRequest
from backend.services import song_picks, song_search

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["search"])

# A library song this much longer or shorter is another recording of the title
LIBRARY_SAME_SONG_SEC = 15.0
_LIBRARY_STATES = BUSY_PIPELINE_STATES | {"ready"}


def _library_songs() -> list[dict[str, Any]]:
    """What the search needs of each library song that is ready or being made: its ids,
    title, artist, length and status. A snapshot, taken under the lock."""
    import backend.main as main_mod

    merge_disk_projects(main_mod.projects)
    songs: dict[int, dict[str, Any]] = {}
    with PROJECTS_LOCK:
        for key, proj in main_mod.projects.items():
            if not isinstance(proj, dict) or proj.get("status") not in _LIBRARY_STATES:
                continue
            # A song stored under its id and its track id is one dict
            entry = songs.setdefault(
                id(proj),
                {
                    "ids": set(),
                    "id": proj.get("id") or key,
                    "status": proj.get("status"),
                    "title": str(proj.get("title") or ""),
                    "artist": str(proj.get("artist") or ""),
                    "duration": proj.get("duration"),
                },
            )
            entry["ids"].update(str(i) for i in (key, proj.get("id"), proj.get("track_id")) if i)
    return list(songs.values())


def _in_library(
    library: list[dict[str, Any]],
    track_ids: list[str],
    title: str = "",
    artist: str = "",
    duration: float | None = None,
) -> dict[str, Any] | None:
    """The library song a result is: made from the same catalog song or video, or with the
    same title and artist and about the same length (a pasted YouTube link and a searched
    song end up as different ids for one recording)."""
    for entry in library:
        if entry["ids"] & set(track_ids):
            return entry
    if not title or not artist:
        return None
    # The same recording by name: "Halo" is not "Halo (Live)", whatever their lengths
    wanted = song_search.title_key(title)
    plain = not song_search.version_labels(title)
    for entry in library:
        if song_search.title_key(entry["title"]) != wanted:
            continue
        if not song_search.same_artist(entry["artist"], artist):
            continue
        length = entry["duration"]
        if isinstance(length, (int, float)) and length > 0 and duration:
            if abs(length - duration) <= LIBRARY_SAME_SONG_SEC:
                return entry
        elif plain:
            return entry
    return None


def _mark(result: dict[str, Any], entry: dict[str, Any] | None) -> dict[str, Any]:
    result["project_id"] = entry["id"] if entry else None
    result["project_status"] = entry["status"] if entry else None
    return result


@router.post(
    "/api/search/songs",
    summary="Search for songs by title, artist or both",
)
def search_songs(req: SongSearchRequest):
    """Songs for the typed words, best first, from the music catalogs in
    `SONG_SEARCH_SOURCES` (Deezer and the iTunes Store by default). Misspellings are
    tolerated; `corrected` is the respelled query when one was searched as well. Start a
    result with `POST /api/process` and its `url`.

    `sources` lists the catalogs that answered. When it is empty (none is configured, or
    none could be reached) `results` is empty too: search YouTube uploads with
    `POST /api/search` instead. A result that is already in the library carries its
    `project_id` and `project_status`."""
    try:
        outcome = song_search.search_songs(req.query)
    except Exception as e:
        logger.exception("Song search failed")
        raise HTTPException(status_code=500, detail="Search failed. Try again in a moment.") from e
    library = _library_songs() if outcome.results else []
    return {
        "query": " ".join(req.query.split()),
        "corrected": outcome.corrected,
        "sources": list(outcome.sources),
        "results": [
            _mark(
                song.public(),
                _in_library(library, song.track_ids, song.title, song.artist, song.duration),
            )
            for song in outcome.results[: req.limit or 8]
        ],
    }


@router.post("/api/search", summary="Search YouTube uploads")
def search_tracks(req: SearchRequest):
    """YouTube uploads for the typed words, in YouTube's order: for a song the catalogs do
    not list, or a particular upload of one. A result that is already in the library
    carries its `project_id` and `project_status`."""
    import backend.main as main_mod

    try:
        results = main_mod.downloader.search_tracks(req.query, limit=req.limit or 5)
        library = _library_songs() if results else []
        return {
            "results": [
                _mark(dict(r), _in_library(library, [str(r["id"])] if r.get("id") else []))
                for r in results
            ]
        }
    except Exception as e:
        logger.exception("Search failed")
        raise HTTPException(status_code=500, detail="Search failed. Try again in a moment.") from e


# What a song that is ready here says of itself in the picks
_READY_FIELDS = ("id", "title", "artist", "duration", "thumbnail_url", "created_by")


def _ready_snapshots() -> list[dict[str, Any]]:
    """What the picks need of every library song, each song once. Taken under the lock."""
    import backend.main as main_mod

    merge_disk_projects(main_mod.projects)
    fields = (*_READY_FIELDS, "status", "created_at", "favorited_by")
    with PROJECTS_LOCK:
        songs = {
            id(proj): {field: proj.get(field) for field in fields} | {"id": proj.get("id") or key}
            for key, proj in main_mod.projects.items()
            if isinstance(proj, dict)
        }
    for song in songs.values():
        song["favorited_by"] = list(song["favorited_by"] or [])
    return list(songs.values())


def _standard(entry: dict[str, Any], library: list[dict[str, Any]]) -> dict[str, Any]:
    """A standard as a result: Deezer's song for it, else its title and artist alone, with
    an empty `url` (nothing to start it with: the studio searches for it instead)."""
    song = entry["song"]
    if song is not None:
        result = song.public()
        in_library = _in_library(library, song.track_ids, song.title, song.artist, song.duration)
    else:
        result = {
            "id": "standard-" + "-".join(song_search.words(f"{entry['title']} {entry['artist']}")),
            "url": "",
            "title": entry["title"],
            "artist": entry["artist"],
        }
        in_library = _in_library(library, [], entry["title"], entry["artist"])
    result["duet"] = entry["duet"]
    return _mark(result, in_library)


@router.get("/api/search/picks", summary="Songs to start with")
def song_picks_route(
    user: str | None = Query(
        default=None,
        max_length=200,
        description="The nickname asking: their own songs and favourites are not offered",
    ),
    page: int = Query(
        default=0, ge=0, le=10_000, description="Which page of the standards; they wrap round"
    ),
):
    """Songs for somebody who does not know what to sing, in three lists.

    `ready`: up to five songs other people made here, the most favourited first, each with
    its `project_id`: they open at once. `standards`: a page of eight songs everybody knows,
    from the studio's own list, in an order that changes daily; `page` and `pages` say which
    page this is and how many there are. `popular`: Deezer's chart.

    A standard and a chart song are shaped like a result of `POST /api/search/songs` and
    start the same way, with `POST /api/process` and their `url`; a standard also says
    whether it is a `duet`. A standard Deezer does not list, and every one when Deezer is
    not among `SONG_SEARCH_SOURCES` or does not answer, has an empty `url` and no artwork:
    search for it by its title and artist. `popular` is empty then.

    Deezer is asked by this route alone, so nothing is sent there until somebody asks for
    the lists."""
    try:
        picks = song_picks.catalog_picks(page)
        snapshots = _ready_snapshots()
    except Exception as e:
        logger.exception("Song picks failed")
        raise HTTPException(status_code=500, detail="That did not work. Try again.") from e
    library = _library_songs()
    return {
        "ready": [
            {field: song.get(field) for field in _READY_FIELDS}
            | {"project_id": song["id"], "project_status": "ready"}
            for song in song_picks.ready_songs(snapshots, user or "")
        ],
        "standards": [_standard(entry, library) for entry in picks["standards"]],
        "page": picks["page"],
        "pages": picks["pages"],
        "popular": [
            _mark(
                song.public(),
                _in_library(library, song.track_ids, song.title, song.artist, song.duration),
            )
            for song in picks["popular"]
        ],
    }
