"""Loved songs: a guest loves somebody else's song while it is on stage, finds it again on
their phone, and its singer and the host are told how many people loved it, never who."""

import json

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import show as show_router
from backend.services import show_history, show_loves

FRIDAY = 1_764_360_000  # a Friday evening
PHONE = "phone-0001"
FAN = "phone-0002"
OTHER_FAN = "phone-0003"

DANCING_QUEEN = {
    "kind": "youtube",
    "videoId": "WHayJZ3eMcE",
    "title": "ABBA - Dancing Queen (Karaoke Version)",
    "artist": "Sing King",
}
JOLENE = {
    "kind": "youtube",
    "videoId": "dQw4w9WgXcQ",
    "title": "Dolly Parton - Jolene (Karaoke Version)",
    "artist": "Sing King",
}


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    now = {"at": FRIDAY}
    monkeypatch.setattr(show_history.time, "time", lambda: now["at"])
    monkeypatch.setattr(show_loves.time, "time", lambda: now["at"])

    def move(seconds: int) -> None:
        now["at"] += seconds

    return move


class Host:
    """A host screen with sign-up open: it keeps a queue and saves every change of it."""

    def __init__(self, client):
        self.client = client
        self.queue: list[dict] = []
        self.rev = client.get("/api/show/night").json()["rev"]
        self.code = self.save(signup={"open": True})["signup"]["code"]

    def save(self, **extra) -> dict:
        body = {
            "host": "bar",
            "rev": self.rev,
            "title": "Friday at Sluggos",
            "turns": True,
            "queue": self.queue,
            **extra,
        }
        res = self.client.put("/api/show/night", json=body)
        assert res.status_code == 200, res.text
        self.rev = res.json()["rev"]
        return res.json()

    def set(self, entry_id: str, status: str) -> None:
        self.queue = [{**e, "status": status} if e["id"] == entry_id else e for e in self.queue]
        self.save()

    def add(self, entry_id: str, singer: str, source: dict, **more) -> str:
        """A singer the host typed in from a paper slip."""
        entry = {"id": entry_id, "singer": singer, "status": "waiting", "source": source}
        self.queue = [*self.queue, {**entry, **more}]
        self.save()
        return entry_id

    def collect(self, signup_id: str) -> str:
        """A phone's sign-up joins the queue, and the host says it has it."""
        night = self.client.get("/api/show/night?host=bar").json()
        (signup,) = [s for s in night["inbox"] if s["id"] == signup_id]
        entry = {"id": signup["id"], "singer": signup["singer"], "source": signup["source"]}
        self.queue = [*self.queue, {**entry, "status": "waiting"}]
        self.save()
        taken = {"host": "bar", "ids": [signup_id]}
        assert self.client.post("/api/show/signups/taken", json=taken).status_code == 200
        return signup_id

    def phone(self) -> TestClient:
        phone = TestClient(app)
        phone.headers["X-Join-Code"] = self.code
        return phone


@pytest.fixture
def host(client) -> Host:
    return Host(client)


@pytest.fixture
def guest(host) -> TestClient:
    return host.phone()


def _love(phone, device: str = FAN, loved: bool = True):
    return phone.post("/api/show/loves", json={"device": device, "loved": loved})


def _loved(phone, device: str = FAN) -> list[dict]:
    res = phone.get("/api/show/loves", params={"device": device})
    assert res.status_code == 200, res.text
    return res.json()["songs"]


def _now(phone, device: str) -> dict:
    return phone.get("/api/show/line", params={"device": device}).json()["now"]


def _sign_up(phone, source: dict, singer: str = "Dana", device: str = PHONE) -> str:
    res = phone.post(
        "/api/show/signups", json={"singer": singer, "device": device, "source": source}
    )
    assert res.status_code == 200, res.text
    return res.json()["signup"]["id"]


# --- Loving the song on stage ---------------------------------------------------------------


def test_a_guest_loves_the_song_on_stage_and_the_line_says_so(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")

    assert "loved" not in _now(guest, FAN)
    res = _love(guest)

    assert res.status_code == 200, res.text
    assert res.json()["now"]["loved"] is True
    assert _now(guest, FAN)["loved"] is True
    # Somebody else's phone does not love it for having been in the room
    assert "loved" not in _now(guest, OTHER_FAN)


def test_a_phone_loves_a_song_once_and_can_take_it_back(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")

    _love(guest)
    _love(guest)
    assert show_loves.count("main", "h1") == 1
    _love(guest, OTHER_FAN)
    assert show_loves.count("main", "h1") == 2

    res = _love(guest, loved=False)

    assert res.status_code == 200
    assert "loved" not in res.json()["now"]
    assert show_loves.count("main", "h1") == 1


def test_the_singer_is_told_how_many_people_loved_their_song_and_never_who(host, guest):
    host.collect(_sign_up(guest, DANCING_QUEEN))
    (entry,) = [e["id"] for e in host.queue]
    host.set(entry, "playing")

    # Nobody yet: there is nothing to tell
    assert _now(guest, PHONE) == {"singer": "Dana", "title": DANCING_QUEEN["title"], "yours": True}
    _love(guest, FAN)
    _love(guest, OTHER_FAN)

    now = _now(guest, PHONE)
    assert now["loves"] == 2
    assert "loved" not in now
    assert FAN not in json.dumps(now) and show_history.phone_key(FAN) not in json.dumps(now)
    # The others are not told the count
    assert "loves" not in _now(guest, FAN)


def test_nobody_loves_their_own_song(host, guest):
    host.collect(_sign_up(guest, DANCING_QUEEN))
    (entry,) = [e["id"] for e in host.queue]
    host.set(entry, "playing")

    res = _love(guest, PHONE)

    assert res.status_code == 409
    assert res.json()["detail"] == show_router.OWN_SONG_DETAIL
    assert show_loves.count("main", entry) == 0


def test_nothing_can_be_loved_while_nobody_sings(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)

    res = _love(guest)

    assert res.status_code == 409
    assert res.json()["detail"] == show_router.NOBODY_ON_DETAIL


@pytest.mark.parametrize(
    "body",
    [{}, {"device": "short"}, {"device": FAN, "loved": "very"}],
)
def test_a_love_that_is_not_one_is_refused(host, guest, body):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")

    assert guest.post("/api/show/loves", json=body).status_code == 422


def test_loving_needs_the_venues_code(host, client, unauth_client):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")

    refused = (401, 403)
    body = {"device": FAN}
    assert unauth_client.post("/api/show/loves", json=body).status_code in refused
    wrong = {"X-Join-Code": "NOTTHECODE"}
    assert unauth_client.post("/api/show/loves", json=body, headers=wrong).status_code in refused
    # The studio's own sign-in is not a guest
    assert client.post("/api/show/loves", json=body).status_code in refused
    assert client.get(f"/api/show/loves?device={FAN}").status_code in refused


def test_a_phone_may_love_only_so_often(host, guest, monkeypatch):
    monkeypatch.setattr(show_router, "LOVES_PER_PHONE", 2)
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")

    assert _love(guest).status_code == 200
    assert _love(guest, loved=False).status_code == 200
    assert _love(guest).status_code == 429


# --- The songs a phone loved ------------------------------------------------------------------


def test_a_phone_finds_the_songs_it_loved_once_they_are_sung(host, guest, clock):
    host.add("h1", "Bo", DANCING_QUEEN, partners=["Cy"])
    host.set("h1", "playing")
    _love(guest)

    # Still on stage: it is listed once it has been sung
    assert _loved(guest) == []
    host.set("h1", "done")
    clock(600)
    host.add("h2", "Ana", JOLENE)
    host.set("h2", "playing")
    _love(guest)
    host.set("h2", "done")

    songs = _loved(guest)

    assert [(song["singer"], song["title"]) for song in songs] == [
        ("Ana", JOLENE["title"]),
        ("Bo & Cy", DANCING_QUEEN["title"]),
    ]
    assert songs[0] == {
        "id": show_loves.love_id("h2"),
        "singer": "Ana",
        "title": JOLENE["title"],
        "artist": "Sing King",
        "kind": "youtube",
        "at": FRIDAY + 600,
        "night": "Friday at Sluggos",
    }
    # Nobody else's loves
    assert _loved(guest, OTHER_FAN) == []


def test_the_list_hands_out_no_queue_entry_id(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest)
    host.set("h1", "done")

    (song,) = _loved(guest)

    assert song["id"] != "h1"
    assert len(song["id"]) == 16


def test_a_love_is_taken_back_from_the_list(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest)
    _love(guest, OTHER_FAN)
    host.set("h1", "done")
    (song,) = _loved(guest)

    res = guest.delete(f"/api/show/loves/{song['id']}", params={"device": FAN})

    assert res.status_code == 200, res.text
    assert res.json() == {"songs": []}
    assert show_loves.count("main", "h1") == 1
    # Another phone's love stays, and taking back one it never gave changes nothing
    assert len(_loved(guest, OTHER_FAN)) == 1
    again = guest.delete(f"/api/show/loves/{song['id']}", params={"device": FAN})
    assert again.status_code == 200
    assert show_loves.count("main", "h1") == 1


def test_a_song_put_straight_back_in_the_line_is_not_listed(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest)
    host.set("h1", "done")
    # Undo: the song was ended by mistake
    host.set("h1", "waiting")

    assert _loved(guest) == []


def test_an_encore_keeps_the_loves_of_the_first_singing(host, guest, clock):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest)
    host.set("h1", "done")
    clock(600)
    host.set("h1", "playing")

    assert _now(guest, FAN)["loved"] is True
    _love(guest, OTHER_FAN)
    host.set("h1", "done")

    assert show_loves.count("main", "h1") == 2
    assert len(_loved(guest)) == 1


# --- The singer's setlist and the host's stats --------------------------------------------------


def test_a_setlist_says_how_many_people_loved_each_song(host, guest, clock):
    host.collect(_sign_up(guest, DANCING_QUEEN))
    entry = host.queue[-1]["id"]
    host.set(entry, "playing")
    _love(guest, FAN)
    _love(guest, OTHER_FAN)
    host.set(entry, "done")
    clock(600)
    host.add("h2", "Dana", JOLENE)
    host.set("h2", "playing")
    host.set("h2", "done")

    res = guest.get("/api/show/setlist", params={"device": PHONE, "name": "Dana"})

    assert [(song["title"], song["loves"]) for song in res.json()["songs"]] == [
        (DANCING_QUEEN["title"], 2),
        (JOLENE["title"], 0),
    ]


def test_the_hosts_stats_list_the_songs_loved_most(host, guest, client, clock):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest, FAN)
    host.set("h1", "done")
    clock(600)
    host.add("h2", "Ana", JOLENE, partners=["Cy"])
    host.set("h2", "playing")
    _love(guest, FAN)
    _love(guest, OTHER_FAN)
    host.set("h2", "done")
    clock(600)
    host.add("h3", "Eve", DANCING_QUEEN)
    host.set("h3", "playing")
    host.set("h3", "done")

    stats = client.get("/api/show/stats?days=0").json()

    assert [(row["singer"], row["loves"]) for row in stats["top_loved"]] == [
        ("Ana & Cy", 2),
        ("Bo", 1),
    ]
    assert stats["top_loved"][0]["title"] == JOLENE["title"]


# --- The file ---------------------------------------------------------------------------------


def test_the_file_keeps_hashes_of_phones_and_never_their_names(host, guest):
    host.add("h1", "Bo", DANCING_QUEEN)
    host.set("h1", "playing")
    _love(guest)

    text = show_loves.loves_file().read_text()

    assert FAN not in text
    assert show_history.phone_key(FAN) in text


def test_a_song_keeps_its_latest_phones(monkeypatch):
    monkeypatch.setattr(show_loves, "MAX_PHONES", 2)

    for device in ("phone-a-0001", "phone-b-0001", "phone-c-0001"):
        show_loves.love("main", "h1", device)

    assert show_loves.count("main", "h1") == 2
    assert show_loves.loves("main", "h1", "phone-c-0001") == (2, True)
    assert show_loves.loves("main", "h1", "phone-a-0001") == (2, False)


def test_a_room_keeps_the_songs_loved_latest(monkeypatch, clock):
    monkeypatch.setattr(show_loves, "MAX_SONGS", 2)

    for entry in ("h1", "h2", "h3"):
        show_loves.love("main", entry, FAN)
        clock(10)

    assert show_loves.counts("main") == {("main", "h2"): 1, ("main", "h3"): 1}


def test_a_damaged_file_holds_no_loves():
    show_loves.loves_file().write_text("{not json")

    assert show_loves.counts() == {}
    assert show_loves.love("main", "h1", FAN) == 1
