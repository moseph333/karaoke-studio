"""GET /api/health is what Docker asks, and what decides whether an update stays: it answers
503 while the server could not read its library, and 200 otherwise."""

import json

import backend.main as main_mod
from backend import project_store
from backend.project_store import load_projects


def _unreadable() -> None:
    main_mod.PROJECTS_STORE_FILE.write_text('{"first": {"id": "fir', encoding="utf-8")
    main_mod.projects.clear()
    main_mod.projects.update(load_projects())


def test_health_answers_200_and_says_the_library_is_read(unauth_client):
    res = unauth_client.get("/api/health")

    assert res.status_code == 200
    assert res.json()["library"] == "ok"


def test_health_answers_503_while_the_library_could_not_be_read(unauth_client):
    _unreadable()

    res = unauth_client.get("/api/health")

    assert res.status_code == 503
    body = res.json()
    assert body["library"] == "unread"
    assert body["detail"] == project_store.LIBRARY_UNREAD_DETAIL
    # What the studio reads from a healthy answer is still there
    assert "version" in body and body["draining"] is False


def test_an_empty_library_that_was_read_is_healthy(unauth_client):
    main_mod.PROJECTS_STORE_FILE.write_text("{}", encoding="utf-8")
    load_projects()

    assert unauth_client.get("/api/health").status_code == 200


def test_health_answers_200_again_once_the_library_reads(unauth_client):
    _unreadable()
    assert unauth_client.get("/api/health").status_code == 503

    main_mod.PROJECTS_STORE_FILE.write_text(
        json.dumps({"first": {"id": "first", "status": "ready"}}), encoding="utf-8"
    )
    load_projects()

    assert unauth_client.get("/api/health").status_code == 200


def test_the_image_asks_that_route_and_fails_on_its_503():
    from pathlib import Path

    dockerfile = (Path(main_mod.__file__).resolve().parents[1] / "Dockerfile").read_text()

    # curl -f exits non-zero on a 503, which is what makes Docker call the container unhealthy
    assert "CMD curl -f http://localhost:8000/api/health || exit 1" in dockerfile
