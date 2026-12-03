"""GET /api/search/picks: the songs offered to somebody who does not know what to sing.
Songs other people made here, a page of the studio's own list of songs everybody knows with
Deezer's entry for each, and Deezer's chart."""

from datetime import date

import pytest

import backend.main as main_mod
from backend import config
from backend.services import song_picks, song_search
from backend.tests.helpers.song_catalogs import FakeCatalogs, deezer_entry

DAY = date(2026, 12, 3)
JOLENE = {"title": "Jolene", "artist": "Dolly Parton", "duet": False}
SHALLOW = {"title": "Shallow", "artist": "Lady Gaga", "duet": True}
LET_IT_BE = {"title": "Let It Be", "artist": "The Beatles", "duet": False}


def _catalogs(monkeypatch, deezer=None, **more) -> FakeCatalogs:
    fake = FakeCatalogs(deezer=deezer or {}, itunes={}, suggest={}, **more)
    monkeypatch.setattr(song_search, "_get_json", fake)
    return fake


@pytest.fixture
def listed(monkeypatch):
    """Makes the day's page the songs a test names, whatever the list holds."""

    def set_page(*entries):
        monkeypatch.setattr(song_picks, "standards_page", lambda page, day=None: list(entries))

    return set_page


def _picks(client, **params):
    res = client.get("/api/search/picks", params=params)
    assert res.status_code == 200, res.text
    return res.json()


def _song(song_id, title="A Song", artist="A Band", **more):
    return {"id": song_id, "status": "ready", "title": title, "artist": artist, **more}


# --------------------------------------------------------------------------- the list


def test_the_list_names_each_song_once_with_an_artist():
    songs = song_picks.standards()

    assert len(songs) >= 100
    assert all(song["title"].strip() and song["artist"].strip() for song in songs)
    keys = [(song_search.fold(song["title"]), song_search.fold(song["artist"])) for song in songs]
    assert len(set(keys)) == len(keys)
    assert any(song["duet"] for song in songs)


def test_the_pages_of_a_day_hold_every_song_once():
    pages = [song_picks.standards_page(page, DAY) for page in range(song_picks.page_count())]

    assert all(len(page) == song_picks.PAGE_SIZE for page in pages[:-1])
    titles = [(song["title"], song["artist"]) for page in pages for song in page]
    assert sorted(titles) == sorted((s["title"], s["artist"]) for s in song_picks.standards())


def test_a_day_has_one_order_and_the_next_day_another():
    today = song_picks.standards_page(0, DAY)

    assert song_picks.standards_page(0, DAY) == today
    assert song_picks.standards_page(0, date(2026, 12, 4)) != today
    # Past the last page the list starts over
    assert song_picks.standards_page(song_picks.page_count(), DAY) == today


# --------------------------------------------------------------------------- Deezer's song


def test_a_standard_is_the_record_as_released_never_a_live_take_or_a_cover(monkeypatch):
    _catalogs(
        monkeypatch,
        {
            "Jolene Dolly Parton": [
                deezer_entry("Jolene (Live)", "Dolly Parton", song_id=1, rank=990_000),
                deezer_entry("Jolene", "The Karaoke Crew", song_id=2, rank=980_000),
                deezer_entry("Jolene", "Dolly Parton", song_id=3, duration=160, rank=700_000),
            ]
        },
    )

    song = song_picks.find_standard(JOLENE)

    assert song is not None
    assert (song.title, song.artist, song.url) == (
        "Jolene",
        "Dolly Parton",
        "https://www.deezer.com/track/3",
    )


def test_a_remaster_is_the_record_and_a_shared_credit_is_the_act(monkeypatch):
    _catalogs(
        monkeypatch,
        {
            "Let It Be The Beatles": [
                deezer_entry("Let It Be (Remastered 2009)", "The Beatles", song_id=4)
            ],
            "Shallow Lady Gaga": [deezer_entry("Shallow", "Lady Gaga & Bradley Cooper", song_id=5)],
        },
    )

    assert song_picks.find_standard(LET_IT_BE).track_ids == ["deezer-4"]
    assert song_picks.find_standard(SHALLOW).track_ids == ["deezer-5"]


def test_a_song_deezer_does_not_list_is_none_and_no_answer_is_an_error(monkeypatch):
    _catalogs(monkeypatch, {"Jolene Dolly Parton": [deezer_entry("Jolene", "Somebody Else")]})
    assert song_picks.find_standard(JOLENE) is None

    song_search.reset()
    _catalogs(monkeypatch, down=("deezer",))
    with pytest.raises(LookupError):
        song_picks.find_standard(JOLENE)


def test_only_deezer_is_asked_for_a_standard(monkeypatch):
    fake = _catalogs(monkeypatch, {"Jolene Dolly Parton": [deezer_entry("Jolene", "Dolly Parton")]})

    song_picks.find_standard(JOLENE)

    assert fake.requests == [("deezer", "Jolene Dolly Parton")]


# --------------------------------------------------------------------------- the route


def test_standards_come_with_what_starts_them_and_whether_they_are_duets(
    client, monkeypatch, listed
):
    listed(JOLENE, SHALLOW)
    _catalogs(
        monkeypatch,
        {
            "Jolene Dolly Parton": [
                deezer_entry(
                    "Jolene", "Dolly Parton", song_id=3, duration=160, preview="https://p/3.mp3"
                )
            ],
            "Shallow Lady Gaga": [deezer_entry("Shallow", "Lady Gaga", song_id=5)],
        },
    )

    data = _picks(client)

    jolene, shallow = data["standards"]
    assert jolene["title"] == "Jolene"
    assert jolene["url"] == "https://www.deezer.com/track/3"
    assert jolene["duration"] == 160
    assert jolene["preview"] == "https://p/3.mp3"
    assert (jolene["duet"], shallow["duet"]) == (False, True)
    assert (jolene["project_id"], jolene["project_status"]) == (None, None)
    assert (data["page"], data["pages"]) == (0, song_picks.page_count())


def test_a_standard_deezer_does_not_find_is_listed_by_name_without_a_link(
    client, monkeypatch, listed
):
    listed(JOLENE, SHALLOW)
    _catalogs(monkeypatch, {"Shallow Lady Gaga": [deezer_entry("Shallow", "Lady Gaga")]})

    jolene, shallow = _picks(client)["standards"]

    assert (jolene["title"], jolene["artist"], jolene["url"]) == ("Jolene", "Dolly Parton", "")
    assert jolene["id"] == "standard-jolene-dolly-parton"
    assert "preview" not in jolene and "thumbnail" not in jolene
    assert shallow["url"]


def test_without_deezer_the_standards_are_names_and_nothing_is_asked(client, monkeypatch, listed):
    listed(JOLENE)
    monkeypatch.setattr(config, "SONG_SEARCH_SOURCES", ("itunes",))
    fake = _catalogs(monkeypatch, chart=[deezer_entry("Hit", "Star")])

    data = _picks(client)

    assert [song["url"] for song in data["standards"]] == [""]
    assert data["popular"] == []
    assert fake.requests == []


def test_when_deezer_is_down_the_lists_still_answer(client, monkeypatch, listed):
    listed(JOLENE)
    _catalogs(monkeypatch, down=("deezer",))

    data = _picks(client)

    assert [(song["title"], song["url"]) for song in data["standards"]] == [("Jolene", "")]
    assert data["popular"] == []


def test_the_chart_is_listed_in_its_order_with_each_songs_kind(client, monkeypatch, listed):
    listed()
    chart = [
        deezer_entry("Number One", "Star", song_id=11, explicit_lyrics=True),
        deezer_entry("Old Hit (2013 Remaster)", "Band", song_id=12),
        *[deezer_entry(f"Hit {n}", "Act", song_id=20 + n) for n in range(10)],
    ]
    fake = _catalogs(monkeypatch, chart=chart)

    popular = _picks(client)["popular"]

    assert len(popular) == song_picks.POPULAR_SONGS
    assert [song["title"] for song in popular[:2]] == ["Number One", "Old Hit (2013 Remaster)"]
    assert popular[0]["explicit"] is True
    assert popular[0]["url"] == "https://www.deezer.com/track/11"
    assert popular[1]["versions"] == ["remaster"]
    assert fake.asked("chart") == [""]


def test_what_deezer_answered_is_kept_for_the_next_visitor(client, monkeypatch, listed):
    listed(JOLENE)
    fake = _catalogs(
        monkeypatch,
        {"Jolene Dolly Parton": [deezer_entry("Jolene", "Dolly Parton")]},
        chart=[deezer_entry("Hit", "Star", song_id=9)],
    )

    first = _picks(client)
    song_search.reset()
    again = _picks(client)

    assert again == first
    assert len(fake.requests) == 2

    # ... and asked again once it is too old for its preview links to work
    monkeypatch.setattr(song_picks, "KEEP_SEC", -1.0)
    song_picks.reset()
    _picks(client)
    song_search.reset()
    _picks(client)
    assert len(fake.requests) == 6


def test_a_refusal_leaves_deezer_alone_for_a_while(client, monkeypatch, listed):
    listed(JOLENE)
    fake = _catalogs(monkeypatch, refusing=("deezer",))

    _picks(client)
    asked = len(fake.requests)
    _picks(client)

    assert asked >= 1
    assert len(fake.requests) == asked


def test_a_standard_and_a_chart_song_already_made_here_are_marked(client, monkeypatch, listed):
    listed(JOLENE, SHALLOW)
    _catalogs(
        monkeypatch,
        {"Jolene Dolly Parton": [deezer_entry("Jolene", "Dolly Parton", song_id=3)]},
        chart=[deezer_entry("Hit", "Star", song_id=9, duration=200)],
    )
    monkeypatch.setitem(main_mod.projects, "deezer-3", _song("deezer-3", track_id="deezer-3"))
    # Not found on Deezer, but made here from a pasted link: known by its name
    monkeypatch.setitem(main_mod.projects, "yt1", _song("yt1", "Shallow", "Lady Gaga"))
    monkeypatch.setitem(
        main_mod.projects, "yt2", _song("yt2", "Hit", "Star", duration=203.0, status="separating")
    )

    data = _picks(client)

    jolene, shallow = data["standards"]
    assert (jolene["project_id"], jolene["project_status"]) == ("deezer-3", "ready")
    assert (shallow["project_id"], shallow["url"]) == ("yt1", "")
    assert (data["popular"][0]["project_id"], data["popular"][0]["project_status"]) == (
        "yt2",
        "separating",
    )


# --------------------------------------------------------------------------- made here


def test_songs_other_people_made_are_offered_most_favourited_first(client, monkeypatch, listed):
    listed()
    library = {
        "mine": _song("mine", "Mine", created_by="Ada", created_at=50),
        "loved": _song("loved", "Loved", created_by="Bo", created_at=10, favorited_by=["Cy", "Di"]),
        "new": _song("new", "New", created_by="Bo", created_at=30, thumbnail_url="/static/x.jpg"),
        "old": _song("old", "Old", created_by="Cy", created_at=20, duration=181.5),
        "kept": _song("kept", "Kept", created_by="Bo", created_at=40, favorited_by=["ada"]),
        "busy": _song("busy", "Busy", created_by="Bo", status="separating"),
        "album": _song("album", "An Album", created_by="Bo", status="album"),
        "demo-song": _song("demo-song", "Neon Skyline", created_by="Karaoke Studio"),
    }
    for key, song in library.items():
        monkeypatch.setitem(main_mod.projects, key, song)

    ready = _picks(client, user="Ada")["ready"]

    assert [song["id"] for song in ready] == ["loved", "new", "old"]
    assert ready[0] == {
        "id": "loved",
        "title": "Loved",
        "artist": "A Band",
        "duration": None,
        "thumbnail_url": None,
        "created_by": "Bo",
        "project_id": "loved",
        "project_status": "ready",
    }
    assert ready[1]["thumbnail_url"] == "/static/x.jpg"
    assert ready[2]["duration"] == 181.5


def test_at_most_five_songs_made_here_and_none_on_a_server_of_ones_own(client, monkeypatch, listed):
    listed()
    for n in range(7):
        monkeypatch.setitem(
            main_mod.projects, f"s{n}", _song(f"s{n}", created_by="Bo", created_at=n)
        )

    assert [song["id"] for song in _picks(client, user="Ada")["ready"]] == [
        "s6",
        "s5",
        "s4",
        "s3",
        "s2",
    ]
    assert _picks(client, user="bo")["ready"] == []


def test_a_song_stored_under_two_ids_is_offered_once(client, monkeypatch, listed):
    listed()
    song = _song("deezer-7", created_by="Bo", track_id="deezer-7")
    monkeypatch.setitem(main_mod.projects, "deezer-7", song)
    monkeypatch.setitem(main_mod.projects, "alias", song)

    assert [entry["id"] for entry in _picks(client)["ready"]] == ["deezer-7"]


def test_the_lists_need_a_sign_in(unauth_client):
    assert unauth_client.get("/api/search/picks").status_code == 401
