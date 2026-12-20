"""The owner is sent a line when a friend's song fails: one per cause an hour, and none for
what the person at the screen caused."""

import pytest

import backend.main as main_mod
from backend.background_jobs import run_job
from backend.services import alerts, server_stats

NTFY = "https://ntfy.sh/karaoke-test-topic"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def sent(monkeypatch):
    """Every line the server sends to the alert address."""
    lines: list[str] = []
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)
    monkeypatch.setattr(alerts, "_post", lambda url, text: lines.append(text) or True)
    # Sent before send() returns, not from a thread the test would have to wait for
    real_send = alerts.send
    monkeypatch.setattr(alerts, "send", lambda text, **kw: real_send(text, **{**kw, "wait": True}))
    return lines


async def _fail(song_id: str, error: str, step: str = "downloading", **fields) -> None:
    def run_pipeline(project_id: str, url: str) -> None:
        main_mod.projects[project_id].update(status="error", failed_step=step, error=error)

    main_mod.projects[song_id] = {"id": song_id, "status": "queued", **fields}
    await run_job(run_pipeline, song_id, "https://example.com")


@pytest.mark.anyio
async def test_a_failed_song_tells_the_owner_whose_it_was_where_it_stopped_and_why(sent):
    await _fail(
        "a",
        "ERROR: [youtube] abc: Sign in to confirm you’re not a bot",
        title="Jolene",
        artist="Dolly Parton",
        created_by="Ana",
    )

    assert sent == [
        "Karaoke Studio: Ana's song “Jolene” failed while downloading. "
        "YouTube asked for a sign-in. ERROR: [youtube] abc: Sign in to confirm you’re not a bot"
    ]


@pytest.mark.anyio
async def test_songs_that_fail_for_one_cause_send_one_line_an_hour(sent, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(alerts.time, "monotonic", lambda: clock[0])

    await _fail("a", "ERROR: [youtube] abc: Read timed out.")
    await _fail("b", "ERROR: [youtube] xyz: Connection reset by peer")
    assert len(sent) == 1

    # Another cause is another problem
    await _fail("c", "Stem separation failed: out of memory", step="separating")
    assert len(sent) == 2
    assert "failed while separating the vocals. Separating the vocals failed." in sent[1]

    clock[0] += server_stats.FAILED_SONG_ALERT_EVERY_SEC + 1
    await _fail("d", "ERROR: [youtube] 123: Read timed out.")
    assert len(sent) == 3


@pytest.mark.anyio
@pytest.mark.parametrize(
    "error",
    [
        "That link is a live stream, which has no end to download.",
        "This recording is 95 minutes long. The longest this server downloads is 60 minutes.",
        "ERROR: [youtube] abc: Video unavailable. This video is private",
        "ERROR: [vimeo] 1: The web client only works when logged-in.",
        "Interrupted by a server restart",
    ],
)
async def test_a_refusal_the_guest_caused_tells_nobody(sent, error):
    await _fail("a", error, created_by="Ana")

    assert sent == []


@pytest.mark.anyio
async def test_a_cancelled_song_and_a_ready_one_tell_nobody(sent):
    def run_pipeline(project_id: str, url: str) -> None:
        status = "ready" if project_id == "ready" else "cancelled"
        main_mod.projects[project_id].update(status=status)

    for song_id in ("ready", "stopped"):
        main_mod.projects[song_id] = {"id": song_id, "status": "queued"}
        await run_job(run_pipeline, song_id, "u")

    assert sent == []


@pytest.mark.anyio
async def test_a_song_that_failed_before_it_had_a_name_or_a_step_still_reads_as_a_sentence(sent):
    await _fail("a", "KeyError: 'duration'", step="")

    assert sent == [
        "Karaoke Studio: Friend's song failed. Something else went wrong. KeyError: 'duration'"
    ]


@pytest.mark.anyio
async def test_without_an_alert_address_a_failed_song_is_still_written_down(monkeypatch):
    from backend.services import activity_log

    await _fail("a", "ERROR: [youtube] abc: Read timed out.")

    (event,) = activity_log.events(("song",))
    assert event["outcome"] == "failed"
