"""What the history gives back without a search: a phone is offered the songs it signed up
for and sang on other nights, the room's most sung are counted song by song (several karaoke
videos of one song are that song), and a guest is shown nobody's name and nothing the venue
would not have them pick."""

import json

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.main import app
from backend.routers import show as show_router
from backend.services import show_history

FRIDAY = 1_764_360_000  # a Friday evening
HOUR = 3600
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"

SING_KING = {
    "kind": "youtube",
    "videoId": "WHayJZ3eMcE",
    "title": "ABBA - Dancing Queen (Karaoke Version)",
    "artist": "Sing King",
}
KARAFUN = {
    "kind": "youtube",
    "videoId": "0ZYQLq6F7K4",
    "title": "Dancing Queen - ABBA | Karaoke Version | KaraFun",
    "artist": "KaraFun Karaoke",
}
JOLENE = {
    "kind": "youtube",
    "videoId": "dQw4w9WgXcQ",
    "title": "Dolly Parton - Jolene (Karaoke Version)",
    "artist": "Sing King",
}
WAGON = {
    "kind": "youtube",
    "videoId": "aaaaaaaaaaa",
    "title": "Darius Rucker - Wagon Wheel (Karaoke Version)",
    "artist": "Sing King",
}
OUR_SONG = {"kind": "library", "projectId": "song1", "title": "Neon Skyline", "artist": ""}


@pytest.fixture
def clock(monkeypatch):
    """The time the history writes songs down at, moved by hand."""
    now = {"at": FRIDAY}
    monkeypatch.setattr(show_history.time, "time", lambda: now["at"])

    def move(seconds: int) -> None:
        now["at"] += seconds

    return move


@pytest.fixture
def library_song():
    main_mod.projects["song1"] = {
        "id": "song1",
        "status": "ready",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail_url": "/static/downloads/song1.jpg",
    }
    return "song1"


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
        """A singer the host typed in."""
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

    def again(self, entry_id: str) -> None:
        self._set(entry_id, "waiting")

    def new_night(self) -> None:
        self.queue = []
        self.save(new_night=True)

    def sings(self, singer: str, source: dict) -> str:
        """A singer the host typed in is added and sings."""
        return self.sing(self.add(singer, source))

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


def _sign_up(
    phone, source: dict, singer: str = "Dana", device: str = PHONE, same: bool = False
) -> str:
    res = phone.post(
        "/api/show/signups",
        json={"singer": singer, "device": device, "source": source, "same": same},
    )
    assert res.status_code == 200, res.text
    return res.json()["signup"]["id"]


def _sung_here(phone, device: str = PHONE) -> dict:
    res = phone.get(f"/api/show/sung-here?device={device}")
    assert res.status_code == 200, res.text
    return res.json()


def _titles(songs: list[dict]) -> list[str]:
    return [song["source"]["title"] for song in songs]


def _most_sung(client, room: str = "main") -> list[dict]:
    res = client.get(f"/api/show/history?room={room}")
    assert res.status_code == 200, res.text
    return res.json()["most_sung"]


# --- A phone's own songs ----------------------------------------------------------------------


def test_a_phone_that_has_not_sung_here_is_offered_nothing(guest):
    assert _sung_here(guest) == {"yours": [], "most": []}


def test_a_phone_is_offered_the_song_it_signed_up_for_and_sang(host, guest, clock):
    host.sing(host.collect(_sign_up(guest, SING_KING)))

    assert _sung_here(guest)["yours"] == [
        {
            "source": {
                **SING_KING,
                "thumbnail": "https://i.ytimg.com/vi/WHayJZ3eMcE/mqdefault.jpg",
            },
            "times": 1,
            "last_at": FRIDAY,
        }
    ]
    # The source is what a sign-up sends: the phone signs up for it again as it is
    again = _sung_here(guest)["yours"][0]["source"]
    clock(HOUR)
    host.sing(host.collect(_sign_up(guest, again)))
    assert [(s["times"], s["last_at"]) for s in _sung_here(guest)["yours"]] == [(2, FRIDAY + HOUR)]


def test_it_is_that_phones_alone(host, guest):
    host.sing(host.collect(_sign_up(guest, SING_KING)))

    assert _sung_here(guest, OTHER_PHONE)["yours"] == []
    assert _sung_here(guest, "")["yours"] == []


def test_a_song_only_signed_up_for_or_still_waiting_is_not_one_sung(host, guest):
    _sign_up(guest, SING_KING)
    host.collect(_sign_up(guest, JOLENE))

    assert _sung_here(guest)["yours"] == []


def test_what_the_host_typed_in_is_no_phones(host, guest):
    """Whatever the name: a guest who types somebody's name is not shown their songs."""
    host.sings("Dana", JOLENE)
    host.sing(host.collect(_sign_up(guest, SING_KING, singer="Dana", same=True)))

    assert _titles(_sung_here(guest)["yours"]) == [SING_KING["title"]]


def test_the_songs_are_the_phones_under_whatever_name_it_signed_up(host, guest, clock):
    host.sing(host.collect(_sign_up(guest, SING_KING, singer="Dana")))
    clock(600)
    host.sing(host.collect(_sign_up(guest, JOLENE, singer="Dee")))

    # The one sung last first
    assert _titles(_sung_here(guest)["yours"]) == [JOLENE["title"], SING_KING["title"]]


def test_the_phone_finds_its_songs_on_another_night(host, guest, clock):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    host.new_night()
    clock(7 * 24 * HOUR)

    assert _titles(_sung_here(guest)["yours"]) == [SING_KING["title"]]


def test_a_song_the_save_that_starts_a_new_night_ends_is_still_the_phones(host, guest):
    entry = host.collect(_sign_up(guest, SING_KING))
    host._set(entry, "playing")
    host.queue = [{**host.queue[0], "status": "done"}]
    host.save(new_night=True)

    assert _titles(_sung_here(guest)["yours"]) == [SING_KING["title"]]


def test_a_song_sung_again_is_the_one_sung_last_even_within_the_same_second(host, guest):
    for source in (SING_KING, JOLENE, SING_KING):
        host.sing(host.collect(_sign_up(guest, source)))

    yours = _sung_here(guest)["yours"]
    assert [(s["source"]["title"], s["times"]) for s in yours] == [
        (SING_KING["title"], 2),
        (JOLENE["title"], 1),
    ]


def test_a_singer_who_goes_again_has_sung_it_twice(host, guest, clock):
    entry = host.sing(host.collect(_sign_up(guest, SING_KING)))
    clock(HOUR)
    host.again(entry)
    host.sing(entry)

    assert [s["times"] for s in _sung_here(guest)["yours"]] == [2]


def test_a_song_put_back_with_undo_was_not_sung(host, guest, clock):
    entry = host.sing(host.collect(_sign_up(guest, SING_KING)))
    clock(5)
    host.again(entry)

    assert _sung_here(guest)["yours"] == []


def test_a_library_song_is_told_as_the_library_has_it_now(host, guest, library_song):
    host.sing(host.collect(_sign_up(guest, OUR_SONG)))
    main_mod.projects["song1"]["title"] = "Neon Skyline (2026)"

    (song,) = _sung_here(guest)["yours"]
    assert song["source"] == {
        "kind": "library",
        "projectId": "song1",
        "title": "Neon Skyline (2026)",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail": "/static/downloads/song1.jpg",
    }


def test_a_phone_is_not_offered_what_it_could_not_sign_up_for(host, guest, client, library_song):
    """A library song that has left the library, a video the host disliked since, and what
    the venue does not take any more."""
    for source in (OUR_SONG, SING_KING, WAGON, JOLENE):
        host.sing(host.collect(_sign_up(guest, source)))
    assert len(_sung_here(guest)["yours"]) == 4

    del main_mod.projects["song1"]
    disliked = client.put(
        f"/api/show/videos/{SING_KING['videoId']}/mark",
        json={"mark": "dislike", "title": SING_KING["title"], "channel": "Sing King"},
    )
    assert disliked.status_code == 200, disliked.text
    blocked = client.post("/api/show/blocklist", json={"kind": "song", "words": "Wagon Wheel"})
    assert blocked.status_code == 200, blocked.text

    assert _titles(_sung_here(guest)["yours"]) == [JOLENE["title"]]


def test_a_night_taken_out_takes_its_songs_from_the_phone(host, guest, client):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    (night,) = client.get("/api/show/history").json()["nights"]

    assert client.delete(f"/api/show/history/nights/{night['id']}").status_code == 200

    assert _sung_here(guest)["yours"] == []


def test_each_room_keeps_its_own(client, clock, host, guest):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    at_home = Host(client, room="at-home")

    assert _sung_here(at_home.phone()) == {"yours": [], "most": []}


def test_the_history_keeps_no_name_a_phone_acts_by(host, guest):
    """The name a phone gives itself takes its sign-ups back: the history holds a hash."""
    host.sing(host.collect(_sign_up(guest, SING_KING)))

    kept = show_history.history_file().read_text(encoding="utf-8")
    assert PHONE not in kept
    (song,) = json.loads(kept)["rooms"]["main"]["nights"][0]["songs"]
    assert song["phone"] == show_history.phone_key(PHONE)
    assert len(song["phone"]) == 16


def test_the_host_is_not_told_whose_phone_a_song_came_from(host, guest, client):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    (night,) = client.get("/api/show/history").json()["nights"]

    (song,) = client.get(f"/api/show/history/nights/{night['id']}").json()["night"]["songs"]
    assert "phone" not in song
    (sung,) = client.get("/api/show/history/singer?name=Dana").json()["songs"]
    assert "phone" not in sung and "phone" not in sung["source"]


def test_a_history_from_before_phones_were_kept_is_read(host, guest, client):
    """Songs written down by the release before have no phone: they are nobody's."""
    night = {
        "id": "0a1b2c3d4e5f",
        "night": "x",
        "title": "Friday",
        "songs": [
            {
                "entry": "a",
                "singer": "Dana",
                "at": FRIDAY - 7 * 24 * HOUR,
                "kind": "youtube",
                "song": JOLENE["videoId"],
                "title": JOLENE["title"],
                "artist": "Sing King",
                "duration": None,
            }
        ],
    }
    show_history.history_file().write_text(
        json.dumps({"version": 1, "rooms": {"main": {"nights": [night]}}}), encoding="utf-8"
    )

    assert _sung_here(guest)["yours"] == []
    assert client.get("/api/show/history/singer?name=Dana").json()["singer"] == "Dana"


# --- Who may ask ------------------------------------------------------------------------------


def test_it_needs_the_venues_code(host, guest, client, unauth_client):
    host.sing(host.collect(_sign_up(guest, SING_KING)))

    refused = (401, 403)
    assert unauth_client.get(f"/api/show/sung-here?device={PHONE}").status_code in refused
    wrong = {"X-Join-Code": "NOTTHECODE"}
    assert unauth_client.get("/api/show/sung-here", headers=wrong).status_code in refused
    # The studio's own sign-in is not a guest either: the host screen reads the history
    assert client.get(f"/api/show/sung-here?device={PHONE}").status_code in refused


def test_it_is_closed_while_sign_up_is(host, guest):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    host.save(signup={"open": False})

    assert guest.get(f"/api/show/sung-here?device={PHONE}").status_code in (401, 403)


def test_a_phone_may_only_ask_so_often(guest):
    for _ in range(show_router.SUNG_HERE_PER_PHONE):
        assert guest.get(f"/api/show/sung-here?device={PHONE}").status_code == 200

    assert guest.get(f"/api/show/sung-here?device={PHONE}").status_code == 429
    assert guest.get(f"/api/show/sung-here?device={OTHER_PHONE}").status_code == 200


# --- The room's most sung ---------------------------------------------------------------------


def test_a_song_sung_once_is_not_among_the_most_sung(host, client):
    host.sings("Dana", SING_KING)
    host.sings("Sam", JOLENE)

    assert _most_sung(client) == []


def test_karaoke_videos_of_one_song_count_as_that_song(host, client, clock, library_song):
    host.sings("Dana", SING_KING)
    clock(600)
    host.sings("Sam", KARAFUN)
    clock(600)
    host.sings("dana", KARAFUN)
    clock(600)
    host.sings("Bo", {**OUR_SONG, "title": "Dancing Queen", "artist": "ABBA"})
    clock(600)
    host.sings("Bo", JOLENE)

    assert _most_sung(client) == [
        {
            # Named as the video it was sung to most
            "title": KARAFUN["title"],
            "artist": "",
            "kind": "youtube",
            "times": 4,
            # Dana and dana are one singer
            "singers": 3,
            "last_at": FRIDAY + 1800,
        }
    ]


def test_two_records_of_one_title_are_two_songs(host, client):
    whitney = {
        **SING_KING,
        "videoId": "bbbbbbbbbbb",
        "title": "Whitney Houston - I Will Always Love You (Karaoke Version)",
    }
    dolly = {
        **SING_KING,
        "videoId": "ccccccccccc",
        "title": "Dolly Parton - I Will Always Love You (Karaoke Version)",
    }
    for source in (whitney, dolly, whitney):
        host.sings("Dana", source)

    assert [(s["title"], s["times"]) for s in _most_sung(client)] == [(whitney["title"], 2)]


def test_a_lower_key_of_a_song_is_that_song(host, client):
    lower = {
        **SING_KING,
        "videoId": "ddddddddddd",
        "title": "ABBA - Dancing Queen (Lower Key Karaoke)",
    }
    styled = {
        **SING_KING,
        "videoId": "eeeeeeeeeee",
        "title": "Dancing Queen in the Style of ABBA karaoke video with lyrics",
        "artist": "Zoom Karaoke",
    }
    for source in (SING_KING, lower, styled):
        host.sings("Dana", source)

    assert [s["times"] for s in _most_sung(client)] == [3]


def test_a_song_whose_name_is_a_word_for_a_version_is_still_a_song(host, client):
    """ "Smooth" and "Higher" are songs: with only an act beside them they are kept."""
    smooth = {**SING_KING, "videoId": "fffffffffff", "title": "Santana - Smooth (Karaoke Version)"}
    higher = {**SING_KING, "videoId": "ggggggggggg", "title": "Santana - Higher (Karaoke Version)"}
    for source in (smooth, higher, smooth, higher):
        host.sings("Dana", source)

    assert sorted((s["title"], s["times"]) for s in _most_sung(client)) == [
        (higher["title"], 2),
        (smooth["title"], 2),
    ]


def test_a_library_song_is_named_with_its_artist(host, client, library_song):
    ours = {**OUR_SONG, "artist": "The Midnight Static"}
    host.sings("Dana", ours)
    host.sings("Sam", ours)

    (song,) = _most_sung(client)
    assert (song["title"], song["artist"], song["kind"]) == (
        "Neon Skyline",
        "The Midnight Static",
        "library",
    )


def test_the_most_sung_come_first_then_the_ones_more_people_sang(host, client, clock):
    for singer in ("Dana", "Dana"):
        host.sings(singer, WAGON)
    clock(60)
    for singer in ("Dana", "Sam"):
        host.sings(singer, JOLENE)
    clock(60)
    for singer in ("Dana", "Sam", "Bo"):
        host.sings(singer, SING_KING)

    assert [(s["title"], s["times"], s["singers"]) for s in _most_sung(client)] == [
        (SING_KING["title"], 3, 3),
        (JOLENE["title"], 2, 2),
        (WAGON["title"], 2, 1),
    ]


def test_the_list_holds_the_twenty_most_sung(host, client):
    for n in range(show_history.MOST_SUNG_LISTED + 3):
        source = {
            **SING_KING,
            "videoId": f"video{n:06d}",
            "title": f"The Band - Song {n} (Karaoke)",
        }
        host.sings("Dana", source)
        host.sings("Sam", source)

    assert len(_most_sung(client)) == show_history.MOST_SUNG_LISTED


def test_the_most_sung_are_the_rooms(host, client):
    host.sings("Dana", SING_KING)
    host.sings("Sam", SING_KING)

    assert _most_sung(client, "at-home") == []


def test_taking_a_night_out_answers_the_most_sung_that_are_left(host, client):
    host.sings("Dana", SING_KING)
    host.sings("Sam", SING_KING)
    (night,) = client.get("/api/show/history").json()["nights"]

    res = client.delete(f"/api/show/history/nights/{night['id']}")

    assert res.status_code == 200, res.text
    assert res.json() == {"nights": [], "singers": [], "most_sung": []}


# --- The most sung, for a guest ---------------------------------------------------------------


def test_a_guest_is_offered_the_most_sung_with_nobodys_name(host, guest, clock):
    host.sings("Dana", SING_KING)
    host.sings("Sam", KARAFUN)
    host.sings("Bo", KARAFUN)
    host.sings("Dana", JOLENE)

    answer = _sung_here(guest)

    assert answer["most"] == [
        {
            "source": {
                **KARAFUN,
                "thumbnail": "https://i.ytimg.com/vi/0ZYQLq6F7K4/mqdefault.jpg",
            },
            "times": 3,
        }
    ]
    assert not {"Dana", "Sam", "Bo"} & set(json.dumps(answer).replace('"', " ").split())


def test_a_guest_is_offered_another_video_of_the_song_when_the_host_disliked_the_first(
    host, guest, client
):
    host.sings("Dana", SING_KING)
    host.sings("Sam", KARAFUN)
    host.sings("Bo", KARAFUN)
    client.put(
        f"/api/show/videos/{KARAFUN['videoId']}/mark",
        json={"mark": "dislike", "title": KARAFUN["title"], "channel": "KaraFun Karaoke"},
    )

    (song,) = _sung_here(guest)["most"]
    assert (song["source"]["videoId"], song["times"]) == (SING_KING["videoId"], 3)

    client.put(
        f"/api/show/videos/{SING_KING['videoId']}/mark",
        json={"mark": "dislike", "title": SING_KING["title"], "channel": "Sing King"},
    )
    assert _sung_here(guest)["most"] == []


def test_a_guest_is_not_offered_a_most_sung_song_the_venue_does_not_take(host, guest, client):
    for singer in ("Dana", "Sam"):
        host.sings(singer, WAGON)
        host.sings(singer, JOLENE)
    client.post("/api/show/blocklist", json={"kind": "artist", "words": "Darius Rucker"})

    assert _titles(_sung_here(guest)["most"]) == [JOLENE["title"]]
    # The host still sees what the room sings
    assert len(_most_sung(client)) == 2


def test_a_song_the_phone_sang_is_listed_as_its_own_not_among_the_most_sung(host, guest):
    host.sing(host.collect(_sign_up(guest, SING_KING)))
    host.sings("Sam", KARAFUN)
    host.sings("Bo", JOLENE)
    host.sings("Sam", JOLENE)

    answer = _sung_here(guest)

    assert _titles(answer["yours"]) == [SING_KING["title"]]
    assert _titles(answer["most"]) == [JOLENE["title"]]
    # Another phone is offered both
    both = sorted(_titles(_sung_here(guest, OTHER_PHONE)["most"]))
    assert both == sorted([JOLENE["title"], KARAFUN["title"]])


def test_a_guest_is_offered_ten_of_the_most_sung(host, guest):
    for n in range(show_router.MOST_SUNG_OFFERED + 2):
        source = {
            **SING_KING,
            "videoId": f"video{n:06d}",
            "title": f"The Band - Song {n} (Karaoke)",
        }
        host.sings("Dana", source)
        host.sings("Sam", source)

    assert len(_sung_here(guest)["most"]) == show_router.MOST_SUNG_OFFERED
