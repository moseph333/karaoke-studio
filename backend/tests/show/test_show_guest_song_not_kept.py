"""A guest is told when the host did not keep their song. The host turns a sign-up away,
takes a singer off the queue, skips them when their turn comes, or starts a new night: the
song used to vanish from the phone without a word, and its singer waited for a turn that was
not coming. The phone's line now names each such song and why (``gone``), until the phone
signs up again. A song its own singer took back is not one of them."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"


class Night:
    """A host screen and a phone in one room, as the server sees them."""

    def __init__(self, client):
        self.host = client
        opened = client.put(
            "/api/show/night",
            json={
                "host": "bar",
                "rev": 0,
                "title": "Friday",
                "queue": [],
                "signup": {"open": True},
            },
        )
        assert opened.status_code == 200, opened.text
        self.rev = opened.json()["rev"]
        self.phone = TestClient(app)
        self.phone.headers["X-Join-Code"] = opened.json()["signup"]["code"]

    def signs_up(self, singer="Dana", device=PHONE, title="Dancing Queen") -> str:
        body = {"singer": singer, "device": device, "source": {**VIDEO, "title": title}}
        res = self.phone.post("/api/show/signups", json=body)
        assert res.status_code == 200, res.text
        return res.json()["signup"]["id"]

    def takes(self, *ids, away=()):
        res = self.host.post(
            "/api/show/signups/taken", json={"host": "bar", "ids": list(ids), "away": list(away)}
        )
        assert res.status_code == 200, res.text

    def saves(self, queue, **more):
        res = self.host.put(
            "/api/show/night",
            json={"host": "bar", "rev": self.rev, "title": "Friday", "queue": queue, **more},
        )
        assert res.status_code == 200, res.text
        self.rev = res.json()["rev"]

    def adds(self, signup, singer="Dana", status="waiting", title="Dancing Queen"):
        """The host adds a sign-up: it leaves the inbox and joins the saved queue."""
        self.takes(signup)
        self.saves([self.entry(signup, singer, status, title)])

    @staticmethod
    def entry(entry_id, singer="Dana", status="waiting", title="Dancing Queen"):
        return {
            "id": entry_id,
            "singer": singer,
            "status": status,
            "source": {**VIDEO, "title": title},
        }

    def line(self, device=PHONE) -> dict:
        return self.phone.get(f"/api/show/line?device={device}").json()


@pytest.fixture
def night(client) -> Night:
    return Night(client)


def test_a_phone_with_nothing_removed_is_told_nothing(night):
    night.signs_up()

    assert "gone" not in night.line()


def test_a_sign_up_the_host_turned_away_is_said_so(night):
    signup = night.signs_up()

    night.takes(signup, away=[signup])

    line = night.line()
    assert line["pending"] == []
    assert line["gone"] == [{"title": "Dancing Queen", "why": "away"}]


def test_a_sign_up_the_host_added_is_not_one_turned_away(night):
    signup = night.signs_up()

    # Collected, and saved with the queue a moment later: at no point is it "gone"
    night.takes(signup)
    assert "gone" not in night.line()
    night.saves([night.entry(signup)])

    line = night.line()
    assert "gone" not in line
    assert [song["title"] for song in line["waiting"]] == ["Dancing Queen"]


def test_a_singer_the_host_took_off_the_queue_is_told(night):
    signup = night.signs_up()
    night.adds(signup)

    # The X on the singer's row sets them aside
    night.saves([night.entry(signup, status="skipped")])

    assert night.line()["gone"] == [{"title": "Dancing Queen", "why": "off"}]


def test_a_singer_the_host_puts_back_is_no_longer_gone(night):
    signup = night.signs_up()
    night.adds(signup)
    night.saves([night.entry(signup, status="skipped")])

    # Undo, or "Again": they wait once more
    night.saves([night.entry(signup)])

    assert "gone" not in night.line()


def test_a_singer_skipped_when_their_turn_came_is_told_that(night):
    signup = night.signs_up()
    night.adds(signup)
    night.saves([night.entry(signup, status="playing")])

    night.saves([night.entry(signup, status="skipped")])

    assert night.line()["gone"] == [{"title": "Dancing Queen", "why": "skipped"}]


def test_a_song_that_was_sung_is_not_gone(night):
    signup = night.signs_up()
    night.adds(signup)
    night.saves([night.entry(signup, status="playing")])

    night.saves([night.entry(signup, status="done")])

    assert "gone" not in night.line()


def test_a_song_its_own_singer_took_back_is_not_the_hosts_doing(night):
    signup = night.signs_up()
    night.adds(signup)
    taken_back = night.phone.delete(f"/api/show/signups/{signup}?device={PHONE}")
    assert taken_back.status_code == 200, taken_back.text

    # The host screen takes the singer off its queue, as it does for a song taken back
    night.saves([night.entry(signup, status="skipped")])

    assert "gone" not in night.line()


def test_a_new_night_tells_every_phone_what_it_cleared(night):
    queued = night.signs_up()
    night.adds(queued)
    waiting = night.signs_up(title="Jolene")

    night.saves([], new_night=True)

    line = night.line()
    assert line["waiting"] == [] and line["pending"] == []
    assert sorted(line["gone"], key=lambda song: song["title"]) == [
        {"title": "Dancing Queen", "why": "new-night"},
        {"title": "Jolene", "why": "new-night"},
    ]
    assert waiting  # the one nobody had collected is among them


def test_signing_up_again_is_the_answer_and_ends_it(night):
    signup = night.signs_up()
    night.takes(signup, away=[signup])
    assert night.line()["gone"]

    night.signs_up(title="Jolene")

    assert "gone" not in night.line()


def test_another_phone_hears_nothing_of_it(night):
    signup = night.signs_up()
    night.takes(signup, away=[signup])

    assert "gone" not in night.line(OTHER_PHONE)
    # And a phone that names no device is nobody's
    assert "gone" not in night.phone.get("/api/show/line").json()


def test_what_was_not_kept_outlasts_a_restart_of_the_server(night):
    from backend.services import show_night

    signup = night.signs_up()
    night.takes(signup, away=[signup])

    # Read back from the file, as after a restart
    show_night.forget_hosts()

    assert night.line()["gone"] == [{"title": "Dancing Queen", "why": "away"}]


# --- A video that will not play ---------------------------------------------------------------


def test_a_phone_is_told_when_its_queued_video_cannot_be_played(night, monkeypatch):
    """The copy failed while the song waited: only the host's row said so, and the guest
    found out at the microphone."""
    from backend.services import show_videos

    signup = night.signs_up()
    night.adds(signup)
    assert "trouble" not in night.line()["waiting"][0]

    # YouTube will not embed it, and the server could not fetch a copy
    monkeypatch.setattr(show_videos, "_oembed", lambda video_id: (401, {}))
    show_videos.listing(VIDEO["videoId"])
    show_videos._note_failed(VIDEO["videoId"], "That video could not be downloaded.")

    mine = night.line()["waiting"][0]
    assert mine["trouble"] is True
    # Nobody else's phone is told anything about it
    assert "trouble" not in night.line(OTHER_PHONE)["waiting"][0]
