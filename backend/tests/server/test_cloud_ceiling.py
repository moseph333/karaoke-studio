"""The daily ceiling on cloud time (services/cloud_ceiling.py, CLOUD_DAILY_MINUTES): what
the cloud ran in the last 24 hours is added up, and once it reaches the limit no new job
is sent."""

import pytest

from backend import server_settings
from backend.services import activity_log, alerts, cloud_ceiling, modal_jobs, server_stats
from backend.tests.helpers.song_loops import FakeCall, install_fake_modal

NOW = 1_797_000_000.0
HOUR = 3600.0


@pytest.fixture
def clock(monkeypatch):
    """The time of day, which the test moves by hand."""
    moment = [NOW]
    monkeypatch.setattr(cloud_ceiling.time, "time", lambda: moment[0])
    return moment


@pytest.fixture
def sent(monkeypatch):
    lines: list[str] = []
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    monkeypatch.setattr(alerts, "_post", lambda url, text: lines.append(text) or True)
    real_send = alerts.send
    monkeypatch.setattr(alerts, "send", lambda text, **kw: real_send(text, **{**kw, "wait": True}))
    return lines


def _ran(minutes: float, hours_ago: float = 0.0, what: str = "separate") -> None:
    """A cloud run that ended this long ago, as the activity log holds it."""
    activity_log.record("cloud", at=NOW - hours_ago * HOUR, what=what, sec=minutes * 60, ok=True)


def _limit(minutes: int) -> None:
    server_settings.save({"CLOUD_DAILY_MINUTES": str(minutes)})


def test_there_is_no_ceiling_unless_one_is_set(clock):
    _ran(600)

    assert cloud_ceiling.limit_minutes() == 0
    assert cloud_ceiling.reason() is None
    assert cloud_ceiling.state() == {
        "minutes": 0,
        "used_seconds": 36000,
        "reached": False,
        "clears_at": None,
    }


@pytest.mark.parametrize(
    ("raw", "minutes"), [("90", 90), (" 15 ", 15), ("-5", 0), ("lots", 0), ("", 0)]
)
def test_the_limit_is_whole_minutes_and_anything_unreadable_is_none(monkeypatch, raw, minutes):
    monkeypatch.setenv("CLOUD_DAILY_MINUTES", raw)

    assert cloud_ceiling.limit_minutes() == minutes


def test_a_value_saved_from_the_settings_page_wins_over_the_environment(monkeypatch):
    monkeypatch.setenv("CLOUD_DAILY_MINUTES", "90")

    _limit(30)

    assert cloud_ceiling.limit_minutes() == 30


def test_only_the_last_24_hours_count(clock):
    _limit(60)
    _ran(50, hours_ago=30)
    _ran(20, hours_ago=5)
    _ran(15, hours_ago=1, what="render")

    assert cloud_ceiling.state()["used_seconds"] == 35 * 60
    assert cloud_ceiling.reason() is None


def test_the_ceiling_is_reached_when_the_day_adds_up_to_it(clock):
    _limit(60)
    _ran(40, hours_ago=5)
    _ran(22, hours_ago=1)

    assert cloud_ceiling.reason() == (
        "the cloud has run its limit for a day: 62 of 60 minutes in the last 24 hours "
        "(CLOUD_DAILY_MINUTES)"
    )
    state = cloud_ceiling.state()
    assert state["reached"] is True
    # Once the 40 minutes of five hours ago are a day old, 22 are left
    assert state["clears_at"] == int(NOW - 5 * HOUR + 24 * HOUR) + 1


def test_the_cloud_is_used_again_once_old_runs_are_a_day_old(clock):
    _limit(60)
    _ran(40, hours_ago=5)
    _ran(22, hours_ago=1)
    assert cloud_ceiling.reason() is not None

    clock[0] = cloud_ceiling.state()["clears_at"]

    assert cloud_ceiling.reason() is None
    assert cloud_ceiling.state()["used_seconds"] == 22 * 60


def test_a_run_that_just_ended_counts_at_once(clock):
    _limit(60)
    _ran(50, hours_ago=2)
    assert cloud_ceiling.reason() is None  # the log has been read; what follows is not in it

    server_stats.cloud_job("separate", 11 * 60, True)

    assert cloud_ceiling.reason() is not None
    cloud_ceiling.forget()  # and a server that restarts reads the same from the log
    assert cloud_ceiling.state()["used_seconds"] == 61 * 60


def test_the_owner_is_told_once_a_day_while_it_lasts(clock, sent, monkeypatch):
    ticks = [1000.0]
    monkeypatch.setattr(alerts.time, "monotonic", lambda: ticks[0])
    _limit(60)
    _ran(70, hours_ago=1)

    cloud_ceiling.reason()
    cloud_ceiling.reason()

    assert sent == [
        "Karaoke Studio: The cloud has run 70 minutes in the last 24 hours, the limit this "
        "server is set to (CLOUD_DAILY_MINUTES=60). Until that is under the limit again, "
        "stems are made with Fast on the server, videos render on the server, and song loops "
        "and vocal splits are refused."
    ]

    ticks[0] += cloud_ceiling.ALERT_EVERY_SEC + 1
    cloud_ceiling.reason()
    assert len(sent) == 2


# --- A cloud job (services/modal_jobs.run_modal_job) ---


def _job(fake, function="separate"):
    fake.items = [modal_jobs.STARTED]
    fake.call = FakeCall({"returncode": 0})
    return modal_jobs.run_modal_job(
        function, {"audio": b"RIFF"}, lambda line: None, None, timeout_s=5, stall_s=5, queue_s=5
    )


def test_no_job_is_sent_once_the_ceiling_is_reached(clock, monkeypatch):
    fake = install_fake_modal(monkeypatch)
    _limit(60)
    _ran(61, hours_ago=1)

    with pytest.raises(modal_jobs.CloudCeilingReached, match="its limit for a day") as refused:
        _job(fake)

    assert not hasattr(fake, "kwargs")  # nothing was spawned
    # Every caller takes it as it takes a cloud that is away, and it is not worth a second try
    assert isinstance(refused.value, modal_jobs.RemoteUnavailable)
    assert refused.value.again is False


def test_a_job_is_sent_while_the_day_is_under_the_ceiling(clock, monkeypatch):
    fake = install_fake_modal(monkeypatch)
    _limit(60)
    _ran(59, hours_ago=1)

    outcome, _result = _job(fake)

    assert outcome.returncode == 0
    assert fake.kwargs["audio"] == b"RIFF"


def test_without_a_ceiling_a_job_is_sent_whatever_the_day_held(clock, monkeypatch):
    fake = install_fake_modal(monkeypatch)
    _ran(900, hours_ago=1)

    assert _job(fake)[0].returncode == 0


def test_the_stats_page_is_told_the_limit_and_what_the_day_used(clock):
    _limit(60)
    _ran(42, hours_ago=3)

    told = server_stats.summary(now=NOW)["cloud_limit"]

    assert told == {"minutes": 60, "used_seconds": 42 * 60, "reached": False, "clears_at": None}
