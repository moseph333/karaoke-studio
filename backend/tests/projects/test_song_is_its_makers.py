"""A song is renamed and deleted only by the nickname that made it, or by the server's owner.
The studio has no accounts: the request says which nickname it is from."""

import pytest

import backend.main as main_mod
from backend import admin_auth, config
from backend.services import song_owner

OWNER = {"X-Admin-Password": "owner-secret"}


@pytest.fixture
def song():
    """A ready song that Miho made."""
    proj = {
        "id": "mihos-song",
        "track_id": "mihos-song",
        "title": "City Lights",
        "artist": "The Band",
        "status": "ready",
        "created_by": "Miho",
        "lyrics": [],
    }
    main_mod.projects["mihos-song"] = proj
    yield proj
    main_mod.projects.pop("mihos-song", None)


@pytest.fixture
def owned(monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "owner-secret")


# --- Deleting -------------------------------------------------------------------------------


def test_somebody_else_cannot_delete_the_song(client, song):
    res = client.delete("/api/project/mihos-song", params={"user": "Ken"})

    assert res.status_code == 403
    assert res.json()["detail"] == (
        "Miho made this song. Only Miho or the person who runs this server can delete it."
    )
    assert "mihos-song" in main_mod.projects


def test_a_request_that_names_nobody_is_not_the_maker(client, song):
    # An older tab, or a script: it comes from "Friend", the nickname of a studio without one
    res = client.delete("/api/project/mihos-song")

    assert res.status_code == 403
    assert "mihos-song" in main_mod.projects


def test_the_maker_deletes_it_however_the_nickname_is_typed(client, song):
    res = client.delete("/api/project/mihos-song", params={"user": "  MIHO "})

    assert res.status_code == 200
    assert "mihos-song" not in main_mod.projects


def test_the_owner_deletes_anybody_s_song(client, song, owned):
    res = client.delete("/api/project/mihos-song", params={"user": "Ken"}, headers=OWNER)

    assert res.status_code == 200
    assert "mihos-song" not in main_mod.projects


def test_the_owner_s_token_from_the_settings_page_counts(client, song, owned):
    token = admin_auth.create_admin_token()

    res = client.delete("/api/project/mihos-song", headers={"X-Admin-Token": token})

    assert res.status_code == 200


def test_a_wrong_admin_passphrase_does_not_make_an_owner(client, song, owned):
    res = client.delete(
        "/api/project/mihos-song", params={"user": "Ken"}, headers={"X-Admin-Password": "guess"}
    )

    assert res.status_code == 403
    assert "mihos-song" in main_mod.projects


def test_an_admin_header_means_nothing_on_a_server_without_an_owner(client, song):
    res = client.delete("/api/project/mihos-song", params={"user": "Ken"}, headers=OWNER)

    assert res.status_code == 403


def test_a_song_with_no_maker_is_friend_s(client, song):
    # Songs from before nicknames, and every song of a studio that asks for none
    del song["created_by"]

    assert client.delete("/api/project/mihos-song", params={"user": "Ken"}).status_code == 403
    assert client.delete("/api/project/mihos-song").status_code == 200


def test_the_demo_song_is_nobody_s_so_anybody_removes_it(client):
    made = client.post("/api/demo-song")
    assert made.status_code == 200, made.text

    res = client.delete("/api/project/demo-song", params={"user": "Ken"})

    assert res.status_code == 200


def test_a_song_that_is_not_there_is_404_whoever_asks(client):
    assert client.delete("/api/project/nothing", params={"user": "Ken"}).status_code == 404


def test_the_log_says_who_deleted_whose_song(client, song, owned, caplog):
    with caplog.at_level("INFO"):
        client.delete("/api/project/mihos-song", params={"user": "Ken"}, headers=OWNER)

    line = next(r.getMessage() for r in caplog.records if "Deleted song" in r.getMessage())
    assert "made by Miho, for Ken (as the owner)" in line


# --- Renaming -------------------------------------------------------------------------------


def test_somebody_else_cannot_rename_the_song(client, song):
    res = client.patch("/api/project/mihos-song", json={"title": "Mine now", "user": "Ken"})

    assert res.status_code == 403
    assert res.json()["detail"] == (
        "Miho made this song. Only Miho or the person who runs this server can rename it."
    )
    assert song["title"] == "City Lights"


def test_the_older_path_refuses_the_same_way(client, song):
    res = client.post("/api/project/mihos-song/metadata", json={"artist": "Ken", "user": "Ken"})

    assert res.status_code == 403
    assert song["artist"] == "The Band"


def test_the_maker_renames_it(client, song):
    res = client.patch(
        "/api/project/mihos-song", json={"title": "City Lights (live)", "user": "miho"}
    )

    assert res.status_code == 200
    assert song["title"] == "City Lights (live)"


def test_the_owner_renames_anybody_s_song(client, song, owned):
    res = client.patch("/api/project/mihos-song", json={"artist": "The Band!"}, headers=OWNER)

    assert res.status_code == 200
    assert song["artist"] == "The Band!"


def test_anybody_names_the_singer_parts_and_sets_the_key(client, song):
    # The studio's dialog sends the title and artist as they are, with the part names
    res = client.patch(
        "/api/project/mihos-song",
        json={
            "title": "City Lights",
            "artist": "The Band",
            "part_names": {"singer2": "Ken"},
            "key": "Bb Major",
            "user": "Ken",
        },
    )

    assert res.status_code == 200
    assert song["part_names"] == {"singer2": "Ken"}
    assert song["chosen_key"] == "Bb Major"


def test_part_names_sent_with_a_new_title_change_nothing_for_somebody_else(client, song):
    res = client.patch(
        "/api/project/mihos-song",
        json={"title": "Mine now", "part_names": {"singer2": "Ken"}, "user": "Ken"},
    )

    assert res.status_code == 403
    assert "part_names" not in song


# --- The rule -------------------------------------------------------------------------------


def test_the_maker_is_friend_where_none_is_written():
    assert song_owner.maker({}) == "Friend"
    assert song_owner.maker({"created_by": "  "}) == "Friend"
    assert song_owner.maker({"created_by": " Miho  K "}) == "Miho K"
