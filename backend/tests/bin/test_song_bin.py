"""A deleted song goes to a bin for a week, where the owner can bring it back.

A delete was final at once: one press on the wrong row and a song's stems, its hand-fixed
timing and its videos were gone. Now a finished song's entry and files move to the bin in the
data folder; the owner lists, restores and empties it; what is older than BIN_KEEP_DAYS is
swept; and the bin gives way when the disk has no room for new work.
"""

import json
import shutil
from pathlib import Path

import pytest
from fastapi import HTTPException

import backend.main as main_mod
from backend import config, project_store
from backend.services import owner_watch, song_bin

PASSPHRASE = "owner-secret"
OWNER = {"X-Admin-Password": PASSPHRASE}
DAY = 24 * 3600.0


@pytest.fixture
def owned(monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", PASSPHRASE)


def _write(path: Path, text: str = "x") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    return path


def _make_song(pid: str = "mihos-song", status: str = "ready", **extra) -> dict:
    """A song with the files a finished song has: audio, stems, a master mix, a video, a cover
    and a small cover made from it."""
    downloads, stems, output = main_mod.DOWNLOADS_DIR, main_mod.STEMS_DIR, main_mod.OUTPUT_DIR
    proj = {
        "id": pid,
        "track_id": pid,
        "title": "City Lights",
        "artist": "The Band",
        "status": status,
        "created_by": "Miho",
        "favorited_by": ["Ken"],
        "lines": [{"id": 1, "text": "Hand-fixed line", "start_time": 1.0, "end_time": 2.0}],
        "audio_path": str(_write(downloads / f"{pid}.wav", "audio")),
        "thumbnail_path": str(_write(downloads / f"{pid}.jpg", "cover")),
        "vocals_path": str(_write(stems / pid / "vocals.wav", "vocals")),
        "instrumental_path": str(_write(stems / pid / "no_vocals.wav", "backing")),
        "master_audio_path": str(_write(output / f"{pid}_master.wav", "master")),
        "video_path": str(_write(output / f"{pid}.mp4", "video")),
        **extra,
    }
    _write(output / f"{pid}_cover_96_abc123.webp", "small cover")
    main_mod.projects[pid] = proj
    project_store.save_projects()
    return proj


def _song_files(pid: str = "mihos-song") -> list[Path]:
    downloads, stems, output = main_mod.DOWNLOADS_DIR, main_mod.STEMS_DIR, main_mod.OUTPUT_DIR
    return [
        downloads / f"{pid}.wav",
        downloads / f"{pid}.jpg",
        stems / pid / "vocals.wav",
        stems / pid / "no_vocals.wav",
        output / f"{pid}_master.wav",
        output / f"{pid}.mp4",
        output / f"{pid}_cover_96_abc123.webp",
    ]


def _delete(client, pid: str = "mihos-song", user: str = "Miho"):
    return client.delete(f"/api/project/{pid}", params={"user": user})


def _bin(client) -> dict:
    res = client.get("/api/admin/bin", headers=OWNER)
    assert res.status_code == 200
    return res.json()


# --- A delete ---------------------------------------------------------------------------------


def test_a_deleted_song_leaves_the_library_and_its_files_leave_their_folders(client):
    _make_song()

    res = _delete(client)

    assert res.status_code == 200
    assert res.json()["kept_days"] == 7
    assert "mihos-song" not in main_mod.projects
    assert "mihos-song" not in json.loads(main_mod.PROJECTS_STORE_FILE.read_text())
    assert not any(path.exists() for path in _song_files())


def test_it_is_in_the_bin_with_who_made_it_and_who_deleted_it(client, owned):
    _make_song()
    _delete(client)

    listing = _bin(client)

    assert listing["keep_days"] == 7
    (song,) = listing["songs"]
    assert song["id"] == "mihos-song"
    assert (song["title"], song["artist"]) == ("City Lights", "The Band")
    assert (song["made_by"], song["deleted_by"]) == ("Miho", "Miho")
    assert 6.99 * DAY < song["seconds_left"] <= 7 * DAY
    # Every file of the song is there, to the byte
    assert (
        song["bytes"]
        == listing["bytes"]
        == sum(len(text) for text in ("audio", "cover", "vocals", "backing", "master", "video"))
        + len("small cover")
        + len((song_bin.bin_dir() / song["entry"] / "song.json").read_bytes())
    )


def test_the_owner_restores_it_as_it_was(client, owned):
    before = dict(_make_song())
    _delete(client)
    (song,) = _bin(client)["songs"]

    res = client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER)

    assert res.status_code == 200
    assert res.json()["restored"] == "mihos-song"
    assert res.json()["songs"] == []
    # The entry, with its hand-fixed line and its favourites
    assert main_mod.projects["mihos-song"] == before
    assert json.loads(main_mod.PROJECTS_STORE_FILE.read_text())["mihos-song"] == before
    # Every file, where it was
    assert all(path.is_file() for path in _song_files())
    assert (main_mod.STEMS_DIR / "mihos-song" / "vocals.wav").read_text() == "vocals"
    assert not any(song_bin.bin_dir().iterdir())
    # And it is a song again
    assert client.get("/api/project/mihos-song").json()["title"] == "City Lights"


def test_a_song_another_song_shares_files_with_keeps_them_out_of_the_bin(client, owned):
    proj = _make_song()
    # Another song made from the same recording, reading the same audio
    main_mod.projects["second"] = {
        "id": "second",
        "status": "ready",
        "created_by": "Ken",
        "audio_path": proj["audio_path"],
    }

    _delete(client)

    assert Path(proj["audio_path"]).is_file()
    (song,) = _bin(client)["songs"]
    client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER)
    assert Path(proj["audio_path"]).read_text() == "audio"


# --- What is not kept -------------------------------------------------------------------------


@pytest.mark.parametrize("status", ["error", "cancelled", "separating", "album"])
def test_a_song_that_is_not_finished_is_deleted_outright(client, owned, status):
    _make_song(status=status)

    res = _delete(client)

    assert res.json()["kept_days"] == 0
    assert not any(path.exists() for path in _song_files())
    assert _bin(client)["songs"] == []


def test_the_demo_song_is_deleted_outright(client, owned):
    from backend.demo_song import DEMO_ID

    _make_song(DEMO_ID, created_by="Karaoke Studio")

    assert _delete(client, DEMO_ID, user="Anybody").json()["kept_days"] == 0
    assert _bin(client)["songs"] == []


def test_with_the_bin_switched_off_a_delete_is_final(client, owned, monkeypatch):
    monkeypatch.setenv("BIN_KEEP_DAYS", "0")
    _make_song()

    assert _delete(client).json()["kept_days"] == 0
    assert not any(path.exists() for path in _song_files())
    assert _bin(client) == {"keep_days": 0, "songs": [], "bytes": 0}


def test_a_keep_time_nobody_can_read_is_a_week(monkeypatch):
    monkeypatch.setenv("BIN_KEEP_DAYS", "a while")
    assert song_bin.keep_days() == 7
    monkeypatch.setenv("BIN_KEEP_DAYS", "-3")
    assert song_bin.keep_days() == 0


def test_a_song_that_cannot_be_moved_is_deleted_outright_and_not_half_kept(
    client, owned, monkeypatch
):
    _make_song()
    real_replace = song_bin.os.replace
    moves = []

    def fails_on_the_third(source, target):
        moves.append(source)
        if len(moves) == 3:
            raise OSError("Invalid cross-device link")
        return real_replace(source, target)

    monkeypatch.setattr(song_bin.os, "replace", fails_on_the_third)

    res = _delete(client)

    assert res.status_code == 200
    assert res.json()["kept_days"] == 0
    assert "mihos-song" not in main_mod.projects
    assert not any(path.exists() for path in _song_files())
    assert not song_bin.bin_dir().exists() or not any(song_bin.bin_dir().iterdir())


def test_a_delete_on_a_full_disk_frees_the_room_instead_of_keeping_the_song(
    client, owned, monkeypatch
):
    """The library could not be saved without the song: only removing its files makes the
    room to save it, which moving them to the bin would not."""
    _make_song()
    saves = []

    def save(strict=False):
        saves.append(strict)
        return len(saves) > 1

    monkeypatch.setattr("backend.routers.projects.save_projects", save)

    res = _delete(client)

    assert res.status_code == 200
    assert res.json()["kept_days"] == 0
    assert not any(path.exists() for path in _song_files())
    assert _bin(client)["songs"] == []


# --- Restoring --------------------------------------------------------------------------------


def test_a_song_made_again_meanwhile_is_not_overwritten(client, owned):
    _make_song()
    _delete(client)
    (song,) = _bin(client)["songs"]
    again = _make_song(title="City Lights (made again)")

    res = client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER)

    assert res.status_code == 409
    assert res.json()["detail"].startswith("A song with this id is in the library again.")
    assert main_mod.projects["mihos-song"] == again
    assert len(_bin(client)["songs"]) == 1


def test_a_file_in_the_way_stops_the_restore_before_anything_moves(client, owned):
    _make_song()
    _delete(client)
    (song,) = _bin(client)["songs"]
    stray = _write(main_mod.OUTPUT_DIR / "mihos-song.mp4", "somebody else's")

    res = client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER)

    assert res.status_code == 409
    assert "mihos-song.mp4 is in the song's place already" in res.json()["detail"]
    assert stray.read_text() == "somebody else's"
    assert "mihos-song" not in main_mod.projects
    assert not (main_mod.STEMS_DIR / "mihos-song").exists()
    assert len(_bin(client)["songs"]) == 1


def test_a_library_that_cannot_be_saved_leaves_the_song_in_the_bin(client, owned, monkeypatch):
    _make_song()
    _delete(client)
    (song,) = _bin(client)["songs"]

    def full(strict=False):
        raise HTTPException(status_code=507, detail="The server's disk is full.")

    with monkeypatch.context() as patch:
        patch.setattr(project_store, "save_projects", full)
        res = client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER)

    assert res.status_code == 507
    assert "mihos-song" not in main_mod.projects
    assert not any(path.exists() for path in _song_files())
    # Whole, and restorable once there is room
    assert client.post(f"/api/admin/bin/{song['entry']}/restore", headers=OWNER).status_code == 200
    assert all(path.is_file() for path in _song_files())


@pytest.mark.parametrize(
    "entry", ["1700000000-nobody", "..", "1700000000-..", "not-an-entry", "17-a b"]
)
def test_an_entry_that_is_not_in_the_bin_is_a_404(client, owned, entry):
    _make_song()
    _delete(client)

    assert client.post(f"/api/admin/bin/{entry}/restore", headers=OWNER).status_code == 404
    assert client.delete(f"/api/admin/bin/{entry}", headers=OWNER).status_code == 404
    assert len(_bin(client)["songs"]) == 1


# --- Emptying ---------------------------------------------------------------------------------


def test_the_owner_deletes_one_song_of_the_bin_for_good(client, owned):
    _make_song("first")
    _make_song("second")
    _delete(client, "first")
    _delete(client, "second")
    first = next(song for song in _bin(client)["songs"] if song["id"] == "first")

    res = client.delete(f"/api/admin/bin/{first['entry']}", headers=OWNER)

    assert res.status_code == 200
    assert [song["id"] for song in res.json()["songs"]] == ["second"]
    assert not (song_bin.bin_dir() / first["entry"]).exists()


def test_the_owner_empties_the_bin(client, owned):
    _make_song("first")
    _make_song("second")
    _delete(client, "first")
    _delete(client, "second")

    res = client.delete("/api/admin/bin", headers=OWNER)

    assert res.status_code == 200
    assert res.json() == {"keep_days": 7, "songs": [], "bytes": 0}
    assert not any(song_bin.bin_dir().iterdir())


def test_the_bin_is_the_owner_s_alone(client, monkeypatch):
    _make_song()
    _delete(client)
    monkeypatch.setattr(config, "ADMIN_PASSWORD", PASSPHRASE)
    (entry,) = [folder.name for folder in song_bin.bin_dir().iterdir()]

    # A studio session, and no admin passphrase
    assert client.get("/api/admin/bin").status_code == 403
    assert client.post(f"/api/admin/bin/{entry}/restore").status_code == 403
    assert client.delete(f"/api/admin/bin/{entry}").status_code == 403
    assert client.delete("/api/admin/bin").status_code == 403
    assert (song_bin.bin_dir() / entry / "song.json").is_file()


# --- Time and room ----------------------------------------------------------------------------


def test_what_is_older_than_the_keep_time_is_swept(client, owned):
    _make_song("old")
    _make_song("new")
    old = song_bin.put(main_mod.projects.pop("old"), "Miho", now=1_000_000.0)
    new = song_bin.put(main_mod.projects.pop("new"), "Miho", now=1_000_000.0 + 3 * DAY)

    assert song_bin.sweep(now=1_000_000.0 + 6.9 * DAY) == 0
    assert song_bin.sweep(now=1_000_000.0 + 7.1 * DAY) == 1

    assert not (song_bin.bin_dir() / old).exists()
    assert (song_bin.bin_dir() / new / "song.json").is_file()


def test_the_owner_s_watcher_is_what_sweeps():
    assert owner_watch.sweep_bin in owner_watch.CHECKS

    _make_song()
    entry = song_bin.put(main_mod.projects.pop("mihos-song"), "Miho", now=1_000.0)
    assert (song_bin.bin_dir() / entry).is_dir()

    owner_watch.run_checks()

    assert not (song_bin.bin_dir() / entry).exists()


def test_a_folder_a_cut_off_delete_left_is_swept_after_an_hour():
    folder = song_bin.bin_dir() / "1700000000-half"
    _write(folder / "files" / "stems" / "half" / "vocals.wav")
    made = folder.stat().st_mtime

    assert song_bin.sweep(now=made + 600) == 0
    assert folder.is_dir()
    assert song_bin.sweep(now=made + 3700) == 1
    assert not folder.exists()
    assert song_bin.listing()["songs"] == []


def test_the_bin_gives_way_before_new_work_is_refused_for_room(client, owned, monkeypatch):
    _make_song()
    _delete(client)
    monkeypatch.setattr(config, "DISK_MIN_FREE_MB", 2048)
    usage = shutil.disk_usage(config.DATA_DIR)

    def free_mb() -> int:
        """Short of room while the bin holds a song, and enough once it is empty."""
        return 100 if any(song_bin.bin_dir().iterdir()) else 3000

    monkeypatch.setattr(
        project_store.shutil,
        "disk_usage",
        lambda _path: usage._replace(free=free_mb() * 1024 * 1024),
    )

    project_store.ensure_free_space()

    assert _bin(client)["songs"] == []


def test_new_work_is_still_refused_when_the_bin_was_not_what_took_the_room(
    client, owned, monkeypatch
):
    _make_song()
    _delete(client)
    monkeypatch.setattr(config, "DISK_MIN_FREE_MB", 2048)
    usage = shutil.disk_usage(config.DATA_DIR)
    monkeypatch.setattr(
        project_store.shutil, "disk_usage", lambda _path: usage._replace(free=100 * 1024 * 1024)
    )

    with pytest.raises(HTTPException) as refused:
        project_store.ensure_free_space()

    assert refused.value.status_code == 507
    assert _bin(client)["songs"] == []


def test_the_studio_is_told_how_long_a_deleted_song_is_kept(client, monkeypatch):
    assert client.get("/api/capabilities").json()["bin_days"] == 7
    monkeypatch.setenv("BIN_KEEP_DAYS", "0")
    assert client.get("/api/capabilities").json()["bin_days"] == 0


def test_the_stats_page_counts_the_bin_s_room(client, owned):
    from backend.services import server_stats

    _make_song()
    _delete(client)
    server_stats.forget_disk()

    folders = client.get("/api/admin/stats", headers=OWNER).json()["disk"]["folders"]

    assert "Deleted songs (the bin)" in [folder["name"] for folder in folders]
