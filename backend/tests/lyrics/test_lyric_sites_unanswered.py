"""A lyric site that did not answer is told apart from a song with no lyrics.

LRCLIB down, slow or limiting requests, and a song nobody has transcribed, both came back
as ``source: "none"``. The song then got lyrics written by ear, or none, and its check-up
said no listing matched its title, which sent people to respell a song whose lyrics exist."""

from unittest.mock import MagicMock, patch

import pytest
import requests

import backend.main as main_mod
from backend import config, pipeline
from backend.main import projects
from backend.project_store import find_project, save_projects
from backend.services import lyrics as lyrics_mod
from backend.services.lyric_sync import SyncResult
from backend.services.lyrics import LyricsService
from backend.services.voice_parts import VoiceParts

LRC = "\n".join(f"[00:{10 + 4 * i:02d}.00]Line number {i} of the song" for i in range(12))
FOUND = {
    "id": 7,
    "trackName": "Song",
    "artistName": "Singer",
    "duration": 60.0,
    "syncedLyrics": LRC,
    "plainLyrics": "",
}


def _answers(status=404, payload=None, error=None):
    """requests.get for LRCLIB: every request gets this answer, or raises ``error``."""
    seen = []

    def fake(url, params=None, timeout=None, headers=None):
        seen.append({"url": url, "headers": headers})
        if error is not None:
            raise error
        response = MagicMock()
        response.status_code = status
        response.json.return_value = payload
        return response

    fake.seen = seen
    return fake


@pytest.fixture
def no_other_sites(monkeypatch):
    monkeypatch.setattr(lyrics_mod.syncedlyrics, "search", lambda *a, **k: None)


def _fetch(get):
    with patch("requests.get", side_effect=get):
        return LyricsService().fetch_lyrics("Song", "Singer", 60.0)


def test_a_song_nobody_transcribed_has_no_lyrics_and_nothing_else_to_say(no_other_sites):
    result = _fetch(_answers(status=404))

    assert result["source"] == "none"
    assert "unanswered" not in result


def _unreadable(url, params=None, timeout=None, headers=None):
    """A 200 whose body is not JSON: a proxy's error page."""
    response = MagicMock()
    response.status_code = 200
    response.json.side_effect = ValueError("not JSON")
    return response


@pytest.mark.parametrize(
    "get",
    [
        _answers(error=requests.Timeout("Read timed out")),
        _answers(error=requests.ConnectionError("Name or service not known")),
        _answers(status=429),
        _answers(status=503),
        _unreadable,
    ],
    ids=["a timeout", "no connection", "too many requests", "a server error", "not an answer"],
)
def test_lrclib_not_answering_is_said_with_the_empty_result(no_other_sites, get):
    result = _fetch(get)

    assert result["source"] == "none" and result["lines"] == []
    assert result["unanswered"] == ["lrclib"]


def test_the_other_sites_not_answering_is_said_too(monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("the page changed")

    monkeypatch.setattr(lyrics_mod.syncedlyrics, "search", broken)

    result = _fetch(_answers(status=404))

    assert result["unanswered"] == ["syncedlyrics"]


def test_lyrics_that_were_found_say_nothing_of_a_site_that_was_slow(monkeypatch):
    calls = []

    def flaky(url, params=None, timeout=None, headers=None):
        calls.append(url)
        if len(calls) == 1:
            raise requests.Timeout("Read timed out")
        response = MagicMock()
        response.status_code = 200
        response.json.return_value = FOUND if url.endswith("/get") else [FOUND]
        return response

    result = _fetch(flaky)

    assert result["source"].startswith("lrclib") and result["lines"]
    assert "unanswered" not in result


def test_sites_that_did_not_answer_are_asked_once_more(no_other_sites, monkeypatch):
    """LRCLIB is often back a few seconds after a timeout, and the lookup runs beside the
    separation: the first silence used to decide the song's lyrics."""
    rounds = []
    waited = []
    monkeypatch.setattr(lyrics_mod, "ANOTHER_ROUND_AFTER_SEC", 3.0)
    monkeypatch.setattr(lyrics_mod.time, "sleep", waited.append)

    def back_on_the_second_round(url, params=None, timeout=None, headers=None):
        if not waited:
            rounds.append("silent")
            raise requests.Timeout("Read timed out")
        rounds.append("answered")
        response = MagicMock()
        response.status_code = 200
        response.json.return_value = FOUND if url.endswith("/get") else [FOUND]
        return response

    result = _fetch(back_on_the_second_round)

    assert waited == [3.0]
    assert result["source"].startswith("lrclib") and result["lines"]
    assert "unanswered" not in result
    assert "silent" in rounds and rounds[-1] == "answered"


def test_a_second_silence_stands_and_there_is_no_third_round(no_other_sites):
    get = _answers(status=503)
    result = _fetch(get)
    one_round = len(get.seen) // 2

    assert result["unanswered"] == ["lrclib"]
    assert one_round >= 1 and len(get.seen) == 2 * one_round


def test_a_song_without_lyrics_is_asked_about_once(no_other_sites):
    silent, answered = _answers(status=503), _answers(status=404)
    _fetch(silent)
    _fetch(answered)

    assert len(silent.seen) == 2 * len(answered.seen)


def test_the_second_round_can_say_there_are_no_lyrics_after_all(no_other_sites, monkeypatch):
    asked = []

    def silent_then_not_found(url, params=None, timeout=None, headers=None):
        asked.append(url)
        response = MagicMock()
        response.status_code = 503 if len(asked) == 1 else 404
        return response

    result = _fetch(silent_then_not_found)

    assert result["source"] == "none"
    assert "unanswered" not in result


def test_one_lookups_silence_is_not_the_next_ones(no_other_sites):
    assert _fetch(_answers(status=503))["unanswered"] == ["lrclib"]
    assert "unanswered" not in _fetch(_answers(status=404))


def test_requests_to_lrclib_say_which_program_asks(no_other_sites):
    get = _answers(status=404)
    _fetch(get)

    assert get.seen
    # Read now, not when this file was imported: another test may reload the config
    agent = f"KaraokeStudio/{config.APP_VERSION.lstrip('v')}"
    assert all(call["headers"] == {"User-Agent": agent} for call in get.seen)
    # The app and its version, and nothing about who runs it
    assert "@" not in agent and "http" not in agent


# --- on the song


@pytest.fixture
def song(monkeypatch, tmp_path):
    stems = {}
    for name in ("vocals", "instrumental"):
        path = tmp_path / f"{name}.wav"
        path.write_bytes(b"RIFF" + b"\0" * 64)
        stems[f"{name}_path"] = str(path)
    monkeypatch.setattr(
        main_mod.downloader,
        "extract_info_and_download",
        lambda url, progress_hook=None: {
            "id": url,
            "title": "Song",
            "artist": "Singer",
            "duration": 60.0,
            "audio_path": str(tmp_path / "song.wav"),
        },
    )
    monkeypatch.setattr(main_mod.separator, "separate_stems", lambda **kw: dict(stems))
    monkeypatch.setattr(
        pipeline,
        "sync_lyrics",
        lambda vocals, lines, **kw: SyncResult(lines=lines, report={}, lyric_timing="line"),
    )
    monkeypatch.setattr(pipeline, "analyze_project_stems", lambda *a, **k: [])
    monkeypatch.setattr(pipeline, "hear_voice_parts", lambda path, lines: VoiceParts(False))
    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", lambda **kw: "master.wav")
    projects["silent"] = {
        "id": "silent",
        "status": "queued",
        "separation_quality": "fast",
        "title": "Song",
        "artist": "Singer",
    }
    save_projects()
    yield "silent"
    projects.pop("silent", None)


def _make(song, monkeypatch, answer):
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", lambda *a, **k: answer)
    pipeline.run_pipeline(song, song)
    proj = find_project(song)
    assert proj["status"] == "ready", proj.get("error")
    return proj


NONE = {"source": "none", "synced": False, "plain_lyrics": "", "lrc": "", "lines": []}


def test_the_song_keeps_which_sites_did_not_answer(song, monkeypatch):
    proj = _make(song, monkeypatch, {**NONE, "unanswered": ["lrclib", "syncedlyrics"]})

    assert proj["lyric_source"] == "none"
    assert proj["lyrics_unanswered"] == ["lrclib", "syncedlyrics"]


def test_a_song_without_lyrics_anywhere_has_no_such_note(song, monkeypatch):
    assert "lyrics_unanswered" not in _make(song, monkeypatch, dict(NONE))


def test_a_retry_that_finds_the_lyrics_takes_the_note_off(song, monkeypatch):
    _make(song, monkeypatch, {**NONE, "unanswered": ["lrclib"]})
    projects[song]["status"] = "queued"

    found = {"source": "lrclib", "synced": True, "lines": [{"text": "la", "start_time": 1.0}]}
    proj = _make(song, monkeypatch, found)

    assert proj["lyric_source"] == "lrclib"
    assert "lyrics_unanswered" not in proj


def test_finding_lyrics_again_says_the_sites_did_not_answer(client, song, monkeypatch):
    proj = _make(song, monkeypatch, {**NONE, "unanswered": ["lrclib"]})
    assert proj["status"] == "ready"

    res = client.post(f"/api/project/{song}/realign-lyrics", json={"fetch_lrclib": True})

    assert res.status_code == 503
    assert res.json()["detail"] == lyrics_mod.SITES_SILENT_DETAIL


def test_finding_no_lyrics_again_still_says_there_are_none(client, song, monkeypatch):
    _make(song, monkeypatch, dict(NONE))

    res = client.post(f"/api/project/{song}/realign-lyrics", json={"fetch_lrclib": True})

    assert res.status_code == 400
    assert "No lyric lines found" in res.json()["detail"]


# --- the lyric picker's search


def _candidates(client, song, get):
    with patch("requests.get", side_effect=get):
        return client.get(f"/api/project/{song}/lyrics/candidates")


def test_a_search_the_site_did_not_answer_is_not_an_empty_list(client, song):
    """The picker said "No lyric candidates found" for a site that was down."""
    res = _candidates(client, song, _answers(status=503))

    assert res.status_code == 503
    assert res.json()["detail"] == lyrics_mod.SEARCH_SILENT_DETAIL


def test_a_search_that_finds_nothing_is_still_an_empty_list(client, song):
    res = _candidates(client, song, _answers(status=200, payload=[]))

    assert res.status_code == 200
    assert res.json() == []


def test_a_search_answered_on_its_second_question_lists_what_it_found(client, song):
    asked = []

    def slow_then_found(url, params=None, timeout=None, headers=None):
        asked.append(params)
        if len(asked) == 1:
            raise requests.Timeout("Read timed out")
        response = MagicMock()
        response.status_code = 200
        response.json.return_value = [FOUND]
        return response

    res = _candidates(client, song, slow_then_found)

    assert res.status_code == 200
    assert [cand["id"] for cand in res.json()] == [7]
