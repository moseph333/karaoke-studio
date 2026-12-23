"""A download that trickles has a deadline.

yt-dlp gives up on a connection that sends nothing, but one that sends a little at a time
went on for as long as the site liked, holding one of the server's two job slots while
every song behind it said "Waiting to start"."""

from unittest.mock import MagicMock, patch

import pytest
import yt_dlp

from backend.services import downloader
from backend.services.downloader import (
    YOUTUBE_CLIENT_PROFILES,
    DownloadTooSlow,
    TrackDownloader,
)
from backend.services.media_links import parse_media_link

SAID = "The download took longer than 15 minutes and was stopped (DOWNLOAD_TIMEOUT_SEC)"


class Clock:
    """time.monotonic for the downloader: moved by hand."""

    def __init__(self, monkeypatch):
        self.now = 1000.0
        monkeypatch.setattr(downloader.time, "monotonic", lambda: self.now)


@pytest.fixture
def clock(monkeypatch):
    return Clock(monkeypatch)


def test_blocks_that_keep_coming_past_the_deadline_stop_the_download(clock):
    seen = []
    hook = downloader.with_deadline(seen.append)

    hook({"status": "downloading", "downloaded_bytes": 1})
    clock.now += 899
    hook({"status": "downloading", "downloaded_bytes": 2})
    clock.now += 2
    with pytest.raises(DownloadTooSlow) as stopped:
        hook({"status": "downloading", "downloaded_bytes": 3})

    assert str(stopped.value) == SAID
    assert [update["downloaded_bytes"] for update in seen] == [1, 2]


def test_the_deadline_is_a_setting_and_zero_sets_none(clock, monkeypatch):
    monkeypatch.setenv("DOWNLOAD_TIMEOUT_SEC", "60")
    hook = downloader.with_deadline()
    clock.now += 61
    with pytest.raises(DownloadTooSlow, match="longer than 60 seconds"):
        hook({})

    monkeypatch.setenv("DOWNLOAD_TIMEOUT_SEC", "0")
    hook = downloader.with_deadline()
    clock.now += 10**6
    hook({})  # goes on


@pytest.mark.parametrize("raw", ["", "soon", "nan"])
def test_a_setting_that_is_no_number_is_fifteen_minutes(monkeypatch, raw):
    monkeypatch.setenv("DOWNLOAD_TIMEOUT_SEC", raw)
    assert downloader.download_timeout_seconds() == 900.0


def _youtube_download(tmp_path, clock, trickles_for):
    """A YouTube download whose blocks keep coming for ``trickles_for`` seconds."""
    attempts = []
    options = []

    def make(opts):
        options.append(opts)
        ydl = MagicMock()

        def extract(url, download=True):
            attempts.append(url)
            (hook,) = opts["progress_hooks"]
            for _ in range(int(trickles_for // 60)):
                clock.now += 60
                try:
                    hook({"status": "downloading"})
                except DownloadTooSlow as slow:
                    # As yt-dlp hands on what a progress hook raised
                    raise yt_dlp.utils.DownloadError(
                        f"ERROR: {slow}", exc_info=(type(slow), slow, None)
                    ) from slow
            raise RuntimeError("HTTP Error 403")

        ydl.extract_info.side_effect = extract
        manager = MagicMock()
        manager.__enter__.return_value = ydl
        return manager

    with patch("yt_dlp.YoutubeDL", side_effect=make), pytest.raises(Exception) as caught:
        TrackDownloader(output_dir=tmp_path).extract_info_and_download("dQw4w9WgXcQ")
    return attempts, caught.value, options


def test_a_song_that_trickles_is_stopped_and_not_tried_with_another_client(tmp_path, clock):
    attempts, error, _options = _youtube_download(tmp_path, clock, trickles_for=3600)

    assert len(attempts) == 1  # no time is left for another client
    assert isinstance(error, DownloadTooSlow)
    assert str(error) == SAID  # the song's error is that sentence, not yt-dlp's wrapping


def test_one_deadline_covers_every_client_that_is_tried(tmp_path, clock):
    # Each client fails after five minutes of trickling: the fourth passes the deadline
    attempts, error, _options = _youtube_download(tmp_path, clock, trickles_for=300)

    assert len(attempts) == len(YOUTUBE_CLIENT_PROFILES) == 4
    assert isinstance(error, DownloadTooSlow)


def test_a_download_that_fails_quickly_still_tries_every_client(tmp_path, clock):
    attempts, error, options = _youtube_download(tmp_path, clock, trickles_for=0)

    assert len(attempts) == len(YOUTUBE_CLIENT_PROFILES)
    assert "across all client profiles" in str(error)
    # A connection that sends nothing is given up on, whatever yt-dlp's default becomes
    assert {opts["socket_timeout"] for opts in options} == {20}


def _slow_site(clock):
    def make(opts):
        ydl = MagicMock()
        ydl.extract_info.return_value = {"id": "1", "title": "Song", "duration": 200}

        def download(meta, download=True):
            clock.now += 901
            (hook,) = opts["progress_hooks"]
            try:
                hook({"status": "downloading"})
            except DownloadTooSlow as slow:
                raise yt_dlp.utils.DownloadError(
                    f"ERROR: {slow}", exc_info=(type(slow), slow, None)
                ) from slow

        ydl.process_ie_result.side_effect = download
        manager = MagicMock()
        manager.__enter__.return_value = ydl
        return manager

    return make


def test_a_song_from_another_site_has_the_deadline_too(tmp_path, clock):
    link = parse_media_link("https://soundcloud.com/artist/song")
    slow_site = patch("yt_dlp.YoutubeDL", side_effect=_slow_site(clock))
    with slow_site, pytest.raises(DownloadTooSlow) as stopped:
        TrackDownloader(output_dir=tmp_path).extract_info_and_download(link.url)

    assert str(stopped.value) == SAID
    assert list(tmp_path.glob("*.wav")) == []


def test_an_album_has_the_deadline_too(tmp_path, clock):
    def make(opts):
        ydl = MagicMock()

        def extract(url, download=True):
            clock.now += 901
            (hook,) = opts["progress_hooks"]
            hook({"status": "downloading"})

        ydl.extract_info.side_effect = extract
        manager = MagicMock()
        manager.__enter__.return_value = ydl
        return manager

    attempts = []
    slow_site = patch("yt_dlp.YoutubeDL", side_effect=lambda o: attempts.append(1) or make(o))
    with slow_site, pytest.raises(DownloadTooSlow):
        TrackDownloader(output_dir=tmp_path).download_album_audio(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"
        )

    assert len(attempts) == 1
    assert list(tmp_path.glob("dQw4w9WgXcQ.album.*")) == []  # nothing half-made is kept
