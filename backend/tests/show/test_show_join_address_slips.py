"""The address a guest types off the TV, with a slip. Left without its question mark
(``/join=CODE``) or written as a path (``/join/CODE``), it asked for a file the built
frontend does not have and showed the raw text of a 404. It now leads to the sign-up page,
which needs no passphrase to be reached."""

import pytest

CODE = "K7Q2M9XD"


@pytest.mark.parametrize(
    "typed",
    [
        f"/join/{CODE}",
        f"/join={CODE}",
        f"/j/{CODE}",
        f"/join?{CODE}",
        f"/join?code={CODE}",
        # Small letters, and the code in two halves
        "/join/k7q2m9xd",
        "/join=K7Q2-M9XD",
        "/join/K7Q2%20M9XD",
    ],
)
def test_a_join_address_typed_with_a_slip_leads_to_the_sign_up_page(unauth_client, typed):
    # Without a passphrase: a guest has none
    res = unauth_client.get(typed, follow_redirects=False)

    assert res.status_code == 307
    assert res.headers["location"] == f"/?join={CODE}"


@pytest.mark.parametrize("typed", ["/join/x", "/join=a.b", "/join", "/join?", "/j/!!!!"])
def test_what_is_no_code_leads_to_the_front_page_and_nowhere_else(unauth_client, typed):
    res = unauth_client.get(typed, follow_redirects=False)

    # Never raw JSON, and never an address of another site
    assert res.status_code == 307
    assert res.headers["location"] == "/"


def test_the_slip_routes_are_not_part_of_the_api_schema(client):
    paths = client.get("/api/openapi.json").json()["paths"]

    assert not [path for path in paths if path.startswith(("/join", "/j/"))]
