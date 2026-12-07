"""Karaoke roulette: the song a singer gets when they let the wheel pick.

A show's host adds a singer without a song and the wheel draws one (``draw``). Nobody is told
which: the queue entry carries it, marked as a roulette song that has not been shown, and the
TV, the guests' phones (``show_night.song_told``) and the host screen itself all say "Karaoke
roulette" in its place until the host spins the wheel for the room, when that singer is up.

The wheel holds two lists, with even odds between them while both have songs:

- the studio's list of songs everybody knows (``song_picks.standards``), without its duets,
  each sung to a karaoke video. The video is found as a host would find it
  (``show_search.find``) and picked as a host handed that song would pick: a karaoke video of
  the song as recorded, by that artist, that can play here (``pick_video``). Never a lower
  key, a piano arrangement, half a duet or a video a host disliked here.
- the library's finished songs.

Even odds, not one draw over both lists: a roulette is fun with songs the room knows, and a
library of five hundred songs would otherwise crowd those out, as one of five would never
come up.

The host says which of the two the wheel holds (``wheel``, a setting of the night that each
draw is sent: ``show_night.clean_wheel``): the karaoke videos alone, which is what a night
starts with, the library alone or both. A wheel of the library alone never asks YouTube; a wheel of videos alone never
settles for a library song, and sings a song the library has to a video like any other.

A song or an artist on the room's do-not-play list is never drawn, and neither is a song
already in the night's queue (``exclude``, which the host screen sends: the queue is its
data). With the song come a few others the wheel passes on its way (``reel``).
"""

import logging
import random
from typing import Any

from backend.project_store import PROJECTS_LOCK
from backend.services import show_blocklist, show_search, song_picks, song_search

logger = logging.getLogger("karaoke_backend")

# The songs the wheel passes before it stops
REEL_SONGS = 8
# How many songs of the list are searched for before the wheel settles for the library: a
# search takes a second or two, and the host is waiting
STANDARD_TRIES = 3
# What a video's title may say and still be the song as recorded (``show_search.describe``)
PLAIN_NOTES = frozenset(
    {
        "Original key",
        "Backing vocals",
        "No backing vocals",
        "Guide melody",
        "No guide melody",
        "Album version",
        "Single version",
        "Radio edit",
    }
)
_PLAYS_AT_ONCE = ("embed", "copied")
# What the wheel may hold (backend/assets/shared/show_roulette.json, which the host screen
# reads too): the karaoke videos alone, the library alone or both lists. Which of them a
# night starts with is the night's to say (``show_night.DEFAULT_WHEEL``), not a draw's
VIDEOS, LIBRARY, BOTH = "videos", "library", "both"


class NothingToDraw(Exception):
    """Every song the wheel holds is in the queue already or on the do-not-play list, or the
    wheel holds the library alone and the library has no finished song."""


class SearchAway(Exception):
    """No karaoke video was found for the songs tried (YouTube did not answer, or lists none
    that fits) and the library has no song to draw instead."""


def library_key(project_id: str) -> str:
    return f"library:{project_id}"


def video_key(video_id: str) -> str:
    return f"video:{video_id}"


def standard_key(title: str, artist: str) -> str:
    return f"standard:{song_search.fold(title)}|{song_search.fold(artist)}"


def _library_songs() -> list[dict[str, Any]]:
    """The library's finished songs, each as the wheel holds a song: its ``key``, ``title``,
    ``artist`` and the queue ``source`` that sings it. The demo song is not one."""
    import backend.main as main_mod
    from backend.demo_song import DEMO_ID

    with PROJECTS_LOCK:
        ready = [
            {
                "id": str(proj.get("id") or key),
                "title": str(proj.get("title") or "").strip(),
                "artist": str(proj.get("artist") or "").strip(),
                "duration": proj.get("duration"),
                "thumbnail": proj.get("thumbnail_url"),
            }
            for key, proj in main_mod.projects.items()
            if proj.get("status") == "ready"
        ]
    songs = []
    for song in sorted(ready, key=lambda song: song["id"]):
        if song["id"] == DEMO_ID or not song["title"]:
            continue
        duration, thumbnail = song["duration"], song["thumbnail"]
        songs.append(
            {
                "key": library_key(song["id"]),
                "title": song["title"][:300],
                "artist": song["artist"][:300],
                "source": {
                    "kind": "library",
                    "projectId": song["id"],
                    "title": song["title"][:300],
                    "artist": song["artist"][:300],
                    "duration": duration if isinstance(duration, int | float) else None,
                    "thumbnail": thumbnail if isinstance(thumbnail, str) else None,
                },
            }
        )
    return songs


def _standard_songs() -> list[dict[str, Any]]:
    """The songs everybody knows that one singer can sing: the list without its duets. Each
    has no ``source`` yet: its video is looked for when it is drawn."""
    return [
        {
            "key": standard_key(song["title"], song["artist"]),
            "title": song["title"],
            "artist": song["artist"],
        }
        for song in song_picks.standards()
        if not song["duet"]
    ]


def pick_video(
    videos: list[dict[str, Any]], song: dict[str, Any], exclude: frozenset[str] = frozenset()
) -> dict[str, Any] | None:
    """The video of a search (``show_search.find``) a singer handed ``song`` would expect to
    sing to, or None when the search has none: its title or channel calls it karaoke and
    names the song, it says nothing of a version but what ``PLAIN_NOTES`` allows, it follows
    this artist's recording where the search could tell whose it follows, no host disliked
    it here, it is not in the queue already and it can reach the stage. One that plays at
    once comes before one a copy has to be fetched of, and one known to follow the artist's
    recording before one that names nobody's; otherwise the search's own order stands."""
    wanted = set(song_search.words(song_search.base_title(song["title"])))

    def fits(video: dict[str, Any]) -> bool:
        if not video.get("karaoke") or video.get("stage") == "never":
            return False
        if (video.get("here") or {}).get("mark") == "dislike":
            return False
        if video_key(video["id"]) in exclude or set(video.get("notes") or []) - PLAIN_NOTES:
            return False
        if not wanted <= set(song_search.words(video["title"])):
            return False
        recording = video.get("recording")
        return not recording or song_search.same_artist(recording["artist"], song["artist"])

    fitting = [video for video in videos if fits(video)]
    fitting.sort(
        key=lambda video: (
            0 if video.get("stage") in _PLAYS_AT_ONCE else 1,
            0 if video.get("recording") else 1,
        )
    )
    return fitting[0] if fitting else None


def _video_source(video: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "youtube",
        "videoId": video["id"],
        "title": video["title"],
        "artist": video.get("artist") or "",
        "duration": video.get("duration"),
        "thumbnail": video.get("thumbnail"),
    }


def _with_video(
    songs: list[dict[str, Any]], exclude: frozenset[str]
) -> tuple[dict[str, Any] | None, bool]:
    """The first of ``songs`` a fitting karaoke video is found for, with that video as its
    ``source``, and whether YouTube answered. A search that fails ends the looking: the
    next would fail too, and the host is waiting."""
    for song in songs:
        try:
            videos = show_search.find(f"{song['title']} {song['artist']}")
        except Exception as exc:
            logger.info(f"The roulette could not search for '{song['title']}': {exc}")
            return None, False
        video = pick_video(videos, song, exclude)
        if video:
            return {**song, "source": _video_source(video)}, True
    return None, True


def draw(
    room: str = show_blocklist.MAIN_ROOM,
    exclude: frozenset[str] | set[str] = frozenset(),
    rng: random.Random | None = None,
    wheel: str = BOTH,
) -> dict[str, Any]:
    """Draws a song for a singer of the room's night: its ``key`` (what a later draw leaves
    out), the ``song`` as the wheel names it (``title`` and ``artist``), the queue
    ``source`` that sings it (a library song or a karaoke video, as the host screen queues
    one) and the ``reel``, a few other songs the wheel passes before it stops.

    ``exclude`` are the keys of what tonight's queue already holds: a song drawn before
    (its ``key``), a library song (``library_key``) and a video (``video_key``).

    ``wheel`` is what the wheel holds: the karaoke ``videos`` alone, the ``library`` alone
    or ``both`` lists (and both for anything else: the route sends one of the three, the
    night's own unless the host screen says another). The reel passes only songs of the
    lists it holds.

    Raises NothingToDraw when nothing is left to draw, and SearchAway when no karaoke video
    was found for the songs tried and the wheel has no library song to draw instead."""
    rng = rng or random.Random()
    taken = frozenset(exclude)
    blocked = show_blocklist.listing(room)

    def allowed(song: dict[str, Any]) -> bool:
        return not show_blocklist.blocked_by(blocked, song["title"], song["artist"])

    library = [song for song in _library_songs() if allowed(song)] if wheel != VIDEOS else []
    # A song of the list that the library has is sung from the library, while the wheel
    # holds the library
    made_here = {standard_key(song["title"], song["artist"]) for song in library}
    standards = (
        [song for song in _standard_songs() if allowed(song) and song["key"] not in made_here]
        if wheel != LIBRARY
        else []
    )
    names = [{"title": song["title"], "artist": song["artist"]} for song in standards + library]
    library = [song for song in library if song["key"] not in taken]
    standards = [song for song in standards if song["key"] not in taken]
    if not library and not standards:
        raise NothingToDraw()
    rng.shuffle(library)
    rng.shuffle(standards)

    drawn: dict[str, Any] | None = None
    if not library or (standards and rng.random() < 0.5):
        drawn, _answered = _with_video(standards[:STANDARD_TRIES], taken)
    if drawn is None and library:
        drawn = library[0]
    if drawn is None:
        # YouTube did not answer, or the songs tried have no video that fits: another draw
        # tries other songs
        raise SearchAway()

    song = {"title": drawn["title"], "artist": drawn["artist"]}
    others = [name for name in names if name != song]
    return {
        "key": drawn["key"],
        "song": song,
        "source": drawn["source"],
        "reel": rng.sample(others, min(REEL_SONGS, len(others))),
    }
