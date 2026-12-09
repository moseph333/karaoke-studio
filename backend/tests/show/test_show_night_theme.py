"""The night's theme: saved with the night like its name, told to another host
screen and to a guest's phone, and never anything but one of the themes the app has."""

import json
import re

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_night
from backend.shared_assets import load

HEX = re.compile(r"#[0-9a-f]{6}")
# The pieces the host screen can draw (PIECE_SHAPES in frontend/src/utils/showThemes.ts)
SHAPES = (
    "snow",
    "confetti",
    "heart",
    "bat",
    "star",
    "coin",
    "bolt",
    "bubble",
    "balloon",
    "cat",
    "clover",
    "lantern",
    "leaf",
)


def _save(client, rev: int, **extra):
    body = {"host": "bar", "rev": rev, "title": "Friday", "turns": True, "queue": [], **extra}
    return client.put("/api/show/night", json=body)


def _stored(room: str = "main") -> dict:
    return json.loads(show_night.state_file().read_text(encoding="utf-8"))["rooms"][room]


def test_the_themes_are_the_occasions_and_the_ones_for_any_night():
    themes = load("show_themes")["themes"]

    assert [theme["id"] for theme in themes if theme["kind"] == "occasion"] == [
        "lunar_new_year",
        "valentines",
        "mardi_gras",
        "st_patricks",
        "pride",
        "fourth_of_july",
        "halloween",
        "friday_thirteenth",
        "christmas",
        "new_year",
        "birthday",
    ]
    assert [theme["id"] for theme in themes if theme["kind"] == "mood"] == [
        "heartbreak",
        "campfire",
        "rain",
        "starlight",
        "disco",
        "broadway",
        "arcade",
        "thunder",
        "yacht_rock",
        "honky_tonk",
        "autumn",
    ]
    assert sorted(show_night.THEMES) == sorted(theme["id"] for theme in themes)
    assert len(show_night.THEMES) == len(themes)
    for theme in themes:
        assert theme["kind"] in ("occasion", "mood"), theme["id"]
        assert theme["name"].strip() == theme["name"] != ""
        colours = [*theme["tokens"].values(), *theme["bulbs"], *theme["pieces"]["colors"]]
        assert all(HEX.fullmatch(colour) for colour in colours), theme["id"]
        assert theme["pieces"]["shape"] in SHAPES, theme["id"]
        assert theme["pieces"]["motion"] in ("fall", "rise", "cross")
        assert theme["pieces"]["count"] > 0
        for low, high in (theme["pieces"]["size"], theme["pieces"]["seconds"]):
            assert 0 < low <= high


def test_a_night_starts_without_a_theme(client):
    assert client.get("/api/show/night?host=bar").json()["theme"] == ""


def test_the_theme_is_saved_with_the_night_and_another_computer_finds_it(client):
    saved = _save(client, 0, theme="christmas")

    assert saved.status_code == 200, saved.text
    assert saved.json()["theme"] == "christmas"
    assert _stored()["theme"] == "christmas"
    # Written down: a restart, or another host screen, opens in it
    show_night.forget_hosts()
    assert client.get("/api/show/night?host=laptop").json()["theme"] == "christmas"


def test_the_host_takes_the_theme_off_again(client):
    _save(client, 0, theme="halloween")

    assert _save(client, 1, theme="").json()["theme"] == ""
    assert _stored()["theme"] == ""


def test_a_host_screen_from_before_the_themes_leaves_the_theme_alone(client):
    """A tab still open on the older studio saves the night without naming a theme."""
    _save(client, 0, theme="new_year")

    saved = _save(client, 1)

    assert saved.json()["theme"] == "new_year"


@pytest.mark.parametrize("theme", ["easter", "Christmas", "christmas ", "../christmas"])
def test_what_is_not_a_theme_is_saved_as_none(client, theme):
    _save(client, 0, theme="christmas")

    assert _save(client, 1, theme=theme).json()["theme"] == ""


def test_a_theme_too_long_to_be_one_is_refused(client):
    assert _save(client, 0, theme="x" * 41).status_code == 422


def test_a_stored_night_with_an_unknown_theme_opens_without_one(client):
    _save(client, 0, theme="valentines")
    path = show_night.state_file()
    stored = json.loads(path.read_text(encoding="utf-8"))
    stored["rooms"]["main"]["theme"] = "a-theme-a-later-version-had"
    path.write_text(json.dumps(stored), encoding="utf-8")
    show_night.forget_hosts()

    assert client.get("/api/show/night?host=bar").json()["theme"] == ""


def test_a_new_night_keeps_the_theme(client):
    """Like the night's name, the theme is the venue's: starting a new night empties the
    queue and nothing else."""
    _save(client, 0, theme="christmas")

    assert _save(client, 1, new_night=True).json()["theme"] == "christmas"


def test_a_guests_phone_is_told_the_theme(client):
    saved = _save(client, 0, theme="valentines", signup={"open": True})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]

    assert phone.get("/api/show/line").json()["theme"] == "valentines"

    _save(client, 1, theme="")
    assert phone.get("/api/show/line").json()["theme"] == ""


def test_each_room_has_a_theme_of_its_own(client):
    _save(client, 0, theme="halloween")
    client.put(
        "/api/show/night",
        json={"host": "home", "room": "home", "rev": 0, "title": "Trying", "queue": []},
    )

    assert client.get("/api/show/night?host=bar").json()["theme"] == "halloween"
    assert client.get("/api/show/night?host=home&room=home").json()["theme"] == ""
