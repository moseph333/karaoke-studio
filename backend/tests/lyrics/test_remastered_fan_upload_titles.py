"""A fan re-upload titled "Artist - Song REMASTERED ( original by Someone )" is looked up by
the song's own name: the bare remaster tag and the credit to the original uploader come off
the title, so LRCLIB's search, which wants every word it is given, finds the song's lyrics
instead of nothing (the studio then wrote the lyrics by ear and lost the rapped verses)."""

import re
from unittest.mock import MagicMock, patch

import pytest

from backend.services.lyrics import LyricsNormalizer, LyricsService

UPLOAD_TITLE = "Biggie Smalls - Thomas the Tank Engine REMASTERED ( original by Norkkom )"


def _rap_verses(lines: int = 171, last: float = 417.66) -> str:
    """Synced lyrics shaped like the mashup's: many dense lines over seven minutes."""
    step = last / (lines - 1)
    out = []
    for i in range(lines):
        t = 0.11 + i * step
        out.append(f"[{int(t) // 60:02d}:{t % 60:05.2f}]Verse word {i} rolling fast on beat {i}")
    return "\n".join(out)


def _listing(lid: int, track: str, artist: str, album: str, duration: float, synced: bool):
    lrc = _rap_verses()
    plain = "\n".join(re.sub(r"^\[[^\]]*\]", "", line) for line in lrc.splitlines())
    return {
        "id": lid,
        "trackName": track,
        "artistName": artist,
        "albumName": album,
        "duration": duration,
        "plainLyrics": plain,
        "syncedLyrics": lrc if synced else None,
    }


# What LRCLIB holds for the song (names and lengths as listed there, lyrics made up)
LISTINGS = [
    _listing(
        8335691,
        "Biggie Smalls",
        "Roblito2 feat. Thomas the Tank Engine",
        "Biggie Smalls (feat. Thomas the Tank Engine) - Single",
        421.0,
        True,
    ),
    _listing(
        9621870,
        "Biggie Smalls feat. Thomas the Tank Engine",
        "Norkkom",
        "Biggie Vs. Thomas",
        419.0,
        False,
    ),
    _listing(
        29857101,
        "Biggie Smalls vs. Thomas the Tank Engine",
        "Norkkom",
        "Thomas the Dank Engine",
        421.0,
        True,
    ),
]


def _lrclib(seen: list[dict]):
    """requests.get for LRCLIB: /get knows no song by these names, /search answers the
    listings whose names hold every word of the query, as LRCLIB's search does."""

    def fake(url, params=None, timeout=5, headers=None):
        seen.append(dict(params or {}))
        response = MagicMock()
        if url.endswith("/get"):
            response.status_code = 404
            response.json.return_value = None
            return response
        words = re.findall(r"\w+", (params or {}).get("q", "").casefold())
        found = [
            item
            for item in LISTINGS
            if all(
                w
                in re.findall(
                    r"\w+",
                    f"{item['trackName']} {item['artistName']} {item['albumName']}".casefold(),
                )
                for w in words
            )
        ]
        response.status_code = 200
        response.json.return_value = found
        return response

    return fake


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Thomas the Tank Engine REMASTERED ( original by Norkkom )", "Thomas the Tank Engine"),
        ("Song Remastered 2011", "Song"),
        ("Song 2011 Remastered (Official Audio)", "Song"),
        ("Song REMASTER", "Song"),
        ("Song (Originally Performed By Adele)", "Song"),
        ("Song [original by Someone]", "Song"),
    ],
)
def test_a_bare_remaster_tag_and_an_original_by_credit_come_off(title, expected):
    assert LyricsNormalizer.clean_title(title) == expected


@pytest.mark.parametrize("title", ["Remastered Hit", "Original By Nature", "Remaster"])
def test_a_song_whose_name_starts_with_those_words_keeps_it(title):
    assert LyricsNormalizer.clean_title(title) == title


def test_the_fan_upload_splits_into_the_song_and_its_artist():
    assert LyricsNormalizer.normalize_track_metadata(UPLOAD_TITLE, "Some Fan Channel", True) == (
        "Thomas the Tank Engine",
        "Biggie Smalls",
    )


@pytest.mark.parametrize("duration", [421.0, 398.0])
def test_the_lookup_finds_the_songs_whole_synced_lyrics(duration):
    title, artist = LyricsNormalizer.normalize_track_metadata(
        UPLOAD_TITLE, "Some Fan Channel", True
    )
    seen: list[dict] = []
    with patch("requests.get", side_effect=_lrclib(seen)):
        result = LyricsService()._fetch_from_lrclib(title, artist, duration)

    assert not any("remastered" in str(p).casefold() for p in seen)
    assert result is not None
    assert result["source_id"] in (8335691, 29857101)
    assert result["synced"] is True
    assert len(result["lines"]) == 171
