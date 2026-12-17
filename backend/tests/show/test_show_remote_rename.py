"""A waiting singer renamed from the host's phone: the command names the entry and the new
name, and the host screen is handed the name with its spaces collapsed."""

import pytest


def _beat(client) -> dict:
    res = client.post("/api/show/host", json={"host": "bar"})
    assert res.status_code == 200, res.text
    return res.json()


def _send(client, **fields):
    return client.post(
        "/api/show/remote/commands", json={"id": "cmd-0001", "name": "rename", **fields}
    )


def test_a_rename_reaches_the_host_screen_with_the_name_cleaned(client):
    _beat(client)

    sent = _send(client, entry="e1", singer="  Chris   B ")

    assert sent.status_code == 200, sent.text
    (command,) = _beat(client)["commands"]
    assert command == {"id": "cmd-0001", "name": "rename", "entry": "e1", "singer": "Chris B"}


@pytest.mark.parametrize(
    "fields",
    [{"entry": "e1"}, {"entry": "e1", "singer": "   "}, {"singer": "Chris B"}],
)
def test_a_rename_needs_an_entry_and_a_name(client, fields):
    _beat(client)

    assert _send(client, **fields).status_code == 422
