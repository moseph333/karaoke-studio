"""The last-resort lyric search keeps a hit only when it looks like this song."""

from backend.services.lyrics import LyricsService


def _no_lrclib(monkeypatch):
    monkeypatch.setattr(LyricsService, "_fetch_from_lrclib", lambda *args, **kwargs: None)


def test_last_resort_keeps_lyrics_that_match_the_song(monkeypatch):
    import backend.services.lyrics as lyrics_mod

    _no_lrclib(monkeypatch)
    monkeypatch.setattr(
        lyrics_mod.syncedlyrics,
        "search",
        lambda query: (
            "[ti:Song Title]\n[ar:Artist Name]\n[00:01.00] Hello there\n[00:03.00] Second line\n"
        ),
    )
    res = LyricsService().fetch_lyrics("Song Title", "Artist Name", duration=120)
    assert res["source"] == "syncedlyrics"
    assert [line["text"] for line in res["lines"]] == ["Hello there", "Second line"]


def test_last_resort_rejects_another_songs_lyrics(monkeypatch):
    import backend.services.lyrics as lyrics_mod

    _no_lrclib(monkeypatch)
    monkeypatch.setattr(
        lyrics_mod.syncedlyrics,
        "search",
        lambda query: "[ti:Completely Different]\n[ar:Other Band]\n[00:01.00] Unrelated words\n",
    )
    res = LyricsService().fetch_lyrics("Song Title", "Artist Name", duration=120)
    assert res["source"] == "none"
    assert res["lines"] == []


def test_last_resort_rejects_lyrics_that_run_past_the_song(monkeypatch):
    import backend.services.lyrics as lyrics_mod

    _no_lrclib(monkeypatch)
    monkeypatch.setattr(
        lyrics_mod.syncedlyrics,
        "search",
        lambda query: "[00:01.00] Hello\n[03:30.00] Still going\n",
    )
    res = LyricsService().fetch_lyrics("Song Title", "Artist Name", duration=90)
    assert res["source"] == "none"


def test_an_instrumental_is_not_given_another_songs_lyrics(monkeypatch):
    import backend.services.lyrics as lyrics_mod

    _no_lrclib(monkeypatch)
    monkeypatch.setattr(
        lyrics_mod.syncedlyrics,
        "search",
        lambda query: "[ti:Song Title]\n[ar:Artist Name]\n[00:01.00] These are sung words\n",
    )
    res = LyricsService().fetch_lyrics("Song Title (Instrumental)", "Artist Name", duration=120)
    assert res["source"] == "none"
    assert res["lines"] == []
