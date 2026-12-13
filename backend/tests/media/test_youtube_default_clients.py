"""YouTube is read with yt-dlp's own choice of clients first.

YouTube stopped giving the iOS, Android and mobile-web apps any stream without a
proof-of-origin token, and the song downloader asked for nothing but those (then the web
client, which needs one too), so every song link failed with yt-dlp's "Requested format is
not available" on each of them. yt-dlp's own choice follows YouTube with every release."""

import copy
from typing import ClassVar

import pytest

from backend.services import downloader as downloader_mod
from backend.services.downloader import (
    YOUTUBE_CLIENT_PROFILES,
    TrackDownloader,
    use_youtube_clients,
)

VIDEO_ID = "UvaKgwvNKhw"
INFO = {"id": VIDEO_ID, "title": "Song", "uploader": "Artist", "duration": 200}
NO_FORMAT = (
    f"ERROR: [youtube] {VIDEO_ID}: Requested format is not available. "
    "Use --list-formats for a list of available formats"
)


def _clients(options):
    return options.get("extractor_args", {}).get("youtube", {}).get("player_client")


class FakeYoutubeDL:
    """Records each attempt's options; ``refuse`` lists the client choices that fail."""

    attempts: ClassVar[list[dict]] = []
    refuse: ClassVar[list] = []
    on_success = None

    def __init__(self, options):
        self.options = copy.deepcopy(options)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download=True):
        FakeYoutubeDL.attempts.append(self.options)
        if _clients(self.options) in FakeYoutubeDL.refuse:
            raise RuntimeError(NO_FORMAT)
        if FakeYoutubeDL.on_success:
            FakeYoutubeDL.on_success()
        return dict(INFO)


@pytest.fixture
def ytdl(monkeypatch):
    FakeYoutubeDL.attempts = []
    FakeYoutubeDL.refuse = []
    FakeYoutubeDL.on_success = None
    monkeypatch.setattr(downloader_mod.yt_dlp, "YoutubeDL", FakeYoutubeDL)
    return FakeYoutubeDL


@pytest.fixture
def folder(tmp_path):
    path = tmp_path / "downloads"
    path.mkdir()
    return path


def test_yt_dlps_own_choice_comes_first():
    assert YOUTUBE_CLIENT_PROFILES[0] is None
    assert ["ios", "android", "mweb"] in YOUTUBE_CLIENT_PROFILES


def test_using_the_default_drops_a_client_list_set_before():
    options = {"extractor_args": {"youtube": {"player_client": ["android"]}}}
    use_youtube_clients(options, None)
    assert "extractor_args" not in options
    use_youtube_clients(options, ["web"])
    assert _clients(options) == ["web"]


def test_a_song_link_is_downloaded_with_yt_dlps_own_clients(ytdl, folder):
    ytdl.on_success = lambda: (folder / f"{VIDEO_ID}.wav").write_bytes(b"RIFF" + b"\0" * 200)

    result = TrackDownloader(output_dir=folder).extract_info_and_download(
        f"https://www.youtube.com/watch?v={VIDEO_ID}"
    )

    assert result["id"] == VIDEO_ID
    assert [_clients(a) for a in ytdl.attempts] == [None]


def test_the_fixed_clients_are_still_tried_when_the_default_is_refused(ytdl, folder):
    ytdl.refuse = [None, ["ios", "android", "mweb"]]
    ytdl.on_success = lambda: (folder / f"{VIDEO_ID}.wav").write_bytes(b"RIFF" + b"\0" * 200)

    TrackDownloader(output_dir=folder).extract_info_and_download(VIDEO_ID)

    assert [_clients(a) for a in ytdl.attempts] == [None, ["ios", "android", "mweb"], ["android"]]


def test_when_every_client_is_refused_the_error_names_each(ytdl, folder):
    ytdl.refuse = list(YOUTUBE_CLIENT_PROFILES)

    with pytest.raises(RuntimeError, match="across all client profiles") as caught:
        TrackDownloader(output_dir=folder).extract_info_and_download(VIDEO_ID)

    assert "yt-dlp's default clients" in str(caught.value)
    assert [_clients(a) for a in ytdl.attempts] == list(YOUTUBE_CLIENT_PROFILES)


def test_a_cached_songs_details_are_read_with_the_default_clients(ytdl, folder):
    (folder / f"{VIDEO_ID}.wav").write_bytes(b"RIFF" + b"\0" * 200)

    result = TrackDownloader(output_dir=folder).extract_info_and_download(VIDEO_ID)

    (options,) = ytdl.attempts
    assert _clients(options) is None
    # The details are wanted even when no stream is offered
    assert options["ignore_no_formats_error"] is True
    assert options["skip_download"] is True
    assert result["artist"] == "Artist"


def test_a_youtube_album_is_downloaded_with_the_default_clients_first(ytdl, folder):
    stem = "album-stem"
    ytdl.refuse = [None]

    def write_album():
        (folder / f"{stem}.album.m4a").write_bytes(b"album audio")

    ytdl.on_success = write_album
    result = TrackDownloader(output_dir=folder).download_album_audio(
        f"https://www.youtube.com/watch?v={VIDEO_ID}", stem
    )

    assert result["audio_path"].endswith(".album.m4a")
    assert [_clients(a) for a in ytdl.attempts] == [None, ["ios", "android", "mweb"]]
