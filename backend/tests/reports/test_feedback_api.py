"""Sending feedback: each sign-in can send it, a stranger cannot, and a flood is refused."""

import time

import pytest
from fastapi.testclient import TestClient

from backend import config, show_auth
from backend.main import app
from backend.services import alerts, client_reports

SHOW = "the-venue-passphrase"
ADMIN = "owner-only-words"


def _body(**over):
    body = {
        "kind": "feedback",
        "message": "The search could not find the song I wanted.",
        "screen": "studio",
        "version": "2.36.0",
        "browser": "Chrome on Linux",
    }
    body.update(over)
    return body


def _night(client) -> str:
    saved = client.put(
        "/api/show/night",
        json={
            "host": "bar",
            "room": "main",
            "rev": 0,
            "title": "Friday",
            "queue": [],
            "signup": {"open": True},
        },
    )
    assert saved.status_code == 200, saved.text
    return saved.json()["signup"]["code"]


def test_a_signed_in_studio_can_send_feedback(client):
    res = client.post("/api/feedback", json=_body())

    assert res.status_code == 200, res.text
    assert res.json()["ok"] is True
    kept = client_reports.feedback()
    assert kept[0]["message"] == "The search could not find the song I wanted."
    assert kept[0]["screen"] == "studio"


def test_feedback_without_a_sign_in_is_refused(unauth_client):
    res = unauth_client.post("/api/feedback", json=_body())

    assert res.status_code == 401
    assert client_reports.feedback() == []


def test_a_show_token_can_send_feedback_and_cannot_read_the_library_stats(client, monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    token = TestClient(app).post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    host = TestClient(app)
    host.headers["X-Show-Token"] = token

    sent = host.post("/api/feedback", json=_body(screen="show", message="The queue jumped."))
    refused = host.get("/api/admin/stats")

    assert sent.status_code == 200, sent.text
    assert client_reports.feedback()[0]["screen"] == "show"
    assert refused.status_code == 403
    assert refused.json()["detail"] == show_auth.SHOW_ONLY_DETAIL


def test_a_guest_with_the_join_code_can_send_feedback(client):
    code = _night(client)
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code

    res = phone.post(
        "/api/feedback",
        json=_body(screen="join", message="I could not find my song."),
    )

    assert res.status_code == 200, res.text
    assert client_reports.feedback()[0]["screen"] == "join"


def test_a_guest_without_the_code_cannot_send_feedback(client):
    _night(client)
    phone = TestClient(app)

    res = phone.post("/api/feedback", json=_body(screen="join"))

    assert res.status_code == 401
    assert client_reports.feedback() == []


def test_an_empty_message_is_refused(client):
    res = client.post("/api/feedback", json=_body(message="   "))

    assert res.status_code == 422
    assert client_reports.feedback() == []


def test_too_much_feedback_from_one_address_is_refused(client, monkeypatch):
    monkeypatch.setattr(client_reports, "FEEDBACK_PER_WINDOW", 2)

    assert client.post("/api/feedback", json=_body(message="One")).status_code == 200
    assert client.post("/api/feedback", json=_body(message="Two")).status_code == 200
    third = client.post("/api/feedback", json=_body(message="Three"))

    assert third.status_code == 429
    assert len(client_reports.feedback()) == 2


def test_feedback_alerts_the_owner_once_in_a_while(client, monkeypatch):
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    posted: list[str] = []

    def post(url, text):
        posted.append(text)
        return True

    monkeypatch.setattr(alerts, "_post", post)

    client.post("/api/feedback", json=_body(message="First note"))
    client.post("/api/feedback", json=_body(message="Second note"))
    for _ in range(50):
        if posted:
            break
        time.sleep(0.02)

    assert len(posted) == 1
    assert "First note" in posted[0]
    assert "karaoke-test-topic" not in posted[0]


@pytest.fixture
def owner(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)
    client.headers["X-Admin-Password"] = ADMIN
    return client


def test_the_owner_sees_feedback_on_the_stats_page_and_can_dismiss_it(owner):
    owner.post("/api/feedback", json=_body(message="Please add a darker look."))
    stats = owner.get("/api/admin/stats").json()

    assert stats["reports"]["feedback"][0]["message"] == "Please add a darker look."
    item_id = stats["reports"]["feedback"][0]["id"]

    gone = owner.delete(f"/api/admin/feedback/{item_id}")
    assert gone.status_code == 200
    assert gone.json()["feedback"] == []
    assert owner.get("/api/admin/stats").json()["reports"]["feedback"] == []


def test_dismissing_feedback_needs_the_owner(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", ADMIN)
    client.post("/api/feedback", json=_body())
    item_id = client_reports.feedback()[0]["id"]

    refused = client.delete(f"/api/admin/feedback/{item_id}")

    assert refused.status_code == 403
    assert client_reports.feedback()[0]["id"] == item_id
