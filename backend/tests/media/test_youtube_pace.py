"""The gate every download from YouTube passes (services/youtube_pace.py): downloads start
a gap apart, and a download YouTube refused (its bot check, a 429) is not asked for again
with the other clients."""

from unittest.mock import MagicMock, patch

import pytest

from backend.services import youtube_health, youtube_pace
from backend.services.downloader import YOUTUBE_CLIENT_PROFILES, TrackDownloader
from backend.services.song_lookup import SongInfo, find_on_youtube

VIDEO = "dQw4w9WgXcQ"
BOT_CHECK = "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot. Use --cookies"
TOO_MANY = "ERROR: unable to download video data: HTTP Error 429: Too Many Requests"
RATE_LIMITED = (
    "ERROR: [youtube] dQw4w9WgXcQ: Video unavailable. This content isn't available, try again "
    "later. The current session has been rate-limited by YouTube for up to an hour."
)


@pytest.fixture
def clock(monkeypatch):
    """A clock the test moves: sleeping passes its time and nothing else does."""
    now = {"t": 1000.0, "slept": []}

    def sleep(seconds):
        now["slept"].append(round(seconds, 3))
        now["t"] += seconds

    monkeypatch.setattr(youtube_pace.time, "monotonic", lambda: now["t"])
    monkeypatch.setattr(youtube_pace.time, "sleep", sleep)
    return now


def test_downloads_start_a_gap_apart(clock, monkeypatch):
    monkeypatch.setattr(youtube_pace, "DEFAULT_GAP_SEC", 2.0)

    assert youtube_pace.wait_turn() == 0.0  # the first starts at once
    assert youtube_pace.wait_turn() == 2.0
    clock["t"] += 0.5  # the download itself took half a second
    assert youtube_pace.wait_turn() == 1.5
    clock["t"] += 60
    assert youtube_pace.wait_turn() == 0.0  # long after the last, there is nothing to wait for
    assert clock["slept"] == [2.0, 1.5]


def test_the_gap_is_the_owners_to_set(clock, monkeypatch):
    monkeypatch.setenv("YOUTUBE_DOWNLOAD_GAP_SEC", "5")
    youtube_pace.wait_turn()
    assert youtube_pace.wait_turn() == 5.0

    monkeypatch.setenv("YOUTUBE_DOWNLOAD_GAP_SEC", "0")
    assert youtube_pace.wait_turn() == 0.0

    monkeypatch.setenv("YOUTUBE_DOWNLOAD_GAP_SEC", "soon")
    monkeypatch.setattr(youtube_pace, "DEFAULT_GAP_SEC", 2.0)
    assert youtube_pace.gap_seconds() == 2.0


@pytest.mark.parametrize(
    ("error", "is_refusal"),
    [
        (BOT_CHECK, True),
        (TOO_MANY, True),
        (RATE_LIMITED, True),
        ("ERROR: [youtube] abc: Video unavailable. This video is private", False),
        ("HTTP Error 403: Forbidden", False),
        ("The uploader has not made this video available in your country", False),
        ("", False),
        (None, False),
    ],
)
def test_youtube_turning_the_server_away_is_told_from_a_video_that_cannot_be_had(error, is_refusal):
    assert youtube_pace.refused(error) is is_refusal
    assert youtube_pace.refused(RuntimeError(error or "")) is is_refusal


def _download(tmp_path, error):
    ydl = MagicMock()
    ydl.extract_info.side_effect = RuntimeError(error)
    with patch("yt_dlp.YoutubeDL") as ydl_cls:
        ydl_cls.return_value.__enter__.return_value = ydl
        with pytest.raises(RuntimeError) as raised:
            TrackDownloader(output_dir=tmp_path).extract_info_and_download(VIDEO)
    return ydl_cls.call_count, str(raised.value)


@pytest.mark.parametrize("error", [BOT_CHECK, TOO_MANY, RATE_LIMITED])
def test_a_song_youtube_refused_is_not_asked_for_with_the_other_clients(tmp_path, error):
    """All four client profiles were tried against a refusal: three more requests from an
    address YouTube had just turned away."""
    attempts, said = _download(tmp_path, error)

    assert attempts == 1
    assert error in said  # the failed screen still gets YouTube's own words
    song = next(k for k in youtube_health.summary()["kinds"] if k["kind"] == "song")
    assert song["failed"] == 1
    assert youtube_pace.refused_lately() > 0


def test_a_song_that_fails_another_way_is_still_tried_with_every_client(tmp_path):
    attempts, _ = _download(tmp_path, "HTTP Error 403: Forbidden")

    assert attempts == len(YOUTUBE_CLIENT_PROFILES)
    assert youtube_pace.refused_lately() == 0


def test_a_download_that_works_ends_the_wait_after_a_refusal(tmp_path):
    youtube_pace.note_refused()
    ydl = MagicMock()

    def extract(url, download=True):
        (tmp_path / f"{VIDEO}.wav").write_bytes(b"RIFF audio")
        return {"id": VIDEO, "title": "A Song", "uploader": "Somebody", "duration": 200}

    ydl.extract_info.side_effect = extract
    with patch("yt_dlp.YoutubeDL") as ydl_cls:
        ydl_cls.return_value.__enter__.return_value = ydl
        TrackDownloader(output_dir=tmp_path).extract_info_and_download(VIDEO)

    assert youtube_pace.refused_lately() == 0


def test_a_song_download_takes_its_turn_once_whatever_clients_it_takes(tmp_path, monkeypatch):
    turns = []
    monkeypatch.setattr(youtube_pace, "wait_turn", lambda: turns.append(1) or 0.0)

    _download(tmp_path, "HTTP Error 403: Forbidden")

    assert turns == [1]


def test_a_looked_up_song_stops_at_the_first_upload_youtube_answers_with_a_429(tmp_path):
    info = SongInfo(title="A Song", artists=["Somebody"], duration=200.0)
    matches = [
        {"id": v, "url": f"https://www.youtube.com/watch?v={v}"} for v in ("aaaa", "bbbb", "cccc")
    ]
    ydl = MagicMock()
    ydl.extract_info.side_effect = RuntimeError(TOO_MANY)
    with (
        patch("backend.services.downloader.fetch_song_info", return_value=info),
        patch("backend.services.downloader.find_on_youtube", return_value=matches),
        patch("yt_dlp.YoutubeDL") as ydl_cls,
    ):
        ydl_cls.return_value.__enter__.return_value = ydl
        with pytest.raises(RuntimeError, match="429"):
            TrackDownloader(output_dir=tmp_path).extract_info_and_download(
                "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
            )

    assert {call.args[0] for call in ydl.extract_info.call_args_list} == {matches[0]["url"]}


def test_an_album_youtube_refused_is_not_asked_for_with_the_other_clients(tmp_path):
    ydl = MagicMock()
    ydl.extract_info.side_effect = RuntimeError(BOT_CHECK)
    with patch("yt_dlp.YoutubeDL") as ydl_cls:
        ydl_cls.return_value.__enter__.return_value = ydl
        with pytest.raises(RuntimeError, match="not a bot"):
            TrackDownloader(output_dir=tmp_path).download_album_audio(
                f"https://www.youtube.com/watch?v={VIDEO}", VIDEO
            )

    assert ydl_cls.call_count == 1


@pytest.mark.parametrize(("error", "asked"), [(TOO_MANY, 1), (BOT_CHECK, 1), ("timed out", 2)])
def test_a_search_youtube_refused_is_not_asked_a_second_time(error, asked):
    searches = []

    def search(query, limit=5):
        searches.append(query)
        raise RuntimeError(error)

    info = SongInfo(title="A Song", artists=["Somebody"], duration=200.0)
    with pytest.raises(RuntimeError, match="YouTube search failed"):
        find_on_youtube(info, search)

    assert len(searches) == asked
