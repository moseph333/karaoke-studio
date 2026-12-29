"""Karaoke request tokens: hashed at rest, constant-time compare, scoped."""

from backend import api_tokens


def test_create_stores_a_hash_not_the_token(client):
    made = api_tokens.create_token("tesla")
    assert made["token"].startswith("ks_")
    stored = api_tokens.store_path().read_text(encoding="utf-8")
    assert made["token"] not in stored
    assert made["callback_secret"]
    listed = api_tokens.list_tokens()
    assert listed[0]["id"] == made["id"]
    assert "token" not in listed[0]
    assert "hash" not in listed[0]


def test_verify_accepts_the_token_and_rejects_another(client):
    made = api_tokens.create_token("hotkey")
    assert api_tokens.verify(made["token"])["id"] == made["id"]
    assert api_tokens.verify("ks_not-a-real-token-value-here") is None


def test_revoke_stops_the_token(client):
    made = api_tokens.create_token("tmp")
    assert api_tokens.revoke_token(made["id"]) is True
    assert api_tokens.verify(made["token"]) is None


def test_token_cannot_start_a_studio_process(unauth_client):
    made = api_tokens.create_token("bot")
    headers = {"Authorization": f"Bearer {made['token']}"}
    refused = unauth_client.post(
        "/api/process",
        json={"url_or_id": "dQw4w9WgXcQ"},
        headers=headers,
    )
    assert refused.status_code == 403


def test_wrong_token_is_401(unauth_client):
    refused = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen", "make_video": False},
        headers={"Authorization": "Bearer ks_this-is-not-a-valid-token"},
    )
    assert refused.status_code == 401
