"""A library that cannot be read is not replaced by an empty one: while neither projects.json
nor its backup can be read, saves are refused, new work is not started and the owner is told,
until a file can be read again."""

import json
import os

import pytest
from fastapi import HTTPException

import backend.main as main_mod
from backend import project_store
from backend.project_store import (
    LIBRARY_UNREAD_DETAIL,
    ensure_free_space,
    find_project,
    library_unread,
    load_projects,
    save_projects,
)
from backend.services import alerts, owner_watch

DAMAGED = '{"first": {"id": "first", "title": "Fir'


def _library(*ids: str) -> str:
    return json.dumps({pid: {"id": pid, "title": pid.title(), "status": "ready"} for pid in ids})


def _put_back(path, text: str) -> None:
    """Writes the file as a person restoring it would: a new time of change, whatever the
    clock's resolution."""
    path.write_text(text, encoding="utf-8")
    later = path.stat().st_mtime + 5
    os.utime(path, (later, later))


@pytest.fixture
def damaged():
    """Neither the library nor its backup can be read, as the server finds them at start."""
    main_mod.PROJECTS_STORE_FILE.write_text(DAMAGED, encoding="utf-8")
    main_mod.PROJECTS_BACKUP_FILE.write_text("{ damaged too", encoding="utf-8")
    main_mod.projects.clear()
    main_mod.projects.update(load_projects())


@pytest.fixture
def sent(monkeypatch):
    """Every line the server sends to the alert address."""
    lines: list[str] = []
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://ntfy.sh/karaoke-test-topic")
    monkeypatch.setattr(alerts, "_post", lambda url, text: lines.append(text) or True)
    real_send = alerts.send
    monkeypatch.setattr(alerts, "send", lambda text, **kw: real_send(text, **{**kw, "wait": True}))
    return lines


def test_a_save_does_not_replace_an_unreadable_library_with_an_empty_one(damaged):
    assert main_mod.projects == {}
    assert library_unread() is True

    assert save_projects() is False

    assert main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8") == DAMAGED
    assert main_mod.PROJECTS_BACKUP_FILE.read_text(encoding="utf-8") == "{ damaged too"


def test_a_song_started_meanwhile_is_not_written_over_it_either(damaged):
    main_mod.projects["new"] = {"id": "new", "status": "queued"}

    assert save_projects() is False

    assert main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8") == DAMAGED


def test_a_strict_save_answers_503_and_says_who_to_tell(damaged):
    with pytest.raises(HTTPException) as caught:
        save_projects(strict=True)

    assert caught.value.status_code == 503
    assert caught.value.detail == LIBRARY_UNREAD_DETAIL
    assert "person who runs" in LIBRARY_UNREAD_DETAIL


def test_new_work_is_refused_while_the_library_cannot_be_read(client, monkeypatch, damaged):
    started: list[tuple] = []
    monkeypatch.setattr(main_mod, "run_pipeline", lambda *args: started.append(args))

    res = client.post("/api/process", json={"url_or_id": "dQw4w9WgXcQ"})

    assert res.status_code == 503
    assert res.json()["detail"] == LIBRARY_UNREAD_DETAIL
    assert started == [] and main_mod.projects == {}


def test_a_store_alone_that_cannot_be_read_is_not_written_over():
    main_mod.PROJECTS_STORE_FILE.write_text(DAMAGED, encoding="utf-8")
    main_mod.projects.clear()
    main_mod.projects.update(load_projects())

    assert save_projects() is False
    assert main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8") == DAMAGED


@pytest.mark.parametrize("stored", ["[]", "7", '"songs"', "null"])
def test_a_file_that_is_not_a_library_counts_as_unreadable(stored):
    main_mod.PROJECTS_STORE_FILE.write_text(stored, encoding="utf-8")

    assert load_projects() == {}
    assert library_unread() is True
    assert save_projects() is False
    assert main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8") == stored


def test_a_library_recovered_from_its_backup_is_saved_as_before():
    main_mod.PROJECTS_BACKUP_FILE.write_text(_library("first"), encoding="utf-8")
    main_mod.PROJECTS_STORE_FILE.write_text(DAMAGED, encoding="utf-8")
    main_mod.projects.clear()
    main_mod.projects.update(load_projects())

    assert library_unread() is False
    assert save_projects() is True
    assert list(json.loads(main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8"))) == ["first"]


def test_no_library_yet_is_not_an_unreadable_one():
    assert load_projects() == {}
    assert library_unread() is False

    main_mod.projects["first"] = {"id": "first"}
    assert save_projects() is True


def test_a_copy_put_back_is_taken_up_without_a_restart(damaged):
    main_mod.projects["new"] = {"id": "new", "status": "queued"}
    assert save_projects() is False

    _put_back(main_mod.PROJECTS_STORE_FILE, _library("first", "second"))

    assert save_projects() is True
    assert library_unread() is False
    assert sorted(main_mod.projects) == ["first", "new", "second"]
    stored = json.loads(main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8"))
    assert sorted(stored) == ["first", "new", "second"]


def test_a_lookup_finds_the_songs_of_a_copy_put_back(damaged):
    assert find_project("first") is None

    _put_back(main_mod.PROJECTS_STORE_FILE, _library("first"))

    assert find_project("first")["title"] == "First"
    assert library_unread() is False
    ensure_free_space()


def test_the_damaged_files_are_read_once_not_on_every_save_and_lookup(damaged, monkeypatch):
    reads: list[str] = []
    real_load = project_store.load_projects

    def counting():
        reads.append("load")
        return real_load()

    monkeypatch.setattr(project_store, "load_projects", counting)

    for _ in range(3):
        save_projects()
        find_project("missing")

    assert reads == []


def test_the_owner_is_told_at_once_and_again_a_day_later(sent, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(alerts.time, "monotonic", lambda: clock[0])
    main_mod.PROJECTS_STORE_FILE.write_text(DAMAGED, encoding="utf-8")

    load_projects()

    assert len(sent) == 1
    assert "could not be read" in sent[0] and "snapshots/" in sent[0]

    owner_watch.run_checks()
    assert len(sent) == 1

    clock[0] += project_store.LIBRARY_UNREAD_ALERT_EVERY_SEC + 1
    owner_watch.run_checks()
    assert len(sent) == 2


def test_the_owner_is_told_when_it_can_be_read_again(damaged, sent):
    _put_back(main_mod.PROJECTS_STORE_FILE, _library("first"))

    save_projects()

    assert sent == ["Karaoke Studio: The song library can be read again."]


def test_a_library_that_reads_tells_nobody(sent):
    main_mod.PROJECTS_STORE_FILE.write_text(_library("first"), encoding="utf-8")

    assert list(load_projects()) == ["first"]
    owner_watch.run_checks()

    assert sent == []
