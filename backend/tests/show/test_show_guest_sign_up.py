"""Signing up for a song from a phone. A guest in the room holds the venue's code (from the
QR on the TV or on a paper slip), which opens the line, the song lists and a sign-up, and
nothing else. A sign-up waits in an inbox for the host screen, which adds it to the queue
(once the singer has handed over their ticket) and says it has."""

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, show_join
from backend.main import app
from backend.routers import show as show_router
from backend.services import show_night, show_search

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"


@pytest.fixture
def code(client) -> str:
    """The host has opened sign-up: the venue's code."""
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    assert saved.status_code == 200, saved.text
    return saved.json()["signup"]["code"]


@pytest.fixture
def guest(code) -> TestClient:
    """A phone in the room: no passphrase, only the code."""
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code
    return phone


@pytest.fixture
def library_song():
    main_mod.projects["song1"] = {
        "id": "song1",
        "status": "ready",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail_url": "/static/downloads/song1.jpg",
        "created_by": "Alex",
        "favorited_by": ["Sam"],
        "lines": [{"id": 1, "text": "city lights", "start_time": 1.0, "end_time": 2.0}],
    }
    main_mod.projects["song2"] = {"id": "song2", "status": "separating", "title": "Not yet"}
    return "song1"


def _sign_up(phone, singer="Dana", device=PHONE, source=None):
    body = {"singer": singer, "device": device, "source": source or VIDEO}
    return phone.post("/api/show/signups", json=body)


def _host_night(client) -> dict:
    return client.get("/api/show/night?host=bar").json()


# --- The code -----------------------------------------------------------------------------


def test_opening_sign_up_makes_a_code_that_stays_from_night_to_night(client, code):
    assert len(code) == show_night.CODE_LENGTH
    assert set(code) <= set(show_night.CODE_ALPHABET)

    # A new night keeps it: it is printed on the venue's slips
    night = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 1, "title": "Saturday", "queue": [], "new_night": True},
    ).json()
    assert night["signup"]["code"] == code

    # Until the host asks for another
    fresh = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 2, "title": "Saturday", "queue": [], "new_code": True},
    ).json()
    assert fresh["signup"]["code"] not in ("", code)


def test_the_code_opens_the_line_whatever_its_capitals(guest, code):
    assert guest.get("/api/show/line").status_code == 200
    guest.headers["X-Join-Code"] = code.lower()
    assert guest.get("/api/show/line").status_code == 200


def test_without_the_code_or_with_another_nothing_opens(code):
    nobody = TestClient(app)
    assert nobody.get("/api/show/line").status_code == 401

    wrong = TestClient(app)
    wrong.headers["X-Join-Code"] = "WRONGCDE"
    refused = wrong.get("/api/show/line")
    assert refused.status_code == 403
    assert refused.json()["detail"] == show_join.ENDED_DETAIL


def test_the_code_opens_nothing_while_sign_up_is_closed(client, guest):
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 1, "title": "Friday", "queue": [], "signup": {"open": False}},
    )

    assert guest.get("/api/show/line").status_code == 403
    assert _sign_up(guest).status_code == 403


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("get", "/api/projects", None),
        ("get", "/api/project/song1", None),
        ("get", "/api/show/night", None),
        ("put", "/api/show/night", {"host": "x", "rev": 0, "queue": []}),
        ("post", "/api/show/host", {"host": "x", "take": True}),
        ("post", "/api/show/signups/taken", {"host": "x", "ids": []}),
        ("get", "/api/show/requests", None),
        ("post", "/api/search", {"query": "halo"}),
        ("post", "/api/show/videos/search", {"query": "halo"}),
        ("put", "/api/show/videos/dQw4w9WgXcQ/mark", {"mark": "dislike"}),
        ("delete", "/api/project/song1", None),
        ("post", "/api/demo-song", None),
        ("get", "/static/downloads/song1.jpg", None),
    ],
)
def test_the_code_opens_nothing_of_the_studio_or_the_host_screen(
    guest, library_song, method, path, body
):
    kwargs = {"json": body} if body is not None else {}

    res = getattr(guest, method)(path, **kwargs)

    assert res.status_code == 401
    assert library_song in main_mod.projects


def test_guesses_at_the_code_are_limited_but_generously(code):
    phone = TestClient(app)
    for n in range(show_join.WRONG_CODES_PER_WINDOW):
        phone.headers["X-Join-Code"] = f"GUESS{n:03d}"
        assert phone.get("/api/show/line").status_code == 403

    # Past the limit another guess waits
    phone.headers["X-Join-Code"] = "GUESS999"
    assert phone.get("/api/show/line").status_code == 429


def test_the_right_code_gets_in_from_an_address_that_guessed_too_often(code):
    """A bar's phones share one address. Pages left open on last month's code, or one phone
    trying codes, must not shut the rest of the room out."""
    stale = TestClient(app)
    for n in range(show_join.WRONG_CODES_PER_WINDOW + 5):
        stale.headers["X-Join-Code"] = f"OLD{n:05d}"
        stale.get("/api/show/line")
    assert stale.get("/api/show/line").status_code == 429

    guest = TestClient(app)
    guest.headers["X-Join-Code"] = code
    assert guest.get("/api/show/line").status_code == 200
    signed_up = _sign_up(guest)
    assert signed_up.status_code == 200


# --- What a guest sees --------------------------------------------------------------------


def test_the_line_names_who_is_on_and_who_is_waiting(client, guest):
    queue = [
        {"id": "a", "singer": "Ana", "status": "done", "source": VIDEO},
        {"id": "b", "singer": "Bo", "status": "playing", "source": VIDEO},
        {"id": "c", "singer": "Cy", "status": "waiting", "source": {**VIDEO, "title": "Jolene"}},
    ]
    client.put("/api/show/night", json={"host": "bar", "rev": 1, "title": "Friday", "queue": queue})

    line = guest.get(f"/api/show/line?device={PHONE}").json()

    assert line["title"] == "Friday"
    assert line["open"] is True
    # A new room adds sign-ups by themselves: the phone sends nobody to the host
    assert line["held"] is False
    assert line["now"] == {"singer": "Bo", "title": "Dancing Queen"}
    assert line["waiting"] == [{"singer": "Cy", "title": "Jolene", "yours": False}]
    assert line["pending"] == []
    assert line["limit"] == show_night.WAITING_PER_DEVICE


def test_the_venues_songs_are_listed_without_who_made_them(guest, library_song):
    songs = guest.get("/api/show/songs").json()["songs"]

    assert songs == [
        {"id": "song1", "title": "Neon Skyline", "artist": "The Midnight Static", "duration": 62.0}
    ]


def test_a_search_looks_for_karaoke_videos_of_the_song(guest, monkeypatch):
    asked: list[tuple[str, int]] = []

    def search(query, limit=5):
        asked.append((query, limit))
        return [
            {
                "id": "dQw4w9WgXcQ",
                "title": "Dancing Queen (Lower Key) Piano Karaoke",
                "artist": "KaraFun",
                "channel": "KaraFun",
                "views": 3101245,
                "duration": 231,
                "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg",
                "url": "x",
            },
            {"id": None, "title": "broken", "channel": "x"},
        ]

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)

    res = guest.post("/api/show/search", json={"query": "  dancing   queen ", "device": PHONE})

    assert res.status_code == 200, res.text
    assert asked == [("dancing queen karaoke", show_search.FIRST_RESULTS)]
    # What the host screen is told of a video, so a guest can tell the versions apart too
    assert res.json()["results"] == [
        {
            "id": "dQw4w9WgXcQ",
            "title": "Dancing Queen (Lower Key) Piano Karaoke",
            "artist": "KaraFun",
            "duration": 231,
            "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg",
            "views": 3101245,
            "karaoke": True,
            "notes": ["Lower key", "Piano"],
            "stage": None,
            "recording": None,
            "here": None,
        }
    ]


def test_a_guest_asks_for_more_videos(guest, monkeypatch):
    asked: list[int] = []

    def search(query, limit=5):
        asked.append(limit)
        return []

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)

    res = guest.post(
        "/api/show/search", json={"query": "dancing queen", "device": PHONE, "more": True}
    )

    assert res.status_code == 200, res.text
    assert asked == [show_search.MORE_RESULTS]


def test_a_sign_up_for_a_video_known_not_to_play_here_is_refused(guest, monkeypatch):
    """Picked from a list that was already on the phone, or sent by hand: refused where
    another video is one press away, not found out at the microphone."""
    from backend.services import show_videos

    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")
    monkeypatch.setattr(show_videos, "_oembed", lambda video_id: (401, {}))
    # The search asked YouTube about it: the server remembers it will not embed
    assert show_videos.stage(VIDEO["videoId"]) == "never"

    res = _sign_up(guest)

    assert res.status_code == 409
    assert res.json()["detail"] == "That video cannot play here. Pick another upload of the song."
    assert guest.get(f"/api/show/line?device={PHONE}").json()["pending"] == []


def test_a_sign_up_never_asks_youtube_about_the_video(guest, monkeypatch):
    from backend.services import show_videos

    def asked(video_id):
        raise AssertionError("a sign-up must not wait on YouTube")

    monkeypatch.setattr(show_videos, "_oembed", asked)

    assert _sign_up(guest).status_code == 200


def test_a_guest_is_told_what_to_do_when_youtube_refuses_the_server(guest, monkeypatch):
    from backend.services import youtube_health

    def search(query, limit=5):
        raise RuntimeError("HTTP Error 429: Too Many Requests")

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)
    for words in ("dancing queen", "shallow", "jolene"):
        youtube_health.failed("search", words, "HTTP Error 429")

    res = guest.post("/api/show/search", json={"query": "valerie", "device": PHONE})

    assert res.status_code == 502
    said = res.json()["detail"]
    assert said.startswith("YouTube is not answering this server right now")
    # A guest has no Library tab and pastes no links: their way on is the songs made here
    assert "songs made here" in said and "host" in said


def test_a_search_youtube_did_not_answer_is_not_an_empty_list(guest, monkeypatch):
    def search(query, limit=5):
        raise RuntimeError("HTTP Error 429: Too Many Requests")

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)

    res = guest.post("/api/show/search", json={"query": "dancing queen", "device": PHONE})

    assert res.status_code == 502
    assert res.json()["detail"] == "The search did not answer. Try again in a moment."


def test_a_phone_may_only_search_so_often(guest, monkeypatch):
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: [])
    for _ in range(show_router.SEARCHES_PER_PHONE):
        assert (
            guest.post("/api/show/search", json={"query": "abba", "device": PHONE}).status_code
            == 200
        )

    assert (
        guest.post("/api/show/search", json={"query": "abba", "device": PHONE}).status_code == 429
    )
    # Another phone in the room still can
    assert (
        guest.post("/api/show/search", json={"query": "abba", "device": OTHER_PHONE}).status_code
        == 200
    )


def test_a_search_with_nothing_typed_does_not_count(guest, monkeypatch):
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: [])
    for _ in range(show_router.SEARCHES_PER_PHONE + 2):
        assert (
            guest.post("/api/show/search", json={"query": "a", "device": PHONE}).status_code == 422
        )

    assert (
        guest.post("/api/show/search", json={"query": "abba", "device": PHONE}).status_code == 200
    )


# --- Signing up ---------------------------------------------------------------------------


def test_a_sign_up_waits_for_the_host_and_does_not_touch_the_queue(client, guest):
    res = _sign_up(guest, singer="  Dana  ")

    assert res.status_code == 200, res.text
    signup = res.json()["signup"]
    assert (signup["singer"], signup["title"]) == ("Dana", "Dancing Queen")
    # The phone is told it is on its way, not that it is in the line
    assert res.json()["line"]["pending"] == [
        {"id": signup["id"], "singer": "Dana", "title": "Dancing Queen"}
    ]
    assert res.json()["line"]["waiting"] == []

    night = _host_night(client)
    assert night["queue"] == []
    assert [(s["id"], s["singer"], s["device"]) for s in night["inbox"]] == [
        (signup["id"], "Dana", PHONE)
    ]
    assert night["inbox"][0]["source"]["videoId"] == "dQw4w9WgXcQ"
    # And the host's heartbeat brings it
    beat = client.post("/api/show/host", json={"host": "bar"}).json()
    assert [s["id"] for s in beat["inbox"]] == [signup["id"]]


def test_the_host_adds_it_to_the_queue_and_the_phone_sees_its_place(client, guest):
    signup = _sign_up(guest).json()["signup"]
    night = _host_night(client)
    entry = {"id": signup["id"], "singer": "Dana", "status": "waiting", "source": VIDEO}
    ahead = {"id": "x", "singer": "Bo", "status": "waiting", "source": VIDEO}

    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Friday", "queue": [ahead, entry]},
    )
    left = client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup["id"]]})

    assert left.json() == {"inbox": []}
    line = guest.get(f"/api/show/line?device={PHONE}").json()
    assert line["pending"] == []
    assert line["waiting"] == [
        {"singer": "Bo", "title": "Dancing Queen", "yours": False},
        {
            "singer": "Dana",
            "title": "Dancing Queen",
            "yours": True,
            "id": signup["id"],
            "leaving": False,
        },
    ]
    # Another phone sees the same line with nothing marked as its own
    theirs = guest.get(f"/api/show/line?device={OTHER_PHONE}").json()
    assert [w["yours"] for w in theirs["waiting"]] == [False, False]


def test_a_library_song_is_read_from_the_library_not_from_the_phone(client, guest, library_song):
    lie = {"kind": "library", "projectId": library_song, "title": "Something rude", "artist": "x"}

    assert _sign_up(guest, source=lie).status_code == 200

    source = _host_night(client)["inbox"][0]["source"]
    assert source == {
        "kind": "library",
        "projectId": "song1",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail": "/static/downloads/song1.jpg",
    }


def test_a_song_that_is_not_finished_or_not_there_cannot_be_picked(guest, library_song):
    unfinished = {"kind": "library", "projectId": "song2", "title": "Not yet"}
    missing = {"kind": "library", "projectId": "nowhere", "title": "Gone"}
    not_a_video = {"kind": "youtube", "videoId": "../../etc", "title": "x"}

    assert _sign_up(guest, source=unfinished).status_code == 404
    assert _sign_up(guest, source=missing).status_code == 404
    assert _sign_up(guest, source=not_a_video).status_code == 404


def test_a_videos_picture_is_kept_only_when_it_is_youtubes(client, guest):
    theirs = {**VIDEO, "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg"}
    elsewhere = {**VIDEO, "thumbnail": "https://example.com/track.gif"}

    _sign_up(guest, source=theirs)
    _sign_up(guest, source=elsewhere)

    first, second = _host_night(client)["inbox"]
    assert first["source"]["thumbnail"] == "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg"
    assert "thumbnail" not in second["source"]


def test_a_sign_up_needs_a_name(guest):
    res = _sign_up(guest, singer="   ")

    assert res.status_code == 422
    assert res.json()["detail"] == show_router.NO_NAME_DETAIL


def test_a_phone_has_only_so_many_songs_waiting(client, guest):
    for _ in range(show_night.WAITING_PER_DEVICE):
        assert _sign_up(guest).status_code == 200

    full = _sign_up(guest)
    assert full.status_code == 409
    assert full.json()["detail"] == show_router.TOO_MANY_DETAIL
    assert _sign_up(guest, singer="Dee", device=OTHER_PHONE).status_code == 200

    # Collected and waiting in the queue, they still count; sung, they do not
    night = _host_night(client)
    mine = [s for s in night["inbox"] if s["device"] == PHONE]
    queue = [
        {"id": s["id"], "singer": s["singer"], "status": "waiting", "source": s["source"]}
        for s in mine
    ]
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Friday", "queue": queue},
    )
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [s["id"] for s in mine]})
    assert _sign_up(guest).status_code == 409

    queue[0]["status"] = "done"
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"] + 1, "title": "Friday", "queue": queue},
    )
    assert _sign_up(guest).status_code == 200


def test_sign_ups_nobody_collects_stop_being_taken(guest, monkeypatch):
    monkeypatch.setattr(show_night, "INBOX_MAX", 2)
    monkeypatch.setattr(show_router, "SIGNUPS_PER_ADDRESS", 100)
    assert _sign_up(guest, singer="Ann", device="phone-aaaa").status_code == 200
    assert _sign_up(guest, singer="Bea", device="phone-bbbb").status_code == 200

    full = _sign_up(guest, singer="Cy", device="phone-cccc")

    assert full.status_code == 409
    assert full.json()["detail"] == show_router.INBOX_FULL_DETAIL


def test_a_new_night_drops_the_sign_ups_nobody_collected(client, guest):
    _sign_up(guest)
    night = _host_night(client)

    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Sat", "queue": [], "new_night": True},
    )

    assert _host_night(client)["inbox"] == []
    assert guest.get(f"/api/show/line?device={PHONE}").json()["pending"] == []


def test_a_screen_that_is_not_the_host_cannot_collect_sign_ups(client, guest):
    signup = _sign_up(guest).json()["signup"]
    client.post("/api/show/host", json={"host": "bar"})

    refused = client.post("/api/show/signups/taken", json={"host": "laptop", "ids": [signup["id"]]})

    assert refused.status_code == 409
    assert len(_host_night(client)["inbox"]) == 1


def test_on_a_studio_without_a_passphrase_a_sign_up_still_needs_the_code(monkeypatch, code):
    monkeypatch.setattr(config, "APP_PASSWORD", "")
    anyone = TestClient(app)

    assert _sign_up(anyone).status_code == 403
    anyone.headers["X-Join-Code"] = code
    assert _sign_up(anyone).status_code == 200
