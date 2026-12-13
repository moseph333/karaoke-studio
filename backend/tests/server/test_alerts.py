"""Alerts to the owner's phone (`services/alerts`): off until ALERT_WEBHOOK_URL is set, one
plain line per message to ntfy-style addresses and a form field to Telegram, at most one per
key in its cooldown, and never an error for the work that sent it."""

import logging
import threading

import pytest

from backend.services import alerts

NTFY = "https://ntfy.sh/karaoke-test-topic"
TELEGRAM = "https://api.telegram.org/bot123:SECRET/sendMessage?chat_id=42"


class Response:
    def __init__(self, status_code: int = 200):
        self.status_code = status_code


class Posts(list):
    """Every httpx.post the module makes, as (url, kwargs), answered with ``status``."""

    def __init__(self):
        super().__init__()
        self.status = 200
        self.sent = threading.Event()

    def __call__(self, url, **kwargs):
        self.append((url, kwargs))
        self.sent.set()
        return Response(self.status)


@pytest.fixture
def posts(monkeypatch):
    import httpx

    calls = Posts()
    monkeypatch.setattr(httpx, "post", calls)
    return calls


def test_without_an_address_nothing_is_sent(posts):
    assert alerts.configured() is False
    assert alerts.send("YouTube is down", wait=True) is False
    assert posts == []


def test_an_address_that_is_not_http_turns_alerts_off(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "ftp://example.com/topic")

    assert alerts.configured() is False
    assert alerts.send("x", wait=True) is False
    assert posts == []


def test_ntfy_gets_the_line_as_plain_text(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    assert alerts.send("YouTube   searches\nfail", wait=True) is True

    url, kwargs = posts[0]
    assert url == NTFY
    assert kwargs["content"] == b"Karaoke Studio: YouTube searches fail"
    assert kwargs["headers"]["Content-Type"].startswith("text/plain")


def test_telegram_gets_the_line_as_its_text_field(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", TELEGRAM)

    alerts.send("Song downloads fail", wait=True)

    url, kwargs = posts[0]
    assert url == TELEGRAM
    assert kwargs["data"] == {"text": "Karaoke Studio: Song downloads fail"}


def test_a_long_line_is_cut(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    alerts.send("x" * 5000, wait=True)

    text = posts[0][1]["content"].decode()
    assert len(text) == alerts.MAX_CHARS and text.endswith("…")


def test_a_key_sends_once_in_its_cooldown(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    assert alerts.send("first", key="k", every_sec=3600, wait=True) is True
    assert alerts.send("second", key="k", every_sec=3600, wait=True) is False
    assert alerts.send("other key", key="j", every_sec=3600, wait=True) is True

    assert [kwargs["content"].decode() for _url, kwargs in posts] == [
        "Karaoke Studio: first",
        "Karaoke Studio: other key",
    ]


def test_without_wait_a_thread_sends_it(posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    assert alerts.send("in the background") is True

    assert posts.sent.wait(5)
    assert posts[0][1]["content"] == b"Karaoke Studio: in the background"


def test_a_refused_alert_is_logged_without_the_address(posts, monkeypatch, caplog):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", TELEGRAM)
    posts.status = 401

    with caplog.at_level(logging.INFO):
        assert alerts.send("x", wait=True) is False

    assert "api.telegram.org" in caplog.text
    assert "SECRET" not in caplog.text


def test_an_address_that_cannot_be_reached_never_raises(monkeypatch, caplog):
    import httpx

    def unreachable(url, **_kwargs):
        raise httpx.ConnectError("no route")

    monkeypatch.setattr(httpx, "post", unreachable)
    monkeypatch.setenv("ALERT_WEBHOOK_URL", TELEGRAM)

    with caplog.at_level(logging.INFO):
        assert alerts.send("x", wait=True) is False

    assert "SECRET" not in caplog.text
