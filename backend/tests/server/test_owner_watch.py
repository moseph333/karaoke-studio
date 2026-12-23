"""The checks the server runs by itself, so the owner hears of trouble before a friend does."""

import errno
import json
import logging
from collections import namedtuple

import pytest

from backend import config
from backend.services import alerts, owner_watch

MB = 1024 * 1024
DiskUsage = namedtuple("DiskUsage", "total used free")


@pytest.fixture
def sent(monkeypatch):
    """Every line the server sends to the alert address."""
    lines: list[str] = []
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    monkeypatch.setattr(alerts, "_post", lambda url, text: lines.append(text) or True)
    real_send = alerts.send
    monkeypatch.setattr(alerts, "send", lambda text, **kw: real_send(text, **{**kw, "wait": True}))
    return lines


def _free(monkeypatch, megabytes: int) -> list[object]:
    seen: list[object] = []

    def disk_usage(path):
        seen.append(path)
        return DiskUsage(40_000 * MB, (40_000 - megabytes) * MB, megabytes * MB)

    monkeypatch.setattr(owner_watch.shutil, "disk_usage", disk_usage)
    return seen


@pytest.fixture
def limits(monkeypatch):
    monkeypatch.setattr(config, "DISK_MIN_FREE_MB", 1024)
    monkeypatch.setattr(config, "DISK_WARN_FREE_MB", 3072)


def test_a_disk_getting_low_tells_the_owner_while_songs_are_still_taken(monkeypatch, limits, sent):
    seen = _free(monkeypatch, 2560)

    assert owner_watch.check_disk() is True

    assert seen == [config.DATA_DIR]
    assert sent == [
        "Karaoke Studio: The disk is getting low: 2.5 GB free. New songs, uploads and videos "
        "stop below 1.0 GB."
    ]


def test_a_low_disk_is_said_once_a_day(monkeypatch, limits, sent):
    clock = [1000.0]
    monkeypatch.setattr(alerts.time, "monotonic", lambda: clock[0])
    _free(monkeypatch, 2000)

    owner_watch.check_disk()
    owner_watch.check_disk()
    assert len(sent) == 1

    clock[0] += owner_watch.DISK_LOW_ALERT_EVERY_SEC + 1
    owner_watch.check_disk()
    assert len(sent) == 2


def test_a_disk_with_room_tells_nobody(monkeypatch, limits, sent):
    _free(monkeypatch, 3072)

    assert owner_watch.check_disk() is False
    assert sent == []


def test_a_disk_already_refusing_songs_does_not_promise_they_are_still_taken(
    monkeypatch, limits, sent
):
    _free(monkeypatch, 500)

    owner_watch.check_disk()

    assert sent == ["Karaoke Studio: The disk is getting low: 0.5 GB free."]


def test_zero_turns_the_low_disk_alert_off_and_never_reads_the_disk(monkeypatch, limits, sent):
    monkeypatch.setattr(config, "DISK_WARN_FREE_MB", 0)
    seen = _free(monkeypatch, 10)

    assert owner_watch.check_disk() is False
    assert seen == [] and sent == []


def test_a_disk_that_cannot_be_read_tells_nobody(monkeypatch, limits, sent):
    def unreadable(_path):
        raise OSError(errno.EIO, "Input/output error")

    monkeypatch.setattr(owner_watch.shutil, "disk_usage", unreadable)

    assert owner_watch.check_disk() is False
    assert sent == []


def test_the_alert_level_is_three_times_the_refusal_level_unless_set():
    # The parsing alone: reloading config would also read a developer's repo-root .env
    assert config._warn_free_mb(None, 1024) == 3072
    assert config._warn_free_mb("", 500) == 1500
    assert config._warn_free_mb(" 8000 ", 1024) == 8000
    assert config._warn_free_mb("0", 1024) == 0
    assert config._warn_free_mb("-5", 1024) == 0
    assert config._warn_free_mb("plenty", 1024) == 3072
    assert config._warn_free_mb(None, 0) == 0


def test_a_check_that_raises_does_not_stop_the_ones_after_it(monkeypatch, caplog):
    ran: list[str] = []

    def broken():
        raise RuntimeError("the check itself is broken")

    monkeypatch.setattr(owner_watch, "CHECKS", (broken, lambda: ran.append("next")))

    with caplog.at_level(logging.ERROR, logger="karaoke_backend"):
        owner_watch.run_checks()

    assert ran == ["next"]
    assert "The check broken could not run" in caplog.text


def test_the_server_starts_the_checks(monkeypatch):
    from fastapi.testclient import TestClient

    from backend.main import app

    started: list[bool] = []
    monkeypatch.setattr(owner_watch, "start", lambda: started.append(True))

    with TestClient(app):
        pass

    assert started == [True]


# --- The updater and the daily check ------------------------------------------------------------

NOW = 1_797_000_000.0


def _updater_reported(at: float, status: int | None = 0, note: str = "nothing to update") -> None:
    (config.DATA_DIR / ".update_report").write_text(
        json.dumps({"at": int(at), "status": status, "note": note}), encoding="utf-8"
    )


def _daily_check_ran(at: float, ok: bool = True) -> None:
    (config.DATA_DIR / "canary.json").write_text(
        json.dumps({"ok": ok, "checked_at": int(at), "steps": []}), encoding="utf-8"
    )


def test_the_updater_s_last_report_is_read_as_it_wrote_it():
    assert owner_watch.updater(NOW) == {"at": None, "status": None, "note": "", "quiet": False}

    _updater_reported(NOW - 600, status=1, note="The build failed")

    assert owner_watch.updater(NOW) == {
        "at": int(NOW - 600),
        "status": 1,
        "note": "The build failed",
        "quiet": False,
    }


def test_a_run_still_going_has_no_exit_code():
    _updater_reported(NOW - 60, status=None, note="")

    assert owner_watch.updater(NOW)["status"] is None


def test_an_updater_that_stopped_reporting_tells_the_owner_once_a_day(sent, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(alerts.time, "monotonic", lambda: clock[0])
    _updater_reported(NOW - 5 * 3600)

    assert owner_watch.check_updater(NOW) is True
    assert owner_watch.check_updater(NOW) is True

    assert sent == [
        "Karaoke Studio: The updater last ran 5 hours ago. Its timer may have stopped: until "
        "it runs, no update arrives, yt-dlp is not refreshed and the daily check does not run."
    ]

    clock[0] += owner_watch.QUIET_ALERT_EVERY_SEC + 1
    owner_watch.check_updater(NOW)
    assert len(sent) == 2


def test_an_updater_that_ran_within_three_hours_tells_nobody(sent):
    _updater_reported(NOW - 2 * 3600)

    assert owner_watch.check_updater(NOW) is False
    assert sent == []


def test_a_server_no_updater_ever_reported_on_tells_nobody(sent):
    assert owner_watch.check_updater(NOW) is False
    assert sent == []


def test_a_report_that_cannot_be_read_still_says_when_it_was_written(sent):
    import os

    path = config.DATA_DIR / ".update_report"
    path.write_text("{ cut off", encoding="utf-8")
    os.utime(path, (NOW - 4 * 3600, NOW - 4 * 3600))

    report = owner_watch.updater(NOW)

    assert report["at"] == int(NOW - 4 * 3600)
    assert report["quiet"] is True


def test_the_limit_is_a_setting_and_zero_never_tells(sent, monkeypatch):
    _updater_reported(NOW - 5 * 3600)

    monkeypatch.setenv("UPDATER_QUIET_SEC", "86400")
    assert owner_watch.check_updater(NOW) is False

    monkeypatch.setenv("UPDATER_QUIET_SEC", "0")
    assert owner_watch.check_updater(NOW) is False

    monkeypatch.setenv("UPDATER_QUIET_SEC", "soon")
    assert owner_watch.check_updater(NOW) is True


def test_a_daily_check_that_stopped_running_tells_the_owner(sent):
    _updater_reported(NOW - 600)
    _daily_check_ran(NOW - 3 * 86400)

    assert owner_watch.check_daily_check(NOW) is True

    assert len(sent) == 1
    assert sent[0].startswith(
        "Karaoke Studio: The daily check of YouTube and the lyric lookup last ran 3 days ago"
    )


def test_a_daily_check_from_yesterday_tells_nobody(sent):
    _updater_reported(NOW - 600)
    _daily_check_ran(NOW - 86400)

    assert owner_watch.check_daily_check(NOW) is False
    assert sent == []


def test_a_quiet_updater_is_said_once_not_twice(sent):
    # The daily check waits on the updater: its silence is the same trouble
    _updater_reported(NOW - 3 * 86400)
    _daily_check_ran(NOW - 3 * 86400)

    assert owner_watch.check_updater(NOW) is True
    assert owner_watch.check_daily_check(NOW) is False
    assert len(sent) == 1


def test_a_daily_check_that_was_switched_off_is_not_missed(sent, monkeypatch):
    monkeypatch.setenv("UPDATE_SELF_HEAL", "0")
    _updater_reported(NOW - 600)
    _daily_check_ran(NOW - 30 * 86400)

    assert owner_watch.check_daily_check(NOW) is False
    assert sent == []


def test_both_are_among_the_checks_the_server_runs():
    assert owner_watch.check_updater in owner_watch.CHECKS
    assert owner_watch.check_daily_check in owner_watch.CHECKS


# --- The cloud app --------------------------------------------------------------------------------


@pytest.fixture
def expects(monkeypatch):
    """This server's code was written against version 4 of the cloud app."""
    from backend.services import cloud_app

    monkeypatch.setattr(cloud_app, "expected", lambda: 4)
    return cloud_app


def test_an_older_cloud_app_tells_the_owner_once(sent, expects):
    expects.note("separate", {"returncode": 0, "app_version": 3})

    assert owner_watch.check_cloud_app() is True
    assert owner_watch.check_cloud_app() is True

    assert sent == [
        "Karaoke Studio: The cloud app on Modal is version 3 and this server expects version "
        "4. Deploy it again from the repository: modal deploy gpu/modal_app.py. Until then "
        "cloud jobs run the older workers, and some may fail or run on this server instead."
    ]


def test_it_is_not_said_again_after_a_restart(sent, expects):
    expects.note("separate", {"returncode": 0, "app_version": 3})
    owner_watch.check_cloud_app()

    # A new process: nothing in memory, neither what was seen nor when an alert last went
    expects.forget()
    alerts.forget()
    expects.note("render", {"returncode": 0, "app_version": 3})

    assert owner_watch.check_cloud_app() is True
    assert len(sent) == 1


def test_a_server_that_expects_a_newer_one_still_says_so_again(sent, expects, monkeypatch):
    expects.note("separate", {"returncode": 0, "app_version": 3})
    owner_watch.check_cloud_app()

    monkeypatch.setattr(expects, "expected", lambda: 5)  # the server was updated once more

    assert owner_watch.check_cloud_app() is True
    assert len(sent) == 2
    assert "expects version 5" in sent[1]


def test_a_deployment_from_before_versions_is_older_too(sent, expects):
    expects.note("separate", {"returncode": 0, "vocals": b"RIFF"})

    assert owner_watch.check_cloud_app() is True
    assert "The cloud app on Modal was deployed before it had a version" in sent[0]


@pytest.mark.parametrize("answered", [4, 5], ids=["the one expected", "a newer one"])
def test_a_cloud_app_that_is_new_enough_tells_nobody(sent, expects, answered):
    expects.note("separate", {"returncode": 0, "app_version": answered})

    assert owner_watch.check_cloud_app() is False
    assert sent == []


def test_a_server_whose_cloud_never_answered_tells_nobody(sent, expects):
    assert owner_watch.check_cloud_app() is False
    assert sent == []


def test_without_an_alert_address_it_is_said_once_there_is_one(expects, monkeypatch):
    expects.note("separate", {"returncode": 0, "app_version": 3})
    assert owner_watch.check_cloud_app() is True  # nowhere to send it
    assert expects.told() == 0

    lines: list[str] = []
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    monkeypatch.setattr(alerts, "_post", lambda url, text: lines.append(text) or True)
    real_send = alerts.send
    monkeypatch.setattr(alerts, "send", lambda text, **kw: real_send(text, **{**kw, "wait": True}))

    owner_watch.check_cloud_app()

    assert len(lines) == 1
    assert expects.told() == 4


def test_the_cloud_app_is_among_the_checks_the_server_runs():
    assert owner_watch.check_cloud_app in owner_watch.CHECKS
