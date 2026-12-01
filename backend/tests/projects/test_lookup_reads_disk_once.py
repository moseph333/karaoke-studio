"""A lookup of a song that does not exist reads projects.json only when the file changed."""

import json

import backend.main as main_mod
from backend import project_store
from backend.project_store import find_project, save_projects


def _count_loads(monkeypatch) -> list[int]:
    loads: list[int] = []
    real = project_store.load_projects

    def counted():
        loads.append(1)
        return real()

    monkeypatch.setattr(project_store, "load_projects", counted)
    return loads


def test_lookups_of_unknown_songs_read_the_file_once(client, monkeypatch):
    main_mod.projects["song"] = {"id": "song", "track_id": "song", "status": "ready"}
    main_mod.PROJECTS_STORE_FILE.write_text(json.dumps(main_mod.projects))
    loads = _count_loads(monkeypatch)

    for unknown in ("nobody", "nothing", "nowhere"):
        assert find_project(unknown) is None
        assert client.get(f"/api/project/{unknown}").status_code == 404

    assert len(loads) == 1


def test_a_save_from_memory_is_not_read_back(client, monkeypatch):
    main_mod.projects["song"] = {"id": "song", "track_id": "song", "status": "ready"}
    assert save_projects()
    loads = _count_loads(monkeypatch)

    assert find_project("nobody") is None

    assert loads == []


def test_a_song_another_writer_put_in_the_file_is_still_found(client, monkeypatch):
    main_mod.projects["song"] = {"id": "song", "track_id": "song", "status": "ready"}
    assert save_projects()
    assert find_project("restored") is None

    # The owner restoring a library copy by hand, say
    on_disk = json.loads(main_mod.PROJECTS_STORE_FILE.read_text())
    on_disk["restored"] = {"id": "restored", "track_id": "restored", "status": "ready"}
    main_mod.PROJECTS_STORE_FILE.write_text(json.dumps(on_disk))

    assert find_project("restored")["status"] == "ready"
    # What memory holds is kept as it is
    assert find_project("song") is main_mod.projects["song"]


def test_a_library_swapped_in_memory_is_merged_anew(client, monkeypatch):
    main_mod.projects["song"] = {"id": "song", "track_id": "song", "status": "ready"}
    assert save_projects()

    monkeypatch.setattr(main_mod, "projects", {})

    assert find_project("song")["status"] == "ready"
