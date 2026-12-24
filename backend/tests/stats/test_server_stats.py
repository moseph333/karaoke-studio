"""The owner's numbers: what the library holds, what the server made day by day and why
songs failed, how long the cloud machines ran, and where the disk went. Only the owner
reads them."""

import datetime

import pytest

import backend.main as main_mod
from backend import config
from backend.background_jobs import run_job
from backend.services import activity_log, modal_jobs, server_stats

ADMIN = "owner-only-words"
URL = "/api/admin/stats"
# Friday 5 December 2025, noon UTC
NOON = int(datetime.datetime(2025, 12, 5, 12, 0, tzinfo=datetime.UTC).timestamp())
DAY = 86400


@pytest.fixture(autouse=True)
def fresh_disk():
    server_stats.forget_disk()
    yield
    server_stats.forget_disk()


@pytest.fixture
def owner(client, monkeypatch):
    """The studio's client, unlocked as the owner."""
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)
    client.headers["X-Admin-Password"] = ADMIN
    return client


def _song(song_id: str, **fields) -> dict:
    song = {"id": song_id, "status": "ready", "title": song_id, "duration": 200, **fields}
    main_mod.projects[song_id] = song
    return song


# --- The library ------------------------------------------------------------------------------


def test_an_empty_server_has_numbers_all_the_same():
    numbers = server_stats.summary(now=NOON)

    assert numbers["library"]["songs"] == 0
    assert numbers["library"]["by_preset"] == numbers["library"]["by_source"] == []
    assert numbers["activity"]["since"] is None
    assert len(numbers["activity"]["days"]) == server_stats.DAYS_LISTED
    assert numbers["activity"]["all"]["song_seconds"] is None
    assert numbers["shows"]["songs"] == 0
    assert numbers["shows"]["rooms"] == []
    assert numbers["server"]["version"] == config.APP_VERSION


def test_the_library_is_counted_as_it_is_now():
    _song("a", created_by="Ana", created_at=NOON - DAY, separation={"preset": "best"})
    _song("b", created_by="Ana", created_at=NOON - 20 * DAY, separation={"preset": "fast"})
    _song("c", created_by="Lee", created_at=NOON - 90 * DAY, video_url="/static/output/c.mp4")
    _song("d", favorited_by=["Ana"], separation={"preset": "custom"})
    _song("failed", status="error", duration=999)
    _song("busy", status="separating", duration=999)
    _song("album", status="album", duration=3000)

    library = server_stats.summary(now=NOON)["library"]

    assert (library["songs"], library["making"], library["failed"], library["albums"]) == (
        4,
        1,
        1,
        1,
    )
    assert library["music_seconds"] == 800
    assert (library["added_7_days"], library["added_30_days"]) == (1, 2)
    assert (library["with_video"], library["favourites"]) == (1, 1)
    assert library["by_preset"] == [
        {"preset": "fast", "songs": 1},
        {"preset": "best", "songs": 1},
        {"preset": "other", "songs": 2},
    ]
    assert library["makers"] == [
        {"name": "Ana", "songs": 2},
        {"name": "Friend", "songs": 1},
        {"name": "Lee", "songs": 1},
    ]
    assert library["maker_count"] == 3


def test_songs_are_told_by_where_they_came_from():
    _song("a", url="https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    _song("b", url="https://youtu.be/dQw4w9WgXcQ")
    _song("c", url="https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC")
    _song("d")
    _song("e", album_track={"number": 2})

    assert server_stats.summary(now=NOON)["library"]["by_source"] == [
        {"source": "YouTube", "songs": 2},
        {"source": "An album", "songs": 1},
        {"source": "An uploaded file", "songs": 1},
        {"source": "Spotify", "songs": 1},
    ]


# --- What jobs did ----------------------------------------------------------------------------


def _made(at: int, outcome: str = "ready", **fields):
    activity_log.record("song", at=at, outcome=outcome, **fields)


def test_songs_made_and_failed_are_counted_day_by_day():
    _made(NOON, sec=120, length=200)
    _made(NOON - 3600, sec=300, length=100)
    _made(NOON - 2 * DAY, "failed", reason="The download failed")
    _made(NOON - 2 * DAY, "cancelled")
    activity_log.record("render", at=NOON - DAY, outcome="done", sec=60)
    activity_log.record("render", at=NOON - DAY, outcome="failed")
    _made(NOON - 60 * DAY, sec=1000, length=50)

    activity = server_stats.summary(now=NOON)["activity"]

    assert activity["since"] == NOON - 60 * DAY
    days = {day["day"]: day for day in activity["days"]}
    assert [activity["days"][0]["day"], activity["days"][-1]["day"]] == [
        "2025-11-06",
        "2025-12-05",
    ]
    assert days["2025-12-05"] == {"day": "2025-12-05", "songs": 2, "failed": 0, "videos": 0}
    assert days["2025-12-04"] == {"day": "2025-12-04", "songs": 0, "failed": 0, "videos": 1}
    assert days["2025-12-03"] == {"day": "2025-12-03", "songs": 0, "failed": 1, "videos": 0}
    recent = activity["last_30_days"]
    assert (recent["songs"], recent["songs_failed"], recent["songs_cancelled"]) == (2, 1, 1)
    assert (recent["videos"], recent["videos_failed"]) == (1, 1)
    assert recent["music_seconds"] == 300
    assert recent["song_seconds"] == 210
    assert activity["all"]["songs"] == 3
    assert activity["all"]["song_seconds"] == 300


def test_a_day_is_the_askers():
    # 02:00 UTC on Friday is nine in the evening on Thursday in New York
    _made(NOON - 10 * 3600)

    def day_of(tz: int) -> str:
        days = server_stats.summary(tz, now=NOON)["activity"]["days"]
        return next(day["day"] for day in days if day["songs"])

    assert day_of(0) == "2025-12-05"
    assert day_of(-300) == "2025-12-04"


def test_why_songs_failed_is_told_by_cause_the_commonest_first():
    _made(NOON, "failed", cause="network", reason="ERROR: [youtube] abc: timed out")
    _made(NOON - DAY, "failed", cause="youtube_sign_in", reason="Sign in to confirm")
    _made(NOON - 2 * DAY, "failed", cause="network", reason="ERROR: [youtube] xyz: timed out")
    _made(NOON - 3 * DAY, "failed")
    _made(NOON - 90 * DAY, "failed", cause="disk", reason="Long ago")

    assert server_stats.summary(now=NOON)["activity"]["failures"] == [
        {
            "cause": "network",
            "reason": "The download did not get through",
            "count": 2,
            "last": NOON,
        },
        {
            "cause": "youtube_sign_in",
            "reason": "YouTube asked for a sign-in",
            "count": 1,
            "last": NOON - DAY,
        },
        {
            "cause": "other",
            "reason": "Something else went wrong",
            "count": 1,
            "last": NOON - 3 * DAY,
        },
    ]


def test_a_failure_from_before_causes_were_kept_is_read_by_its_text():
    _made(NOON, "failed", reason="ERROR: [youtube] abc: Sign in to confirm you’re not a bot")
    _made(NOON, "failed", cause="a cause a later version knows", reason="?")

    causes = [row["cause"] for row in server_stats.summary(now=NOON)["activity"]["failures"]]

    assert sorted(causes) == ["other", "youtube_sign_in"]


def test_the_songs_that_failed_are_listed_with_whose_they_were_and_where_they_failed():
    _made(
        NOON - DAY,
        "failed",
        title="Dancing Queen",
        artist="ABBA",
        by="Ana",
        step="separating",
        cause="separation",
        reason="Stem separation failed: out of memory",
    )
    _made(NOON, "failed", title="Jolene", by="Lee", step="downloading", cause="network")
    _made(NOON - 2 * DAY, "failed")
    _made(NOON, title="Ready", by="Ana")

    assert server_stats.summary(now=NOON)["activity"]["failed_songs"] == [
        {
            "at": NOON,
            "title": "Jolene",
            "artist": "",
            "by": "Lee",
            "step": "downloading",
            "cause": "network",
            "reason": "The download did not get through",
            "error": "",
        },
        {
            "at": NOON - DAY,
            "title": "Dancing Queen",
            "artist": "ABBA",
            "by": "Ana",
            "step": "separating the vocals",
            "cause": "separation",
            "reason": "Separating the vocals failed",
            "error": "Stem separation failed: out of memory",
        },
        {
            "at": NOON - 2 * DAY,
            "title": "",
            "artist": "",
            "by": "",
            "step": "",
            "cause": "other",
            "reason": "Something else went wrong",
            "error": "",
        },
    ]


def test_ready_songs_that_came_out_with_less_are_counted_and_named():
    _made(NOON, title="Whole", by="Ana")
    _made(NOON - DAY, title="Fast and by ear", by="Lee", fast_stems=True, by_ear=True)
    _made(NOON, title="Basic timing", by="Ana", basic_timing=True)
    _made(NOON, "failed", title="Failed", fast_stems=True)
    _made(NOON - 90 * DAY, title="Long ago", fast_stems=True)

    assert server_stats.summary(now=NOON)["activity"]["fell_back"] == {
        "fast_stems": 1,
        "basic_timing": 1,
        "by_ear": 1,
        "songs": [
            {
                "at": NOON,
                "title": "Basic timing",
                "artist": "",
                "by": "Ana",
                "fast_stems": False,
                "basic_timing": True,
                "by_ear": False,
            },
            {
                "at": NOON - DAY,
                "title": "Fast and by ear",
                "artist": "",
                "by": "Lee",
                "fast_stems": True,
                "basic_timing": False,
                "by_ear": True,
            },
        ],
    }


def test_other_jobs_that_finished_are_counted_by_what_they_were():
    for what, outcome in (("stems", "done"), ("stems", "done"), ("lyrics", "failed")):
        activity_log.record("job", at=NOON, what=what, outcome=outcome)
    activity_log.record("job", at=NOON, what="song loop", outcome="done")

    assert server_stats.summary(now=NOON)["activity"]["all"]["other_jobs"] == [
        {"what": "song loop", "done": 1},
        {"what": "stems", "done": 2},
    ]


def _events(kind: str) -> list[dict]:
    return activity_log.events((kind,))


@pytest.mark.anyio
async def test_a_finished_intake_is_written_down_with_how_it_went():
    def run_pipeline(project_id: str, url: str) -> None:
        main_mod.projects[project_id].update(status="ready")

    _song("a", status="queued", separation={"preset": "balanced"}, duration=181.5)
    await run_job(run_pipeline, "a", "https://example.com")

    (event,) = _events("song")
    assert event["id"] == "a"
    assert event["outcome"] == "ready"
    assert (event["via"], event["preset"], event["length"]) == ("link", "balanced", 181.5)
    assert event["sec"] >= 0


@pytest.mark.anyio
async def test_a_failed_upload_keeps_its_reason_and_a_deleted_one_was_cancelled():
    def run_local_pipeline(project_id: str, path: str, title: str, artist: str) -> None:
        if project_id == "gone":
            del main_mod.projects[project_id]
        else:
            main_mod.projects[project_id].update(status="error", error="Not an audio file")

    _song("a", status="queued")
    _song("gone", status="queued")
    await run_job(run_local_pipeline, "a", "/tmp/a.mp3", "A", "")
    await run_job(run_local_pipeline, "gone", "/tmp/b.mp3", "B", "")

    failed, cancelled = _events("song")
    assert (failed["outcome"], failed["via"], failed["reason"]) == (
        "failed",
        "upload",
        "Not an audio file",
    )
    assert "preset" not in failed
    assert cancelled["outcome"] == "cancelled"


@pytest.mark.anyio
async def test_a_failed_song_says_whose_it_was_where_it_failed_and_why():
    def run_pipeline(project_id: str, url: str) -> None:
        main_mod.projects[project_id].update(
            status="error",
            failed_step="downloading",
            error="ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot",
        )

    _song("a", status="queued", title="Never Gonna Give You Up", artist="Rick Astley")
    main_mod.projects["a"]["created_by"] = "  Ana  "
    await run_job(run_pipeline, "a", "https://example.com")

    (event,) = _events("song")
    assert (event["title"], event["artist"], event["by"]) == (
        "Never Gonna Give You Up",
        "Rick Astley",
        "Ana",
    )
    assert (event["step"], event["cause"]) == ("downloading", "youtube_sign_in")
    assert "Sign in to confirm" in event["reason"]


@pytest.mark.anyio
async def test_a_ready_song_says_what_it_fell_back_to():
    def run_pipeline(project_id: str, url: str) -> None:
        main_mod.projects[project_id].update(status="ready")

    _song(
        "short",
        status="queued",
        separation={"preset": "fast", "requested": "best", "fallback_reason": "no GPU"},
        sync_report={"engine": "dsp", "requested_engine": "auto", "fallback_reason": "no model"},
        lyric_source="heard",
    )
    _song(
        "whole",
        status="queued",
        separation={"preset": "fast", "requested": "fast"},
        sync_report={"engine": "dsp", "requested_engine": "dsp", "fallback_reason": None},
        lyric_source="lrclib",
    )
    await run_job(run_pipeline, "short", "u")
    await run_job(run_pipeline, "whole", "u")

    short, whole = _events("song")
    assert (short["fast_stems"], short["basic_timing"], short["by_ear"]) == (True, True, True)
    assert not {"fast_stems", "basic_timing", "by_ear", "step", "cause"} & set(whole)
    assert whole["by"] == "Friend"


@pytest.mark.anyio
async def test_an_album_that_rests_and_a_song_a_newer_job_took_over_are_not_songs_made():
    def run_pipeline(project_id: str, url: str) -> None:
        pass

    _song("album", status="album")
    _song("again", status="downloading")
    await run_job(run_pipeline, "album", "u")
    await run_job(run_pipeline, "again", "u")

    assert _events("song") == []


@pytest.mark.anyio
async def test_a_song_cut_out_of_an_album_says_so():
    def run_pipeline(project_id: str, url: str) -> None:
        main_mod.projects[project_id].update(status="ready")

    _song("album-t02", status="queued", album_track={"number": 2})
    await run_job(run_pipeline, "album-t02", "u")

    assert _events("song")[0]["via"] == "album"


@pytest.mark.anyio
async def test_renders_and_the_other_jobs_are_written_down():
    def run_render_job(project_id: str, req: object) -> None:
        main_mod.projects[project_id].update(render_status="completed")

    def run_reseparation(project_id: str, job_id: str) -> None:
        main_mod.projects[project_id]["separation_job"] = {"status": "error"}

    def run_song_loop(project_id: str, job_id: str) -> None:
        main_mod.projects[project_id]["song_loop_job"] = {"status": "done"}

    def run_fetch(video_id: str) -> None:
        pass

    _song("a")
    await run_job(run_render_job, "a", object())
    await run_job(run_reseparation, "a", "job-1")
    await run_job(run_song_loop, "a", "job-2")
    await run_job(run_fetch, "dQw4w9WgXcQ")

    assert [event["outcome"] for event in _events("render")] == ["done"]
    assert [(event["what"], event["outcome"]) for event in _events("job")] == [
        ("stems", "failed"),
        ("song loop", "done"),
    ]


@pytest.mark.anyio
async def test_a_job_that_raises_is_still_written_down():
    def run_render_job(project_id: str, req: object) -> None:
        main_mod.projects[project_id].update(render_status="error", render_error="No disk")
        raise RuntimeError("escaped")

    _song("a")
    await run_job(run_render_job, "a", object())

    (event,) = _events("render")
    assert (event["outcome"], event["reason"]) == ("failed", "No disk")


@pytest.fixture
def anyio_backend():
    return "asyncio"


# --- What the cloud ran -----------------------------------------------------------------------


def test_every_job_the_stats_know_by_name_is_a_job_the_server_starts():
    """Jobs are told apart by their function's name: a renamed job would no longer be
    counted, without any other test noticing."""
    from backend import pipeline, realignment, reseparation, song_loop, vocal_split
    from backend.routers import projects as project_routes

    started = {
        func.__name__
        for func in (
            pipeline.run_pipeline,
            pipeline.run_local_pipeline,
            project_routes.run_render_job,
            reseparation.run_reseparation,
            realignment.run_realignment,
            vocal_split.run_vocal_split,
            song_loop.run_song_loop,
        )
    }

    known = {*server_stats._INTAKES, server_stats._RENDER, *server_stats._OTHER_JOBS}
    assert known == started


def test_cloud_time_adds_up_by_what_ran_the_longest_first():
    activity_log.record("cloud", at=NOON, what="separate", sec=90.4, ok=True)
    activity_log.record("cloud", at=NOON - DAY, what="separate", sec=60, ok=False)
    activity_log.record("cloud", at=NOON - DAY, what="render", sec=400, ok=True)
    activity_log.record("cloud", at=NOON - 80 * DAY, what="song_loop", sec=1200, ok=True)

    activity = server_stats.summary(now=NOON)["activity"]

    assert activity["cloud_last_30_days"] == [
        {"what": "render", "runs": 1, "seconds": 400},
        {"what": "separate", "runs": 2, "seconds": 150},
    ]
    assert activity["cloud_all"][0] == {"what": "song_loop", "runs": 1, "seconds": 1200}


class _Queue:
    """A cloud queue that hands over what the job put on it, once."""

    def __init__(self, items: list):
        self.items = list(items)

    def get_many(self, n, timeout=None, block=True):
        items, self.items = self.items, []
        return items


class _Call:
    def __init__(self, result):
        self.result = result
        self.cancelled = False

    def get(self, timeout=0):
        if isinstance(self.result, Exception):
            raise self.result
        return self.result

    def cancel(self):
        self.cancelled = True


def _run_in_cloud(monkeypatch, items: list, result) -> None:
    import sys
    import types

    call = _Call(result)

    class Function:
        @staticmethod
        def from_name(app, name):
            return types.SimpleNamespace(spawn=lambda **kwargs: call)

    class Ephemeral:
        def __enter__(self):
            return _Queue(items)

        def __exit__(self, *args):
            return False

    class Error(Exception):
        pass

    errors = types.SimpleNamespace(
        Error=Error,
        NotFoundError=type("NotFoundError", (Error,), {}),
        AuthError=type("AuthError", (Error,), {}),
        ConnectionError=type("ConnectionError", (Error,), {}),
        InternalFailure=type("InternalFailure", (Error,), {}),
        FunctionTimeoutError=type("FunctionTimeoutError", (Error,), {}),
    )
    modal = types.ModuleType("modal")
    modal.Function = Function
    modal.Queue = types.SimpleNamespace(ephemeral=Ephemeral)
    modal.exception = errors
    monkeypatch.setitem(sys.modules, "modal", modal)
    monkeypatch.setitem(sys.modules, "modal.exception", errors)
    modal_jobs.run_modal_job(
        "separate", {}, lambda line: None, None, timeout_s=60, stall_s=60, queue_s=60
    )


def test_a_cloud_job_that_ran_is_written_down_with_how_long(monkeypatch):
    _run_in_cloud(monkeypatch, [modal_jobs.STARTED, "50%"], {"returncode": 0})

    (event,) = _events("cloud")
    assert (event["what"], event["ok"]) == ("separate", True)
    assert event["sec"] >= 0


def test_a_cloud_job_that_failed_ran_all_the_same(monkeypatch):
    _run_in_cloud(monkeypatch, [modal_jobs.STARTED], {"returncode": 1})

    assert _events("cloud")[0]["ok"] is False


def test_a_cloud_job_no_machine_started_ran_for_no_time(monkeypatch):
    _run_in_cloud(monkeypatch, [], RuntimeError("never started"))

    assert _events("cloud") == []


# --- The disk ---------------------------------------------------------------------------------


def test_the_data_folder_is_measured_by_what_is_in_it():
    (config.STEMS_DIR / "a").mkdir()
    (config.STEMS_DIR / "a" / "vocals.wav").write_bytes(b"v" * 3000)
    (config.STEMS_DIR / "a" / "instrumental.wav").write_bytes(b"i" * 2000)
    (config.OUTPUT_DIR / "mix.wav").write_bytes(b"m" * 1000)
    (config.DATA_DIR / "projects.json").write_text("{}", encoding="utf-8")

    disk = server_stats.summary(now=NOON)["disk"]

    folders = {folder["id"]: folder for folder in disk["folders"]}
    assert folders["stems"] == {"id": "stems", "name": "Stems", "bytes": 5000, "files": 2}
    assert (folders["output"]["bytes"], folders["output"]["files"]) == (1000, 1)
    assert (folders["other"]["bytes"], folders["other"]["files"]) == (2, 1)
    # The largest first
    assert [folder["id"] for folder in disk["folders"]][:2] == ["stems", "output"]
    assert disk["used_by_studio"] == sum(folder["bytes"] for folder in disk["folders"])
    assert disk["disk_free"] > 0 and disk["disk_total"] >= disk["disk_free"]


def test_the_folder_is_not_walked_again_within_a_minute():
    (config.OUTPUT_DIR / "mix.wav").write_bytes(b"m" * 1000)
    first = server_stats.summary(now=NOON)["disk"]
    (config.OUTPUT_DIR / "more.wav").write_bytes(b"m" * 1000)

    assert server_stats.summary(now=NOON + 30)["disk"] == first
    later = server_stats.summary(now=NOON + 61)["disk"]
    assert later["used_by_studio"] == first["used_by_studio"] + 1000


# --- Shows ------------------------------------------------------------------------------------


def test_the_owner_sees_every_rooms_shows():
    for room, singer in (("main", "Dana"), ("main", "Lee"), ("home", "Sam")):
        activity_log.record(
            "sung", at=NOON, room=room, entry=singer, singer=singer, title="Halo", ref="v"
        )

    shows = server_stats.summary(now=NOON)["shows"]

    assert (shows["songs"], shows["singers"]) == (3, 3)
    assert [room["room"] for room in shows["rooms"]] == ["main", "home"]


# --- Who reads it -----------------------------------------------------------------------------


def test_the_owner_reads_the_page(owner):
    _song("a")

    res = owner.get(URL, params={"tz": -300})

    assert res.status_code == 200, res.text
    assert set(res.json()) == {
        "server",
        "library",
        "activity",
        "disk",
        "shows",
        "youtube",
        "watch",
        "cloud_app",
        "cloud_limit",
        "reports",
    }
    assert res.json()["library"]["songs"] == 1


def test_the_page_says_which_cloud_app_answered_beside_the_one_expected(owner, monkeypatch):
    from backend.services import cloud_app

    monkeypatch.setattr(cloud_app, "expected", lambda: 4)
    assert owner.get(URL).json()["cloud_app"] == {
        "expected": 4,
        "deployed": None,
        "seen_at": None,
        "state": "unknown",
    }

    cloud_app.note("separate", {"returncode": 0, "app_version": 3}, now=1_797_000_000.0)

    assert owner.get(URL).json()["cloud_app"] == {
        "expected": 4,
        "deployed": 3,
        "seen_at": 1_797_000_000,
        "state": "older",
    }


def test_the_studio_passphrase_alone_does_not_open_it(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)

    res = client.get(URL)

    # 403, never 401: the studio takes a 401 to mean its session ended
    assert res.status_code == 403
    client.headers["X-Admin-Password"] = "a guess"
    assert client.get(URL).status_code == 403


def test_a_server_without_an_owner_has_no_stats_page(client):
    assert client.get(URL).status_code == 403


def test_a_clock_further_from_utc_than_any_is_refused(owner):
    assert owner.get(URL, params={"tz": 2000}).status_code == 422
