"""Choosing a new song's lyrics by ear (backend.services.lyric_choice): another listing is
taken only when it clearly matches what was heard sung, and the report says how well the
song's lines match. The listings are real ones; what was "heard" is the fuller listing sung
with every seventh word misheard."""

import copy

import pytest

from backend.services import alignment_config, lyric_choice
from backend.services.lyrics import LyricsService
from backend.tests.helpers.heard import heard_from_lines, heard_phrase, keep_heard, transcript
from backend.tests.helpers.lrclib_listings import (
    LASER_SHARKS_ALL_CAPS,
    LASER_SHARKS_CLEAN,
    METAPHYSICAL,
    METAPHYSICAL_NETEASE,
    as_lyric_data,
)

HOOK_ONCE = as_lyric_data(METAPHYSICAL)
FULLER = as_lyric_data(METAPHYSICAL_NETEASE, "netease")
OTHER_SONG = as_lyric_data(LASER_SHARKS_CLEAN, "lrclib_search")
SUNG = heard_from_lines(LyricsService.parse_lrc(METAPHYSICAL_NETEASE), mishear_every=7)


class Listings:
    """Stands in for the lyric service: answers the song's other listings and counts."""

    def __init__(self, *others, error=None):
        self.others, self.error, self.asked = list(others), error, []

    def other_listings(self, title, artist, duration=None):
        self.asked.append((title, artist, duration))
        if self.error:
            raise self.error
        return copy.deepcopy(self.others)


def choose(service, vocals, lyric_data):
    return lyric_choice.choose(service, vocals, lyric_data, "Metaphysical", "HBMS", 206.0)


@pytest.fixture
def vocals(tmp_path):
    return keep_heard(tmp_path / "vocals.wav", SUNG)


def test_the_listing_that_writes_out_what_is_sung_replaces_the_one_that_does_not(vocals):
    service = Listings(HOOK_ONCE, OTHER_SONG, FULLER)
    chosen, choice = choose(service, vocals, HOOK_ONCE)
    assert chosen["source"] == "netease" and chosen["lines"] == FULLER["lines"]
    # The lookup's own listing among the others is not counted twice
    assert choice["tried"] == 3
    assert choice["switched_from"]["source"] == "lrclib"
    assert choice["switched_from"]["source_id"] == METAPHYSICAL["id"]
    assert 0.2 <= choice["switched_from"]["match"] <= 0.45
    assert service.asked == [("Metaphysical", "HBMS", 206.0)]


def test_a_listing_that_matches_is_kept_whatever_else_is_listed(vocals):
    service = Listings(HOOK_ONCE, OTHER_SONG)
    chosen, choice = choose(service, vocals, FULLER)
    assert chosen is FULLER
    assert choice == {"tried": 3}


def test_a_listing_that_matches_nearly_word_for_word_is_not_compared_at_all(tmp_path):
    exact = heard_from_lines(LyricsService.parse_lrc(METAPHYSICAL_NETEASE))
    service = Listings(HOOK_ONCE)
    chosen, choice = choose(service, keep_heard(tmp_path / "v.wav", exact), FULLER)
    assert chosen is FULLER and choice == {"tried": 1}
    assert service.asked == []


def test_pasted_lyrics_are_never_swapped(vocals):
    service = Listings(FULLER)
    pasted = {**HOOK_ONCE, "source": "custom"}
    chosen, choice = choose(service, vocals, pasted)
    assert chosen is pasted and choice == {"tried": 1}
    assert service.asked == []


def test_a_better_match_must_be_clearly_better(vocals, monkeypatch):
    monkeypatch.setattr(lyric_choice, "SWITCH_GAIN", 0.9)
    chosen, choice = choose(Listings(FULLER), vocals, HOOK_ONCE)
    assert chosen is HOOK_ONCE and choice == {"tried": 2}


def test_another_songs_listing_is_not_taken_however_bad_the_lookups_is(tmp_path):
    # Somebody sings something no listing holds: the lookup's choice stands
    sung = transcript(
        *[
            heard_phrase("la la la something else entirely sung here", t, t + 3)
            for t in range(0, 60, 4)
        ]
    )
    vocals = keep_heard(tmp_path / "v.wav", sung)
    chosen, choice = choose(Listings(FULLER, OTHER_SONG), vocals, HOOK_ONCE)
    assert chosen is HOOK_ONCE and choice == {"tried": 3}


def test_of_listings_that_match_equally_the_lookups_first_is_taken(vocals):
    nearly = {**FULLER, "source": "lrclib_search", "lines": FULLER["lines"][:-1]}
    chosen, _ = choose(Listings(nearly, FULLER), vocals, HOOK_ONCE)
    assert chosen["source"] == "lrclib_search"
    chosen, _ = choose(Listings(FULLER, nearly), vocals, HOOK_ONCE)
    assert chosen["source"] == "netease"


@pytest.mark.parametrize(("engine", "taken"), [("ctc", True), ("dsp", False)])
def test_lyrics_without_timing_replace_timed_ones_only_where_the_neural_aligner_runs(
    vocals, monkeypatch, engine, taken
):
    monkeypatch.setattr(alignment_config, "effective_engine", lambda *a: (engine, None))
    plain = {**FULLER, "synced": False, "lrc": ""}
    chosen, choice = choose(Listings(plain), vocals, HOOK_ONCE)
    assert (chosen["source"] == "netease") is taken
    assert choice["tried"] == (2 if taken else 1)
    # Plain lyrics the lookup itself chose are replaced either way
    chosen, _ = choose(Listings(plain), vocals, {**HOOK_ONCE, "synced": False})
    assert chosen["source"] == "netease"


def test_nothing_is_chosen_without_a_transcript_or_with_the_check_off(
    vocals, tmp_path, monkeypatch
):
    unheard = tmp_path / "unheard.wav"
    unheard.write_bytes(b"RIFF-nobody-listened")
    service = Listings(FULLER)
    assert choose(service, str(unheard), HOOK_ONCE) == (HOOK_ONCE, None)
    assert not lyric_choice.was_heard(str(unheard))
    assert lyric_choice.was_heard(vocals)
    monkeypatch.setenv("LYRIC_CHECK", "0")
    assert not lyric_choice.was_heard(vocals)
    assert choose(service, vocals, HOOK_ONCE) == (HOOK_ONCE, None)
    assert lyric_choice.heard_check(vocals, HOOK_ONCE["lines"]) is None
    assert service.asked == []


def test_a_few_heard_words_decide_nothing(tmp_path):
    sung = transcript(heard_phrase("It's a good day", 40.0, 43.0))
    vocals = keep_heard(tmp_path / "v.wav", sung)
    assert choose(Listings(FULLER), vocals, HOOK_ONCE) == (HOOK_ONCE, None)
    assert lyric_choice.heard_check(vocals, HOOK_ONCE["lines"]) is None


def test_a_lookup_that_fails_leaves_the_lyrics_as_they_were(vocals):
    chosen, choice = choose(Listings(error=RuntimeError("LRCLIB is down")), vocals, HOOK_ONCE)
    assert chosen is HOOK_ONCE and choice == {"tried": 1}


def test_the_check_says_how_well_a_songs_lines_match_what_is_sung(vocals):
    check = lyric_choice.heard_check(vocals, FULLER["lines"])
    assert check["match"] >= 0.7 and check["doubt"] is False
    assert check["language"] == "en" and check["heard_words"] > 300
    assert set(check) == {
        "match",
        "lyrics_heard",
        "heard_in_lyrics",
        "heard_words",
        "language",
        "doubt",
    }
    # Lyrics that write the hook once are the song's own: a low match, but no doubt
    once = lyric_choice.heard_check(vocals, HOOK_ONCE["lines"])
    assert once["match"] < check["match"] and once["doubt"] is False


def test_another_songs_lyrics_are_in_doubt_only_when_the_model_was_sure_of_what_it_heard(tmp_path):
    check = lyric_choice.heard_check(keep_heard(tmp_path / "a.wav", SUNG), OTHER_SONG["lines"])
    assert check["match"] < 0.05 and check["doubt"] is True
    unsure = copy.deepcopy(SUNG)
    for segment in unsure["segments"]:
        for word in segment["words"]:
            word["probability"] = 0.3
    check = lyric_choice.heard_check(keep_heard(tmp_path / "b.wav", unsure), OTHER_SONG["lines"])
    assert check["doubt"] is False


def test_lyrics_in_another_script_than_the_transcript_are_not_judged(vocals):
    kana = [
        {"text": "きょうはいいひだね", "start_time": 1.0},
        {"text": "あしたもいいひ", "start_time": 5.0},
    ]
    assert lyric_choice.heard_check(vocals, kana) is None
    listing = {**HOOK_ONCE, "lines": kana}
    assert choose(Listings(FULLER), vocals, listing) == (listing, None)


def test_only_words_sung_where_the_stem_is_loud_are_counted(tmp_path, monkeypatch):
    vocals = keep_heard(tmp_path / "v.wav", SUNG)
    everything, _ = lyric_choice.heard_words(vocals)

    class Evidence:
        strong = object()

    monkeypatch.setattr(lyric_choice, "load_evidence", lambda path: Evidence())
    monkeypatch.setattr(lyric_choice, "vocal_regions", lambda evidence: [(0.0, 60.0)])
    heard, _ = lyric_choice.heard_words(vocals)
    assert heard and max(unit.start for unit in heard) < 61.0
    assert len(everything) > len(heard)


def test_the_all_caps_listing_loses_to_the_clean_one_of_the_same_song(tmp_path):
    sung = heard_from_lines(LyricsService.parse_lrc(LASER_SHARKS_CLEAN["syncedLyrics"]), 7)
    vocals = keep_heard(tmp_path / "v.wav", sung)
    caps = as_lyric_data(LASER_SHARKS_ALL_CAPS)
    chosen, choice = lyric_choice.choose(
        Listings(OTHER_SONG), vocals, caps, "Laser Sharks", "Savant"
    )
    assert chosen["source_id"] == LASER_SHARKS_CLEAN["id"]
    assert choice["switched_from"]["source_id"] == LASER_SHARKS_ALL_CAPS["id"]


def test_lyrics_nobody_listed_are_written_down_as_they_were_heard(tmp_path):
    sung = transcript(
        heard_phrase("city lights are shining on the water tonight.", 2.6, 5.4),
        heard_phrase("we are dancing in the rain forever,", 13.6, 16.0),
        heard_phrase("hold me now until the morning comes", 20.0, 23.0),
        heard_phrase("and nobody knows the way back home?", 30.0, 33.0),
        heard_phrase("one two three four five six seven eight nine ten eleven twelve", 40.0, 52.0),
    )
    written = lyric_choice.written_by_ear(keep_heard(tmp_path / "v.wav", sung))
    assert written["source"] == "heard" and written["synced"] is True
    assert written["source_id"] is None
    assert [entry["text"] for entry in written["lines"]] == [
        "City lights are shining on the water tonight",
        "We are dancing in the rain forever",
        "Hold me now until the morning comes",
        "And nobody knows the way back home?",
        # A phrase too long to sing as one line is two
        "One two three four five six",
        "Seven eight nine ten eleven twelve",
    ]
    assert [entry["start_time"] for entry in written["lines"]] == [
        2.6,
        13.6,
        20.0,
        30.0,
        40.0,
        46.0,
    ]
    assert written["plain_lyrics"].splitlines()[1] == "We are dancing in the rain forever"
    # The same lines as an LRC file, which is how the aligner takes them
    assert (
        written["lrc"].splitlines()[0] == "[00:02.60]City lights are shining on the water tonight"
    )
    assert LyricsService.is_lrc(written["lrc"])
    assert all(entry["words"] for entry in written["lines"])


def test_phrases_the_model_was_unsure_of_are_not_written_down(tmp_path):
    sure = [
        heard_phrase(f"line number {n} is sung right here now", n * 5.0, n * 5.0 + 3)
        for n in range(6)
    ]
    guessed = heard_phrase("thank you for watching this video", 40.0, 43.0, probability=0.2)
    written = lyric_choice.written_by_ear(
        keep_heard(tmp_path / "a.wav", transcript(*sure, guessed))
    )
    assert len(written["lines"]) == 6
    assert not any("watching" in entry["text"] for entry in written["lines"])
    # Nothing the model was sure of: no lyrics
    unsure = [
        heard_phrase(f"line number {n} is sung right here now", n * 5.0, n * 5.0 + 3, 0.3)
        for n in range(6)
    ]
    assert lyric_choice.written_by_ear(keep_heard(tmp_path / "b.wav", transcript(*unsure))) is None


def test_a_few_heard_words_are_not_a_songs_lyrics(tmp_path, monkeypatch):
    few = transcript(*[heard_phrase("oh yeah come on", n * 5.0, n * 5.0 + 2) for n in range(3)])
    assert lyric_choice.written_by_ear(keep_heard(tmp_path / "a.wav", few)) is None
    one_line = transcript(heard_phrase(" ".join(["word"] * 10), 1.0, 9.0))
    assert lyric_choice.written_by_ear(keep_heard(tmp_path / "b.wav", one_line)) is None
    unheard = tmp_path / "unheard.wav"
    unheard.write_bytes(b"RIFF-unheard")
    assert lyric_choice.written_by_ear(str(unheard)) is None
    monkeypatch.setenv("LYRIC_CHECK", "0")
    assert lyric_choice.written_by_ear(keep_heard(tmp_path / "c.wav", SUNG)) is None
