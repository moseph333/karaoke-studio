"""A singer's setlist: the songs they sang tonight, in the order they sang them, as a guest's
phone asks for them. The phone finds the songs sung from its own sign-ups, and a singer who
signed up on a paper slip finds theirs by the name the host called; either way only
tonight's, never another night's."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import show as show_router
from backend.services import show_history

FRIDAY = 1_764_360_000  # a Friday evening
HOUR = 3600
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"
NOTHING = {"night": None, "singer": "", "by_name": 0, "songs": []}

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
WAGON_WHEEL = {
    "kind": "youtube",
    "videoId": "aaaaaaaaaaa",
    "title": "Darius Rucker - Wagon Wheel (Karaoke Version)",
    "artist": "Sing King",
}
OUR_SONG = {
    "kind": "library",
    "projectId": "song1",
    "title": "Neon Skyline",
    "artist": "The Midnight Static",
}


@pytest.fixture
def clock(monkeypatch):
    """The time the history writes songs down at, and reads tonight by, moved by hand."""
    now = {"at": FRIDAY}
    monkeypatch.setattr(show_history.time, "time", lambda: now["at"])

    def move(seconds: int) -> None:
        now["at"] += seconds

    return move


class Host:
    """A host screen with sign-up open: it keeps a queue and saves every change of it."""

    def __init__(self, client, room: str = "main"):
        self.client = client
        self.room = room
        self.queue: list[dict] = []
        self.rev = client.get(f"/api/show/night?room={room}").json()["rev"]
        self.added = 0
        self.code = self.save(signup={"open": True})["signup"]["code"]

    def save(self, **extra) -> dict:
        body = {
            "host": "bar",
            "rev": self.rev,
            "title": "Friday at Sluggos",
            "turns": True,
            "queue": self.queue,
            "room": self.room,
            **extra,
        }
        res = self.client.put("/api/show/night", json=body)
        assert res.status_code == 200, res.text
        self.rev = res.json()["rev"]
        return res.json()

    def _set(self, entry_id: str, status: str) -> None:
        self.queue = [{**e, "status": status} if e["id"] == entry_id else e for e in self.queue]
        self.save()

    def add(self, singer: str, source: dict) -> str:
        """A singer the host typed in from a paper slip."""
        self.added += 1
        entry_id = f"h{self.added}"
        self.queue = [
            *self.queue,
            {"id": entry_id, "singer": singer, "status": "waiting", "source": source},
        ]
        self.save()
        return entry_id

    def collect(self, signup_id: str) -> str:
        """A phone's sign-up joins the queue, and the host says it has it."""
        night = self.client.get(f"/api/show/night?host=bar&room={self.room}").json()
        (signup,) = [s for s in night["inbox"] if s["id"] == signup_id]
        self.queue = [
            *self.queue,
            {
                "id": signup["id"],
                "singer": signup["singer"],
                "status": "waiting",
                "source": signup["source"],
            },
        ]
        self.save()
        taken = {"host": "bar", "ids": [signup_id], "room": self.room}
        assert self.client.post("/api/show/signups/taken", json=taken).status_code == 200
        return signup_id

    def sing(self, entry_id: str) -> str:
        self._set(entry_id, "playing")
        self._set(entry_id, "done")
        return entry_id

    def sings(self, singer: str, source: dict) -> str:
        """A singer the host typed in is added and sings."""
        return self.sing(self.add(singer, source))

    def new_night(self) -> None:
        self.queue = []
        self.save(new_night=True)

    def phone(self) -> TestClient:
        """A phone in the room: it holds the venue's code and no sign-in."""
        phone = TestClient(app)
        phone.headers["X-Join-Code"] = self.code
        return phone


@pytest.fixture
def host(client, clock) -> Host:
    return Host(client)


@pytest.fixture
def guest(host) -> TestClient:
    return host.phone()


def _sign_up(phone, source: dict, singer: str = "Dana", device: str = PHONE) -> str:
    res = phone.post(
        "/api/show/signups", json={"singer": singer, "device": device, "source": source}
    )
    assert res.status_code == 200, res.text
    return res.json()["signup"]["id"]


def _setlist(phone, device: str = PHONE, name: str = "") -> dict:
    res = phone.get("/api/show/setlist", params={"device": device, "name": name})
    assert res.status_code == 200, res.text
    return res.json()


def _titles(setlist: dict) -> list[str]:
    return [song["title"] for song in setlist["songs"]]


# --- Tonight's songs of one phone -------------------------------------------------------------


def test_before_anything_is_sung_there_is_no_night_to_make_a_setlist_of(host, guest):
    host.collect(_sign_up(guest, DANCING_QUEEN))

    assert _setlist(guest) == NOTHING


def test_a_phone_gets_the_songs_it_signed_up_for_and_sang_in_the_order_it_sang_them(
    host, guest, clock
):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(20 * 60)
    host.sings("Robin", WAGON_WHEEL)
    clock(20 * 60)
    host.sing(host.collect(_sign_up(guest, JOLENE)))

    assert _setlist(guest) == {
        "night": {
            "title": "Friday at Sluggos",
            "started_at": FRIDAY,
            "ended_at": FRIDAY + 40 * 60,
        },
        "singer": "Dana",
        "by_name": 0,
        "songs": [
            {
                "title": DANCING_QUEEN["title"],
                "artist": "Sing King",
                "kind": "youtube",
                "at": FRIDAY,
                "loves": 0,
            },
            {
                "title": JOLENE["title"],
                "artist": "Sing King",
                "kind": "youtube",
                "at": FRIDAY + 40 * 60,
                "loves": 0,
            },
        ],
    }


def test_a_phone_that_has_not_sung_tonight_is_told_the_night_and_no_songs(host, guest):
    host.sings("Robin", WAGON_WHEEL)

    found = _setlist(guest)

    assert found["night"]["title"] == "Friday at Sluggos"
    assert (found["singer"], found["songs"]) == ("", [])


def test_a_song_sung_twice_is_on_the_setlist_twice(host, guest, clock):
    entry = host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(HOUR)
    host._set(entry, "waiting")
    host.sing(entry)

    assert _titles(_setlist(guest)) == [DANCING_QUEEN["title"], DANCING_QUEEN["title"]]


def test_a_song_ended_by_mistake_and_put_back_is_not_on_it(host, guest, clock):
    entry = host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(5)
    host._set(entry, "waiting")

    assert _setlist(guest) == NOTHING


def test_a_song_still_waiting_is_not_on_it(host, guest):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    host.collect(_sign_up(guest, JOLENE))

    assert _titles(_setlist(guest)) == [DANCING_QUEEN["title"]]


def test_a_library_song_comes_with_its_artist(host, guest):
    host.sings("Dana", OUR_SONG)

    assert _setlist(guest, name="Dana")["songs"] == [
        {
            "title": "Neon Skyline",
            "artist": "The Midnight Static",
            "kind": "library",
            "at": FRIDAY,
            "loves": 0,
        }
    ]


# --- A singer who signed up on a paper slip -----------------------------------------------------


def test_another_phone_gets_nothing_of_it_without_a_name(host, guest):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    host.sings("Robin", WAGON_WHEEL)

    assert _titles(_setlist(guest, OTHER_PHONE)) == []
    assert _titles(_setlist(guest, "")) == []


def test_a_singer_the_host_typed_in_finds_their_songs_by_the_name_they_were_called(host, guest):
    host.sings("Robin", WAGON_WHEEL)
    host.sings("Dana", JOLENE)
    host.sings("Robin", DANCING_QUEEN)

    found = _setlist(guest, OTHER_PHONE, name="  robin ")

    assert (found["singer"], found["by_name"]) == ("Robin", 2)
    assert _titles(found) == [WAGON_WHEEL["title"], DANCING_QUEEN["title"]]


def test_a_name_and_a_phone_together_give_each_song_once_in_the_order_sung(host, guest, clock):
    """Somebody who signed up from their phone and also handed in a slip."""
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(600)
    host.sings("Dana", JOLENE)
    clock(600)
    host.sing(host.collect(_sign_up(guest, WAGON_WHEEL, singer="Dana and Robin")))

    found = _setlist(guest, name="Dana")

    assert _titles(found) == [DANCING_QUEEN["title"], JOLENE["title"], WAGON_WHEEL["title"]]
    # The name the last of them was sung under
    assert found["singer"] == "Dana and Robin"


def test_a_name_nobody_sang_under_finds_nothing_and_says_so(host, guest):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    host.sings("Robin", WAGON_WHEEL)

    assert _titles(_setlist(guest, OTHER_PHONE, name="Rob")) == []
    # The phone's own songs are still its own: only the name found nothing
    found = _setlist(guest, name="Rob")
    assert (_titles(found), found["by_name"]) == ([DANCING_QUEEN["title"]], 0)


# --- Tonight, and no other night ----------------------------------------------------------------


def test_a_new_night_starts_with_no_setlist(host, guest):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    host.new_night()

    assert _setlist(guest, name="Dana") == NOTHING


def test_a_name_finds_nothing_of_last_week(host, guest, clock):
    host.sings("Robin", WAGON_WHEEL)
    host.new_night()
    clock(7 * 24 * HOUR)
    host.sings("Dana", JOLENE)

    assert _titles(_setlist(guest, name="Robin")) == []
    assert _titles(_setlist(guest, name="Dana")) == [JOLENE["title"]]


def test_a_host_who_never_starts_a_new_night_still_has_one_night_an_evening(host, guest, clock):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(7 * 24 * HOUR)

    # A week on, before anybody has sung: last week's songs are not tonight's
    assert _setlist(guest) == NOTHING

    host.sing(host.collect(_sign_up(guest, JOLENE)))
    assert _titles(_setlist(guest)) == [JOLENE["title"]]


def test_the_setlist_is_still_there_the_morning_after(host, guest, clock):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    clock(11 * HOUR)

    assert _titles(_setlist(guest)) == [DANCING_QUEEN["title"]]


def test_a_night_taken_out_of_the_history_leaves_no_setlist(host, guest, client):
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    (night,) = client.get("/api/show/history").json()["nights"]
    assert client.delete(f"/api/show/history/nights/{night['id']}").status_code == 200

    assert _setlist(guest) == NOTHING


def test_each_room_has_its_own(client, host, guest):
    host.sings("Dana", JOLENE)
    at_home = Host(client, room="at-home")

    assert _setlist(at_home.phone(), name="Dana") == NOTHING


# --- Who may ask ------------------------------------------------------------------------------


def test_it_tells_nothing_but_the_songs(host, guest):
    """No phone, no entry id, and nobody else's name."""
    host.sing(host.collect(_sign_up(guest, DANCING_QUEEN)))
    host.sings("Robin", WAGON_WHEEL)

    found = _setlist(guest)

    assert set(found) == {"night", "singer", "by_name", "songs"}
    assert set(found["night"]) == {"title", "started_at", "ended_at"}
    assert [set(song) for song in found["songs"]] == [{"title", "artist", "kind", "at", "loves"}]
    assert "Robin" not in str(found)


def test_it_needs_the_venues_code(host, guest, client, unauth_client):
    host.sings("Dana", JOLENE)

    refused = (401, 403)
    assert unauth_client.get("/api/show/setlist?name=Dana").status_code in refused
    wrong = {"X-Join-Code": "NOTTHECODE"}
    assert unauth_client.get("/api/show/setlist?name=Dana", headers=wrong).status_code in refused
    # The studio's own sign-in is not a guest either: the host screen reads the history
    assert client.get("/api/show/setlist?name=Dana").status_code in refused


def test_it_is_closed_while_sign_up_is(host, guest):
    host.sings("Dana", JOLENE)
    host.save(signup={"open": False})

    assert guest.get("/api/show/setlist?name=Dana").status_code in (401, 403)


def test_a_phone_may_only_ask_so_often(guest):
    for _ in range(show_router.SETLIST_PER_PHONE):
        assert guest.get(f"/api/show/setlist?device={PHONE}").status_code == 200

    assert guest.get(f"/api/show/setlist?device={PHONE}").status_code == 429
    assert guest.get(f"/api/show/setlist?device={OTHER_PHONE}").status_code == 200


# --- When a phone reads it again ----------------------------------------------------------------


def test_the_line_says_how_many_songs_have_been_sung(host, guest):
    """A phone reads its setlist again when this moves: a song has ended."""
    assert guest.get(f"/api/show/line?device={PHONE}").json()["sung"] == 0

    host.sings("Robin", WAGON_WHEEL)
    host.add("Dana", JOLENE)

    assert guest.get(f"/api/show/line?device={PHONE}").json()["sung"] == 1
