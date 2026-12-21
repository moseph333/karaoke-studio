"""The owner's page says whether alerts are on and when the daily check last ran, and sends a
test line on request (`GET /api/admin/stats`'s `watch`, `POST /api/admin/alerts/test`)."""

import json
import time

import pytest

from backend import config
from backend.services import alerts, owner_watch

NTFY = "https://ntfy.sh/a-topic-nobody-should-read"
TELEGRAM = "https://api.telegram.org/bot123:SECRET/sendMessage?chat_id=42"
PASSPHRASE = "the owner's words"


@pytest.fixture
def owner(client, monkeypatch):
    """The headers of a browser that unlocked the owner's pages."""
    monkeypatch.setattr(config, "ADMIN_PASSWORD", PASSPHRASE)
    token = client.post("/api/admin/login", json={"password": PASSPHRASE}).json()["token"]
    return {"X-Admin-Token": token}


@pytest.fixture
def posts(monkeypatch):
    """Every line posted to the alert address, answered with ``posts.ok``."""

    class Posts(list):
        ok = True

    sent = Posts()

    def post(url, text):
        sent.append((url, text))
        return sent.ok

    monkeypatch.setattr(alerts, "_post", post)
    return sent


def test_the_page_says_alerts_are_off(client, owner):
    watch = client.get("/api/admin/stats", headers=owner).json()["watch"]

    assert watch["alerts"] == {"on": False, "to": ""}


def test_the_page_says_where_alerts_go_and_never_the_address(client, owner, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)
    res = client.get("/api/admin/stats", headers=owner)

    assert res.json()["watch"]["alerts"] == {"on": True, "to": "ntfy.sh"}
    assert "a-topic-nobody-should-read" not in res.text

    monkeypatch.setenv("ALERT_WEBHOOK_URL", TELEGRAM)
    res = client.get("/api/admin/stats", headers=owner)

    assert res.json()["watch"]["alerts"] == {"on": True, "to": "Telegram"}
    assert "SECRET" not in res.text


def test_a_test_sends_one_line_and_says_it_went(client, owner, posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    res = client.post("/api/admin/alerts/test", headers=owner)

    assert res.status_code == 200
    assert res.json() == {"sent": True, "to": "ntfy.sh"}
    assert posts == [
        (NTFY, "Karaoke Studio: This is a test from the Server stats page. Alerts reach you.")
    ]


def test_a_test_is_never_held_back_by_an_earlier_one(client, owner, posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    client.post("/api/admin/alerts/test", headers=owner)
    client.post("/api/admin/alerts/test", headers=owner)

    assert len(posts) == 2


def test_a_test_the_address_refused_says_so(client, owner, posts, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)
    posts.ok = False

    res = client.post("/api/admin/alerts/test", headers=owner)

    assert res.status_code == 200
    assert res.json() == {"sent": False, "to": "ntfy.sh"}


def test_a_test_with_alerts_off_says_what_to_set(client, owner, posts):
    res = client.post("/api/admin/alerts/test", headers=owner)

    assert res.status_code == 409
    assert "ALERT_WEBHOOK_URL" in res.json()["detail"]
    assert posts == []


def test_only_the_owner_sends_a_test(client, posts, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", PASSPHRASE)
    monkeypatch.setenv("ALERT_WEBHOOK_URL", NTFY)

    res = client.post("/api/admin/alerts/test")

    assert res.status_code == 403
    assert posts == []


def test_the_daily_check_is_read_from_what_the_check_wrote(client, owner):
    assert owner_watch.daily_check() == {"at": None, "ok": None, "failed": "", "quiet": False}
    ran = int(time.time()) - 3600

    (config.DATA_DIR / "canary.json").write_text(
        json.dumps(
            {
                "ok": False,
                "checked_at": ran,
                "steps": [
                    {"name": "search", "ok": True, "detail": "12 videos"},
                    {"name": "download", "ok": False, "detail": "Sign in to confirm"},
                ],
            }
        ),
        encoding="utf-8",
    )

    watch = client.get("/api/admin/stats", headers=owner).json()["watch"]

    assert watch["daily_check"] == {
        "at": ran,
        "ok": False,
        "failed": "download: Sign in to confirm",
        "quiet": False,
    }


def test_a_check_that_passed_and_a_file_that_cannot_be_read(owner):
    ran = int(time.time()) - 3600
    (config.DATA_DIR / "canary.json").write_text(
        json.dumps({"ok": True, "checked_at": ran, "steps": []}), encoding="utf-8"
    )
    assert owner_watch.daily_check() == {"at": ran, "ok": True, "failed": "", "quiet": False}

    (config.DATA_DIR / "canary.json").write_text("{ not json", encoding="utf-8")
    assert owner_watch.daily_check() == {"at": None, "ok": None, "failed": "", "quiet": False}


def test_the_page_is_told_of_the_updater_s_last_run(client, owner):
    ran = int(time.time()) - 600
    (config.DATA_DIR / ".update_report").write_text(
        json.dumps({"at": ran, "status": 0, "note": "Already at abc1234; nothing to update"}),
        encoding="utf-8",
    )

    watch = client.get("/api/admin/stats", headers=owner).json()["watch"]

    assert watch["updater"] == {
        "at": ran,
        "status": 0,
        "note": "Already at abc1234; nothing to update",
        "quiet": False,
    }
