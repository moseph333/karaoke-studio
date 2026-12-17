"""What one phone can cost a room. Every phone in a bar can search and sign up, a phone names
itself, and the whole bar shares one address. So what YouTube listed for a search is kept a
few minutes and guests' searches go to YouTube a few at a time, and one address holds only a
share of the sign-ups that wait for the host."""

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.main import app
from backend.routers import show as show_router
from backend.services import show_night, show_search

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
PHONE = "phone-0001"
ELSEWHERE = {"X-Forwarded-For": "203.0.113.9"}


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


def _listed(video_id="dQw4w9WgXcQ", channel="KaraFun"):
    return {
        "id": video_id,
        "title": "Dancing Queen Karaoke",
        "artist": channel,
        "channel": channel,
        "views": 3101245,
        "duration": 231,
        "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hq.jpg",
        "url": "x",
    }


@pytest.fixture
def youtube(monkeypatch):
    """YouTube, answering one video with its channel: the list of what it was asked."""
    asked: list[tuple[str, int]] = []

    def search(query, limit=5):
        asked.append((query, limit))
        return [_listed()]

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)
    return asked


def _search(phone, words="dancing queen", device=PHONE, **more):
    return phone.post("/api/show/search", json={"query": words, "device": device, **more})


def _ids(res) -> list[str]:
    assert res.status_code == 200, res.text
    return [video["id"] for video in res.json()["results"]]


# --- The search ---------------------------------------------------------------------------


def test_a_song_the_room_keeps_asking_for_is_searched_once(client, guest, youtube):
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]
    assert _ids(_search(guest, device="phone-0002")) == ["dQw4w9WgXcQ"]
    # The host's search is the same search
    host = client.post("/api/show/videos/search", json={"query": "dancing queen"})

    assert _ids(host) == ["dQw4w9WgXcQ"]
    assert youtube == [("dancing queen karaoke", show_search.FIRST_RESULTS)]


def test_capitals_and_spaces_do_not_make_another_search(guest, youtube):
    _search(guest, "Dancing Queen")
    _search(guest, "  dancing   QUEEN ")

    assert len(youtube) == 1


def test_asking_for_more_videos_is_another_search(guest, youtube):
    _search(guest)
    _search(guest, more=True)
    _search(guest, more=True)

    assert [limit for _query, limit in youtube] == [
        show_search.FIRST_RESULTS,
        show_search.MORE_RESULTS,
    ]


def test_what_was_kept_is_asked_for_again_once_it_is_old(guest, youtube, monkeypatch):
    monkeypatch.setattr(show_search, "SEARCH_KEPT_SEC", 0.0)

    _search(guest)
    _search(guest)

    assert len(youtube) == 2


def test_only_so_many_searches_are_kept(guest, youtube, monkeypatch):
    monkeypatch.setattr(show_search, "SEARCHES_KEPT", 2)
    monkeypatch.setattr(show_router, "SEARCHES_PER_PHONE", 100)

    for words in ("abba", "queen", "wham", "abba"):
        _search(guest, words)

    # The oldest was let go for the third, so it is asked for again
    assert [query for query, _limit in youtube] == [
        "abba karaoke",
        "queen karaoke",
        "wham karaoke",
        "abba karaoke",
    ]


def test_an_answer_with_no_videos_is_not_kept(guest, monkeypatch):
    answers = [[], [_listed()]]
    monkeypatch.setattr(
        main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: answers.pop(0)
    )

    assert _ids(_search(guest)) == []
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]


def test_an_answer_without_channels_is_not_kept(guest, monkeypatch):
    # YouTube's bad moment: asked a second time at once, and again by the next search
    answers = [[_listed(channel="")], [_listed(channel="")], [_listed()]]
    monkeypatch.setattr(
        main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: answers.pop(0)
    )

    assert [video["artist"] for video in _search(guest).json()["results"]] == [""]
    assert [video["artist"] for video in _search(guest).json()["results"]] == ["KaraFun"]
    assert answers == []


def test_a_search_that_failed_is_asked_again(guest, monkeypatch):
    def refused(query, limit=5):
        raise RuntimeError("HTTP Error 429: Too Many Requests")

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", refused)
    assert _search(guest).status_code == 502

    monkeypatch.setattr(
        main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: [_listed()]
    )
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]


def test_a_kept_search_still_leaves_out_what_a_host_has_disliked_since(client, guest, youtube):
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]
    marked = client.put("/api/show/videos/dQw4w9WgXcQ/mark", json={"mark": "dislike"})
    assert marked.status_code == 200, marked.text

    # What YouTube listed is kept, not what a guest was answered
    assert _ids(_search(guest)) == []
    assert len(youtube) == 1


def test_a_kept_search_still_leaves_out_what_the_venue_has_stopped_taking(client, guest, youtube):
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]
    added = client.post("/api/show/blocklist", json={"kind": "song", "words": "Dancing Queen"})
    assert added.status_code == 200, added.text

    assert _ids(_search(guest)) == []
    assert len(youtube) == 1


@pytest.fixture
def no_turn_left(monkeypatch):
    """Every turn at YouTube is taken by other guests' searches."""
    monkeypatch.setattr(show_search, "GUEST_WAIT_SEC", 0.05)
    for _ in range(show_search.GUEST_SEARCHES_AT_ONCE):
        assert show_search._guest_turns.acquire(blocking=False)
    yield
    for _ in range(show_search.GUEST_SEARCHES_AT_ONCE):
        show_search._guest_turns.release()


def test_a_guest_whose_search_gets_no_turn_is_asked_to_try_again(guest, youtube, no_turn_left):
    res = _search(guest)

    assert res.status_code == 429
    assert res.json()["detail"] == show_router.SEARCH_BUSY_DETAIL
    assert res.headers["Retry-After"] == "5"
    assert youtube == []


def test_the_hosts_search_never_waits_for_the_guests(client, youtube, no_turn_left):
    res = client.post("/api/show/videos/search", json={"query": "dancing queen"})

    assert _ids(res) == ["dQw4w9WgXcQ"]


def test_a_kept_search_needs_no_turn(client, guest, youtube, monkeypatch):
    assert _ids(_search(guest)) == ["dQw4w9WgXcQ"]
    monkeypatch.setattr(show_search, "GUEST_WAIT_SEC", 0.05)
    for _ in range(show_search.GUEST_SEARCHES_AT_ONCE):
        assert show_search._guest_turns.acquire(blocking=False)
    try:
        assert _ids(_search(guest, device="phone-0002")) == ["dQw4w9WgXcQ"]
    finally:
        for _ in range(show_search.GUEST_SEARCHES_AT_ONCE):
            show_search._guest_turns.release()


def test_a_search_gives_its_turn_back_when_youtube_fails(guest, monkeypatch):
    def refused(query, limit=5):
        raise RuntimeError("HTTP Error 429: Too Many Requests")

    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", refused)
    monkeypatch.setattr(show_search, "GUEST_WAIT_SEC", 0.05)
    monkeypatch.setattr(show_router, "SEARCHES_PER_PHONE", 100)

    answers = [
        _search(guest, f"song {n}").status_code
        for n in range(show_search.GUEST_SEARCHES_AT_ONCE + 2)
    ]

    # Every one reached YouTube: none was left without a turn
    assert answers == [502] * (show_search.GUEST_SEARCHES_AT_ONCE + 2)


# --- Signing up ---------------------------------------------------------------------------


def _sign_up(phone, device, singer=None, **sent):
    # One name per phone: a name somebody else sings under is a question, not a sign-up
    body = {"singer": singer or f"Dana {device[-4:]}", "device": device, "source": VIDEO}
    return phone.post("/api/show/signups", json=body, **sent)


def test_one_address_holds_only_a_share_of_the_waiting_sign_ups(guest, monkeypatch):
    monkeypatch.setattr(show_night, "INBOX_PER_ADDRESS", 2)
    # A phone that calls itself something new each time is not held by its own three songs
    assert _sign_up(guest, "phone-aaaa").status_code == 200
    assert _sign_up(guest, "phone-bbbb").status_code == 200

    full = _sign_up(guest, "phone-cccc")

    assert full.status_code == 409
    assert full.json()["detail"] == show_router.INBOX_FULL_DETAIL
    # Somebody on their own connection still gets in
    assert _sign_up(guest, "phone-dddd", headers=ELSEWHERE).status_code == 200
    assert len(show_night.heartbeat("bar")["inbox"]) == 3


def test_the_share_is_of_what_waits_not_of_the_night(client, guest, monkeypatch):
    monkeypatch.setattr(show_night, "INBOX_PER_ADDRESS", 2)
    first = _sign_up(guest, "phone-aaaa").json()["signup"]
    _sign_up(guest, "phone-bbbb")
    assert _sign_up(guest, "phone-cccc").status_code == 409

    # The host has dealt with one: the room may leave another
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [first["id"]]})

    assert _sign_up(guest, "phone-cccc").status_code == 200
    assert _sign_up(guest, "phone-eeee").status_code == 409


def test_each_room_has_a_share_of_its_own(client, guest, monkeypatch):
    monkeypatch.setattr(show_night, "INBOX_PER_ADDRESS", 1)
    saved = client.put(
        "/api/show/night",
        json={
            "host": "patio",
            "rev": 0,
            "room": "patio",
            "title": "Patio",
            "queue": [],
            "signup": {"open": True},
        },
    )
    assert saved.status_code == 200, saved.text
    patio = TestClient(app)
    patio.headers["X-Join-Code"] = saved.json()["signup"]["code"]

    assert _sign_up(guest, "phone-aaaa").status_code == 200
    assert _sign_up(guest, "phone-bbbb").status_code == 409
    assert _sign_up(patio, "phone-bbbb").status_code == 200


def test_the_address_of_a_sign_up_is_never_written_down_or_sent(client, guest):
    assert _sign_up(guest, "phone-aaaa", headers=ELSEWHERE).status_code == 200

    assert "203.0.113.9" not in show_night.state_file().read_text()
    assert "203.0.113.9" not in client.get("/api/show/night").text
    assert "203.0.113.9" not in guest.get("/api/show/line?device=phone-aaaa").text


def test_an_address_may_only_sign_up_so_often(guest, monkeypatch):
    monkeypatch.setattr(show_router, "SIGNUPS_PER_ADDRESS", 2)
    assert _sign_up(guest, "phone-aaaa").status_code == 200
    assert _sign_up(guest, "phone-bbbb").status_code == 200

    assert _sign_up(guest, "phone-cccc").status_code == 429
    assert _sign_up(guest, "phone-cccc", headers=ELSEWHERE).status_code == 200
