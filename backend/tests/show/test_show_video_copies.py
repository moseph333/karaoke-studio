"""The copies a show keeps of videos that cannot be embedded: what yt-dlp is asked for, and
which copies go when the folder passes its size limit."""

import copy
import os
import threading
import time
from typing import ClassVar

import pytest
import yt_dlp

from backend import update_drain
from backend.services import show_night, show_videos, youtube_pace
from backend.services.downloader import refuse_unsuitable
from backend.services.media_links import UnusableLink

VIDEO_ID = "dQw4w9WgXcQ"
SONG_CLIENTS = [["ios", "android", "mweb"], ["android"], ["web"]]


def _clients(options: dict) -> list[str] | None:
    """The YouTube clients an attempt names; None when it leaves the choice to yt-dlp."""
    return options.get("extractor_args", {}).get("youtube", {}).get("player_client")


class FakeYoutubeDL:
    """yt-dlp's downloader: records the options of every attempt and writes the merged MP4,
    unless the attempt's clients are listed in ``failing`` (None: yt-dlp's own choice of
    clients, which is what an attempt without ``extractor_args`` uses)."""

    attempts: ClassVar[list[dict]] = []
    failing: ClassVar[list[list[str] | None]] = []
    error: ClassVar[Exception] = RuntimeError("HTTP Error 403: Forbidden")

    def __init__(self, options):
        self.options = options
        # The caller reuses one options dict and swaps the clients in for each attempt
        FakeYoutubeDL.attempts.append(copy.deepcopy(options))

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download=False):
        if _clients(self.options) in FakeYoutubeDL.failing:
            raise FakeYoutubeDL.error
        out = self.options["outtmpl"].replace("%(ext)s", "mp4")
        with open(out, "wb") as handle:
            handle.write(b"mp4-bytes")
        return {"id": VIDEO_ID, "url": url}


@pytest.fixture
def ytdl(monkeypatch):
    FakeYoutubeDL.attempts = []
    FakeYoutubeDL.failing = []
    FakeYoutubeDL.error = RuntimeError("HTTP Error 403: Forbidden")
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    return FakeYoutubeDL


def test_the_video_is_asked_for_as_an_mp4_a_browser_plays(ytdl):
    finished = show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert finished == show_videos.videos_dir() / f"{VIDEO_ID}.fetch.mp4"
    assert finished.read_bytes() == b"mp4-bytes"
    assert len(ytdl.attempts) == 1
    options = ytdl.attempts[0]
    # H.264 with AAC first, then the best picture there is, never above 720p
    assert options["format"] == (
        "bv*[vcodec^=avc1][height<=720]+ba[acodec^=mp4a]/bv*[height<=720]+ba/b[height<=720]/b"
    )
    # yt-dlp's own clients are the ones offered 720p; the song downloader's get 360p
    assert _clients(options) is None
    assert options["merge_output_format"] == "mp4"
    assert options["noplaylist"] is True
    # A live stream or an hours-long video is refused on its metadata, before it downloads
    assert options["match_filter"] is refuse_unsuitable


def test_the_song_downloaders_clients_are_tried_when_the_first_choice_fails(ytdl):
    ytdl.failing = [None, ["ios", "android", "mweb"]]

    finished = show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert finished.is_file()
    assert [_clients(a) for a in ytdl.attempts] == [None, ["ios", "android", "mweb"], ["android"]]


def test_a_video_no_client_can_download_fails_and_leaves_nothing(ytdl):
    ytdl.failing = [None, *SONG_CLIENTS]

    with pytest.raises(RuntimeError, match="Could not download"):
        show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert list(show_videos.videos_dir().iterdir()) == []


def test_a_refused_video_is_not_tried_with_another_client(ytdl):
    ytdl.failing = [None]
    ytdl.error = UnusableLink("That link is a live stream, which has no end to download.")

    with pytest.raises(UnusableLink):
        show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert len(ytdl.attempts) == 1


@pytest.mark.parametrize(
    "error",
    [
        "Sign in to confirm you’re not a bot",
        "HTTP Error 429: Too Many Requests",
    ],
)
def test_a_video_youtube_refused_is_not_asked_for_with_the_other_clients(ytdl, error):
    ytdl.failing = [None, *SONG_CLIENTS]
    ytdl.error = RuntimeError(error)

    with pytest.raises(RuntimeError, match="Could not download"):
        show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert len(ytdl.attempts) == 1
    assert youtube_pace.refused_lately() > 0


def test_a_video_copy_takes_its_turn_among_the_downloads(ytdl, monkeypatch):
    turns = []
    monkeypatch.setattr(youtube_pace, "wait_turn", lambda: turns.append(1) or 0.0)
    ytdl.failing = [None]

    show_videos.download_video(VIDEO_ID, lambda percent: None)

    assert turns == [1]  # once for the video, not once for each client


def test_progress_is_reported_from_the_bytes_downloaded(ytdl):
    seen: list[float] = []
    show_videos.download_video(VIDEO_ID, seen.append)

    hook = ytdl.attempts[0]["progress_hooks"][0]
    hook({"status": "downloading", "downloaded_bytes": 250, "total_bytes": 1000})
    hook({"status": "downloading", "downloaded_bytes": 600, "total_bytes_estimate": 1200})
    hook({"status": "downloading", "downloaded_bytes": 10})
    hook({"status": "finished", "downloaded_bytes": 1000, "total_bytes": 1000})

    assert seen == [25.0, 50.0]


def test_a_connection_that_goes_quiet_is_given_up_on(ytdl):
    show_videos.download_video(VIDEO_ID, lambda percent: None)

    # Without a timeout yt-dlp waits on a silent connection for as long as it stays open
    assert ytdl.attempts[0]["socket_timeout"] == show_videos.SOCKET_TIMEOUT_SEC
    assert ytdl.attempts[0]["retries"] <= 2


def test_a_download_that_is_still_running_after_its_time_is_cut(ytdl, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(show_videos.time, "monotonic", lambda: clock[0])

    def crawl(self, url, download=False):
        hook = self.options["progress_hooks"][0]
        hook({"status": "downloading", "downloaded_bytes": 10, "total_bytes": 1000})
        clock[0] += show_videos.FETCH_MAX_SEC + 1
        hook({"status": "downloading", "downloaded_bytes": 20, "total_bytes": 1000})

    monkeypatch.setattr(ytdl, "extract_info", crawl)

    with pytest.raises(show_videos.TookTooLong):
        show_videos.download_video(VIDEO_ID, lambda percent: None)

    # Not tried again with the next client: that would be five more minutes
    assert len(ytdl.attempts) == 1


def test_a_fetch_that_was_cut_says_so_and_can_be_tried_again(ytdl, monkeypatch):
    def cut(video_id, on_progress):
        raise show_videos.TookTooLong(video_id)

    monkeypatch.setattr(show_videos, "download_video", cut)
    assert show_videos.claim_fetch(VIDEO_ID)

    show_videos.run_fetch(VIDEO_ID)

    said = show_videos.status(VIDEO_ID, check_embed=False)
    assert said["status"] == "failed"
    assert said["error"] == show_videos.FETCH_SLOW_DETAIL
    assert show_videos.claim_fetch(VIDEO_ID)


def _copy(video_id: str, megabytes: int, age_sec: int) -> None:
    """A kept copy of this size, last used this long ago."""
    path = show_videos.video_file(video_id)
    with open(path, "wb") as handle:
        handle.truncate(megabytes * 1024 * 1024)
    stamp = 1_700_000_000 - age_sec
    os.utime(path, (stamp, stamp))


def _kept() -> set[str]:
    return {p.stem for p in show_videos.videos_dir().glob("*.mp4")}


def test_the_least_recently_used_copies_go_first(monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.01")  # about 10 MB
    _copy("oldestvideo", 4, age_sec=300)
    _copy("middlevideo", 4, age_sec=200)
    _copy("newestvideo", 4, age_sec=100)

    removed = show_videos.evict()

    assert removed == ["oldestvideo"]
    assert _kept() == {"middlevideo", "newestvideo"}


def test_the_copy_just_fetched_is_never_the_one_removed(monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.005")  # about 5 MB
    _copy("justfetched", 8, age_sec=300)
    _copy("usedearlier", 4, age_sec=100)

    show_videos.evict(keep="justfetched")

    assert _kept() == {"justfetched"}


def test_playing_a_copy_keeps_it_from_being_removed(monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.005")
    _copy("playedtoday", 4, age_sec=300)
    _copy("notplayedxx", 4, age_sec=100)

    show_videos.touch("playedtoday")
    show_videos.evict()

    assert _kept() == {"playedtoday"}


@pytest.mark.parametrize("limit", ["0", "0.0"])
def test_no_limit_removes_nothing(monkeypatch, limit):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", limit)
    _copy("oldestvideo", 4, age_sec=300)
    _copy("newestvideo", 4, age_sec=100)

    assert show_videos.evict() == []
    assert _kept() == {"oldestvideo", "newestvideo"}


def test_a_limit_that_cannot_be_read_falls_back_to_the_default(monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "plenty")

    assert show_videos.cache_limit_bytes() == int(show_videos.DEFAULT_CACHE_GB * 1024**3)


@pytest.mark.parametrize(
    ("value", "enabled"),
    [("1", True), ("yes", True), ("", True), ("0", False), ("false", False), ("OFF", False)],
)
def test_downloads_are_on_unless_switched_off(monkeypatch, value, enabled):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", value)

    assert show_videos.downloads_enabled() is enabled


def test_a_fetch_is_named_among_the_jobs_an_update_waits_for():
    assert update_drain._job_kind(f"{VIDEO_ID}_show_video") == "show video"


def test_only_the_newest_failed_fetches_are_remembered():
    for n in range(show_videos.FAILED_KEPT + 5):
        show_videos._note_failed(f"video{n:06d}", "could not be fetched")
    show_videos.claim_fetch("fetching000")

    with show_videos._lock:
        failed = [vid for vid, job in show_videos._jobs.items() if job["status"] == "failed"]
    assert len(failed) == show_videos.FAILED_KEPT
    assert failed[0] == "video000005" and failed[-1] == f"video{show_videos.FAILED_KEPT + 4:06d}"
    # A fetch that is running is never one of those dropped
    assert show_videos._jobs["fetching000"]["status"] == "fetching"


# --- The copies a night is waiting for ------------------------------------------------------


def _night(queue: list[dict], room: str = "main") -> None:
    show_night.save("bar", 0, title="Friday", turns=True, queue=queue, room=room)


def _singer(video_id: str, status: str = "waiting") -> dict:
    source = {"kind": "youtube", "videoId": video_id, "title": "A song", "artist": "A channel"}
    return {"id": f"e-{video_id}", "singer": "Dana", "status": status, "source": source}


def test_the_videos_somebody_is_still_to_sing_are_the_nights(client):
    _night(
        [
            _singer("waitingsong"),
            _singer("onstagesong", "playing"),
            _singer("sungalready", "done"),
            _singer("skippedsong", "skipped"),
            {
                "id": "e-lib",
                "singer": "Bo",
                "status": "waiting",
                "source": {"kind": "library", "projectId": "song1", "title": "Neon Skyline"},
            },
        ]
    )
    _night([_singer("otherroomxx")], room="patio")

    assert show_night.queued_videos() == {"waitingsong", "onstagesong", "otherroomxx"}


def test_a_song_signed_up_for_from_a_phone_counts_before_the_host_adds_it(client):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    ).json()
    phone = {"X-Join-Code": saved["signup"]["code"]}
    source = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen"}

    signed = client.post(
        "/api/show/signups",
        headers=phone,
        json={"singer": "Dana", "device": "phone-0001", "source": source},
    )

    assert signed.status_code == 200, signed.text
    assert show_night.queued_videos() == {"dQw4w9WgXcQ"}


def test_a_queue_nobody_came_back_to_holds_on_to_nothing(client, monkeypatch):
    _night([_singer("waitingsong")])
    later = show_night.time.time() + show_night.QUEUED_VIDEOS_SEC + 60
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert show_night.queued_videos() == set()


def test_the_copy_of_a_song_still_to_be_sung_is_not_removed(client, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.01")  # about 10 MB
    # The singer's video was copied first, and the host has watched two others since
    _copy("waitingsong", 4, age_sec=300)
    _copy("watchedone1", 4, age_sec=200)
    _copy("watchedone2", 4, age_sec=100)
    _night([_singer("waitingsong")])

    removed = show_videos.evict()

    assert removed == ["watchedone1"]
    assert _kept() == {"waitingsong", "watchedone2"}


def test_the_folder_stays_over_its_limit_rather_than_lose_a_nights_copies(client, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.005")  # about 5 MB
    _copy("waitingsong", 4, age_sec=300)
    _copy("onstagesong", 4, age_sec=200)
    _night([_singer("waitingsong"), _singer("onstagesong", "playing")])

    assert show_videos.evict() == []
    assert _kept() == {"waitingsong", "onstagesong"}


def test_a_copy_goes_again_once_its_song_has_been_sung(client, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_CACHE_GB", "0.005")
    _copy("sungalready", 4, age_sec=300)
    _copy("usedearlier", 4, age_sec=100)
    _night([_singer("sungalready", "done")])

    assert show_videos.evict() == ["sungalready"]


# --- Whose copy is fetched first ------------------------------------------------------------


def test_the_videos_are_needed_in_the_order_their_singers_sing(client):
    _night(
        [
            _singer("sungalready", "done"),
            _singer("secondsong1"),
            _singer("onstagesong", "playing"),
            _singer("thirdsong11"),
        ]
    )
    _night([_singer("patiofirst1"), _singer("patiosecond")], room="patio")

    # On stage first, then each room's next singer before any room's later ones
    assert show_night.videos_by_need()[0] == "onstagesong"
    assert set(show_night.videos_by_need()[1:3]) == {"secondsong1", "patiofirst1"}
    assert set(show_night.videos_by_need()[3:]) == {"thirdsong11", "patiosecond"}


def test_the_copy_for_the_singer_on_stage_is_fetched_before_the_others(client, monkeypatch):
    """Five singers queued at once ask for five copies; the fourth is then called up."""
    fetched: list[str] = []
    first_started = threading.Event()
    let_first_finish = threading.Event()

    def download(video_id, on_progress):
        fetched.append(video_id)
        if len(fetched) == 1:
            first_started.set()
            assert let_first_finish.wait(10)
        target = show_videos.videos_dir() / f"{video_id}.fetch.mp4"
        target.write_bytes(b"mp4-bytes")
        return target

    monkeypatch.setattr(show_videos, "download_video", download)
    videos = ["firstsong11", "secondsong1", "thirdsong11", "fourthsong1"]
    saved = show_night.save(
        "bar", 0, title="Friday", turns=True, queue=[_singer(video) for video in videos]
    )
    jobs = []
    for video in videos:
        assert show_videos.claim_fetch(video)
        job = threading.Thread(target=show_videos.run_fetch, args=(video,))
        job.start()
        jobs.append(job)
        if video == videos[0]:
            assert first_started.wait(10)
    deadline = time.monotonic() + 10
    while len(show_videos._line) < 3 and time.monotonic() < deadline:
        time.sleep(0.01)
    assert show_videos._line == videos[1:]

    # While the first copy downloads, the host starts the fourth singer
    show_night.save(
        "bar",
        saved["rev"],
        title="Friday",
        turns=True,
        queue=[_singer(v, "playing" if v == "fourthsong1" else "waiting") for v in videos],
    )
    let_first_finish.set()
    for job in jobs:
        job.join(10)

    assert fetched == ["firstsong11", "fourthsong1", "secondsong1", "thirdsong11"]


def test_a_fetch_nobody_in_a_queue_waits_for_takes_its_turn_as_asked(client, monkeypatch):
    # A host's preview of a video: in no night's queue
    fetched: list[str] = []

    def download(video_id, on_progress):
        fetched.append(video_id)
        target = show_videos.videos_dir() / f"{video_id}.fetch.mp4"
        target.write_bytes(b"mp4-bytes")
        return target

    monkeypatch.setattr(show_videos, "download_video", download)
    for video in ("previewone1", "previewtwo2"):
        assert show_videos.claim_fetch(video)
        show_videos.run_fetch(video)

    assert fetched == ["previewone1", "previewtwo2"]
