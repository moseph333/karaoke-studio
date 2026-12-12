"""Telling lyrics of another version of a song (backend.services.lyric_version): a passage
the lyrics hold that this recording does not sing (a radio edit's cut verse), and one it
sings that they do not hold (a live take's talk to the crowd), told apart from a mishearing,
a stretch the model skipped, an ad-lib and a repeated chorus."""

from backend.services import lyric_check, lyric_choice, lyric_version
from backend.tests.helpers.heard import heard_phrase, transcript

VERSE_ONE = [
    "Down by the harbor where the night boats sleep",
    "I kept a promise that was never mine to keep",
    "The lanterns flicker on the water black and deep",
    "And every bell is ringing out your name",
]
CHORUS = [
    "Carry me home on a paper sail",
    "Over the river and under the rail",
    "If the wind is kind and the lights don't fail",
    "I will be yours by morning",
]
VERSE_TWO = [
    "My father built a cabin out of driftwood and of stone",
    "He said a man can live forever if he never lives alone",
    "But the winter took the chimney and the summer took the phone",
    "And I was left with nothing but the tide",
]
TALK = (
    "Thank you so much Chicago it is wonderful to be back here tonight "
    "this next one goes out to everybody who drove in from Milwaukee"
)
AD_LIB = "yeah yeah yeah oh oh oh yeah yeah yeah oh oh oh yeah yeah oh oh yeah"


def lines_of(*sections: list[str]) -> list[dict]:
    """Lyric lines four seconds apart."""
    texts = [text for section in sections for text in section]
    return [{"text": text, "start_time": 10.0 + 4 * i} for i, text in enumerate(texts)]


class Singing:
    """A recording, phrase by phrase, and where its stem is loud."""

    def __init__(self):
        self.phrases, self.regions, self.at = [], [], 5.0

    def sing(self, *texts: str, probability: float = 0.95, heard: bool = True) -> "Singing":
        for text in texts:
            seconds = 0.4 * len(text.split())
            if heard:
                self.phrases.append(heard_phrase(text, self.at, self.at + seconds, probability))
            self.regions.append((self.at, self.at + seconds))
            self.at += seconds + 1.0
        return self

    def rest(self, seconds: float) -> "Singing":
        self.at += seconds
        return self

    def heard(self) -> list:
        return lyric_check.heard_units(transcript(*self.phrases), self.regions)


def check(lines, singing: Singing, regions="loud"):
    regions = singing.regions if regions == "loud" else regions
    return lyric_version.check(singing.heard(), lines, regions, singing.at + 5)


ALBUM = lines_of(VERSE_ONE, CHORUS, VERSE_TWO, CHORUS)


def test_a_verse_the_recording_does_not_sing_is_found_line_by_line():
    radio_edit = Singing().sing(*VERSE_ONE, *CHORUS).rest(8).sing(*CHORUS)
    found = check(ALBUM, radio_edit)
    assert found.unsung_lines == [8, 9, 10, 11]
    assert found.unsung_words == sum(len(line.split()) for line in VERSE_TWO)
    assert found.extra == []
    assert found.other_version


def test_the_whole_song_sung_says_nothing():
    found = check(ALBUM, Singing().sing(*VERSE_ONE, *CHORUS, *VERSE_TWO, *CHORUS))
    assert found.unsung_lines == [] and found.extra == []
    assert not found.other_version


def test_a_verse_sung_but_heard_as_other_words_is_a_mishearing():
    garbled = [" ".join(f"mumble{i}x{j}" for j in range(10)) for i in range(4)]
    singing = Singing().sing(*VERSE_ONE, *CHORUS).sing(*garbled, probability=0.4).sing(*CHORUS)
    found = check(ALBUM, singing)
    assert found.unsung_lines == [] and found.extra == []


def test_a_verse_the_model_skipped_where_the_stem_is_loud_is_not_called_unsung():
    skipped = Singing().sing(*VERSE_ONE, *CHORUS).sing(*VERSE_TWO, heard=False).sing(*CHORUS)
    found = check(ALBUM, skipped)
    assert found.unsung_lines == []
    assert not found.other_version


def test_nothing_is_said_without_knowing_where_the_stem_is_loud():
    radio_edit = Singing().sing(*VERSE_ONE, *CHORUS, *CHORUS)
    assert check(ALBUM, radio_edit, regions=None) is None


def test_talk_to_the_crowd_is_a_passage_the_lyrics_do_not_hold():
    studio = lines_of(VERSE_ONE, CHORUS)
    live = Singing().sing(TALK).rest(2).sing(*VERSE_ONE, *CHORUS)
    found = check(studio, live)
    assert found.unsung_lines == []
    assert len(found.extra) == 1
    passage = found.extra[0]
    assert passage["start"] == 5.0 and passage["words"] == len(TALK.split())
    assert found.extra_words == len(TALK.split())
    assert found.other_version


def test_an_unsure_passage_is_not_counted():
    studio = lines_of(VERSE_ONE, CHORUS)
    found = check(studio, Singing().sing(TALK, probability=0.3).sing(*VERSE_ONE, *CHORUS))
    assert found.extra == []


def test_an_ad_lib_is_not_another_version():
    studio = lines_of(VERSE_ONE, CHORUS)
    found = check(studio, Singing().sing(*VERSE_ONE, *CHORUS).sing(AD_LIB))
    assert found.extra == [] and not found.other_version


def test_a_chorus_written_once_and_sung_twice_is_a_repeat():
    hook_once = lines_of(VERSE_ONE, CHORUS, VERSE_TWO)
    found = check(hook_once, Singing().sing(*VERSE_ONE, *CHORUS, *VERSE_TWO, *CHORUS))
    assert found.extra == [] and not found.other_version


def test_a_chorus_written_out_once_more_than_it_is_sung_is_a_repeat():
    three = lines_of(VERSE_ONE, CHORUS, VERSE_TWO, CHORUS, CHORUS)
    found = check(three, Singing().sing(*VERSE_ONE, *CHORUS, *VERSE_TWO, *CHORUS))
    assert found.unsung_lines == [] and not found.other_version


def test_lines_the_review_added_are_not_the_lyrics():
    studio = lines_of(VERSE_ONE, CHORUS)
    talk_line = {"text": TALK, "start_time": 5.0, "added": "heard"}
    live = Singing().sing(TALK).rest(2).sing(*VERSE_ONE, *CHORUS)
    found = check([talk_line, *studio], live)
    assert len(found.extra) == 1 and found.other_version
    # An unsung line is counted where it is among all the song's lines
    added = [{"text": "Carry me home", "start_time": 1.0, "added": "repeat"}, *ALBUM]
    found = check(added, Singing().sing(*VERSE_ONE, *CHORUS).rest(8).sing(*CHORUS))
    assert found.unsung_lines == [9, 10, 11, 12]


def test_the_lyrics_of_another_song_are_not_another_version():
    other = lines_of(VERSE_TWO, VERSE_TWO)
    found = check(other, Singing().sing(*VERSE_ONE, *CHORUS, *CHORUS, TALK))
    assert found is None or not found.other_version


def test_the_sync_report_keeps_the_version_beside_the_other_figures():
    radio_edit = Singing().sing(*VERSE_ONE, *CHORUS).rest(8).sing(*CHORUS)
    found = (radio_edit.heard(), transcript(*radio_edit.phrases))
    figures = lyric_choice.check_of(found, ALBUM, radio_edit.regions)
    assert figures["other_version"] is True and figures["doubt"] is False
    assert figures["unsung_lines"] == [8, 9, 10, 11]
    assert figures["extra_heard"] == [] and figures["extra_words"] == 0
    # Without knowing where the stem is loud, the report says nothing of the version
    assert "other_version" not in lyric_choice.check_of(found, ALBUM)


def test_lyrics_in_doubt_are_not_also_called_another_version():
    singing = Singing().sing(*VERSE_ONE, *VERSE_ONE, *VERSE_ONE)
    other = lines_of(CHORUS, VERSE_TWO, CHORUS, VERSE_TWO, CHORUS, VERSE_TWO)
    found = (singing.heard(), transcript(*singing.phrases))
    figures = lyric_choice.check_of(found, other, singing.regions)
    assert figures["doubt"] is True
    assert figures["other_version"] is False


def test_voiced_seconds_count_only_the_loud_stretches_inside():
    assert lyric_version.voiced_seconds(2.0, 10.0, [(0.0, 3.0), (5.0, 6.0), (9.0, 12.0)]) == 3.0
