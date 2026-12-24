"""Pasted [mm:ss:xx] time tags are read as timing, the same as [mm:ss.xx]."""

from backend.services.lyrics import LyricsService


def test_colon_centiseconds_are_lrc():
    assert LyricsService.is_lrc("[01:23:45] First line") is True
    assert LyricsService.is_lrc("[00:04:20] First line") is True


def test_colon_centiseconds_are_parsed_as_timing():
    lines = LyricsService.parse_lrc("[00:04:20] First line\n[00:08:50] Second line\n")
    assert [line["text"] for line in lines] == ["First line", "Second line"]
    assert lines[0]["start_time"] == 4.2
    assert lines[1]["start_time"] == 8.5


def test_colon_word_tags_are_parsed():
    lines = LyricsService.parse_lrc("[00:04:20] <00:04:20> First <00:05:00> line\n")
    assert lines[0]["words"][0]["word"] == "First"
    assert lines[0]["words"][0]["start_time"] == 4.2
