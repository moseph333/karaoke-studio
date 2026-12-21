"""Starting an update is the owner's where the server has one: with ADMIN_PASSWORD set,
POST /api/system/update refuses anybody who holds only the studio's passphrase, which every
friend has."""

import pytest

from backend import admin_auth, config

OWNER = {"X-Admin-Password": "owner-secret"}
UPDATE = {"action": "update"}


@pytest.fixture
def triggered(monkeypatch):
    """Stands in for writing the host's trigger file, and says how often it was written."""
    calls = []

    def trigger():
        calls.append(1)
        return {"version": "v1", "latest_version": "v2", "updating": True}

    monkeypatch.setattr(config, "trigger_system_update", trigger)
    return calls


@pytest.fixture
def owned(monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "owner-secret")


@pytest.mark.parametrize("path", ["/api/system/update", "/api/health"])
def test_a_friend_cannot_start_an_update_on_a_server_with_an_owner(client, owned, triggered, path):
    res = client.post(path, json=UPDATE)

    assert res.status_code == 403
    assert res.json()["detail"].startswith("Only the person who runs this server can update it.")
    assert triggered == []


@pytest.mark.parametrize("path", ["/api/system/update", "/api/health"])
def test_the_owner_starts_one_with_the_admin_passphrase(client, owned, triggered, path):
    res = client.post(path, json=UPDATE, headers=OWNER)

    assert res.status_code == 200
    assert res.json()["updating"] is True
    assert triggered == [1]


def test_the_owner_starts_one_with_the_token_the_settings_page_holds(client, owned, triggered):
    token = admin_auth.create_admin_token()

    res = client.post("/api/system/update", json=UPDATE, headers={"X-Admin-Token": token})

    assert res.status_code == 200
    assert triggered == [1]


def test_a_wrong_admin_passphrase_is_refused_with_403_never_401(client, owned, triggered):
    res = client.post("/api/system/update", json=UPDATE, headers={"X-Admin-Password": "guess"})

    # 401 would sign the studio out of a browser that only mistyped
    assert res.status_code == 403
    assert triggered == []


def test_the_admin_passphrase_alone_does_not_open_a_locked_studio(unauth_client, owned, triggered):
    res = unauth_client.post("/api/system/update", json=UPDATE, headers=OWNER)

    assert res.status_code == 401
    assert triggered == []


def test_checking_for_an_update_stays_open_to_everybody_signed_in(client, owned, monkeypatch):
    monkeypatch.setattr(config, "check_for_updates", lambda force_remote=False: {"version": "v1"})

    res = client.post("/api/system/update", json={"action": "check"})

    assert res.status_code == 200
    assert res.json()["version"] == "v1"


def test_without_an_owner_whoever_is_signed_in_may_as_before(client, triggered):
    res = client.post("/api/system/update", json=UPDATE)

    assert res.status_code == 200
    assert triggered == [1]


def test_the_server_says_whether_updating_is_the_owners(client, monkeypatch):
    assert client.get("/api/health").json()["update_owner_only"] is False

    monkeypatch.setattr(config, "ADMIN_PASSWORD", "owner-secret")

    assert client.get("/api/health").json()["update_owner_only"] is True


def test_a_script_with_the_admin_passphrase_may_post_any_content_type(client, owned, triggered):
    # The header is what a cross-site page cannot send without a preflight
    res = client.post(
        "/api/system/update",
        content='{"action": "update"}',
        headers={**OWNER, "Content-Type": "text/plain"},
    )

    assert res.status_code == 200
    assert triggered == [1]
