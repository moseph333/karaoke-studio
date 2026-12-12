"""LyricsService.other_listings: the song's other listings, for the intake to compare with
what was heard sung. Related LRCLIB search results best first, then NetEase; timing made for
a recording of another length is not offered."""

from unittest.mock import MagicMock, patch

import pytest

import backend.services.lyrics as lyrics_mod
from backend.services.lyrics import LyricsService
from backend.tests.helpers.lrclib_listings import (
    LASER_SHARKS_ALL_CAPS,
    LASER_SHARKS_CLEAN,
    METAPHYSICAL,
    METAPHYSICAL_NETEASE,
)

INSTRUMENTAL = {**LASER_SHARKS_CLEAN, "id": 5, "instrumental": True}
EMPTY = {**LASER_SHARKS_CLEAN, "id": 6, "plainLyrics": "", "syncedLyrics": ""}


def lrclib(*items):
    resp = MagicMock(status_code=200)
    resp.json.return_value = list(items)
    return patch("requests.get", return_value=resp)


@pytest.fixture(autouse=True)
def netease(monkeypatch):
    def fake(query, **kwargs):
        fake.calls.append((query, kwargs))
        return fake.answer

    fake.answer, fake.calls = None, []
    monkeypatch.setattr(lyrics_mod.syncedlyrics, "search", fake)
    return fake


def test_the_songs_own_listings_come_best_first_as_lyric_data():
    with lrclib(
        LASER_SHARKS_ALL_CAPS, METAPHYSICAL, INSTRUMENTAL, EMPTY, LASER_SHARKS_CLEAN
    ) as get:
        listings = LyricsService().other_listings("Laser Sharks", "Savant", 242.0)
    # Another song, an instrumental and a listing without words are left out
    assert [x["source_id"] for x in listings] == [
        LASER_SHARKS_CLEAN["id"],
        LASER_SHARKS_ALL_CAPS["id"],
    ]
    clean = listings[0]
    assert clean["source"] == "lrclib_search" and clean["synced"] is True
    assert clean["lrc"] == LASER_SHARKS_CLEAN["syncedLyrics"]
    assert clean["lines"][0]["text"] == "On a strange planet in a far, distant galaxy"
    assert "start_time" in clean["lines"][0]
    # Tidied as fetched lyrics are: no line stays in capitals
    assert not any(line["text"].isupper() for line in listings[1]["lines"] if len(line["text"]) > 4)
    assert get.call_args.kwargs["params"] == {"track_name": "Laser Sharks", "artist_name": "Savant"}


def test_timing_made_for_a_recording_of_another_length_is_not_offered():
    longer = {**LASER_SHARKS_CLEAN, "id": 7, "duration": 300.0}
    with lrclib(longer):
        (listing,) = LyricsService().other_listings("Laser Sharks", "Savant", 242.0)
    assert listing["synced"] is False and listing["lrc"] == ""
    assert listing["lines"][0]["text"] == "On a strange planet in a far, distant galaxy"
    assert listing["plain_lyrics"] == LASER_SHARKS_CLEAN["plainLyrics"]


def test_no_more_listings_than_asked_for():
    copies = [{**LASER_SHARKS_CLEAN, "id": n} for n in range(10)]
    with lrclib(*copies):
        assert len(LyricsService().other_listings("Laser Sharks", "Savant", 242.0)) == 6
    with lrclib(*copies):
        assert len(LyricsService().other_listings("Laser Sharks", "Savant", 242.0, limit=2)) == 2


def test_neteases_synced_lyrics_come_last_when_they_fit_the_recording(netease):
    netease.answer = METAPHYSICAL_NETEASE
    title, artist = "Metaphysical (A Good Day)", "Handsome Boy Modeling School"
    with lrclib(METAPHYSICAL):
        listings = LyricsService().other_listings(title, artist, 206.0)
    assert [x["source"] for x in listings] == ["lrclib_search", "netease"]
    assert listings[1]["synced"] is True and listings[1]["source_id"] is None
    assert len(listings[1]["lines"]) > len(listings[0]["lines"])
    assert netease.calls[0][1] == {"synced_only": True, "providers": ["NetEase"]}
    # Lines that start after the audio ends are timed for a longer version
    with lrclib(METAPHYSICAL):
        listings = LyricsService().other_listings(title, artist, 120.0)
    assert [x["source"] for x in listings] == ["lrclib_search"]


def test_a_site_that_does_not_answer_only_means_fewer_listings(netease):
    netease.answer = METAPHYSICAL_NETEASE
    with patch("requests.get", side_effect=OSError("down")):
        listings = LyricsService().other_listings("Metaphysical", "HBMS", 206.0)
    assert [x["source"] for x in listings] == ["netease"]
    netease.answer = "not lyrics with times"
    with patch("requests.get", side_effect=OSError("down")):
        assert LyricsService().other_listings("Metaphysical", "HBMS", 206.0) == []
