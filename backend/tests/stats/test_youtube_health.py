"""Whether YouTube still answers this server (`services/youtube_health`): the four things the
studio asks of it say how they ended, a run of failures is told apart from one bad video, and
the owner's Server stats page reads it with the age of the installed yt-dlp."""

import datetime
from unittest.mock import MagicMock, patch

import pytest
import yt_dlp

from backend.services import server_stats, show_videos, youtube_health
from backend.services.downloader import DownloadCancelled, TrackDownloader
from backend.services.media_links import UnusableLink

FORBIDDEN = RuntimeError("HTTP Error 403: Forbidden")


def _kind(kind: str) -> dict:
    return next(entry for entry in youtube_health.summary()["kinds"] if entry["kind"] == kind)


# --- What is counted ----------------------------------------------------------------------


def test_with_nothing_asked_every_kind_is_listed_and_none_is_failing():
    kinds = youtube_health.summary()["kinds"]

    assert [entry["kind"] for entry in kinds] == ["search", "song", "video", "music"]
    assert all(entry["worked"] == 0 and entry["failed"] == 0 for entry in kinds)
    assert all(entry["failing"] is None for entry in kinds)
    assert all(entry["last_worked"] is None and entry["last_failed"] is None for entry in kinds)


def test_what_worked_and_what_failed_is_counted_with_when(monkeypatch):
    monkeypatch.setattr(youtube_health.time, "time", lambda: 1_800_000_000.0)
    youtube_health.worked("song")
    youtube_health.worked("song")
    monkeypatch.setattr(youtube_health.time, "time", lambda: 1_800_000_060.0)
    youtube_health.failed("song", "aaaaaaaaaaa", FORBIDDEN)

    song = _kind("song")

    assert (song["worked"], song["failed"]) == (2, 1)
    assert (song["last_worked"], song["last_failed"]) == (1_800_000_000, 1_800_000_060)
    assert song["failing"] is None


def test_three_failures_in_a_row_for_different_songs_is_failing(monkeypatch):
    monkeypatch.setattr(youtube_health.time, "time", lambda: 1_800_000_000.0)
    youtube_health.failed("song", "aaaaaaaaaaa", FORBIDDEN)
    monkeypatch.setattr(youtube_health.time, "time", lambda: 1_800_000_300.0)
    youtube_health.failed("song", "bbbbbbbbbbb", FORBIDDEN)
    assert _kind("song")["failing"] is None

    youtube_health.failed("song", "ccccccccccc", RuntimeError("Sign in to confirm"))

    assert _kind("song")["failing"] == {
        "count": 3,
        "since": 1_800_000_000,
        "error": "Sign in to confirm",
    }


def test_one_video_that_fails_every_time_says_nothing_about_youtube():
    for _ in range(6):
        youtube_health.failed("video", "aaaaaaaaaaa", RuntimeError("Private video"))

    video = _kind("video")

    assert video["failed"] == 6
    assert video["failing"] is None


def test_one_that_works_ends_the_run():
    for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"):
        youtube_health.failed("song", video_id, FORBIDDEN)
    assert _kind("song")["failing"]

    youtube_health.worked("song")
    youtube_health.failed("song", "ddddddddddd", FORBIDDEN)

    song = _kind("song")
    assert song["failing"] is None
    assert (song["worked"], song["failed"]) == (1, 4)


def test_the_kinds_are_counted_apart():
    # The usual way it breaks: a search still answers, a download does not
    for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"):
        youtube_health.failed("song", video_id, FORBIDDEN)
    youtube_health.worked("search")

    assert _kind("song")["failing"]["count"] == 3
    assert _kind("search")["failing"] is None


def test_the_error_is_kept_as_yt_dlp_wrote_it_without_its_colours_and_cut_short():
    long = "ERROR: \x1b[0;31m[youtube]\x1b[0m abc: " + "nsig extraction failed " * 40
    youtube_health.failed("song", "aaaaaaaaaaa", FORBIDDEN)
    youtube_health.failed("song", "bbbbbbbbbbb", FORBIDDEN)
    youtube_health.failed("song", "ccccccccccc", long)

    error = _kind("song")["failing"]["error"]

    assert error.startswith("[youtube] abc: nsig extraction failed")
    assert len(error) == youtube_health.ERROR_MAX
    assert error.endswith("…")


def test_a_run_is_logged_once_when_it_begins_and_once_when_it_ends(caplog):
    with caplog.at_level("INFO", logger="karaoke_backend"):
        for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"):
            youtube_health.failed("song", video_id, FORBIDDEN)
        youtube_health.worked("song")
        youtube_health.worked("song")

    said = [record.getMessage() for record in caplog.records]
    assert sum("YouTube has stopped answering this server (song)" in line for line in said) == 1
    assert sum("YouTube answers again (song)" in line for line in said) == 1


@pytest.fixture
def alerts_sent(monkeypatch):
    lines: list[tuple[str, str | None]] = []
    monkeypatch.setattr(
        youtube_health.alerts,
        "send",
        lambda text, *, key=None, **_kw: lines.append((text, key)) or True,
    )
    monkeypatch.setattr(youtube_health, "version", lambda: "2026.11.01")
    return lines


def test_the_owner_is_alerted_once_when_a_run_begins_and_once_when_it_ends(alerts_sent):
    for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"):
        youtube_health.failed("song", video_id, FORBIDDEN)
    youtube_health.worked("song")
    youtube_health.worked("song")

    assert alerts_sent == [
        (
            "Song downloads from YouTube have failed 3 times in a row for different songs "
            "(yt-dlp 2026.11.01). The last error: HTTP Error 403: Forbidden",
            "youtube-failing-song",
        ),
        ("Song downloads from YouTube work again (yt-dlp 2026.11.01).", "youtube-works-song"),
    ]


def test_one_video_failing_alerts_nobody(alerts_sent):
    for _ in range(5):
        youtube_health.failed("video", "aaaaaaaaaaa", FORBIDDEN)

    assert alerts_sent == []


def test_failing_says_whether_any_kind_is_failing():
    assert youtube_health.failing() is False
    for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"):
        youtube_health.failed("search", video_id, FORBIDDEN)

    assert youtube_health.failing() is True
    youtube_health.worked("search")
    assert youtube_health.failing() is False


def test_the_home_screen_is_told_whether_downloads_and_searches_fail(client):
    assert client.get("/api/youtube/status").json() == {
        "downloads_failing": False,
        "search_failing": False,
    }
    for video_id in ("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"):
        youtube_health.failed("song", video_id, FORBIDDEN)

    assert youtube_health.is_failing("song") is True
    assert youtube_health.is_failing("search") is False
    assert client.get("/api/youtube/status").json() == {
        "downloads_failing": True,
        "search_failing": False,
    }
    youtube_health.worked("song")
    assert client.get("/api/youtube/status").json()["downloads_failing"] is False


def test_the_youtube_status_needs_a_sign_in(unauth_client):
    assert unauth_client.get("/api/youtube/status").status_code == 401


# --- The installed yt-dlp -----------------------------------------------------------------


def _now(day: str) -> float:
    return datetime.datetime.fromisoformat(f"{day}T12:00:00+00:00").timestamp()


def test_the_version_of_yt_dlp_is_the_day_it_was_released(monkeypatch):
    monkeypatch.setattr(youtube_health, "version", lambda: "2026.10.26")

    told = youtube_health.summary(now=_now("2026-12-07"))

    assert told["version"] == "2026.10.26"
    assert told["released"] == "2026-10-26"
    assert told["age_days"] == 42
    assert told["old"] is False


def test_a_copy_two_months_old_is_called_old(monkeypatch):
    monkeypatch.setattr(youtube_health, "version", lambda: "2026.10.26")

    assert youtube_health.summary(now=_now("2026-12-24"))["old"] is False
    assert youtube_health.summary(now=_now("2026-12-25"))["old"] is True


def test_a_nightly_build_is_read_by_its_day(monkeypatch):
    monkeypatch.setattr(youtube_health, "version", lambda: "2026.12.01.232815")

    assert youtube_health.summary(now=_now("2026-12-07"))["age_days"] == 6


@pytest.mark.parametrize("version", ["", "nightly", "2026.13.45"])
def test_a_version_that_is_no_day_has_no_age(monkeypatch, version):
    monkeypatch.setattr(youtube_health, "version", lambda: version)

    told = youtube_health.summary(now=_now("2026-12-07"))

    assert told["version"] == version
    assert (told["released"], told["age_days"], told["old"]) == (None, None, False)


def test_the_installed_yt_dlp_is_read():
    assert youtube_health.version() == yt_dlp.version.__version__
    assert youtube_health.released(youtube_health.version()) is not None


def test_the_owners_page_is_told():
    youtube_health.worked("search")

    told = server_stats.summary()["youtube"]

    assert told["version"] == yt_dlp.version.__version__
    assert next(e for e in told["kinds"] if e["kind"] == "search")["worked"] == 1


# --- Where it is noted --------------------------------------------------------------------


def _youtube(extract):
    """yt-dlp with ``extract`` in place of what it does."""
    ydl = MagicMock()
    ydl.extract_info.side_effect = extract
    patched = patch("yt_dlp.YoutubeDL")
    patched.start().return_value.__enter__.return_value = ydl
    return patched


def test_a_search_that_answers_and_one_that_does_not(tmp_path):
    downloader = TrackDownloader(output_dir=tmp_path)
    patched = _youtube(lambda url, download=False: {"entries": []})
    try:
        assert downloader.search_tracks_or_raise("dancing queen") == []
    finally:
        patched.stop()

    def refused(url, download=False):
        raise FORBIDDEN

    patched = _youtube(refused)
    try:
        with pytest.raises(RuntimeError):
            downloader.search_tracks_or_raise("dancing queen")
    finally:
        patched.stop()

    search = _kind("search")
    assert (search["worked"], search["failed"]) == (1, 1)


def _download(tmp_path, error):
    def extract(url, download=True):
        raise error

    patched = _youtube(extract)
    try:
        with pytest.raises(Exception):  # noqa: B017 - whatever the download raised
            TrackDownloader(output_dir=tmp_path).extract_info_and_download("dQw4w9WgXcQ")
    finally:
        patched.stop()


def test_a_song_no_client_could_download_counts_once(tmp_path):
    _download(tmp_path, FORBIDDEN)

    song = _kind("song")
    # Three clients were tried: it is still one song that failed
    assert song["failed"] == 1
    assert song["last_failed"] is not None


@pytest.mark.parametrize(
    "refusal",
    [
        DownloadCancelled("Processing cancelled by user"),
        UnusableLink("That link is a live stream, which has no end to download."),
    ],
)
def test_what_the_studio_itself_stopped_is_not_youtubes_failure(tmp_path, refusal):
    _download(tmp_path, refusal)

    assert _kind("song")["failed"] == 0


def test_a_karaoke_video_that_could_not_be_copied(monkeypatch):
    def refused(url, download=True):
        raise FORBIDDEN

    patched = _youtube(refused)
    try:
        with pytest.raises(RuntimeError):
            show_videos.download_video("dQw4w9WgXcQ", lambda percent: None)
    finally:
        patched.stop()

    video = _kind("video")
    assert video["failed"] == 1
    assert (
        "HTTP Error 403: Forbidden"
        in (
            youtube_health._kinds["video"]["error"]  # the run's last error, shown once it is one
        )
    )


def test_what_is_counted_as_one_is_one_failure_with_the_last_error():
    with youtube_health.as_one("song", "spotify-abc"):
        youtube_health.failed("song", "upload-1", "blocked in your country")
        youtube_health.failed("song", "upload-2", "removed by the uploader")
        youtube_health.failed("search", "words", "no answer")  # another kind is not held

    kinds = {k["kind"]: k for k in youtube_health.summary()["kinds"]}
    assert kinds["song"]["failed"] == 1
    assert kinds["search"]["failed"] == 1
    assert not youtube_health.is_failing("song")

    # Two more songs like it, and downloads are failing: three songs, not three uploads
    for song in ("spotify-def", "spotify-ghi"):
        with youtube_health.as_one("song", song):
            youtube_health.failed("song", "upload-1", "blocked in your country")
    assert youtube_health.is_failing("song")


def test_what_is_counted_as_one_worked_if_anything_did():
    with youtube_health.as_one("song", "spotify-abc"):
        youtube_health.failed("song", "upload-1", "blocked in your country")
        youtube_health.worked("song")

    song = next(k for k in youtube_health.summary()["kinds"] if k["kind"] == "song")
    assert (song["worked"], song["failed"]) == (1, 0)


def test_nothing_noted_inside_counts_nothing():
    with youtube_health.as_one("song", "spotify-abc"):
        pass  # cancelled, or refused by the studio itself

    song = next(k for k in youtube_health.summary()["kinds"] if k["kind"] == "song")
    assert (song["worked"], song["failed"]) == (0, 0)
