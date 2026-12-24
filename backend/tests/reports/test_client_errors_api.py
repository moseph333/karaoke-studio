"""Browser error reports: open without a sign-in, counted, capped, and shown to the owner."""

import time

import pytest

from backend import config
from backend.services import alerts, client_reports

ADMIN = "owner-only-words"


def _body(**over):
    body = {
        "kind": "error",
        "message": "Cannot read properties of undefined",
        "screen": "studio",
        "version": "2.36.0",
        "browser": "Chrome on Linux",
    }
    body.update(over)
    return body


def test_a_browser_error_is_taken_without_a_sign_in(unauth_client):
    res = unauth_client.post("/api/client-errors", json=_body())

    assert res.status_code == 200, res.text
    rolled = client_reports.errors()
    assert rolled["total"] == 1
    assert rolled["samples"][0]["message"] == "Cannot read properties of undefined"


def test_the_same_error_is_counted(unauth_client):
    unauth_client.post("/api/client-errors", json=_body())
    unauth_client.post("/api/client-errors", json=_body())

    rolled = client_reports.errors()
    assert rolled["total"] == 2
    assert rolled["samples"][0]["count"] == 2


def test_an_unknown_kind_is_refused(unauth_client):
    res = unauth_client.post("/api/client-errors", json=_body(kind="telemetry"))

    assert res.status_code == 422
    assert client_reports.errors()["total"] == 0


def test_too_many_errors_from_one_address_are_refused(unauth_client, monkeypatch):
    monkeypatch.setattr(client_reports, "ERRORS_PER_WINDOW", 2)

    assert unauth_client.post("/api/client-errors", json=_body(message="A")).status_code == 200
    assert unauth_client.post("/api/client-errors", json=_body(message="B")).status_code == 200
    third = unauth_client.post("/api/client-errors", json=_body(message="C"))

    assert third.status_code == 429
    assert client_reports.errors()["total"] == 2


def test_a_query_string_is_not_kept_in_an_error(unauth_client):
    unauth_client.post(
        "/api/client-errors",
        json=_body(message="Failed at https://studio.example/?join=SECRETCODE"),
    )

    kept = client_reports.errors()["samples"][0]["message"]
    assert "SECRETCODE" not in kept
    assert "https://studio.example/" in kept


def test_a_new_kind_of_browser_error_alerts_the_owner_once(unauth_client, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    posted: list[str] = []

    def post(url, text):
        posted.append(text)
        return True

    monkeypatch.setattr(alerts, "_post", post)

    unauth_client.post("/api/client-errors", json=_body())
    unauth_client.post("/api/client-errors", json=_body())
    for _ in range(50):
        if posted:
            break
        time.sleep(0.02)

    assert len(posted) == 1
    assert "Cannot read properties of undefined" in posted[0]


@pytest.fixture
def owner(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)
    client.headers["X-Admin-Password"] = ADMIN
    return client


def test_the_owner_sees_browser_errors_on_the_stats_page_and_can_clear_them(owner, unauth_client):
    unauth_client.post("/api/client-errors", json=_body(kind="boundary", screen="show"))
    stats = owner.get("/api/admin/stats").json()

    assert stats["reports"]["errors"]["total"] == 1
    assert stats["reports"]["errors"]["samples"][0]["kind"] == "boundary"

    cleared = owner.delete("/api/admin/client-errors")
    assert cleared.status_code == 200
    assert cleared.json()["errors"]["total"] == 0
    assert owner.get("/api/admin/stats").json()["reports"]["errors"]["total"] == 0


def test_clearing_browser_errors_needs_the_owner(client, unauth_client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)
    unauth_client.post("/api/client-errors", json=_body())

    refused = client.delete("/api/admin/client-errors")

    assert refused.status_code == 403
    assert client_reports.errors()["total"] == 1
