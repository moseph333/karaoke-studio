"""GET /api/whats-new serves the parsed changelog for the studio's What's new page."""

from pathlib import Path

from backend.services import whats_new

FIXTURE = Path(__file__).resolve().parents[1] / "helpers" / "whats_new_changelog.md"


def test_whats_new_returns_parsed_releases(client, monkeypatch):
    monkeypatch.setattr(whats_new, "CHANGELOG_PATH", FIXTURE)
    whats_new.forget()

    response = client.get("/api/whats-new")

    assert response.status_code == 200
    body = response.json()
    assert body["releases"][0]["version"] == "2.2.0"
    assert body["releases"][0]["date"] == "2026-12-31"
    assert body["releases"][0]["features"][0]["text"].startswith("Stems:")
    assert len(body["releases"][0]["fixes"]) == 2


def test_whats_new_needs_a_session(unauth_client):
    assert unauth_client.get("/api/whats-new").status_code == 401


def test_whats_new_is_empty_when_the_changelog_is_missing(client, monkeypatch, tmp_path):
    monkeypatch.setattr(whats_new, "CHANGELOG_PATH", tmp_path / "no-changelog.md")
    whats_new.forget()

    response = client.get("/api/whats-new")

    assert response.status_code == 200
    assert response.json()["releases"] == []
