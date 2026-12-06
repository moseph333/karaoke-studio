"""A playlist's songs, read from its link, for a venue to put on its house music in one go.

A bar that plays a Spotify playlist between singers pastes its link where a song's name is
typed (``POST /api/show/music/search``), and the songs of the playlist are listed to add,
each as Spotify names it: a title, the first artist and a length, which is what
``show_music`` keeps of a song and what it is matched to a recording by.

Spotify has no public API without an account, so the playlist is read from the page Spotify
serves for embedding one in another site (``open.spotify.com/embed/playlist/<id>``), whose
data is a JSON block in the page. That page lists a playlist's first ``PAGE_SONGS`` songs
and no more, and only a public playlist. It can change without notice, like the song pages
``song_lookup`` reads: this module is where to fix it when it does.
"""

import html
import json
import logging
import re
from dataclasses import dataclass, field
from typing import Any

import requests

logger = logging.getLogger("karaoke_backend")

LOOKUP_TIMEOUT_SEC = 10
# The songs Spotify's embed page lists of a playlist, however long the playlist is
PAGE_SONGS = 100
TITLE_MAX = 200
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; KaraokeStudio)"}
_ID = r"[A-Za-z0-9]{22}"
_LINKS = (
    # https://open.spotify.com/playlist/<id>?si=…, with /intl-de/ or /embed/ in front
    re.compile(rf"(?i)^(?:https?://)?open\.spotify\.com/(?:[\w-]+/)*playlist/({_ID})(?:[/?#].*)?$"),
    re.compile(rf"^spotify:(?:user:[^:\s]+:)?playlist:({_ID})$"),
)
_DATA = re.compile(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', re.S)

UNREADABLE_DETAIL = (
    "That playlist could not be read. Only a public playlist can be: "
    "check that it is public on Spotify, then try again."
)
NO_ANSWER_DETAIL = "Spotify did not answer. Try again in a moment."
EMPTY_DETAIL = "That playlist has no songs."
NOT_A_PLAYLIST_DETAIL = (
    "That link is not a Spotify playlist. Paste a playlist's link, or type a song's name."
)


class PlaylistUnreadable(RuntimeError):
    """The playlist is private, gone or empty, or its page is not what it used to be. The
    message is written for the host who pasted the link."""


class PlaylistNotAnswering(RuntimeError):
    """Spotify could not be reached, or answered with an error."""


@dataclass
class PlaylistSong:
    title: str
    artist: str
    duration: float | None = None
    explicit: bool = False


@dataclass
class Playlist:
    name: str
    songs: list[PlaylistSong] = field(default_factory=list)
    # The playlist may hold more songs than the page lists
    more: bool = False


def playlist_id(text: str) -> str | None:
    """The id of the Spotify playlist a pasted link names, or None when the text is not a
    playlist's link."""
    typed = (text or "").strip()
    for pattern in _LINKS:
        found = pattern.match(typed)
        if found:
            return found.group(1)
    return None


def looks_like_link(text: str) -> bool:
    """Typed text that is an address, not a song's name."""
    typed = (text or "").strip().lower()
    return typed.startswith(("http://", "https://", "spotify:", "open.spotify.com/"))


def _get_page(url: str) -> str:
    """The page at ``url``. Tests replace this: none of them reaches Spotify."""
    res = requests.get(url, headers=_HEADERS, timeout=LOOKUP_TIMEOUT_SEC)
    res.raise_for_status()
    return res.text


def _text(value: Any) -> str:
    # Spotify joins artists with a comma and a no-break space
    text = html.unescape(value) if isinstance(value, str) else ""
    return " ".join(text.replace("\xa0", " ").split())


def _song(raw: Any) -> PlaylistSong | None:
    """One entry of the page's list as a song, or None for what is not one (a podcast
    episode, an entry without a title)."""
    if not isinstance(raw, dict) or raw.get("entityType", "track") != "track":
        return None
    title = _text(raw.get("title"))[:TITLE_MAX].strip()
    if not title:
        return None
    millis = raw.get("duration")
    known = isinstance(millis, int | float) and not isinstance(millis, bool) and millis > 0
    return PlaylistSong(
        title=title,
        # The first artist is the one a recording is matched by
        artist=_text(raw.get("subtitle")).split(", ")[0][:TITLE_MAX].strip(),
        duration=round(millis / 1000, 3) if known else None,
        explicit=raw.get("isExplicit") is True,
    )


def parse(page: str) -> Playlist:
    """The playlist in an embed page. Raises PlaylistUnreadable when the page holds none."""
    block = _DATA.search(page or "")
    try:
        data = json.loads(block.group(1)) if block else None
        entity = data["props"]["pageProps"]["state"]["data"]["entity"]
        listed = entity["trackList"]
    except (KeyError, TypeError, ValueError):
        raise PlaylistUnreadable(UNREADABLE_DETAIL) from None
    if not isinstance(entity, dict) or not isinstance(listed, list):
        raise PlaylistUnreadable(UNREADABLE_DETAIL)
    songs: list[PlaylistSong] = []
    seen: set[tuple[str, str]] = set()
    for raw in listed:
        song = _song(raw)
        key = (song.title.casefold(), song.artist.casefold()) if song else None
        if song and key not in seen:
            seen.add(key)
            songs.append(song)
    if not songs:
        raise PlaylistUnreadable(EMPTY_DETAIL)
    name = _text(entity.get("name") or entity.get("title"))[:TITLE_MAX].strip()
    return Playlist(name=name or "Playlist", songs=songs, more=len(listed) >= PAGE_SONGS)


def read(spotify_id: str) -> Playlist:
    """The playlist with that id (``playlist_id``). Raises PlaylistUnreadable for one that is
    private, gone or empty, and PlaylistNotAnswering when Spotify cannot be reached."""
    try:
        page = _get_page(f"https://open.spotify.com/embed/playlist/{spotify_id}")
    except requests.HTTPError as e:
        status = e.response.status_code if e.response is not None else 0
        if status in (400, 401, 403, 404):
            raise PlaylistUnreadable(UNREADABLE_DETAIL) from e
        raise PlaylistNotAnswering(str(e)) from e
    except Exception as e:
        raise PlaylistNotAnswering(str(e)) from e
    return parse(page)
