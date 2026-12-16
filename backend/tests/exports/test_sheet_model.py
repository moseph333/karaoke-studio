"""The sheet model (`services/sheet`): what the sheet page draws and the text download
writes. Each test is something a player reading the old sheet ran into."""

import pytest

from backend.services import sheet


def words(text: str, start: float, step: float = 0.5) -> list[dict]:
    return [
        {"word": word, "start_time": start + i * step, "end_time": start + (i + 1) * step}
        for i, word in enumerate(text.split())
    ]


def line(text: str, start: float, end: float, **more) -> dict:
    return {"text": text, "start_time": start, "end_time": end, "words": words(text, start), **more}


def chords(*named: tuple[str, float, float]) -> list[dict]:
    return [{"chord": name, "start": start, "end": end} for name, start, end in named]


def song(lines: list[dict], song_chords: list[dict], **more) -> dict:
    return {
        "id": "s",
        "title": "City Lights",
        "artist": "The Owls",
        "lines": lines,
        "chords": song_chords,
        **more,
    }


def stanza_lines(model: dict) -> list[list[dict]]:
    return [s["lines"] for s in model["sections"] if s["kind"] == "lines"]


def names(word: dict) -> list[str]:
    return [chord["name"] for chord in word["chords"]]


# --- Chords over their words ---------------------------------------------------------------


def test_each_chord_sits_on_the_word_it_starts_on():
    model = sheet.build(
        song(
            [line("Oh I know it now", 10.0, 12.5)],
            chords(("C", 10.0, 11.0), ("F", 11.0, 12.0), ("G", 12.0, 13.0)),
        )
    )

    (only,) = stanza_lines(model)[0]
    assert [(w["text"], names(w)) for w in only["words"]] == [
        ("Oh", ["C"]),
        ("I", []),
        ("know", ["F"]),
        ("it", []),
        ("now", ["G"]),
    ]


def test_a_chord_still_sounding_opens_the_line():
    model = sheet.build(
        song([line("Hello there", 10.0, 11.0)], chords(("Am", 4.0, 10.6), ("F", 10.6, 12.0)))
    )

    first, second = stanza_lines(model)[0][0]["words"]
    assert first["chords"] == [{"name": "Am", "indexes": [0], "carried": True}]
    assert second["chords"] == [{"name": "F", "indexes": [1]}]


def test_a_chord_played_in_the_breath_between_two_lines_ends_the_first():
    """A turnaround: it began after the first line ended and was over before the second
    began, in a pause too short for a break, so it was on no line and nowhere on the
    sheet, where it could not be fixed either."""
    model = sheet.build(
        song(
            [line("first line", 0.0, 4.0), line("second line", 6.5, 10.0)],
            chords(("C", 0.0, 4.5), ("D", 4.5, 6.0), ("G", 6.0, 12.0)),
        )
    )

    first, second = stanza_lines(model)[0]
    assert [(w["text"], names(w)) for w in first["words"]] == [("first", ["C"]), ("line", ["D"])]
    assert first["words"][1]["chords"] == [{"name": "D", "indexes": [1]}]
    assert [(w["text"], names(w)) for w in second["words"]] == [("second", ["G"]), ("line", [])]


def test_a_chord_before_singing_that_starts_too_soon_for_an_intro_opens_the_first_line():
    model = sheet.build(
        song([line("sung at once", 3.0, 6.0)], chords(("C", 0.0, 2.0), ("G", 2.0, 7.0)))
    )

    assert [s["kind"] for s in model["sections"]] == ["lines"]
    opening = stanza_lines(model)[0][0]["words"][0]
    assert opening["chords"] == [
        {"name": "C", "indexes": [0]},
        {"name": "G", "indexes": [1], "carried": True},
    ]


def test_a_chord_after_the_last_line_in_an_ending_too_short_for_an_outro_ends_that_line():
    model = sheet.build(
        song(
            [line("the last line", 0.0, 4.0)],
            chords(("C", 0.0, 4.5), ("F", 4.5, 5.5), ("G", 5.5, 7.0)),
            duration=7.0,
        )
    )

    assert [s["kind"] for s in model["sections"]] == ["lines"]
    assert names(stanza_lines(model)[0][0]["words"][-1]) == ["F", "G"]


def test_every_chord_of_a_song_with_lyrics_is_somewhere_on_the_sheet():
    """Whatever the pauses are, a chord that is on no line and in no passage cannot be
    read, and cannot be pressed to fix it."""
    lines = [
        line("one two", 3.0, 5.0),
        line("three four", 7.5, 9.0),
        line("five six", 13.0, 15.0),
        line("seven eight", 30.0, 32.0),
    ]
    stored = chords(
        ("C", 0.0, 1.0),
        ("D", 1.0, 2.5),
        ("Em", 2.5, 5.2),
        ("F", 5.2, 6.4),
        ("G", 6.4, 7.2),
        ("Am", 7.2, 9.5),
        ("Bm", 9.5, 11.0),
        ("C", 11.0, 12.5),
        ("D", 12.5, 15.5),
        ("Em", 15.5, 22.0),
        ("F", 22.0, 31.0),
        ("G", 32.2, 33.0),
        ("Am", 33.0, 34.0),
    )

    model = sheet.build(song(lines, stored, duration=34.0), mode="full")

    seen: list[int] = []
    for section in model["sections"]:
        if section["kind"] == "lines":
            for ln in section["lines"]:
                seen += [i for w in ln["words"] for c in w["chords"] for i in c["indexes"]]
        else:
            seen += [i for c in section["chords"] for i in c["indexes"]]
    assert sorted(set(seen)) == list(range(len(stored)))


def test_a_line_without_word_times_spreads_its_words():
    plain = {"text": "one two three four", "start_time": 0.0, "end_time": 4.0}
    model = sheet.build(song([plain], chords(("C", 0.0, 2.1), ("G", 2.1, 4.0))))

    assert [(w["text"], names(w)) for w in stanza_lines(model)[0][0]["words"]] == [
        ("one", ["C"]),
        ("two", []),
        ("three", ["G"]),
        ("four", []),
    ]


def test_word_times_of_other_words_are_not_used_and_no_word_is_lost():
    """Five timed words for a line that now has eight: the text is what is sung."""
    edited = {
        "text": "This is the line as it was edited later",
        "start_time": 0.0,
        "end_time": 9.0,
        "words": words("This is the line before", 0.0),
    }
    model = sheet.build(song([edited], chords(("C", 0.0, 4.6), ("G", 4.6, 9.0))))

    found = stanza_lines(model)[0][0]["words"]
    assert [w["text"] for w in found] == edited["text"].split()
    assert [w["start"] for w in found] == [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0]
    assert names(found[5]) == ["G"]


def test_every_chord_says_which_stored_chords_it_stands_for():
    stored = chords(
        ("N", 0.0, 1.0), ("C", 1.0, 2.0), ("N", 2.0, 2.4), ("C", 2.4, 3.0), ("G", 3.0, 4.0)
    )
    model = sheet.build(
        song([line("la la la la", 1.0, 4.0, words=words("la la la la", 1.0, 0.75))], stored)
    )

    entries = [c for w in stanza_lines(model)[0][0]["words"] for c in w["chords"]]
    # The two C's with a breath of "no chord" between them are one chord on the sheet
    assert entries == [{"name": "C", "indexes": [1, 3]}, {"name": "G", "indexes": [4]}]


# --- Plain and full chords ----------------------------------------------------------------


def test_plain_chords_take_the_detectors_sevenths_off():
    stored = chords(("Cmaj7", 0.0, 1.0), ("C", 1.0, 2.0), ("Am7", 2.0, 3.0), ("G7", 3.0, 4.0))
    lines = [line("one two three four", 0.0, 4.0, words=words("one two three four", 0.0, 1.0))]

    plain = sheet.build(song(lines, stored))
    full = sheet.build(song(lines, stored), mode="full")

    assert [names(w) for w in stanza_lines(plain)[0][0]["words"]] == [["C"], [], ["Am"], ["G"]]
    assert [names(w) for w in stanza_lines(full)[0][0]["words"]] == [
        ["Cmaj7"],
        ["C"],
        ["Am7"],
        ["G7"],
    ]


@pytest.mark.parametrize(
    "chord, plain",
    [
        ("Cmaj7", "C"),
        ("C7", "C"),
        ("Am7", "Am"),
        ("Bb7", "Bb"),
        # Somebody typed these: they stay
        ("Csus4", "Csus4"),
        ("Cdim", "Cdim"),
        ("Cadd9", "Cadd9"),
        ("C7/E", "C7/E"),
        ("Cm7b5", "Cm7b5"),
        ("N", "N"),
        ("solo", "solo"),
    ],
)
def test_only_the_three_detected_sevenths_are_made_plain(chord, plain):
    assert sheet.plain_chord(chord) == plain


def test_lyrics_only_has_no_chords_and_still_marks_a_break():
    model = sheet.build(
        song(
            [line("first", 5.0, 6.0), line("second", 20.0, 21.0)],
            chords(("C", 0.0, 30.0)),
            duration=30.0,
        ),
        mode="none",
    )

    assert [s["kind"] for s in model["sections"]] == ["lines", "break", "lines"]
    assert all(
        not w["chords"] for stanza in stanza_lines(model) for ln in stanza for w in ln["words"]
    )
    assert model["capo_suggestion"] is None


# --- Sections -----------------------------------------------------------------------------


def test_a_breath_between_lines_is_not_a_break():
    model = sheet.build(
        song(
            [line("first line", 10.0, 12.0), line("second line", 14.5, 16.0)],
            chords(("C", 8.0, 13.0), ("F", 13.0, 14.0), ("G", 14.0, 17.0)),
        )
    )

    assert [s["kind"] for s in model["sections"] if s["kind"] != "intro"] == ["lines"]


def test_a_pause_of_three_seconds_starts_a_new_stanza():
    model = sheet.build(
        song(
            [line("a", 10.0, 11.0), line("b", 11.5, 12.5), line("c", 16.0, 17.0)],
            chords(("C", 0.0, 20.0)),
        )
    )

    assert [[ln["text"] for ln in stanza] for stanza in stanza_lines(model)] == [["a", "b"], ["c"]]


def test_a_break_lists_every_chord_played_through_it():
    """The old sheet listed only chords lying wholly inside the gap, so a solo over held
    chords was a bare "[Instrumental]" or nothing."""
    model = sheet.build(
        song(
            [line("before", 3.0, 5.0), line("after", 25.0, 27.0)],
            chords(("G", 4.0, 9.0), ("Am", 9.0, 14.0), ("F", 14.0, 26.0)),
        )
    )

    (gap,) = [s for s in model["sections"] if s["kind"] == "break"]
    assert [c["name"] for c in gap["chords"]] == ["G", "Am", "F"]
    assert gap["seconds"] == 20


def test_the_music_before_and_after_the_singing_is_the_intro_and_the_outro():
    model = sheet.build(
        song(
            [line("sung", 12.0, 14.0)],
            chords(("C", 0.0, 6.0), ("G", 6.0, 13.0), ("F", 13.0, 20.0), ("C", 20.0, 30.0)),
            duration=30.0,
        )
    )

    kinds = [s["kind"] for s in model["sections"]]
    assert kinds == ["intro", "lines", "outro"]
    assert [c["name"] for c in model["sections"][0]["chords"]] == ["C", "G"]
    assert [c["name"] for c in model["sections"][2]["chords"]] == ["F", "C"]


def test_a_song_that_starts_singing_at_once_has_no_intro():
    model = sheet.build(song([line("sung", 1.0, 3.0)], chords(("C", 0.0, 4.0)), duration=4.0))

    assert [s["kind"] for s in model["sections"]] == ["lines"]


def test_a_long_run_of_lines_is_split_at_its_longest_pause():
    lines = [line(f"line {i}", i * 3.0, i * 3.0 + 2.5) for i in range(12)]
    lines[6]["start_time"] = 19.5  # a pause of 2 s before the seventh line, 0.5 s elsewhere
    model = sheet.build(song(lines, []))

    assert [len(stanza) for stanza in stanza_lines(model)] == [6, 6]


def test_chords_without_lyrics_are_written_in_rows():
    stored = chords(*[(name, i * 2.0, i * 2.0 + 2.0) for i, name in enumerate("CGAFCGAFCG")])
    stored[2]["chord"] = "Am"
    model = sheet.build(song([], stored))

    assert [s["kind"] for s in model["sections"]] == ["chords", "chords"]
    assert len(model["sections"][0]["chords"]) == 8


# --- Parts, romaji, the key ---------------------------------------------------------------


def test_a_duet_names_whoever_sings_when_the_singer_changes():
    lines = [
        line("mine", 0.0, 1.0, singer="singer1"),
        line("mine too", 1.2, 2.0, singer="singer1"),
        line("yours", 2.2, 3.0, singer="singer2"),
        line("ours", 3.2, 4.0, singer="both"),
    ]
    model = sheet.build(song(lines, [], part_names={"singer2": "Sam"}))

    assert [ln.get("part") for ln in stanza_lines(model)[0]] == ["Singer 1", None, "Sam", "Both"]


def test_a_song_for_one_singer_names_nobody():
    model = sheet.build(song([line("alone", 0.0, 1.0), line("still alone", 1.2, 2.0)], []))

    assert all("part" not in ln for ln in stanza_lines(model)[0])


def test_romaji_is_kept_under_its_line():
    model = sheet.build(song([line("街 の 灯り", 0.0, 2.0, romaji="machi no akari")], []))

    assert stanza_lines(model)[0][0]["romaji"] == "machi no akari"


def test_the_sheet_is_written_in_the_key_it_is_moved_to():
    lines = [line("la la la la", 0.0, 4.0, words=words("la la la la", 0.0, 1.0))]
    stored = chords(("C", 0.0, 1.0), ("G", 1.0, 2.0), ("Am", 2.0, 3.0), ("F", 3.0, 4.0))

    model = sheet.build(song(lines, stored), semitones=3)

    assert model["key"] == {"name": "Eb Major", "own": "C Major", "source": "chords", "sure": True}
    assert [names(w) for w in stanza_lines(model)[0][0]["words"]] == [
        ["Eb"],
        ["Bb"],
        ["Cm"],
        ["Ab"],
    ]


def test_a_capo_writes_the_shapes_the_hands_play():
    lines = [line("la la la la", 0.0, 4.0, words=words("la la la la", 0.0, 1.0))]
    stored = chords(("D#", 0.0, 1.0), ("A#", 1.0, 2.0), ("Cm", 2.0, 3.0), ("G#", 3.0, 4.0))

    model = sheet.build(song(lines, stored), capo=3)

    assert model["key"]["name"] == "Eb Major"
    assert model["key"]["shapes"] == "C Major"
    assert [names(w) for w in stanza_lines(model)[0][0]["words"]] == [["C"], ["G"], ["Am"], ["F"]]


def test_a_capo_on_a_sheet_moved_down_still_writes_the_shapes():
    """Six down with a capo on the seventh fret is thirteen semitones below the song: the
    header said "play in B major" over the song's own C, G, Am and F."""
    lines = [line("la la la la", 0.0, 4.0, words=words("la la la la", 0.0, 1.0))]
    stored = chords(("C", 0.0, 1.0), ("G", 1.0, 2.0), ("Am", 2.0, 3.0), ("F", 3.0, 4.0))

    model = sheet.build(song(lines, stored), semitones=-6, capo=7)

    assert model["key"]["shapes"] == "B Major"
    assert [names(w) for w in stanza_lines(model)[0][0]["words"]] == [
        ["B"],
        ["F#"],
        ["G#m"],
        ["E"],
    ]


def test_a_capo_is_suggested_for_a_sheet_moved_far_down():
    """Moved an octave down, every capo is more than an octave below the song, and the
    suggestion counted the song's own names as the shapes."""
    in_e_flat = chords(("D#", 0.0, 4.0), ("A#", 4.0, 8.0), ("Cm", 8.0, 12.0), ("G#", 12.0, 16.0))

    suggestion = sheet.build(song([], in_e_flat), semitones=-12)["capo_suggestion"]

    assert suggestion == {"capo": 3, "key": "C Major", "chords": ["C", "G", "Am", "F"]}


def test_a_capo_is_suggested_where_it_gives_open_shapes():
    in_e_flat = chords(("D#", 0.0, 4.0), ("A#", 4.0, 8.0), ("Cm", 8.0, 12.0), ("G#", 12.0, 16.0))
    in_c = chords(("C", 0.0, 4.0), ("G", 4.0, 8.0), ("Am", 8.0, 12.0), ("F", 12.0, 16.0))

    suggestion = sheet.build(song([], in_e_flat))["capo_suggestion"]

    assert suggestion == {"capo": 3, "key": "C Major", "chords": ["C", "G", "Am", "F"]}
    # C, G, Am and F need no capo
    assert sheet.build(song([], in_c))["capo_suggestion"] is None


def test_a_song_without_a_key_has_none_and_keeps_its_chord_names():
    model = sheet.build(song([line("la", 0.0, 1.0)], []))

    assert model["key"] is None
    assert model["has_chords"] is False


# --- The text download --------------------------------------------------------------------


def test_chord_names_never_run_together():
    """'C#mF#     G#7A' on the old sheet: a chord that ends where the next begins."""
    text = "Oh I know it now"
    timed = [
        {"word": "Oh", "start_time": 0.0},
        {"word": "I", "start_time": 1.0},
        {"word": "know", "start_time": 2.0},
        {"word": "it", "start_time": 3.0},
        {"word": "now", "start_time": 4.0},
    ]
    stored = chords(("C#m", 0.0, 1.0), ("F#", 1.0, 3.0), ("G#7", 3.0, 4.0), ("A", 4.0, 5.0))
    model = sheet.build(
        song(
            [{"text": text, "start_time": 0.0, "end_time": 5.0, "words": timed}],
            stored,
            chosen_key="E Major",
        ),
        mode="full",
    )

    out = sheet.as_text(model).splitlines()
    chord_row = next(row for row in out if row.startswith("C#m"))
    assert chord_row.split() == ["C#m", "F#", "G#7", "A"]
    word_row = out[out.index(chord_row) + 1]
    # Each chord starts over the first letter of its word
    for chord, word in (("C#m", "Oh"), ("F#", "I"), ("G#7", "it"), ("A", "now")):
        assert chord_row.index(chord) == word_row.rindex(word)


def test_the_text_has_no_time_tags_and_no_markup():
    model = sheet.build(
        song(
            [line("first line", 10.0, 12.0), line("second line", 30.0, 32.0)],
            chords(("C", 0.0, 20.0), ("G", 20.0, 40.0)),
            duration=40.0,
        )
    )

    text = sheet.as_text(model)

    assert text.splitlines()[:3] == ["City Lights", "The Owls", "Key: C major (not sure)."]
    for forbidden in ("[00:", "```", "**", "# ", "[Instrumental]", "Pitch Shift", "Standard"):
        assert forbidden not in text
    assert "Intro: C" in text
    assert "Break: C  G" in text
    assert "Outro: G" in text


@pytest.mark.parametrize(
    "semitones, capo, said",
    [
        (0, 0, "Key: C major."),
        (3, 0, "Key: E flat major (3 semitones up from C major)."),
        (-1, 0, "Key: B major (1 semitone down from C major)."),
        (3, 3, "Key: E flat major (3 semitones up from C major). Capo 3, play in C major."),
        (0, 2, "Key: C major. Capo 2, play in B flat major."),
    ],
)
def test_the_key_line_says_the_key_the_move_and_the_capo_in_words(semitones, capo, said):
    stored = chords(("C", 0.0, 4.0), ("F", 4.0, 8.0), ("G", 8.0, 12.0), ("Am", 12.0, 16.0))
    model = sheet.build(song([], stored), semitones=semitones, capo=capo)

    assert sheet.key_line(model) == said


def test_a_song_whose_key_is_not_known_says_only_how_far_it_is_moved():
    lyrics_only = song([line("la", 0.0, 1.0)], [])

    assert sheet.key_line(sheet.build(lyrics_only)) is None
    assert sheet.key_line(sheet.build(lyrics_only, semitones=-2)) == "Moved 2 semitones down."


def test_an_unknown_mode_is_refused():
    with pytest.raises(ValueError):
        sheet.build(song([], []), mode="jazz")
