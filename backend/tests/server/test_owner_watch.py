"""The checks the server runs by itself, so the owner hears of trouble before a friend does."""

import errno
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
